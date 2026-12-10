package order

import (
	"Shopkit/global"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

// RegisterOrderRoutes registers order routes.
//
func RegisterOrderRoutes(v1 *gin.RouterGroup, authProvider global.AuthProvider, orderCtrl *OrderController) {
	checkoutLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(12 * time.Second),
		Burst: 3,
	})

	cancelOrderLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(10 * time.Second),
		Burst: 3,
	})

	statusUpdateLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(2 * time.Second),
		Burst: 15,
	})

	orderGroup := v1.Group("/orders")
	orderGroup.Use(global.AuthMiddleware(authProvider))
	{
		orderGroup.POST("/checkout", checkoutLimit, orderCtrl.Checkout)
		orderGroup.GET("", orderCtrl.ListMyOrders)
		orderGroup.GET("/:id", orderCtrl.GetOrderDetails)
		orderGroup.POST("/:id/cancel", cancelOrderLimit, orderCtrl.CancelOrder)
	}

	// Admin Order Management Routes
	adminOrderGroup := v1.Group("/admin/orders")
	adminOrderGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin"))
	{
		adminOrderGroup.GET("", orderCtrl.AdminListOrders)
		adminOrderGroup.PATCH("/:id/status", statusUpdateLimit, orderCtrl.AdminUpdateOrderStatus)
	}

	// Seller & Admin Order Management Routes
	manageOrderGroup := v1.Group("/manage/orders")
	manageOrderGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin", "seller"))
	{
		manageOrderGroup.GET("", orderCtrl.AdminListOrders)
		manageOrderGroup.PATCH("/:id/status", statusUpdateLimit, orderCtrl.AdminUpdateOrderStatus)
	}
}
