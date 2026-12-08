package payment

import (
	"Shopkit/global"
	"errors"
	"fmt"
	"io"
	"net/http"
	"uuid"

	"github.com/gin-gonic/gin"
)

type PaymentController struct {
	service *PaymentService
}

func NewPaymentController(service *PaymentService) *PaymentController {
	return &PaymentController{service: service}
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

	global.SendSuccess(c, http.StatusOK, "Webhook processed", nil)
}
