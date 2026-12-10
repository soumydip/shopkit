package order

import (
	"time"
	"uuid"

	validation "github.com/go-ozzo/ozzo-validation/v4"
)

// ShippingAddress represents shipping address data.
//
type ShippingAddress struct {
	FullName   string `json:"full_name"`
	Phone      string `json:"phone"`
	Street     string `json:"street"`
	City       string `json:"city"`
	State      string `json:"state"`
	PostalCode string `json:"postal_code"`
	Country    string `json:"country"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (a ShippingAddress) Validate() error {
	return validation.ValidateStruct(&a,
		validation.Field(&a.FullName, validation.Required, validation.Length(2, 100)),
		validation.Field(&a.Phone, validation.Required, validation.Length(7, 20)),
		validation.Field(&a.Street, validation.Required, validation.Length(5, 255)),
		validation.Field(&a.City, validation.Required, validation.Length(2, 100)),
		validation.Field(&a.State, validation.Required, validation.Length(2, 100)),
		validation.Field(&a.PostalCode, validation.Required, validation.Length(3, 20)),
		validation.Field(&a.Country, validation.Required, validation.Length(2, 100)),
	)
}

// OrderItem represents order item data.
//
type OrderItem struct {
	ID                uuid.UUID      `json:"id"`
	ProductID         *uuid.UUID     `json:"product_id,omitempty"`
	CategoryID        *uuid.UUID     `json:"category_id,omitempty"`
	CategoryName      string         `json:"category_name,omitempty"`
	SellerID          uuid.UUID      `json:"seller_id"`
	ProductName       string         `json:"product_name"`
	ProductSlug       string         `json:"product_slug,omitempty"`
	ProductSKU        string         `json:"product_sku"`
	ProductImage      string         `json:"product_image,omitempty"`
	ProductAttributes map[string]any `json:"product_attributes,omitempty"`
	UnitPrice         float64        `json:"unit_price"`
	Quantity          int            `json:"quantity"`
	Subtotal          float64        `json:"subtotal"`
}

// Order represents order data.
//
type Order struct {
	ID              uuid.UUID       `json:"id"`
	OrderNumber     string          `json:"order_number"`
	UserID          uuid.UUID       `json:"user_id"`
	Status          string          `json:"status"`
	PaymentMethod   string          `json:"payment_method"`
	PaymentStatus   string          `json:"payment_status"`
	Subtotal        float64         `json:"subtotal"`
	DiscountTotal   float64         `json:"discount_total"`
	ShippingFee     float64         `json:"shipping_fee"`
	TotalAmount     float64         `json:"total_amount"`
	ShippingAddress ShippingAddress `json:"shipping_address"`
	Notes           string          `json:"notes,omitempty"`
	Items           []OrderItem     `json:"items"`
	CreatedAt       time.Time       `json:"created_at"`
	UpdatedAt       time.Time       `json:"updated_at"`
}

// CheckoutReq represents a request for checkout.
//
type CheckoutReq struct {
	ShippingAddress ShippingAddress `json:"shipping_address"`
	PaymentMethod   string          `json:"payment_method"`
	Notes           string          `json:"notes"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r *CheckoutReq) Validate() error {
	if r.PaymentMethod == "" {
		r.PaymentMethod = "cod"
	}
	if err := r.ShippingAddress.Validate(); err != nil {
		return err
	}
	return validation.ValidateStruct(r,
		validation.Field(&r.PaymentMethod, validation.In("cod", "razorpay")),
		validation.Field(&r.Notes, validation.Length(0, 500)),
	)
}

// UpdateOrderStatusReq represents a request for update order status.
//
type UpdateOrderStatusReq struct {
	Status        string  `json:"status"`
	PaymentStatus *string `json:"payment_status,omitempty"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r UpdateOrderStatusReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.Status, validation.Required, validation.In("pending", "confirmed", "processing", "shipped", "delivered", "cancelled")),
		validation.Field(&r.PaymentStatus, validation.NilOrNotEmpty, validation.In("pending", "paid", "failed", "refunded")),
	)
}
