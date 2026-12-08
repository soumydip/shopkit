package auth

import (
	"Shopkit/global"

	"github.com/gin-gonic/gin"
)

func RegisterAuthRoutes(v1 *gin.RouterGroup, ctrl *AuthController, service *AuthService) {
	authGroup := v1.Group("/auth")
	{
		authGroup.POST("/register", ctrl.Register)
		authGroup.POST("/login", ctrl.Login)
		authGroup.POST("/OAuth/google", ctrl.GoogleLogin)
		authGroup.GET("/OAuth/google/callback", ctrl.GoogleCallback)
		protected := authGroup.Group("")
		protected.Use(global.AuthMiddleware(service))
		{
			protected.POST("/logout", ctrl.Logout)
			protected.POST("/logout-all", ctrl.LogoutAll)
			protected.GET("/me", ctrl.GetProfile)
			protected.PATCH("/update-avatar", ctrl.UpdateAvatar)
			protected.PUT("/change-password", ctrl.ChangePassword)
			protected.PUT("/change-email", ctrl.ChangeEmail)
			protected.PATCH("/update-profile", ctrl.UpdateProfile)
			protected.GET("/sessions", ctrl.GetAllSessions)
			protected.DELETE("/sessions/:session_id", ctrl.DeleteParticulerSession)
			protected.DELETE("/sessions", ctrl.DeleteAllOtheerSessions)
		}
	}
}
