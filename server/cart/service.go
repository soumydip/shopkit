package cart

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

var (
	ErrProductUnavailable = errors.New("product is not available or out of stock")
	ErrInsufficientStock  = errors.New("requested quantity exceeds available stock")
	ErrCartItemNotFound   = errors.New("item not found in cart")
)

// CartService provides operations for cart.
//
type CartService struct {
	db  *pgxpool.Pool
	rdb *redis.Client
}

// NewCartService creates cart service.
//
func NewCartService(db *pgxpool.Pool, rdb *redis.Client) *CartService {
	return &CartService{
		db:  db,
		rdb: rdb,
	}
}

// cacheKey builds the cart cache key for a user.
//
func (s *CartService) cacheKey(userID uuid.UUID) string {
	return "cart:user:" + userID.String()
}

// InvalidateCartCache invalidates cart cache.
//
func (s *CartService) InvalidateCartCache(ctx context.Context, userID uuid.UUID) {
	if s.rdb != nil {
		_ = s.rdb.Del(ctx, s.cacheKey(userID)).Err()
	}
}

// GetCart retrieves cart.
//
func (s *CartService) GetCart(ctx context.Context, userID uuid.UUID) (*CartResponse, error) {
	if s.rdb != nil {
		if cached, err := s.rdb.Get(ctx, s.cacheKey(userID)).Bytes(); err == nil {
			var res CartResponse
			if json.Unmarshal(cached, &res) == nil {
				return &res, nil
			}
		}
	}

	query := `
		SELECT
			ci.product_id,
			p.name,
			p.slug,
			p.sku,
			p.images,
			p.price,
			p.discount_price,
			ci.quantity,
			p.stock,
			(p.is_active AND p.deleted_at IS NULL) AS is_active
		FROM cart_items ci
		JOIN products p ON p.id = ci.product_id
		WHERE ci.user_id = $1
		ORDER BY ci.created_at DESC
	`

	rows, err := s.db.Query(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	res := &CartResponse{
		Items: make([]CartItemDetail, 0),
	}

	for rows.Next() {
		var (
			item     CartItemDetail
			images   []string
			isActive bool
		)

		if err := rows.Scan(
			&item.ProductID,
			&item.Name,
			&item.Slug,
			&item.SKU,
			&images,
			&item.Price,
			&item.DiscountPrice,
			&item.Quantity,
			&item.AvailableStock,
			&isActive,
		); err != nil {
			return nil, err
		}

		if len(images) > 0 {
			item.Image = images[0]
		}

		item.UnitPrice = item.Price
		if item.DiscountPrice != nil {
			item.UnitPrice = *item.DiscountPrice
		}

		item.Subtotal = item.UnitPrice * float64(item.Quantity)
		item.IsAvailable = isActive && item.AvailableStock >= item.Quantity

		if !item.IsAvailable {
			res.HasStockIssue = true
		}

		res.Items = append(res.Items, item)
		res.TotalItems += item.Quantity
		res.OriginalTotal += item.Price * float64(item.Quantity)
		res.FinalTotal += item.Subtotal
	}

	if err := rows.Err(); err != nil {
		return nil, err
	}

	res.DiscountTotal = res.OriginalTotal - res.FinalTotal

	if s.rdb != nil {
		if raw, err := json.Marshal(res); err == nil {
			_ = s.rdb.Set(ctx, s.cacheKey(userID), raw, 5*time.Minute).Err()
		}
	}

	return res, nil
}

// AddToCart adds to cart.
//
func (s *CartService) AddToCart(ctx context.Context, userID uuid.UUID, req AddToCartReq) (*CartResponse, error) {
	productID, err := uuid.Parse(req.ProductID)
	if err != nil {
		return nil, fmt.Errorf("invalid product_id: %w", err)
	}

	var stock int
	var isActive bool
	err = s.db.QueryRow(ctx, `
		SELECT stock, (is_active AND deleted_at IS NULL)
		FROM products
		WHERE id = $1
	`, productID).Scan(&stock, &isActive)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrProductUnavailable
		}
		return nil, err
	}

	if !isActive || stock <= 0 {
		return nil, ErrProductUnavailable
	}

	var existingQty int
	err = s.db.QueryRow(ctx, `
		SELECT quantity FROM cart_items
		WHERE user_id = $1 AND product_id = $2
	`, userID, productID).Scan(&existingQty)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	if existingQty+req.Quantity > stock {
		return nil, ErrInsufficientStock
	}

	id := uuid.NewV7()

	_, err = s.db.Exec(ctx, `
		INSERT INTO cart_items (id, user_id, product_id, quantity)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (user_id, product_id)
		DO UPDATE SET
			quantity = cart_items.quantity + EXCLUDED.quantity,
			updated_at = NOW()
	`, id, userID, productID, req.Quantity)
	if err != nil {
		return nil, err
	}

	s.InvalidateCartCache(ctx, userID)
	return s.GetCart(ctx, userID)
}

