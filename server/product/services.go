package product

import (
	"Shopkit/global"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

var (
	ErrCategoryNotFound    = errors.New("category not found")
	ErrCategoryHasProducts = errors.New("cannot delete category because it still has active products")
	ErrProductNotFound     = errors.New("product not found")
	ErrDuplicateSKU        = errors.New("product with this SKU already exists")
	ErrForbiddenAction     = errors.New("you do not have permission to modify this product")
	ErrInvalidDiscount     = errors.New("discount price cannot exceed regular price")
)

// SearchIndexer represents search indexer data.
//
type SearchIndexer interface {
	IndexProduct(ctx context.Context, p Product) error
	DeleteProduct(ctx context.Context, productID uuid.UUID) error
	SearchProducts(ctx context.Context, query string, limit, offset int) ([]uuid.UUID, int64, error)
}

// ImageDeleter represents image deleter data.
//
type ImageDeleter func(ctx context.Context, publicID string) error

// ProductService provides operations for product.
//
type ProductService struct {
	db           *pgxpool.Pool
	rdb          *redis.Client
	indexer      SearchIndexer
	imageDeleter ImageDeleter
}

// NewProductService creates product service.
//
func NewProductService(
	db *pgxpool.Pool,
	rdb *redis.Client,
	indexer SearchIndexer,
	imageDeleter ImageDeleter,
) *ProductService {
	return &ProductService{
		db:           db,
		rdb:          rdb,
		indexer:      indexer,
		imageDeleter: imageDeleter,
	}
}

var nonAlphanumericRegex = regexp.MustCompile(`[^a-z0-9]+`)

// generateSlug generates slug.
//
func generateSlug(name string) string {
	base := strings.ToLower(strings.TrimSpace(name))
	base = nonAlphanumericRegex.ReplaceAllString(base, "-")
	base = strings.Trim(base, "-")
	if base == "" {
		base = "item"
	}

	b := make([]byte, 3)
	_, _ = rand.Read(b)
	return fmt.Sprintf("%s-%s", base, hex.EncodeToString(b))
}

// isUniqueViolation reports whether an error represents a unique constraint violation.
//
func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// isForeignKeyViolation reports whether an error represents a foreign-key constraint violation.
//
func isForeignKeyViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503"
}

// invalidateProductCache invalidates product cache.
//
func (s *ProductService) invalidateProductCache(ctx context.Context, productID uuid.UUID) {
	if s.rdb == nil {
		return
	}
	_ = s.rdb.Del(ctx, "product:detail:"+productID.String()).Err()

	for _, pattern := range []string{"products:cursor:*", "product:slug:*"} {
		iter := s.rdb.Scan(ctx, 0, pattern, 100).Iterator()
		for iter.Next(ctx) {
			_ = s.rdb.Del(ctx, iter.Val()).Err()
		}
	}
}

// cleanupRemovedImages queues deletion of product images that are no longer referenced.
//
func (s *ProductService) cleanupRemovedImages(oldURLs, newURLs []string) {
	if s.imageDeleter == nil || len(oldURLs) == 0 {
		return
	}

	keep := make(map[string]struct{}, len(newURLs))
	for _, u := range newURLs {
		keep[u] = struct{}{}
	}

	var toDelete []string
	for _, oldURL := range oldURLs {
		if _, exists := keep[oldURL]; !exists {
			if pubID, err := global.ExtractCloudinaryPublicID(oldURL); err == nil && pubID != "" {
				toDelete = append(toDelete, pubID)
			}
		}
	}

	if len(toDelete) == 0 {
		return
	}

	go func() {
		bgCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		for _, pubID := range toDelete {
			_ = s.imageDeleter(bgCtx, pubID)
		}
	}()
}

