package payment

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrOrderNotFound         = errors.New("order not found")
	ErrForbiddenOrder        = errors.New("you do not have permission to pay for this order")
	ErrInvalidOrderForPay    = errors.New("order is not eligible for online payment (already paid, cancelled, or COD)")
	ErrPaymentRecordNotFound = errors.New("payment record not found")
	ErrInvalidSignature      = errors.New("invalid payment signature verification failed")
	ErrGatewayConfigMissing  = errors.New("razorpay credentials are not configured on server")
)

// PaymentService provides operations for payment.
//
type PaymentService struct {
	db            *pgxpool.Pool
	keyID         string
	keySecret     string
	webhookSecret string
	httpClient    *http.Client
}

// NewPaymentService creates payment service.
//
func NewPaymentService(db *pgxpool.Pool) *PaymentService {
	return &PaymentService{
		db:            db,
		keyID:         os.Getenv("RAZORPAY_KEY_ID"),
		keySecret:     os.Getenv("RAZORPAY_KEY_SECRET"),
		webhookSecret: os.Getenv("RAZORPAY_WEBHOOK_SECRET"),
		httpClient: &http.Client{
			Timeout: 12 * time.Second,
		},
	}
}

// CreateRazorpayOrder creates razorpay order.
//
func (s *PaymentService) CreateRazorpayOrder(ctx context.Context, userID, orderID uuid.UUID) (*CreatePaymentOrderRes, error) {
	if s.keyID == "" || s.keySecret == "" {
		return nil, ErrGatewayConfigMissing
	}

	var (
		ownerID       uuid.UUID
		orderNumber   string
		status        string
		paymentMethod string
		paymentStatus string
		totalAmount   float64
	)

	err := s.db.QueryRow(ctx, `
		SELECT user_id, order_number, status, payment_method, payment_status, total_amount
		FROM orders
		WHERE id = $1
	`, orderID).Scan(&ownerID, &orderNumber, &status, &paymentMethod, &paymentStatus, &totalAmount)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrOrderNotFound
		}
		return nil, err
	}

	if ownerID != userID {
		return nil, ErrForbiddenOrder
	}
	if paymentMethod != "online" && paymentMethod != "razorpay" || paymentStatus == "paid" || status == "cancelled" {
		return nil, ErrInvalidOrderForPay
	}

	amountInPaise := int64(math.Round(totalAmount * 100))

	var existingPayID uuid.UUID
	var existingRzpOrderID string
	err = s.db.QueryRow(ctx, `
		SELECT id, gateway_order_id
		FROM payments
		WHERE order_id = $1 AND status = 'created'
		ORDER BY created_at DESC
		LIMIT 1
	`, orderID).Scan(&existingPayID, &existingRzpOrderID)
	if err == nil && existingRzpOrderID != "" {
		return &CreatePaymentOrderRes{
			PaymentID:       existingPayID,
			OrderID:         orderID,
			OrderNumber:     orderNumber,
			RazorpayOrderID: existingRzpOrderID,
			RazorpayKeyID:   s.keyID,
			Amount:          totalAmount,
			AmountInPaise:   amountInPaise,
			Currency:        "INR",
		}, nil
	}

	payload := map[string]any{
		"amount":   amountInPaise,
		"currency": "INR",
		"receipt":  orderNumber,
		"notes": map[string]string{
			"shopkit_order_id": orderID.String(),
			"user_id":          userID.String(),
		},
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.razorpay.com/v1/orders", bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	req.SetBasicAuth(s.keyID, s.keySecret)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to reach razorpay: %w", err)
	}
	defer resp.Body.Close()

	respRaw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return nil, fmt.Errorf("razorpay api error (%d): %s", resp.StatusCode, string(respRaw))
	}

	var rzpResp struct {
		ID       string `json:"id"`
		Amount   int64  `json:"amount"`
		Currency string `json:"currency"`
		Status   string `json:"status"`
	}
	if err := json.Unmarshal(respRaw, &rzpResp); err != nil {
		return nil, err
	}

	paymentID := uuid.NewV7()
	_, err = s.db.Exec(ctx, `
		INSERT INTO payments (
			id, order_id, user_id, gateway, gateway_order_id,
			amount, currency, status, raw_response
		)
		VALUES ($1, $2, $3, 'razorpay', $4, $5, $6, 'created', $7)
	`, paymentID, orderID, userID, rzpResp.ID, totalAmount, rzpResp.Currency, respRaw)
	if err != nil {
		return nil, err
	}

	return &CreatePaymentOrderRes{
		PaymentID:       paymentID,
		OrderID:         orderID,
		OrderNumber:     orderNumber,
		RazorpayOrderID: rzpResp.ID,
		RazorpayKeyID:   s.keyID,
		Amount:          totalAmount,
		AmountInPaise:   amountInPaise,
		Currency:        rzpResp.Currency,
	}, nil
}

