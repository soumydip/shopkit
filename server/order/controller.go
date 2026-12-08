package order

import (
	"Shopkit/global"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"uuid"

	"github.com/gin-gonic/gin"
)

type OrderController struct {
	service *OrderService
}

func NewOrderController(service *OrderService) *OrderController {
	return &OrderController{service: service}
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

func getUserRole(c *gin.Context) string {
	for _, key := range []string{"role", "userRole"} {
		if rawRole, exists := c.Get(key); exists && rawRole != nil {
			if role, ok := rawRole.(string); ok && role != "" {
				return role
			}
			if roleStr := fmt.Sprint(rawRole); roleStr != "" && roleStr != "<nil>" {
				return roleStr
			}
		}
	}
	return "customer"
}

func handleOrderError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, ErrEmptyCart), errors.Is(err, ErrItemOutOfStock), errors.Is(err, ErrOrderCannotBeChanged):
		global.SendError(c, http.StatusBadRequest, err.Error())
	case errors.Is(err, ErrOrderNotFound):
		global.SendError(c, http.StatusNotFound, err.Error())
	case errors.Is(err, ErrForbiddenOrderAccess):
		global.SendError(c, http.StatusForbidden, err.Error())
	case errors.Is(err, ErrOnlinePaymentLimitExceeded):
		global.SendError(c, http.StatusBadRequest, err.Error())
	default:
		global.SendError(c, http.StatusInternalServerError, "Order operation failed", err.Error())
	}
}

func (ctrl *OrderController) Checkout(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	var req CheckoutReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	ord, err := ctrl.service.Checkout(c.Request.Context(), userID, req)
	if err != nil {
		
		handleOrderError(c, err)
		return
	}
	fmt.Println("Order placed successfully:", ord)
	global.SendSuccess(c, http.StatusCreated, "Order placed successfully", ord)
}

func (ctrl *OrderController) ListMyOrders(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "10"))
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 50 {
		limit = 10
	}

	orders, total, err := ctrl.service.GetUserOrders(c.Request.Context(), userID, page, limit)
	if err != nil {
		handleOrderError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Orders fetched successfully", gin.H{
		"orders": orders,
		"pagination": gin.H{
			"page":        page,
			"limit":       limit,
			"total":       total,
			"total_pages": int(math.Ceil(float64(total) / float64(limit))),
		},
	})
}

func (ctrl *OrderController) GetOrderDetails(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}
	role := getUserRole(c)

	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid order ID format")
		return
	}

	ord, err := ctrl.service.GetOrderDetails(c.Request.Context(), orderID, userID, role)
	if err != nil {
		handleOrderError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Order details fetched successfully", ord)
}

func (ctrl *OrderController) CancelOrder(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid order ID format")
		return
	}

	ord, err := ctrl.service.CancelOrder(c.Request.Context(), orderID, userID)
	if err != nil {
		handleOrderError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Order cancelled successfully", ord)
}

func (ctrl *OrderController) AdminListOrders(c *gin.Context) {
	statusFilter := c.Query("status")
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "15"))
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 50 {
		limit = 15
	}

	orders, total, err := ctrl.service.AdminListOrders(c.Request.Context(), statusFilter, page, limit)
	if err != nil {
		handleOrderError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "All orders fetched successfully", gin.H{
		"orders": orders,
		"pagination": gin.H{
			"page":        page,
			"limit":       limit,
			"total":       total,
			"total_pages": int(math.Ceil(float64(total) / float64(limit))),
		},
	})
}

func (ctrl *OrderController) AdminUpdateOrderStatus(c *gin.Context) {
	adminID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	orderID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid order ID format")
		return
	}

	var req UpdateOrderStatusReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	ord, err := ctrl.service.AdminUpdateOrderStatus(c.Request.Context(), orderID, adminID, req)
	if err != nil {
		handleOrderError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Order status updated successfully", ord)
}
