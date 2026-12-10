package payment

import (
	"time"
	"uuid"

	validation "github.com/go-ozzo/ozzo-validation/v4"
	"github.com/go-ozzo/ozzo-validation/v4/is"
)

// Payment represents payment data.
//
type Payment struct {
	ID               uuid.UUID `json:"id"`
	OrderID          uuid.UUID `json:"order_id"`
	UserID           uuid.UUID `json:"user_id"`
	Gateway          string    `json:"gateway"`
	GatewayOrderID   string    `json:"gateway_order_id"`
	GatewayPaymentID string    `json:"gateway_payment_id,omitempty"`
	Amount           float64   `json:"amount"`
	Currency         string    `json:"currency"`
	Status           string    `json:"status"`
	FailureReason    string    `json:"failure_reason,omitempty"`
	CreatedAt        time.Time `json:"created_at"`
	UpdatedAt        time.Time `json:"updated_at"`
}

// CreatePaymentOrderReq represents a request for create payment order.
//
type CreatePaymentOrderReq struct {
	OrderID string `json:"order_id"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r CreatePaymentOrderReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.OrderID, validation.Required, is.UUID),
	)
}

// CreatePaymentOrderRes represents the response for create payment order.
//
type CreatePaymentOrderRes struct {
	PaymentID       uuid.UUID `json:"payment_id"`
	OrderID         uuid.UUID `json:"order_id"`
	OrderNumber     string    `json:"order_number"`
	RazorpayOrderID string    `json:"razorpay_order_id"`
	RazorpayKeyID   string    `json:"razorpay_key_id"`
	Amount          float64   `json:"amount"`
	AmountInPaise   int64     `json:"amount_in_paise"`
	Currency        string    `json:"currency"`
}

// VerifyPaymentReq represents a request for verify payment.
//
type VerifyPaymentReq struct {
	OrderID           string `json:"order_id"`
	RazorpayOrderID   string `json:"razorpay_order_id"`
	RazorpayPaymentID string `json:"razorpay_payment_id"`
	RazorpaySignature string `json:"razorpay_signature"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r VerifyPaymentReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.OrderID, validation.Required, is.UUID),
		validation.Field(&r.RazorpayOrderID, validation.Required),
		validation.Field(&r.RazorpayPaymentID, validation.Required),
		validation.Field(&r.RazorpaySignature, validation.Required),
	)
}