// VerifyPayment verifies payment.
//
func (s *PaymentService) VerifyPayment(ctx context.Context, userID uuid.UUID, req VerifyPaymentReq) (*Payment, error) {
	if s.keySecret == "" {
		return nil, ErrGatewayConfigMissing
	}

	orderID, err := uuid.Parse(req.OrderID)
	if err != nil {
		return nil, ErrOrderNotFound
	}

	expectedSig := computeHMACSHA256(req.RazorpayOrderID+"|"+req.RazorpayPaymentID, s.keySecret)
	if !hmac.Equal([]byte(expectedSig), []byte(req.RazorpaySignature)) {
		return nil, ErrInvalidSignature
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var p Payment
	err = tx.QueryRow(ctx, `
		SELECT id, order_id, user_id, gateway, gateway_order_id, amount, currency, status, created_at, updated_at
		FROM payments
		WHERE order_id = $1 AND gateway_order_id = $2
		FOR UPDATE
	`, orderID, req.RazorpayOrderID).Scan(
		&p.ID, &p.OrderID, &p.UserID, &p.Gateway, &p.GatewayOrderID,
		&p.Amount, &p.Currency, &p.Status, &p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrPaymentRecordNotFound
		}
		return nil, err
	}

	if p.UserID != userID {
		return nil, ErrForbiddenOrder
	}

	if p.Status == "captured" {
		p.GatewayPaymentID = req.RazorpayPaymentID
		return &p, nil
	}

	err = tx.QueryRow(ctx, `
		UPDATE payments
		SET
			status = 'captured',
			gateway_payment_id = $1,
			gateway_signature = $2,
			updated_at = NOW()
		WHERE id = $3
		RETURNING updated_at
	`, req.RazorpayPaymentID, req.RazorpaySignature, p.ID).Scan(&p.UpdatedAt)
	if err != nil {
		return nil, err
	}

	_, err = tx.Exec(ctx, `
		UPDATE orders
		SET
			payment_status = 'paid',
			status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END,
			updated_at = NOW()
		WHERE id = $1
	`, orderID)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	p.Status = "captured"
	p.GatewayPaymentID = req.RazorpayPaymentID
	return &p, nil
}

// HandleWebhook processes and validates a payment provider webhook.
//
func (s *PaymentService) HandleWebhook(ctx context.Context, rawBody []byte, signature, eventID string) error {
	if s.webhookSecret == "" {
		return ErrGatewayConfigMissing
	}

	expectedSig := computeHMACSHA256(string(rawBody), s.webhookSecret)
	if !hmac.Equal([]byte(expectedSig), []byte(signature)) {
		return ErrInvalidSignature
	}

	var event struct {
		Event   string `json:"event"`
		Payload struct {
			Payment struct {
				Entity struct {
					ID               string `json:"id"`
					OrderID          string `json:"order_id"`
					Status           string `json:"status"`
					ErrorDescription string `json:"error_description"`
				} `json:"entity"`
			} `json:"payment"`
			Order struct {
				Entity struct {
					ID string `json:"id"`
				} `json:"entity"`
			} `json:"order"`
		} `json:"payload"`
	}

	if err := json.Unmarshal(rawBody, &event); err != nil {
		return err
	}

	entity := event.Payload.Payment.Entity
	rzpOrderID := entity.OrderID
	if rzpOrderID == "" {
		rzpOrderID = event.Payload.Order.Entity.ID
	}
	if rzpOrderID == "" {
		return nil
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var paymentID, shopkitOrderID uuid.UUID
	var currentStatus string
	err = tx.QueryRow(ctx, `
		SELECT id, order_id, status
		FROM payments
		WHERE gateway_order_id = $1
		FOR UPDATE
	`, rzpOrderID).Scan(&paymentID, &shopkitOrderID, &currentStatus)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	}

	switch event.Event {
	case "payment.captured", "order.paid":
		if currentStatus != "captured" {
			_, err = tx.Exec(ctx, `
				UPDATE payments
				SET status = 'captured', gateway_payment_id = $1, raw_response = $2, updated_at = NOW()
				WHERE id = $3
			`, entity.ID, rawBody, paymentID)
			if err != nil {
				return err
			}

			_, err = tx.Exec(ctx, `
				UPDATE orders
				SET
					payment_status = 'paid',
					status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END,
					updated_at = NOW()
				WHERE id = $1
			`, shopkitOrderID)
			if err != nil {
				return err
			}
		}

	case "payment.failed":
		if currentStatus == "created" {
			_, err = tx.Exec(ctx, `
				UPDATE payments
				SET status = 'failed', gateway_payment_id = $1, failure_reason = $2, raw_response = $3, updated_at = NOW()
				WHERE id = $4
			`, entity.ID, entity.ErrorDescription, rawBody, paymentID)
			if err != nil {
				return err
			}

			_, err = tx.Exec(ctx, `
				UPDATE orders
				SET payment_status = 'failed', updated_at = NOW()
				WHERE id = $1 AND payment_status != 'paid'
			`, shopkitOrderID)
			if err != nil {
				return err
			}
		}
	}

	return tx.Commit(ctx)
}

// computeHMACSHA256 computes an HMAC-SHA256 digest for the supplied data.
//
func computeHMACSHA256(message, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(message))
	return hex.EncodeToString(mac.Sum(nil))
}


