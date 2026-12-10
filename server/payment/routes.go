package payment

import (
	"Shopkit/global"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

// RegisterRoutes registers routes.
//
func RegisterRoutes(v1 *gin.RouterGroup, authProvider global.AuthProvider, payCtrl *PaymentController) {
	webhookLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(50 * time.Millisecond),
		Burst: 50,
	})

	userPaymentLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(6 * time.Second),
		Burst: 6,
	})

	payGroup := v1.Group("/payments")
	{
		payGroup.POST("/webhook", webhookLimit, payCtrl.Webhook)
		authPay := payGroup.Group("")
		authPay.Use(global.AuthMiddleware(authProvider))
		{
			authPay.POST("/create-order", userPaymentLimit, payCtrl.CreatePaymentOrder)
			authPay.POST("/verify", userPaymentLimit, payCtrl.VerifyPayment)
		}
	}
}
