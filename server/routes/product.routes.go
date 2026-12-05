package routes

import (
	"Shopkit/global"
	"Shopkit/product"

	"github.com/gin-gonic/gin"
)

func RegisterProductRoutes(
	v1 *gin.RouterGroup,
	authProvider global.AuthProvider,
	prodCtrl *product.ProductController,
	uploadCtrl *product.UploadController,
) {
	v1.GET("/categories", prodCtrl.ListCategories)
	v1.GET("/products", prodCtrl.ListProducts)
	v1.GET("/products/:id", prodCtrl.GetProductDetails)

	adminGroup := v1.Group("/admin")
	adminGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin"))
	{
		adminGroup.GET("/categories", prodCtrl.AdminListCategories)
		adminGroup.POST("/categories", prodCtrl.CreateCategory)
		adminGroup.PUT("/categories/:id", prodCtrl.UpdateCategory)
		adminGroup.DELETE("/categories/:id", prodCtrl.DeleteCategory)
	}

	manageGroup := v1.Group("/manage")
	manageGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin", "seller"))
	{
		manageGroup.POST("/products", prodCtrl.CreateProduct)
		manageGroup.PUT("/products/:id", prodCtrl.UpdateProduct)
		manageGroup.DELETE("/products/:id", prodCtrl.DeleteProduct)

		manageGroup.POST("/upload", uploadCtrl.UploadImages)
		manageGroup.DELETE("/upload", uploadCtrl.DeleteImage)
	}
}
