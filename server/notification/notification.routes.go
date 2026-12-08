package notification

import (
	"Shopkit/global"

	"github.com/gin-gonic/gin"
)

func RegisterNotificationRoutes(
	v1 *gin.RouterGroup,
	otpController *OTPController,
	otpService *OTPService,
	authProvider global.AuthProvider,
) {
	otpRoutes := v1.Group("/otp")
	{
		otpRoutes.POST("/send-register", otpController.SendRegisterOTP)
		otpRoutes.POST("/verify-register", otpController.VerifyRegisterOTP)
		otpRoutes.POST("/send-reset-password", otpController.SendResetPasswordOTP)
		otpRoutes.POST("/verify-reset-password", otpController.VerifyResetPasswordOTP)
	}

	protectedOtpRoutes := otpRoutes.Group("", global.AuthMiddleware(authProvider))
	{
		protectedOtpRoutes.POST("/send-email-change", otpController.SendEmailChangeOTP)
		protectedOtpRoutes.POST("/verify-email-change", otpController.VerifyEmailChangeOTP)
	}
}