// CreateCategory creates category.
//
func (s *ProductService) CreateCategory(ctx context.Context, req CreateCategoryReq) (*Category, error) {
	id := uuid.NewV7()

	var parentID *uuid.UUID
	if req.ParentID != nil && *req.ParentID != "" {
		parsed, err := uuid.Parse(*req.ParentID)
		if err != nil {
			return nil, fmt.Errorf("invalid parent_id: %w", err)
		}
		parentID = &parsed
	}

	slug := generateSlug(req.Name)

	query := `
		INSERT INTO categories (id, parent_id, name, slug, description, image_url)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, parent_id, name, slug, COALESCE(description, ''), COALESCE(image_url, ''), is_active, created_at, updated_at
	`

	var cat Category
	err := s.db.QueryRow(ctx, query, id, parentID, req.Name, slug, req.Description, req.ImageURL).Scan(
		&cat.ID,
		&cat.ParentID,
		&cat.Name,
		&cat.Slug,
		&cat.Description,
		&cat.ImageURL,
		&cat.IsActive,
		&cat.CreatedAt,
		&cat.UpdatedAt,
	)
	if err != nil {
		if isForeignKeyViolation(err) {
			return nil, ErrCategoryNotFound
		}
		return nil, err
	}

	return &cat, nil
}

// ListCategories lists categories.
//
func (s *ProductService) ListCategories(ctx context.Context, onlyActive bool) ([]Category, error) {
	query := `
		SELECT id, parent_id, name, slug, COALESCE(description, ''), COALESCE(image_url, ''), is_active, created_at, updated_at
		FROM categories
	`
	if onlyActive {
		query += ` WHERE is_active = TRUE`
	}
	query += ` ORDER BY name ASC`

	rows, err := s.db.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	categories := make([]Category, 0)
	for rows.Next() {
		var cat Category
		if err := rows.Scan(
			&cat.ID,
			&cat.ParentID,
			&cat.Name,
			&cat.Slug,
			&cat.Description,
			&cat.ImageURL,
			&cat.IsActive,
			&cat.CreatedAt,
			&cat.UpdatedAt,
		); err != nil {
			return nil, err
		}
		categories = append(categories, cat)
	}

	return categories, rows.Err()
}

// UpdateCategory updates category.
//
func (s *ProductService) UpdateCategory(ctx context.Context, id uuid.UUID, req UpdateCategoryReq) (*Category, error) {
	setClauses := make([]string, 0)
	args := make([]any, 0)
	argIdx := 1

	if req.ParentID != nil {
		parsed, err := uuid.Parse(*req.ParentID)
		if err != nil {
			return nil, fmt.Errorf("invalid parent_id: %w", err)
		}
		setClauses = append(setClauses, fmt.Sprintf("parent_id = $%d", argIdx))
		args = append(args, parsed)
		argIdx++
	}
	if req.Name != nil {
		setClauses = append(setClauses, fmt.Sprintf("name = $%d, slug = $%d", argIdx, argIdx+1))
		args = append(args, *req.Name, generateSlug(*req.Name))
		argIdx += 2
	}
	if req.Description != nil {
		setClauses = append(setClauses, fmt.Sprintf("description = $%d", argIdx))
		args = append(args, *req.Description)
		argIdx++
	}
	if req.ImageURL != nil {
		setClauses = append(setClauses, fmt.Sprintf("image_url = $%d", argIdx))
		args = append(args, *req.ImageURL)
		argIdx++
	}
	if req.IsActive != nil {
		setClauses = append(setClauses, fmt.Sprintf("is_active = $%d", argIdx))
		args = append(args, *req.IsActive)
		argIdx++
	}

	if len(setClauses) == 0 {
		return s.getCategoryByID(ctx, id)
	}

	setClauses = append(setClauses, "updated_at = NOW()")
	args = append(args, id)

	query := fmt.Sprintf(`
		UPDATE categories
		SET %s
		WHERE id = $%d
		RETURNING id, parent_id, name, slug, COALESCE(description, ''), COALESCE(image_url, ''), is_active, created_at, updated_at
	`, strings.Join(setClauses, ", "), argIdx)

	var cat Category
	err := s.db.QueryRow(ctx, query, args...).Scan(
		&cat.ID,
		&cat.ParentID,
		&cat.Name,
		&cat.Slug,
		&cat.Description,
		&cat.ImageURL,
		&cat.IsActive,
		&cat.CreatedAt,
		&cat.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrCategoryNotFound
		}
		if isForeignKeyViolation(err) {
			return nil, ErrCategoryNotFound
		}
		return nil, err
	}

	return &cat, nil
}