// UpdateItemQuantity updates item quantity.
//
func (s *CartService) UpdateItemQuantity(ctx context.Context, userID, productID uuid.UUID, quantity int) (*CartResponse, error) {
	if quantity == 0 {
		return s.RemoveItem(ctx, userID, productID)
	}

	var stock int
	var isActive bool
	err := s.db.QueryRow(ctx, `
		SELECT stock, (is_active AND deleted_at IS NULL)
		FROM products
		WHERE id = $1
	`, productID).Scan(&stock, &isActive)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrProductUnavailable
		}
		return nil, err
	}

	if !isActive || stock <= 0 {
		return nil, ErrProductUnavailable
	}
	if quantity > stock {
		return nil, ErrInsufficientStock
	}

	cmd, err := s.db.Exec(ctx, `
		UPDATE cart_items
		SET quantity = $1, updated_at = NOW()
		WHERE user_id = $2 AND product_id = $3
	`, quantity, userID, productID)
	if err != nil {
		return nil, err
	}
	if cmd.RowsAffected() == 0 {
		return nil, ErrCartItemNotFound
	}

	s.InvalidateCartCache(ctx, userID)
	return s.GetCart(ctx, userID)
}

// AdjustItemQuantity adjusts item quantity.
//
func (s *CartService) AdjustItemQuantity(ctx context.Context, userID, productID uuid.UUID, delta int) (*CartResponse, error) {
	var currentQty, stock int
	var isActive bool

	err := s.db.QueryRow(ctx, `
		SELECT ci.quantity, p.stock, (p.is_active AND p.deleted_at IS NULL)
		FROM cart_items ci
		JOIN products p ON p.id = ci.product_id
		WHERE ci.user_id = $1 AND ci.product_id = $2
	`, userID, productID).Scan(&currentQty, &stock, &isActive)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrCartItemNotFound
		}
		return nil, err
	}

	newQty := currentQty + delta

	// If the new quantity is less than or equal to zero, remove the item from the cart
	if newQty <= 0 {
		return s.RemoveItem(ctx, userID, productID)
	}

	if !isActive || stock <= 0 {
		return nil, ErrProductUnavailable
	}
	if newQty > stock {
		return nil, ErrInsufficientStock
	}

	_, err = s.db.Exec(ctx, `
		UPDATE cart_items
		SET quantity = $1, updated_at = NOW()
		WHERE user_id = $2 AND product_id = $3
	`, newQty, userID, productID)
	if err != nil {
		return nil, err
	}

	s.InvalidateCartCache(ctx, userID)
	return s.GetCart(ctx, userID)
}

// RemoveItem removes item.
//
func (s *CartService) RemoveItem(ctx context.Context, userID, productID uuid.UUID) (*CartResponse, error) {
	cmd, err := s.db.Exec(ctx, `
		DELETE FROM cart_items
		WHERE user_id = $1 AND product_id = $2
	`, userID, productID)
	if err != nil {
		return nil, err
	}
	if cmd.RowsAffected() == 0 {
		return nil, ErrCartItemNotFound
	}

	s.InvalidateCartCache(ctx, userID)
	return s.GetCart(ctx, userID)
}

// ClearCart clears cart.
//
func (s *CartService) ClearCart(ctx context.Context, userID uuid.UUID) error {
	_, err := s.db.Exec(ctx, `DELETE FROM cart_items WHERE user_id = $1`, userID)
	if err != nil {
		return err
	}
	s.InvalidateCartCache(ctx, userID)
	return nil
}
