package cart

import (
	"errors"
	"uuid"

	validation "github.com/go-ozzo/ozzo-validation/v4"
	"github.com/go-ozzo/ozzo-validation/v4/is"
)

// CartItemDetail represents cart item detail data.
//
type CartItemDetail struct {
	ProductID      uuid.UUID `json:"product_id"`
	Name           string    `json:"name"`
	Slug           string    `json:"slug"`
	SKU            string    `json:"sku"`
	Image          string    `json:"image,omitempty"`
	Price          float64   `json:"price"`
	DiscountPrice  *float64  `json:"discount_price,omitempty"`
	UnitPrice      float64   `json:"unit_price"`
	Quantity       int       `json:"quantity"`
	Subtotal       float64   `json:"subtotal"`
	AvailableStock int       `json:"available_stock"`
	IsAvailable    bool      `json:"is_available"`
}

// CartResponse represents the response for cart.
//
type CartResponse struct {
	Items         []CartItemDetail `json:"items"`
	TotalItems    int              `json:"total_items"`
	OriginalTotal float64          `json:"original_total"`
	DiscountTotal float64          `json:"discount_total"`
	FinalTotal    float64          `json:"final_total"`
	HasStockIssue bool             `json:"has_stock_issue"`
}

// AddToCartReq represents a request to add an item to a cart.
//
type AddToCartReq struct {
	ProductID string `json:"product_id"`
	Quantity  int    `json:"quantity"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r AddToCartReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.ProductID, validation.Required, is.UUID),
		validation.Field(&r.Quantity, validation.Required, validation.Min(1)),
	)
}

// UpdateCartItemReq represents a request for update cart item.
//
type UpdateCartItemReq struct {
	Quantity int `json:"quantity"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r UpdateCartItemReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.Quantity, validation.Min(0)),
	)
}

// AdjustCartItemReq represents a request for adjust cart item.
//
type AdjustCartItemReq struct {
	Delta int `json:"delta"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r AdjustCartItemReq) Validate() error {
	if r.Delta == 0 {
		return errors.New("delta must be a non-zero integer (e.g. 1 or -1)")
	}
	return nil
}
