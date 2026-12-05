package cart

import (
	"Shopkit/global"
	"errors"
	"net/http"
	"uuid"

	"github.com/gin-gonic/gin"
)

type CartController struct {
	service *CartService
}

func NewCartController(service *CartService) *CartController {
	return &CartController{service: service}
}

func getUserID(c *gin.Context) (uuid.UUID, bool) {
	rawID, exists := c.Get("userID")
	if !exists {
		return uuid.Nil(), false
	}
	id, ok := rawID.(uuid.UUID)
	return id, ok
}

func handleCartError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, ErrProductUnavailable), errors.Is(err, ErrInsufficientStock):
		global.SendError(c, http.StatusBadRequest, err.Error())
	case errors.Is(err, ErrCartItemNotFound):
		global.SendError(c, http.StatusNotFound, err.Error())
	default:
		global.SendError(c, http.StatusInternalServerError, "Cart operation failed", err.Error())
	}
}

// Get all item in cart
func (ctrl *CartController) GetCart(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	res, err := ctrl.service.GetCart(c.Request.Context(), userID)
	if err != nil {
		handleCartError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Cart fetched successfully", res)
}

// Add an item to the cart
func (ctrl *CartController) AddToCart(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	var req AddToCartReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	res, err := ctrl.service.AddToCart(c.Request.Context(), userID, req)
	if err != nil {
		handleCartError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Item added to cart", res)
}

// Update the quantity of an item in the cart
func (ctrl *CartController) UpdateItemQuantity(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	productID, err := uuid.Parse(c.Param("product_id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid product ID format")
		return
	}

	var req UpdateCartItemReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	res, err := ctrl.service.UpdateItemQuantity(c.Request.Context(), userID, productID, req.Quantity)
	if err != nil {
		handleCartError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Cart updated successfully", res)
}

// Adjust the quantity of an item in the cart( +1 / -1)
func (ctrl *CartController) AdjustItemQuantity(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	productID, err := uuid.Parse(c.Param("product_id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid product ID format")
		return
	}

	var req AdjustCartItemReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	res, err := ctrl.service.AdjustItemQuantity(c.Request.Context(), userID, productID, req.Delta)
	if err != nil {
		handleCartError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Cart item adjusted successfully", res)
}

// Remove an item from the cart
func (ctrl *CartController) RemoveItem(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	productID, err := uuid.Parse(c.Param("product_id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid product ID format")
		return
	}

	res, err := ctrl.service.RemoveItem(c.Request.Context(), userID, productID)
	if err != nil {
		handleCartError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Item removed from cart", res)
}

// Clear the entire cart
func (ctrl *CartController) ClearCart(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	if err := ctrl.service.ClearCart(c.Request.Context(), userID); err != nil {
		handleCartError(c, err)
		return
	}

	global.SendSuccess(c, http.StatusOK, "Cart cleared successfully", nil)
}
