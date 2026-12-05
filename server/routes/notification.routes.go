package routes

import (
	"Shopkit/notification"

	"github.com/gin-gonic/gin"
)

func RegisterNotificationRoutes(v1 *gin.RouterGroup, otpController *notification.OTPController, otpService *notification.OTPService) {
	otpRoutes := v1.Group("/otp")
	{
		otpRoutes.POST("/send-register", otpController.SendRegisterOTP)
		otpRoutes.POST("/verify-register", otpController.VerifyRegisterOTP)
	}
}
