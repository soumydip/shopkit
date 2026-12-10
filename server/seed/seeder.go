package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/cloudinary/cloudinary-go/v2"
	"github.com/cloudinary/cloudinary-go/v2/api/uploader"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
)

// DummyProduct represents dummy product data.
//
type DummyProduct struct {
	ID                 int      `json:"id"`
	Title              string   `json:"title"`
	Description        string   `json:"description"`
	Category           string   `json:"category"`
	Price              float64  `json:"price"`
	DiscountPercentage float64  `json:"discountPercentage"`
	Rating             float64  `json:"rating"`
	Stock              int      `json:"stock"`
	Brand              string   `json:"brand"`
	SKU                string   `json:"sku"`
	WarrantyInfo       string   `json:"warrantyInformation"`
	ReturnPolicy       string   `json:"returnPolicy"`
	Thumbnail          string   `json:"thumbnail"`
	Images             []string `json:"images"`
}

// DummyResponse represents the response for dummy.
//
type DummyResponse struct {
	Products []DummyProduct `json:"products"`
}

var fullCategoryGroups = map[string][]string{
	"Electronics": {
		"smartphones",
		"laptops",
		"tablets",
		"mobile-accessories",
	},
	"Fashion": {
		"mens-shirts",
		"mens-shoes",
		"mens-watches",
		"womens-dresses",
		"womens-shoes",
		"womens-watches",
		"womens-bags",
		"womens-jewellery",
		"tops",
		"sunglasses",
	},
	"Home & Living": {
		"furniture",
		"home-decoration",
		"kitchen-accessories",
	},
	"Beauty & Personal Care": {
		"beauty",
		"fragrances",
		"skin-care",
	},
	"Sports & Outdoors": {
		"sports-accessories",
	},
	"Automotive": {
		"vehicle",
		"motorcycle",
	},
	"Groceries": {
		"groceries",
	},
}

