package payment

import (
	"Shopkit/global"

	"github.com/gin-gonic/gin"
)

func RegisterRoutes(v1 *gin.RouterGroup, authProvider global.AuthProvider, payCtrl *PaymentController) {
	payGroup := v1.Group("/payments")
	{
		payGroup.POST("/webhook", payCtrl.Webhook)
		authPay := payGroup.Group("")
		authPay.Use(global.AuthMiddleware(authProvider))
		{
			authPay.POST("/create-order", payCtrl.CreatePaymentOrder)
			authPay.POST("/verify", payCtrl.VerifyPayment)
		}
	}
}
