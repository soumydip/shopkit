package routes

import (
	"Shopkit/auth"
	"Shopkit/global"

	"github.com/gin-gonic/gin"
)

func RegisterRoutes(v1 *gin.RouterGroup, ctrl *auth.AuthController, service *auth.AuthService) {
	authGroup := v1.Group("/auth")
	{
		authGroup.POST("/register", ctrl.Register)
		authGroup.POST("/login", ctrl.Login)

		protected := authGroup.Group("")
		protected.Use(global.AuthMiddleware(service))
		{
			protected.POST("/logout", ctrl.Logout)
			protected.POST("/logout-all", ctrl.LogoutAll)
			protected.GET("/me", ctrl.GetProfile)
		}
	}
}