// main runs the database seeder.
//
func main() {
	_ = godotenv.Load()
	ctx := context.Background()

	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		log.Fatal("DATABASE_URL is not set in environment")
	}

	dbPool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		log.Fatalf("Failed to connect to PostgreSQL: %v", err)
	}
	defer dbPool.Close()

	cld, err := cloudinary.NewFromParams(
		os.Getenv("CLOUDINARY_CLOUD_NAME"),
		os.Getenv("CLOUDINARY_API_KEY"),
		os.Getenv("CLOUDINARY_API_SECRET"),
	)
	if err != nil {
		log.Fatalf("Failed to initialize Cloudinary: %v", err)
	}

	sellerID, err := getDefaultSellerID(ctx, dbPool)
	if err != nil {
		log.Fatalf("No user found in users table to assign as seller: %v", err)
	}
	fmt.Printf("Using Seller ID: %s\n", sellerID)

	httpClient := &http.Client{Timeout: 30 * time.Second}
	totalInserted := 0
	const targetNewProducts = 100
	const productsPerSubcategory = 10

	for parentName, subSlugs := range fullCategoryGroups {
		if totalInserted >= targetNewProducts {
			break
		}

		var parentID uuid.UUID
		parentReady := false

		for _, subSlug := range subSlugs {
			if totalInserted >= targetNewProducts {
				break
			}

			apiURL := fmt.Sprintf("https://dummyjson.com/products/category/%s?limit=%d", subSlug, productsPerSubcategory)
			resp, err := httpClient.Get(apiURL)
			if err != nil {
				log.Printf("Failed to fetch category %s: %v", subSlug, err)
				continue
			}

			var dummyData DummyResponse
			decodeErr := json.NewDecoder(resp.Body).Decode(&dummyData)
			resp.Body.Close()
			if decodeErr != nil || len(dummyData.Products) == 0 {
				log.Printf("No products returned for category %s", subSlug)
				continue
			}

			var subID uuid.UUID
			subReady := false

			for _, p := range dummyData.Products {
				if totalInserted >= targetNewProducts {
					break
				}

				productSlug := fmt.Sprintf("%s-%d", slugify(p.Title), p.ID)
				if productExists(ctx, dbPool, productSlug) {
					continue
				}

				// Upload up to 2 images per product
				var uploadedImageURLs []string
				imageSources := p.Images
				if len(imageSources) == 0 && p.Thumbnail != "" {
					imageSources = []string{p.Thumbnail}
				}
				if len(imageSources) > 2 {
					imageSources = imageSources[:2]
				}

				for idx, imgURL := range imageSources {
					publicID := fmt.Sprintf("prod_%d_%d_%d", p.ID, idx, time.Now().UnixNano())
					cldURL, uploadErr := uploadRemoteImageToCloudinary(ctx, httpClient, cld, imgURL, "shopkit/products", publicID)
					if uploadErr != nil {
						log.Printf("Warning: image upload failed for %s: %v", p.Title, uploadErr)
						continue
					}
					uploadedImageURLs = append(uploadedImageURLs, cldURL)
				}

				if len(uploadedImageURLs) == 0 {
					continue
				}

				primaryImage := uploadedImageURLs[0]

				// Step 1: Fetch existing Parent Category or create it
				if !parentReady {
					parentSlug := slugify(parentName)
					parentDesc := fmt.Sprintf("Explore top products in %s", parentName)
					parentID, err = getOrCreateCategory(ctx, dbPool, parentName, parentSlug, parentDesc, primaryImage, nil)
					if err != nil {
						log.Printf("Parent category error (%s): %v", parentName, err)
						break
					}
					parentReady = true
					fmt.Printf("\n[Parent Category] %s (%s)\n", parentName, parentID)
				}

				// Step 2: Create Subcategory under Parent Category
				if !subReady {
					subName := formatTitle(subSlug)
					subDesc := fmt.Sprintf("Best %s collection under %s", subName, parentName)
					subID, err = getOrCreateCategory(ctx, dbPool, subName, slugify(subSlug), subDesc, primaryImage, &parentID)
					if err != nil {
						log.Printf("Subcategory error (%s): %v", subName, err)
						break
					}
					subReady = true
					fmt.Printf("  [Subcategory] %s (%s)\n", subName, subID)
				}

				// Step 3: Insert Product
				inserted, err := insertProduct(ctx, dbPool, p, productSlug, subID, sellerID, uploadedImageURLs)
				if err != nil {
					log.Printf("Product insert error (%s): %v", p.Title, err)
					continue
				}
				if !inserted {
					continue
				}

				totalInserted++
				fmt.Printf("    -> [%d/%d] Saved: %s\n", totalInserted, targetNewProducts, p.Title)
			}
		}
	}

	fmt.Printf("\nCatalog seeding complete! New products added: %d\n", totalInserted)
}