// getCategoryByID retrieves a category by its identifier.
//
func (s *ProductService) getCategoryByID(ctx context.Context, id uuid.UUID) (*Category, error) {
	query := `
		SELECT id, parent_id, name, slug, COALESCE(description, ''), COALESCE(image_url, ''), is_active, created_at, updated_at
		FROM categories
		WHERE id = $1
	`
	var cat Category
	err := s.db.QueryRow(ctx, query, id).Scan(
		&cat.ID, &cat.ParentID, &cat.Name, &cat.Slug,
		&cat.Description, &cat.ImageURL, &cat.IsActive, &cat.CreatedAt, &cat.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrCategoryNotFound
	}
	return &cat, err
}

// DeleteCategory deletes category.
//
func (s *ProductService) DeleteCategory(ctx context.Context, id uuid.UUID) error {
	cmd, err := s.db.Exec(ctx, `DELETE FROM categories WHERE id = $1`, id)
	if err != nil {
		if isForeignKeyViolation(err) {
			return ErrCategoryHasProducts
		}
		return err
	}
	if cmd.RowsAffected() == 0 {
		return ErrCategoryNotFound
	}
	return nil
}

// CreateProduct creates product.
//
func (s *ProductService) CreateProduct(ctx context.Context, sellerID uuid.UUID, req CreateProductReq) (*Product, error) {
	id := uuid.NewV7()

	categoryID, err := uuid.Parse(req.CategoryID)
	if err != nil {
		return nil, fmt.Errorf("invalid category_id: %w", err)
	}

	images := req.Images
	if images == nil {
		images = []string{}
	}
	attributes := req.Attributes
	if attributes == nil {
		attributes = map[string]any{}
	}

	slug := generateSlug(req.Name)

	query := `
		WITH inserted AS (
			INSERT INTO products (
				id, category_id, seller_id, name, slug, description,
				sku, price, discount_price, stock, images, attributes
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
			RETURNING *
		)
		SELECT
			i.id, i.category_id, c.name, i.seller_id, i.name, i.slug,
			COALESCE(i.description, ''), i.sku, i.price, i.discount_price,
			i.stock, i.images, i.attributes, i.is_active, i.created_at, i.updated_at
		FROM inserted i
		JOIN categories c ON c.id = i.category_id
	`

	var p Product
	err = s.db.QueryRow(
		ctx, query,
		id, categoryID, sellerID, req.Name, slug, req.Description,
		strings.ToUpper(strings.TrimSpace(req.SKU)), req.Price, req.DiscountPrice,
		req.Stock, images, attributes,
	).Scan(
		&p.ID, &p.CategoryID, &p.CategoryName, &p.SellerID, &p.Name, &p.Slug,
		&p.Description, &p.SKU, &p.Price, &p.DiscountPrice,
		&p.Stock, &p.Images, &p.Attributes, &p.IsActive, &p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		if isUniqueViolation(err) {
			return nil, ErrDuplicateSKU
		}
		if isForeignKeyViolation(err) {
			return nil, ErrCategoryNotFound
		}
		return nil, err
	}

	s.invalidateProductCache(ctx, p.ID)

	if s.indexer != nil {
		go func(prod Product) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = s.indexer.IndexProduct(bgCtx, prod)
		}(p)
	}

	return &p, nil
}

// GetProductByID retrieves product by id.
//
func (s *ProductService) GetProductByID(ctx context.Context, id uuid.UUID) (*Product, error) {
	cacheKey := "product:detail:" + id.String()
	if s.rdb != nil {
		if cached, err := s.rdb.Get(ctx, cacheKey).Bytes(); err == nil {
			var p Product
			if json.Unmarshal(cached, &p) == nil {
				return &p, nil
			}
		}
	}

	query := `
		SELECT
			p.id, p.category_id, c.name, p.seller_id, p.name, p.slug,
			COALESCE(p.description, ''), p.sku, p.price, p.discount_price,
			p.stock, p.images, p.attributes, p.is_active, p.created_at, p.updated_at
		FROM products p
		JOIN categories c ON c.id = p.category_id
		WHERE p.id = $1 AND p.deleted_at IS NULL
	`

	var p Product
	err := s.db.QueryRow(ctx, query, id).Scan(
		&p.ID, &p.CategoryID, &p.CategoryName, &p.SellerID, &p.Name, &p.Slug,
		&p.Description, &p.SKU, &p.Price, &p.DiscountPrice,
		&p.Stock, &p.Images, &p.Attributes, &p.IsActive, &p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrProductNotFound
		}
		return nil, err
	}

	if s.rdb != nil {
		if raw, err := json.Marshal(p); err == nil {
			_ = s.rdb.Set(ctx, cacheKey, raw, 5*time.Minute).Err()
		}
	}

	return &p, nil
}

