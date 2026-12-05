package cart

import (
	"errors"
	"uuid"

	validation "github.com/go-ozzo/ozzo-validation/v4"
	"github.com/go-ozzo/ozzo-validation/v4/is"
)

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

type CartResponse struct {
	Items         []CartItemDetail `json:"items"`
	TotalItems    int              `json:"total_items"`
	OriginalTotal float64          `json:"original_total"`
	DiscountTotal float64          `json:"discount_total"`
	FinalTotal    float64          `json:"final_total"`
	HasStockIssue bool             `json:"has_stock_issue"`
}

type AddToCartReq struct {
	ProductID string `json:"product_id"`
	Quantity  int    `json:"quantity"`
}

func (r AddToCartReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.ProductID, validation.Required, is.UUID),
		validation.Field(&r.Quantity, validation.Required, validation.Min(1)),
	)
}

type UpdateCartItemReq struct {
	Quantity int `json:"quantity"`
}

func (r UpdateCartItemReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.Quantity, validation.Min(0)),
	)
}

type AdjustCartItemReq struct {
	Delta int `json:"delta"`
}

func (r AdjustCartItemReq) Validate() error {
	if r.Delta == 0 {
		return errors.New("delta must be a non-zero integer (e.g. 1 or -1)")
	}
	return nil
}
