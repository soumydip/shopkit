package auth

import (
	"Shopkit/global"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

// RegisterAuthRoutes registers auth routes.
//
func RegisterAuthRoutes(v1 *gin.RouterGroup, ctrl *AuthController, service *AuthService) {
	strictAuthLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(time.Minute),
		Burst: 5,
	})

	mfaVerifyLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(75 * time.Second),
		Burst: 4,
	})

	passkeyStepUpLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(4 * time.Second),
		Burst: 10,
	})

	oauthLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(6 * time.Second),
		Burst: 8,
	})

	sensitiveAccountLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(2 * time.Minute),
		Burst: 5,
	})

	authGroup := v1.Group("/auth")
	{
		authGroup.POST("/register", strictAuthLimit, ctrl.Register)
		authGroup.POST("/login", strictAuthLimit, ctrl.Login)
		authGroup.POST("/OAuth/google", oauthLimit, ctrl.GoogleLogin)
		authGroup.GET("/OAuth/google/callback", oauthLimit, ctrl.GoogleCallback)
		authGroup.POST("/2fa/verify-login", mfaVerifyLimit, ctrl.VerifyMFALogin)
		authGroup.POST("/passkeys/login/begin", passkeyStepUpLimit, ctrl.BeginPasskeyLogin)
		authGroup.POST("/passkeys/login/finish", passkeyStepUpLimit, ctrl.FinishPasskeyLogin)
		authGroup.POST("/reset-password", strictAuthLimit, ctrl.ResetPassword)

		authGroup.POST("/step-up/methods", passkeyStepUpLimit, ctrl.CheckStepUpMethods)
		authGroup.POST("/step-up/passkey/begin", passkeyStepUpLimit, ctrl.BeginStepUpPasskey)

		protected := authGroup.Group("")
		protected.Use(global.AuthMiddleware(service))
		{
			protected.POST("/logout", ctrl.Logout)
			protected.POST("/logout-all", sensitiveAccountLimit, ctrl.LogoutAll)
			protected.GET("/me", ctrl.GetProfile)
			protected.PATCH("/update-avatar", ctrl.UpdateAvatar)
			protected.PUT("/change-password", sensitiveAccountLimit, ctrl.ChangePassword)
			protected.PUT("/change-email", sensitiveAccountLimit, ctrl.ChangeEmail)
			protected.PATCH("/update-profile", ctrl.UpdateProfile)
			protected.GET("/sessions", ctrl.GetAllSessions)
			protected.DELETE("/sessions/:session_id", ctrl.DeleteParticulerSession)
			protected.DELETE("/sessions", sensitiveAccountLimit, ctrl.DeleteAllOtheerSessions)

			// OAuth Account Linking
			protected.GET("/identities", ctrl.GetConnectedIdentities)
			protected.GET("/link/google", oauthLimit, ctrl.InitiateGoogleLink)
			protected.POST("/link/confirm", oauthLimit, ctrl.ConfirmOAuthLink)
			protected.DELETE("/link/:provider", sensitiveAccountLimit, ctrl.UnlinkProvider)

			// MFA
			protected.GET("/2fa/status", ctrl.GetMFAStatus)
			protected.POST("/2fa/setup", sensitiveAccountLimit, ctrl.SetupMFA)
			protected.POST("/2fa/enable", mfaVerifyLimit, ctrl.EnableMFA)
			protected.POST("/2fa/disable", sensitiveAccountLimit, ctrl.DisableMFA)
			protected.POST("/2fa/backup-codes/regenerate", sensitiveAccountLimit, ctrl.RegenerateMFABackupCodes)

			// Passkey routes
			protected.GET("/passkeys", ctrl.GetPasskeys)
			protected.DELETE("/passkeys/:id", sensitiveAccountLimit, ctrl.DeletePasskey)
			protected.POST("/passkeys/register/begin", passkeyStepUpLimit, ctrl.BeginPasskeyRegister)
			protected.POST("/passkeys/register/finish", passkeyStepUpLimit, ctrl.FinishPasskeyRegister)

			protected.POST("/step-up/protected/passkey/begin", passkeyStepUpLimit, ctrl.BeginStepUpPasskey)
		}
	}
}