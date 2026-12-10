package users

import (
	"Shopkit/global"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

// RegisterUserManagementRoutes registers user management routes.
//
func RegisterUserManagementRoutes(
	v1 *gin.RouterGroup,
	authProvider global.AuthProvider,
	userCtrl *UserController,
) {
	adminActionLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(4 * time.Second),
		Burst: 8,
	})

	adminGroup := v1.Group("/admin")
	adminGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin"))
	{
		adminGroup.GET("/users", userCtrl.ListUsers)
		adminGroup.PATCH("/users/:id/block", adminActionLimit, userCtrl.BlockUser)
		adminGroup.PATCH("/users/:id/lock", adminActionLimit, userCtrl.LockUser)
		adminGroup.DELETE("/users/:id/lock", adminActionLimit, userCtrl.UnlockUser)
		adminGroup.PATCH("/users/:id/role", adminActionLimit, userCtrl.UpdateRole)
	}
}