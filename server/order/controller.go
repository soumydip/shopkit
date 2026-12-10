package order
import (
	"Shopkit/global"
	"Shopkit/realtime"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"uuid"

	"github.com/gin-gonic/gin"
)


// OrderController handles HTTP requests for order.
//
type OrderController struct {
	service *OrderService
	sseHub  *realtime.Hub
}

// NewOrderController creates an order controller with its service and event hub.
//
func NewOrderController(service *OrderService, sseHub *realtime.Hub) *OrderController {
	return &OrderController{service: service, sseHub: sseHub}
}

// stockDelta represents stock delta data.
//
type stockDelta struct {
	ProductID uuid.UUID `json:"product_id"`
	Quantity  int       `json:"quantity"`
}

// buildStockDeltas builds stock deltas.
//
func buildStockDeltas(items []OrderItem) []stockDelta {
	if len(items) == 0 {
		return nil
	}
	deltas := make([]stockDelta, 0, len(items))
	for _, item := range items {
		// Edge case: skip deleted products where ProductID pointer is nil or quantity <= 0
		if item.ProductID == nil || *item.ProductID == uuid.Nil() || item.Quantity <= 0 {
			continue
		}
		deltas = append(deltas, stockDelta{
			ProductID: *item.ProductID,
			Quantity:  item.Quantity,
		})
	}
	return deltas
}

// getUserID retrieves the authenticated user ID from the request context.
//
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

// getUserRole retrieves the authenticated user role from the request context.
//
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

// handleOrderError writes a response for an order service error.
//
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

// Checkout creates an order from the authenticated user cart.
//
//	@Summary Checkout
//	@Description Creates an order from the authenticated user cart.
//	@Tags Orders
//	@Accept json
//	@Produce json
//	@Param request body CheckoutReq true "Checkout request"
//	@Success 201 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /orders/checkout [post]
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

	if ctrl.sseHub != nil && ord != nil {
		// 1. Notify Admins about new order
		ctrl.sseHub.Publish(realtime.Message{
			Scope: realtime.ScopeRole,
			Role:  "admin",
			Type:  "admin.order_created",
			Payload: gin.H{
				"order_id":     ord.ID,
				"order_number": ord.OrderNumber,
				"total_amount": ord.TotalAmount,
			},
		})

		// 2. Broadcast stock decrement to all connected users
		if stockChanges := buildStockDeltas(ord.Items); len(stockChanges) > 0 {
			ctrl.sseHub.Publish(realtime.Message{
				Scope: realtime.ScopeBroadcast,
				Type:  "stock.updated",
				Payload: gin.H{
					"action": "decrement",
					"items":  stockChanges,
				},
			})
		}

		// 3. Notify the Customer who placed the order
		ctrl.sseHub.Publish(realtime.Message{
			Scope:  realtime.ScopeUser,
			UserID: userID,
			Type:   "order.created",
			Payload: gin.H{
				"order_id":     ord.ID,
				"order_number": ord.OrderNumber,
			},
		})
	}

	global.SendSuccess(c, http.StatusCreated, "Order placed successfully", ord)
}

// ListMyOrders lists orders belonging to the authenticated user.
//
//	@Summary List My Orders
//	@Description Lists orders belonging to the authenticated user.
//	@Tags Orders
//	@Accept json
//	@Produce json
//	@Param page query integer false "Page number"
//	@Param limit query integer false "Page size"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /orders [get]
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

// GetOrderDetails returns order details when the requester is authorized to view them.
//
//	@Summary Get Order Details
//	@Description Returns order details when the requester is authorized to view them.
//	@Tags Orders
//	@Accept json
//	@Produce json
//	@Param id path string true "Order identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /orders/{id} [get]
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

// CancelOrder cancels an eligible order belonging to the authenticated user.
//
//	@Summary Cancel Order
//	@Description Cancels an eligible order belonging to the authenticated user.
//	@Tags Orders
//	@Accept json
//	@Produce json
//	@Param id path string true "Order identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /orders/{id}/cancel [post]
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

	if ctrl.sseHub != nil && ord != nil {
		statusPayload := gin.H{
			"order_id":     ord.ID,
			"order_number": ord.OrderNumber,
			"status":       "cancelled",
		}

		// 1. Update Customer & Admin UI
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeUser,
			UserID:  userID,
			Type:    "order.updated",
			Payload: statusPayload,
		})
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeRole,
			Role:    "admin",
			Type:    "order.updated",
			Payload: statusPayload,
		})

		// 2. Broadcast stock increment (restored inventory) to all users
		if restoredItems := buildStockDeltas(ord.Items); len(restoredItems) > 0 {
			ctrl.sseHub.Publish(realtime.Message{
				Scope: realtime.ScopeBroadcast,
				Type:  "stock.updated",
				Payload: gin.H{
					"action": "increment",
					"items":  restoredItems,
				},
			})
		}
	}

	global.SendSuccess(c, http.StatusOK, "Order cancelled successfully", ord)
}

// AdminListOrders lists orders visible to the authenticated administrator or seller.
//
//	@Summary Admin List Orders
//	@Description Lists orders visible to the authenticated administrator or seller.
//	@Tags Orders
//	@Accept json
//	@Produce json
//	@Param status query string false "Order status"
//	@Param page query integer false "Page number"
//	@Param limit query integer false "Page size"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/orders [get]
//	@Router /manage/orders [get]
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

// AdminUpdateOrderStatus updates the status of an order managed by the authenticated user.
//
//	@Summary Admin Update Order Status
//	@Description Updates the status of an order managed by the authenticated user.
//	@Tags Orders
//	@Accept json
//	@Produce json
//	@Param id path string true "Order identifier"
//	@Param request body UpdateOrderStatusReq true "Order status update"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/orders/{id}/status [patch]
//	@Router /manage/orders/{id}/status [patch]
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

	if ctrl.sseHub != nil && ord != nil {
		newStatus := strings.ToLower(strings.TrimSpace(string(ord.Status)))
		statusPayload := gin.H{
			"order_id":     ord.ID,
			"order_number": ord.OrderNumber,
			"status":       newStatus,
		}

		// 1. Notify the Customer of the status change (confirmed, shipped, delivered, cancelled)
		if ord.UserID != uuid.Nil() {
			ctrl.sseHub.Publish(realtime.Message{
				Scope:   realtime.ScopeUser,
				UserID:  ord.UserID,
				Type:    "order.updated",
				Payload: statusPayload,
			})
		}

		// 2. Sync across other open Admin tabs
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeRole,
			Role:    "admin",
			Type:    "order.updated",
			Payload: statusPayload,
		})

		// 3. Edge case: If admin cancelled the order, broadcast restored stock to all users
		if newStatus == "cancelled" {
			if restoredItems := buildStockDeltas(ord.Items); len(restoredItems) > 0 {
				ctrl.sseHub.Publish(realtime.Message{
					Scope: realtime.ScopeBroadcast,
					Type:  "stock.updated",
					Payload: gin.H{
						"action": "increment",
						"items":  restoredItems,
					},
				})
			}
		}
	}

	global.SendSuccess(c, http.StatusOK, "Order status updated successfully", ord)
}