// GetProductBySlug retrieves product by slug.
//
func (s *ProductService) GetProductBySlug(ctx context.Context, slug string) (*Product, error) {
	slug = strings.TrimSpace(strings.ToLower(slug))
	if slug == "" {
		return nil, ErrProductNotFound
	}

	slugCacheKey := "product:slug:" + slug
	if s.rdb != nil {
		if idStr, err := s.rdb.Get(ctx, slugCacheKey).Result(); err == nil {
			if id, err := uuid.Parse(idStr); err == nil {
				return s.GetProductByID(ctx, id)
			}
		}
	}

	var id uuid.UUID
	err := s.db.QueryRow(ctx,
		`SELECT id FROM products WHERE slug = $1 AND deleted_at IS NULL`,
		slug,
	).Scan(&id)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrProductNotFound
		}
		return nil, err
	}

	if s.rdb != nil {
		_ = s.rdb.Set(ctx, slugCacheKey, id.String(), 10*time.Minute).Err()
	}

	return s.GetProductByID(ctx, id)
}

// EncodeCursor encodes cursor.
//
func EncodeCursor(c ProductCursor) string {
	raw, _ := json.Marshal(c)
	return base64.RawURLEncoding.EncodeToString(raw)
}

// DecodeCursor decodes cursor.
//
func DecodeCursor(encoded string) (*ProductCursor, error) {
	if encoded == "" {
		return nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return nil, errors.New("invalid cursor encoding")
	}
	var c ProductCursor
	if err := json.Unmarshal(raw, &c); err != nil || c.ID == uuid.Nil() {
		return nil, errors.New("invalid cursor payload")
	}
	return &c, nil
}
// ListProducts lists products.
//
func (s *ProductService) ListProducts(ctx context.Context, filter ProductFilterQuery) (*CursorProductResponse, error) {
	if filter.Limit < 1 {
		filter.Limit = 12
	} else if filter.Limit > 50 {
		filter.Limit = 50
	}

	cursorData, err := DecodeCursor(strings.TrimSpace(filter.Cursor))
	if err != nil {
		return nil, err
	}

	filterJSON, _ := json.Marshal(filter)
	hash := sha256.Sum256(filterJSON)
	cacheKey := "products:cursor:" + hex.EncodeToString(hash[:12])

	if s.rdb != nil {
		if cached, err := s.rdb.Get(ctx, cacheKey).Bytes(); err == nil {
			var res CursorProductResponse
			if json.Unmarshal(cached, &res) == nil {
				return &res, nil
			}
		}
	}

	whereClauses := []string{"p.deleted_at IS NULL", "p.is_active = TRUE"}
	args := make([]any, 0)
	argIdx := 1

	searchTerm := strings.TrimSpace(filter.Search)
	if searchTerm != "" {
		if s.indexer != nil {
			matchedIDs, _, err := s.indexer.SearchProducts(ctx, searchTerm, 200, 0)
			if err == nil {
				if len(matchedIDs) == 0 {
					return &CursorProductResponse{Products: []Product{}, HasMore: false}, nil
				}
				whereClauses = append(whereClauses, fmt.Sprintf("p.id = ANY($%d)", argIdx))
				args = append(args, matchedIDs)
				argIdx++
			}
		} else {
			whereClauses = append(whereClauses, fmt.Sprintf("(p.name ILIKE $%d OR p.sku ILIKE $%d)", argIdx, argIdx))
			args = append(args, "%"+searchTerm+"%")
			argIdx++
		}
	}

	if filter.CategoryID != "" {
		catID, err := uuid.Parse(filter.CategoryID)
		if err != nil {
			return nil, fmt.Errorf("invalid category_id filter: %w", err)
		}
		whereClauses = append(whereClauses, fmt.Sprintf("(p.category_id = $%d OR c.parent_id = $%d)", argIdx, argIdx))
		args = append(args, catID)
		argIdx++
	}

	// Brand filter (case-insensitive match from JSONB attributes)
	// Inside ListProducts: replace the single brand filter block with multi-brand support
	if rawBrand := strings.TrimSpace(filter.Brand); rawBrand != "" {
		parts := strings.Split(rawBrand, ",")
		brandList := make([]string, 0, len(parts))
		for _, b := range parts {
			if trimmed := strings.ToLower(strings.TrimSpace(b)); trimmed != "" {
				brandList = append(brandList, trimmed)
			}
		}
		if len(brandList) > 0 {
			whereClauses = append(whereClauses, fmt.Sprintf("LOWER(TRIM(p.attributes->>'brand')) = ANY($%d)", argIdx))
			args = append(args, brandList)
			argIdx++
		}
	}
	if filter.MinPrice > 0 {
		whereClauses = append(whereClauses, fmt.Sprintf("COALESCE(p.discount_price, p.price) >= $%d", argIdx))
		args = append(args, filter.MinPrice)
		argIdx++
	}

	if filter.MaxPrice > 0 {
		whereClauses = append(whereClauses, fmt.Sprintf("COALESCE(p.discount_price, p.price) <= $%d", argIdx))
		args = append(args, filter.MaxPrice)
		argIdx++
	}

	if filter.InStock {
		whereClauses = append(whereClauses, "p.stock > 0")
	}

	// Keyset Cursor sorting: newest, popularity, price_asc, price_desc
	orderBy := "p.created_at DESC, p.id DESC"
	switch filter.SortBy {
	case "popularity":
		orderBy = "COALESCE((p.attributes->>'rating')::numeric, 0) DESC, p.id DESC"
		if cursorData != nil {
			whereClauses = append(whereClauses, fmt.Sprintf(
				"(COALESCE((p.attributes->>'rating')::numeric, 0) < $%d OR (COALESCE((p.attributes->>'rating')::numeric, 0) = $%d AND p.id < $%d))",
				argIdx, argIdx, argIdx+1,
			))
			args = append(args, cursorData.Rating, cursorData.ID)
			argIdx += 2
		}
	case "price_asc":
		orderBy = "COALESCE(p.discount_price, p.price) ASC, p.id ASC"
		if cursorData != nil {
			whereClauses = append(whereClauses, fmt.Sprintf(
				"(COALESCE(p.discount_price, p.price) > $%d OR (COALESCE(p.discount_price, p.price) = $%d AND p.id > $%d))",
				argIdx, argIdx, argIdx+1,
			))
			args = append(args, cursorData.Price, cursorData.ID)
			argIdx += 2
		}
	case "price_desc":
		orderBy = "COALESCE(p.discount_price, p.price) DESC, p.id DESC"
		if cursorData != nil {
			whereClauses = append(whereClauses, fmt.Sprintf(
				"(COALESCE(p.discount_price, p.price) < $%d OR (COALESCE(p.discount_price, p.price) = $%d AND p.id < $%d))",
				argIdx, argIdx, argIdx+1,
			))
			args = append(args, cursorData.Price, cursorData.ID)
			argIdx += 2
		}
	default: // "newest"
		orderBy = "p.created_at DESC, p.id DESC"
		if cursorData != nil && !cursorData.CreatedAt.IsZero() {
			whereClauses = append(whereClauses, fmt.Sprintf(
				"(p.created_at < $%d OR (p.created_at = $%d AND p.id < $%d))",
				argIdx, argIdx, argIdx+1,
			))
			args = append(args, cursorData.CreatedAt, cursorData.ID)
			argIdx += 2
		}
	}

	whereSQL := strings.Join(whereClauses, " AND ")
	fetchLimit := filter.Limit + 1

	dataQuery := fmt.Sprintf(`
		SELECT
			p.id, p.category_id, c.name, p.seller_id, p.name, p.slug,
			COALESCE(p.description, ''), p.sku, p.price, p.discount_price,
			p.stock, p.images, p.attributes, p.is_active, p.created_at, p.updated_at
		FROM products p
		JOIN categories c ON c.id = p.category_id
		WHERE %s
		ORDER BY %s
		LIMIT $%d
	`, whereSQL, orderBy, argIdx)

	args = append(args, fetchLimit)

	rows, err := s.db.Query(ctx, dataQuery, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	products := make([]Product, 0, fetchLimit)
	for rows.Next() {
		var p Product
		if err := rows.Scan(
			&p.ID, &p.CategoryID, &p.CategoryName, &p.SellerID, &p.Name, &p.Slug,
			&p.Description, &p.SKU, &p.Price, &p.DiscountPrice,
			&p.Stock, &p.Images, &p.Attributes, &p.IsActive, &p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		products = append(products, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	hasMore := false
	if len(products) > filter.Limit {
		hasMore = true
		products = products[:filter.Limit]
	}

	var nextCursor string
	if hasMore && len(products) > 0 {
		last := products[len(products)-1]
		effectivePrice := last.Price
		if last.DiscountPrice != nil {
			effectivePrice = *last.DiscountPrice
		}
		var rating float64
		if rVal, ok := last.Attributes["rating"]; ok {
			switch v := rVal.(type) {
			case float64:
				rating = v
			case int:
				rating = float64(v)
			}
		}

		nextCursor = EncodeCursor(ProductCursor{
			ID:        last.ID,
			CreatedAt: last.CreatedAt,
			Price:     effectivePrice,
			Rating:    rating,
		})
	}

	result := &CursorProductResponse{
		Products:   products,
		NextCursor: nextCursor,
		HasMore:    hasMore,
	}

	if s.rdb != nil {
		if raw, err := json.Marshal(result); err == nil {
			_ = s.rdb.Set(ctx, cacheKey, raw, 2*time.Minute).Err()
		}
	}

	return result, nil
}

// ListBrands lists brands.
//
func (s *ProductService) ListBrands(ctx context.Context, categoryID string) ([]BrandFacet, error) {
	query := `
		SELECT
			MIN(TRIM(p.attributes->>'brand')) AS brand_name,
			COUNT(*) AS product_count
		FROM products p
		JOIN categories c ON c.id = p.category_id
		WHERE p.deleted_at IS NULL
		  AND p.is_active = TRUE
		  AND COALESCE(TRIM(p.attributes->>'brand'), '') <> ''
	`
	args := make([]any, 0)
	if categoryID != "" {
		catID, err := uuid.Parse(categoryID)
		if err != nil {
			return nil, fmt.Errorf("invalid category_id: %w", err)
		}
		query += ` AND (p.category_id = $1 OR c.parent_id = $1)`
		args = append(args, catID)
	}
	query += `
		GROUP BY LOWER(TRIM(p.attributes->>'brand'))
		ORDER BY brand_name ASC
	`

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	brands := make([]BrandFacet, 0)
	for rows.Next() {
		var b BrandFacet
		if err := rows.Scan(&b.Name, &b.Count); err != nil {
			return nil, err
		}
		brands = append(brands, b)
	}
	return brands, rows.Err()
}
// UpdateProduct updates product.
//
func (s *ProductService) UpdateProduct(
	ctx context.Context,
	productID, userID uuid.UUID,
	userRole string,
	req UpdateProductReq,
) (*Product, error) {
	existing, err := s.GetProductByID(ctx, productID)
	if err != nil {
		return nil, err
	}

	if userRole != "admin" && existing.SellerID != userID {
		return nil, ErrForbiddenAction
	}

	effectivePrice := existing.Price
	if req.Price != nil {
		effectivePrice = *req.Price
	}
	if req.DiscountPrice != nil && *req.DiscountPrice > effectivePrice {
		return nil, ErrInvalidDiscount
	}

	setClauses := make([]string, 0)
	args := make([]any, 0)
	argIdx := 1

	if req.CategoryID != nil {
		catID, err := uuid.Parse(*req.CategoryID)
		if err != nil {
			return nil, fmt.Errorf("invalid category_id: %w", err)
		}
		setClauses = append(setClauses, fmt.Sprintf("category_id = $%d", argIdx))
		args = append(args, catID)
		argIdx++
	}
	if req.Name != nil {
		setClauses = append(setClauses, fmt.Sprintf("name = $%d, slug = $%d", argIdx, argIdx+1))
		args = append(args, *req.Name, generateSlug(*req.Name))
		argIdx += 2
	}
	if req.Description != nil {
		setClauses = append(setClauses, fmt.Sprintf("description = $%d", argIdx))
		args = append(args, *req.Description)
		argIdx++
	}
	if req.SKU != nil {
		setClauses = append(setClauses, fmt.Sprintf("sku = $%d", argIdx))
		args = append(args, strings.ToUpper(strings.TrimSpace(*req.SKU)))
		argIdx++
	}
	if req.Price != nil {
		setClauses = append(setClauses, fmt.Sprintf("price = $%d", argIdx))
		args = append(args, *req.Price)
		argIdx++
	}
	if req.DiscountPrice != nil {
		setClauses = append(setClauses, fmt.Sprintf("discount_price = $%d", argIdx))
		args = append(args, *req.DiscountPrice)
		argIdx++
	}
	if req.Stock != nil {
		setClauses = append(setClauses, fmt.Sprintf("stock = $%d", argIdx))
		args = append(args, *req.Stock)
		argIdx++
	}
	if req.Images != nil {
		setClauses = append(setClauses, fmt.Sprintf("images = $%d", argIdx))
		args = append(args, req.Images)
		argIdx++
	}
	if req.Attributes != nil {
		setClauses = append(setClauses, fmt.Sprintf("attributes = $%d", argIdx))
		args = append(args, req.Attributes)
		argIdx++
	}
	if req.IsActive != nil {
		setClauses = append(setClauses, fmt.Sprintf("is_active = $%d", argIdx))
		args = append(args, *req.IsActive)
		argIdx++
	}

	if len(setClauses) == 0 {
		return existing, nil
	}

	setClauses = append(setClauses, "updated_at = NOW()")
	args = append(args, productID)

	query := fmt.Sprintf(`
		WITH updated AS (
			UPDATE products
			SET %s
			WHERE id = $%d AND deleted_at IS NULL
			RETURNING *
		)
		SELECT
			u.id, u.category_id, c.name, u.seller_id, u.name, u.slug,
			COALESCE(u.description, ''), u.sku, u.price, u.discount_price,
			u.stock, u.images, u.attributes, u.is_active, u.created_at, u.updated_at
		FROM updated u
		JOIN categories c ON c.id = u.category_id
	`, strings.Join(setClauses, ", "), argIdx)

	var updated Product
	err = s.db.QueryRow(ctx, query, args...).Scan(
		&updated.ID, &updated.CategoryID, &updated.CategoryName, &updated.SellerID, &updated.Name, &updated.Slug,
		&updated.Description, &updated.SKU, &updated.Price, &updated.DiscountPrice,
		&updated.Stock, &updated.Images, &updated.Attributes, &updated.IsActive, &updated.CreatedAt, &updated.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrProductNotFound
		}
		if isUniqueViolation(err) {
			return nil, ErrDuplicateSKU
		}
		if isForeignKeyViolation(err) {
			return nil, ErrCategoryNotFound
		}
		return nil, err
	}

	if req.Images != nil {
		s.cleanupRemovedImages(existing.Images, req.Images)
	}

	s.invalidateProductCache(ctx, updated.ID)

	if s.indexer != nil {
		go func(prod Product) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = s.indexer.IndexProduct(bgCtx, prod)
		}(updated)
	}

	return &updated, nil
}

// DeleteProduct deletes product.
//
func (s *ProductService) DeleteProduct(ctx context.Context, productID, userID uuid.UUID, userRole string) error {
	existing, err := s.GetProductByID(ctx, productID)
	if err != nil {
		return err
	}

	if userRole != "admin" && existing.SellerID != userID {
		return ErrForbiddenAction
	}

	cmd, err := s.db.Exec(ctx, `
		UPDATE products
		SET deleted_at = NOW(), is_active = FALSE, updated_at = NOW()
		WHERE id = $1 AND deleted_at IS NULL
	`, productID)
	if err != nil {
		return err
	}
	if cmd.RowsAffected() == 0 {
		return ErrProductNotFound
	}

	s.invalidateProductCache(ctx, productID)

	if s.indexer != nil {
		go func(id uuid.UUID) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = s.indexer.DeleteProduct(bgCtx, id)
		}(productID)
	}

	return nil
}
