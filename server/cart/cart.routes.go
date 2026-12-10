package cart

import (
	"Shopkit/global"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

// RegisterCartRoutes registers cart routes.
//
func RegisterCartRoutes(v1 *gin.RouterGroup, authProvider global.AuthProvider, cartCtrl *CartController) {
	cartMutationLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(1500 * time.Millisecond),
		Burst: 20,
	})

	clearCartLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(6 * time.Second),
		Burst: 5,
	})

	cartGroup := v1.Group("/cart")
	cartGroup.Use(global.AuthMiddleware(authProvider))
	{
		cartGroup.GET("", cartCtrl.GetCart)
		cartGroup.POST("/items", cartMutationLimit, cartCtrl.AddToCart)
		cartGroup.PUT("/items/:product_id", cartMutationLimit, cartCtrl.UpdateItemQuantity)
		cartGroup.PATCH("/items/:product_id", cartMutationLimit, cartCtrl.AdjustItemQuantity)
		cartGroup.DELETE("/items/:product_id", cartMutationLimit, cartCtrl.RemoveItem)
		cartGroup.DELETE("", clearCartLimit, cartCtrl.ClearCart)
	}
}