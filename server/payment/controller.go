package payment

import (
	"Shopkit/global"
	"Shopkit/realtime"
	"errors"
	"fmt"
	"io"
	"net/http"
	"uuid"

	"github.com/gin-gonic/gin"
)

type PaymentController struct {
	service *PaymentService
	sseHub  *realtime.Hub
}

func NewPaymentController(service *PaymentService, sseHub *realtime.Hub) *PaymentController {
	return &PaymentController{
		service: service,
		sseHub:  sseHub,
	}
}

func getUserID(c *gin.Context) (uuid.UUID, bool) {
	rawID, exists := c.Get("userID")
	if !exists || rawID == nil {
		return uuid.Nil(), false
	}
	if id, ok := rawID.(uuid.UUID); ok {
		return id, true
	}
	id, err := uuid.Parse(fmt.Sprint(rawID))
	if err != nil {
		return uuid.Nil(), false
	}
	return id, true
}

func handlePaymentError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, ErrInvalidOrderForPay), errors.Is(err, ErrInvalidSignature):
		global.SendError(c, http.StatusBadRequest, err.Error())
	case errors.Is(err, ErrOrderNotFound), errors.Is(err, ErrPaymentRecordNotFound):
		global.SendError(c, http.StatusNotFound, err.Error())
	case errors.Is(err, ErrForbiddenOrder):
		global.SendError(c, http.StatusForbidden, err.Error())
	default:
		global.SendError(c, http.StatusInternalServerError, "Payment operation failed", err.Error())
	}
}

func (ctrl *PaymentController) CreatePaymentOrder(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	var req CreatePaymentOrderReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	orderID, err := uuid.Parse(req.OrderID)
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid order ID format")
		return
	}

	res, err := ctrl.service.CreateRazorpayOrder(c.Request.Context(), userID, orderID)
	if err != nil {
		handlePaymentError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusCreated, "Razorpay order created successfully", res)
}

func (ctrl *PaymentController) VerifyPayment(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	var req VerifyPaymentReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	res, err := ctrl.service.VerifyPayment(c.Request.Context(), userID, req)
	if err != nil {
		handlePaymentError(c, err)
		return
	}

	if ctrl.sseHub != nil {
		payload := gin.H{
			"payment_status": "paid",
			"order_status":   "confirmed",
			"data":           res,
		}

		// ১. Customer-এর সব ওপেন ট্যাবে পেমেন্ট কনফার্মেশন পাঠান
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeUser,
			UserID:  userID,
			Type:    "payment.verified",
			Payload: payload,
		})

		// ২. Admin Console-এ লাইভ পেমেন্ট ও অর্ডার আপডেট পাঠান
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeRole,
			Role:    "admin",
			Type:    "payment.verified",
			Payload: payload,
		})
	}

	global.SendSuccess(c, http.StatusOK, "Payment verified and order confirmed", res)
}

func (ctrl *PaymentController) Webhook(c *gin.Context) {
	signature := c.GetHeader("X-Razorpay-Signature")
	if signature == "" {
		global.SendError(c, http.StatusBadRequest, "Missing X-Razorpay-Signature header")
		return
	}

	rawBody, err := io.ReadAll(io.LimitReader(c.Request.Body, 1<<20))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Failed to read webhook body")
		return
	}

	eventID := c.GetHeader("X-Razorpay-Event-Id")
	if err := ctrl.service.HandleWebhook(c.Request.Context(), rawBody, signature, eventID); err != nil {
		handlePaymentError(c, err)
		return
	}

	// Razorpay Webhook সফল হলে Admin ড্যাশবোর্ড রিফ্রেশ করার সিগন্যাল
	if ctrl.sseHub != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope: realtime.ScopeRole,
			Role:  "admin",
			Type:  "payment.verified",
			Payload: gin.H{
				"source":   "webhook",
				"event_id": eventID,
			},
		})
	}

	global.SendSuccess(c, http.StatusOK, "Webhook processed", nil)
}
