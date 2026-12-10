package product

import (
	"time"
	"uuid"

	validation "github.com/go-ozzo/ozzo-validation/v4"
	"github.com/go-ozzo/ozzo-validation/v4/is"
)

// Category represents category data.
//
type Category struct {
	ID          uuid.UUID  `json:"id"`
	ParentID    *uuid.UUID `json:"parent_id,omitempty"`
	Name        string     `json:"name"`
	Slug        string     `json:"slug"`
	Description string     `json:"description,omitempty"`
	ImageURL    string     `json:"image_url,omitempty"`
	IsActive    bool       `json:"is_active"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
}

// Product represents product data.
//
type Product struct {
	ID            uuid.UUID      `json:"id"`
	CategoryID    uuid.UUID      `json:"category_id"`
	CategoryName  string         `json:"category_name,omitempty"`
	SellerID      uuid.UUID      `json:"seller_id"`
	Name          string         `json:"name"`
	Slug          string         `json:"slug"`
	Description   string         `json:"description,omitempty"`
	SKU           string         `json:"sku"`
	Price         float64        `json:"price"`
	DiscountPrice *float64       `json:"discount_price,omitempty"`
	Stock         int            `json:"stock"`
	Images        []string       `json:"images"`
	Attributes    map[string]any `json:"attributes"`
	IsActive      bool           `json:"is_active"`
	DeletedAt     *time.Time     `json:"-"`
	CreatedAt     time.Time      `json:"created_at"`
	UpdatedAt     time.Time      `json:"updated_at"`
}
// CachedProductList represents cached product list data.
//
type CachedProductList struct {
	Products []Product `json:"products"`
	Total    int64     `json:"total"`
}

// ProductCursor represents product cursor data.
//
type ProductCursor struct {
	ID        uuid.UUID `json:"id"`
	CreatedAt time.Time `json:"created_at,omitempty"`
	Price     float64   `json:"price,omitempty"`
	Rating    float64   `json:"rating,omitempty"`
}

// ProductFilterQuery represents product filter query data.
//
type ProductFilterQuery struct {
	Cursor     string  `form:"cursor"`
	Limit      int     `form:"limit"`
	Search     string  `form:"search"`
	CategoryID string  `form:"category_id"`
	Brand      string  `form:"brand"`
	MinPrice   float64 `form:"min_price"`
	MaxPrice   float64 `form:"max_price"`
	InStock    bool    `form:"in_stock"`
	SortBy     string  `form:"sort_by"`
}
// BrandFacet represents brand facet data.
//
type BrandFacet struct {
	Name  string `json:"name"`
	Count int64  `json:"count"`
}

// CursorProductResponse represents the response for cursor product.
//
type CursorProductResponse struct {
	Products   []Product `json:"products"`
	NextCursor string    `json:"next_cursor,omitempty"`
	HasMore    bool      `json:"has_more"`
}

// CreateCategoryReq represents a request for create category.
//
type CreateCategoryReq struct {
	ParentID    *string `json:"parent_id"`
	Name        string  `json:"name"`
	Description string  `json:"description"`
	ImageURL    string  `json:"image_url"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r CreateCategoryReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.ParentID, validation.NilOrNotEmpty, is.UUID),
		validation.Field(&r.Name, validation.Required, validation.Length(2, 120)),
		validation.Field(&r.ImageURL, validation.When(r.ImageURL != "", is.URL)),
	)
}

// UpdateCategoryReq represents a request for update category.
//
type UpdateCategoryReq struct {
	ParentID    *string `json:"parent_id"`
	Name        *string `json:"name"`
	Description *string `json:"description"`
	ImageURL    *string `json:"image_url"`
	IsActive    *bool   `json:"is_active"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r UpdateCategoryReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.ParentID, validation.NilOrNotEmpty, is.UUID),
		validation.Field(&r.Name, validation.NilOrNotEmpty, validation.Length(2, 120)),
		validation.Field(&r.ImageURL, validation.NilOrNotEmpty, is.URL),
	)
}

// CreateProductReq represents a request for create product.
//
type CreateProductReq struct {
	CategoryID    string         `json:"category_id"`
	Name          string         `json:"name"`
	Description   string         `json:"description"`
	SKU           string         `json:"sku"`
	Price         float64        `json:"price"`
	DiscountPrice *float64       `json:"discount_price"`
	Stock         int            `json:"stock"`
	Images        []string       `json:"images"`
	Attributes    map[string]any `json:"attributes"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r CreateProductReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.CategoryID, validation.Required, is.UUID),
		validation.Field(&r.Name, validation.Required, validation.Length(3, 255)),
		validation.Field(&r.SKU, validation.Required, validation.Length(2, 100)),
		validation.Field(&r.Price, validation.Required, validation.Min(0.0)),
		validation.Field(&r.DiscountPrice, validation.When(r.DiscountPrice != nil,
			validation.Min(0.0),
			validation.Max(r.Price).Error("discount price cannot exceed regular price"),
		)),
		validation.Field(&r.Stock, validation.Min(0)),
		validation.Field(&r.Images, validation.Each(is.URL)),
	)
}

// UpdateProductReq represents a request for update product.
//
type UpdateProductReq struct {
	CategoryID    *string        `json:"category_id"`
	Name          *string        `json:"name"`
	Description   *string        `json:"description"`
	SKU           *string        `json:"sku"`
	Price         *float64       `json:"price"`
	DiscountPrice *float64       `json:"discount_price"`
	Stock         *int           `json:"stock"`
	Images        []string       `json:"images"`
	Attributes    map[string]any `json:"attributes"`
	IsActive      *bool          `json:"is_active"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r UpdateProductReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.CategoryID, validation.NilOrNotEmpty, is.UUID),
		validation.Field(&r.Name, validation.NilOrNotEmpty, validation.Length(3, 255)),
		validation.Field(&r.SKU, validation.NilOrNotEmpty, validation.Length(2, 100)),
		validation.Field(&r.Price, validation.When(r.Price != nil, validation.Min(0.0))),
		validation.Field(&r.DiscountPrice, validation.When(r.DiscountPrice != nil, validation.Min(0.0))),
		validation.Field(&r.Stock, validation.When(r.Stock != nil, validation.Min(0))),
		validation.Field(&r.Images, validation.Each(is.URL)),
	)
}
