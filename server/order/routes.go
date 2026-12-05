package order

import (
	"Shopkit/global"

	"github.com/gin-gonic/gin"
)

func RegisterOrderRoutes(v1 *gin.RouterGroup, authProvider global.AuthProvider, orderCtrl *OrderController) {
	// Customer Order Routes
	orderGroup := v1.Group("/orders")
	orderGroup.Use(global.AuthMiddleware(authProvider))
	{
		orderGroup.POST("/checkout", orderCtrl.Checkout)
		orderGroup.GET("", orderCtrl.ListMyOrders)
		orderGroup.GET("/:id", orderCtrl.GetOrderDetails)
		orderGroup.POST("/:id/cancel", orderCtrl.CancelOrder)
	}

	// Admin Order Management Routes
	adminOrderGroup := v1.Group("/admin/orders")
	adminOrderGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin"))
	{
		adminOrderGroup.GET("", orderCtrl.AdminListOrders)
		adminOrderGroup.PATCH("/:id/status", orderCtrl.AdminUpdateOrderStatus)
	}

	// Seller & Admin Order Management Routes
	manageOrderGroup := v1.Group("/manage/orders")
	manageOrderGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin", "seller"))
	{
		manageOrderGroup.GET("", orderCtrl.AdminListOrders)
		manageOrderGroup.PATCH("/:id/status", orderCtrl.AdminUpdateOrderStatus)
	}
}
