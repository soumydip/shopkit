package users

import (
	"Shopkit/global"

	"github.com/gin-gonic/gin"
)

func RegisterUserManagementRoutes(
	v1 *gin.RouterGroup,
	authProvider global.AuthProvider,
	userCtrl *UserController,
) {
	adminGroup := v1.Group("/admin")
	adminGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin"))
	adminGroup.GET("/users", userCtrl.ListUsers)
	adminGroup.PATCH("/users/:id/block", userCtrl.BlockUser)
	adminGroup.PATCH("/users/:id/lock", userCtrl.LockUser)
	adminGroup.DELETE("/users/:id/lock", userCtrl.UnlockUser)
	adminGroup.PATCH("/users/:id/role", userCtrl.UpdateRole)
}
