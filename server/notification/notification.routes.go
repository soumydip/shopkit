package notification

import (
	"Shopkit/global"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

// RegisterNotificationRoutes registers notification routes.
//
func RegisterNotificationRoutes(
	v1 *gin.RouterGroup,
	otpController *OTPController,
	otpService *OTPService,
	authProvider global.AuthProvider,
) {
	sendOTPLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(2 * time.Minute),
		Burst: 3,
	})

	verifyOTPLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(time.Minute),
		Burst: 5,
	})

	otpRoutes := v1.Group("/otp")
	{
		otpRoutes.POST("/send-register", sendOTPLimit, otpController.SendRegisterOTP)
		otpRoutes.POST("/verify-register", verifyOTPLimit, otpController.VerifyRegisterOTP)
		otpRoutes.POST("/send-reset-password", sendOTPLimit, otpController.SendResetPasswordOTP)
		otpRoutes.POST("/verify-reset-password", verifyOTPLimit, otpController.VerifyResetPasswordOTP)
	}

	protectedOtpRoutes := otpRoutes.Group("", global.AuthMiddleware(authProvider))
	{
		protectedOtpRoutes.POST("/send-email-change", sendOTPLimit, otpController.SendEmailChangeOTP)
		protectedOtpRoutes.POST("/verify-email-change", verifyOTPLimit, otpController.VerifyEmailChangeOTP)
	}
}
