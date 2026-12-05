package routes

import (
	"Shopkit/cart"
	"Shopkit/global"

	"github.com/gin-gonic/gin"
)

func RegisterCartRoutes(v1 *gin.RouterGroup, authProvider global.AuthProvider, cartCtrl *cart.CartController) {
	cartGroup := v1.Group("/cart")
	cartGroup.Use(global.AuthMiddleware(authProvider))
	{
		cartGroup.GET("", cartCtrl.GetCart)
		cartGroup.POST("/items", cartCtrl.AddToCart)
		cartGroup.PUT("/items/:product_id", cartCtrl.UpdateItemQuantity)
		cartGroup.PATCH("/items/:product_id", cartCtrl.AdjustItemQuantity)
		cartGroup.DELETE("/items/:product_id", cartCtrl.RemoveItem)
		cartGroup.DELETE("", cartCtrl.ClearCart)
	}
}
