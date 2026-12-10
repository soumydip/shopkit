package cart
import (
	"Shopkit/global"
	"errors"
	"net/http"
	"uuid"

	"github.com/gin-gonic/gin"
)


// CartController handles HTTP requests for cart.
//
type CartController struct {
	service *CartService
}

// NewCartController creates cart controller.
//
func NewCartController(service *CartService) *CartController {
	return &CartController{service: service}
}

// getUserID retrieves the authenticated user ID from the request context.
//
func getUserID(c *gin.Context) (uuid.UUID, bool) {
	rawID, exists := c.Get("userID")
	if !exists {
		return uuid.Nil(), false
	}
	id, ok := rawID.(uuid.UUID)
	return id, ok
}

// handleCartError writes a response for a cart service error.
//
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

// GetCart returns the authenticated user shopping cart.
//
//	@Summary Get Cart
//	@Description Returns the authenticated user shopping cart.
//	@Tags Cart
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /cart [get]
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

// AddToCart adds a product to the authenticated user shopping cart.
//
//	@Summary Add To Cart
//	@Description Adds a product to the authenticated user shopping cart.
//	@Tags Cart
//	@Accept json
//	@Produce json
//	@Param request body AddToCartReq true "Cart item request"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /cart/items [post]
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

// UpdateItemQuantity sets the quantity of a product in the authenticated user cart.
//
//	@Summary Update Item Quantity
//	@Description Sets the quantity of a product in the authenticated user cart.
//	@Tags Cart
//	@Accept json
//	@Produce json
//	@Param product_id path string true "Product identifier"
//	@Param request body UpdateCartItemReq true "Cart quantity request"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /cart/items/{product_id} [put]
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

// AdjustItemQuantity increments or decrements a product quantity in the cart.
//
//	@Summary Adjust Item Quantity
//	@Description Increments or decrements a product quantity in the cart.
//	@Tags Cart
//	@Accept json
//	@Produce json
//	@Param product_id path string true "Product identifier"
//	@Param request body AdjustCartItemReq true "Cart quantity adjustment"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /cart/items/{product_id} [patch]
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

// RemoveItem removes a product from the authenticated user cart.
//
//	@Summary Remove Item
//	@Description Removes a product from the authenticated user cart.
//	@Tags Cart
//	@Accept json
//	@Produce json
//	@Param product_id path string true "Product identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /cart/items/{product_id} [delete]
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

// ClearCart removes all items from the authenticated user cart.
//
//	@Summary Clear Cart
//	@Description Removes all items from the authenticated user cart.
//	@Tags Cart
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /cart [delete]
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