// productExists checks whether a product with the given SKU already exists.
//
func productExists(ctx context.Context, db *pgxpool.Pool, slug string) bool {
	var exists bool
	_ = db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM products WHERE slug = $1)`, slug).Scan(&exists)
	return exists
}

// getDefaultSellerID returns the ID of the default seller used by the seeder.
//
func getDefaultSellerID(ctx context.Context, db *pgxpool.Pool) (uuid.UUID, error) {
	var id uuid.UUID
	query := `
		SELECT id FROM users
		WHERE deleted_at IS NULL
		ORDER BY CASE WHEN role = 'seller' THEN 1 WHEN role = 'admin' THEN 2 ELSE 3 END, created_at ASC
		LIMIT 1
	`
	err := db.QueryRow(ctx, query).Scan(&id)
	return id, err
}

// getOrCreateCategory returns the matching category, creating it when necessary.
//
func getOrCreateCategory(
	ctx context.Context,
	db *pgxpool.Pool,
	name string,
	slug string,
	description string,
	imageURL string,
	parentID *uuid.UUID,
) (uuid.UUID, error) {
	var existingID uuid.UUID
	err := db.QueryRow(ctx, `SELECT id FROM categories WHERE slug = $1`, slug).Scan(&existingID)
	if err == nil {
		return existingID, nil
	}
	if err != pgx.ErrNoRows {
		return uuid.Nil, err
	}

	newID := uuid.New()
	insertQuery := `
		INSERT INTO categories (id, parent_id, name, slug, description, image_url, is_active)
		VALUES ($1, $2, $3, $4, $5, $6, TRUE)
		RETURNING id
	`
	err = db.QueryRow(ctx, insertQuery, newID, parentID, name, slug, description, imageURL).Scan(&existingID)
	return existingID, err
}

// insertProduct creates a product with the supplied seed data.
//
func insertProduct(
	ctx context.Context,
	db *pgxpool.Pool,
	p DummyProduct,
	productSlug string,
	categoryID uuid.UUID,
	sellerID uuid.UUID,
	imageURLs []string,
) (bool, error) {
	productID := uuid.New()

	sku := strings.ToUpper(strings.TrimSpace(p.SKU))
	if sku == "" {
		sku = fmt.Sprintf("SKU-SHP-%04d", p.ID)
	}

	inrPrice := math.Round(p.Price * 85)
	if inrPrice < 99 {
		inrPrice = 99
	}

	var discountPrice *float64
	if p.DiscountPercentage > 1 {
		discounted := math.Round(inrPrice * (1 - p.DiscountPercentage/100))
		if discounted >= 0 && discounted < inrPrice {
			discountPrice = &discounted
		}
	}

	imagesJSON, err := json.Marshal(imageURLs)
	if err != nil {
		return false, err
	}

	brand := strings.TrimSpace(p.Brand)
	if brand == "" {
		brand = "Shopkit Essentials"
	}

	attrsMap := map[string]any{
		"brand":         brand,
		"rating":        p.Rating,
		"warranty":      p.WarrantyInfo,
		"return_policy": p.ReturnPolicy,
	}
	attrsJSON, err := json.Marshal(attrsMap)
	if err != nil {
		return false, err
	}

	query := `
		INSERT INTO products (
			id, category_id, seller_id, name, slug, description,
			sku, price, discount_price, stock, images, attributes, is_active
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, TRUE)
		ON CONFLICT DO NOTHING
	`

	cmd, err := db.Exec(
		ctx,
		query,
		productID,
		categoryID,
		sellerID,
		p.Title,
		productSlug,
		p.Description,
		sku,
		inrPrice,
		discountPrice,
		p.Stock,
		string(imagesJSON),
		string(attrsJSON),
	)
	if err != nil {
		return false, err
	}
	return cmd.RowsAffected() > 0, nil
}

// uploadRemoteImageToCloudinary downloads a remote image and uploads it to Cloudinary.
//
func uploadRemoteImageToCloudinary(
	ctx context.Context,
	client *http.Client,
	cld *cloudinary.Cloudinary,
	remoteURL string,
	folder string,
	publicID string,
) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, remoteURL, nil)
	if err != nil {
		return "", err
	}

	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("unexpected HTTP status %d", resp.StatusCode)
	}

	imgBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}

	uploadRes, err := cld.Upload.Upload(ctx, bytes.NewReader(imgBytes), uploader.UploadParams{
		Folder:         folder,
		PublicID:       publicID,
		Transformation: "q_auto,f_webp,w_1000,c_limit",
	})
	if err != nil {
		return "", err
	}

	return uploadRes.SecureURL, nil
}

// slugify converts text into a URL-friendly slug.
//
func slugify(input string) string {
	s := strings.ToLower(strings.TrimSpace(input))
	reg := regexp.MustCompile(`[^a-z0-9]+`)
	s = reg.ReplaceAllString(s, "-")
	return strings.Trim(s, "-")
}

// formatTitle formats text as a display title.
//
func formatTitle(slug string) string {
	parts := strings.Split(slug, "-")
	for i, part := range parts {
		if len(part) > 0 {
			parts[i] = strings.ToUpper(part[:1]) + part[1:]
		}
	}
	return strings.Join(parts, " ")
}
