package product

import (
	"Shopkit/global"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

// RegisterProductRoutes registers product routes.
//
func RegisterProductRoutes(
	v1 *gin.RouterGroup,
	authProvider global.AuthProvider,
	prodCtrl *ProductController,
	uploadCtrl *UploadController,
) {
	v1.GET("/categories", prodCtrl.ListCategories)
	v1.GET("/products", prodCtrl.ListProducts)
	v1.GET("/products/:id", prodCtrl.GetProductDetails)
	v1.GET("/products/brands", prodCtrl.ListBrands)

	catalogWriteLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(3 * time.Second),
		Burst: 10,
	})

	mediaUploadLimit := global.CustomRateLimit(global.BucketRule{
		Rate:  rate.Every(6 * time.Second),
		Burst: 5,
	})

	adminGroup := v1.Group("/admin")
	adminGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin"))
	{
		adminGroup.GET("/categories", prodCtrl.AdminListCategories)
		adminGroup.POST("/categories", catalogWriteLimit, prodCtrl.CreateCategory)
		adminGroup.PUT("/categories/:id", catalogWriteLimit, prodCtrl.UpdateCategory)
		adminGroup.DELETE("/categories/:id", catalogWriteLimit, prodCtrl.DeleteCategory)
	}

	manageGroup := v1.Group("/manage")
	manageGroup.Use(global.AuthMiddleware(authProvider), global.RequireRole("admin", "seller"))
	{
		manageGroup.POST("/products", catalogWriteLimit, prodCtrl.CreateProduct)
		manageGroup.PUT("/products/:id", catalogWriteLimit, prodCtrl.UpdateProduct)
		manageGroup.DELETE("/products/:id", catalogWriteLimit, prodCtrl.DeleteProduct)

		manageGroup.POST("/upload", mediaUploadLimit, uploadCtrl.UploadImages)
		manageGroup.DELETE("/upload", mediaUploadLimit, uploadCtrl.DeleteImage)
	}
}