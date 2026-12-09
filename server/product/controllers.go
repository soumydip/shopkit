package product

import (
	"Shopkit/global"
	"Shopkit/realtime"
	"errors"
	"net/http"
	"strings"
	"uuid"

	"github.com/gin-gonic/gin"
)

type ProductController struct {
	service *ProductService
	sseHub  *realtime.Hub
}

func NewProductController(service *ProductService, sseHub *realtime.Hub) *ProductController {
	return &ProductController{
		service: service,
		sseHub:  sseHub,
	}
}

func (ctrl *ProductController) ListCategories(c *gin.Context) {
	categories, err := ctrl.service.ListCategories(c.Request.Context(), true)
	if err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to fetch categories", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "Categories fetched successfully", categories)
}

func (ctrl *ProductController) ListProducts(c *gin.Context) {
	var filter ProductFilterQuery
	if err := c.ShouldBindQuery(&filter); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid query parameters", err.Error())
		return
	}

	if filter.Limit < 1 {
		filter.Limit = 12
	} else if filter.Limit > 50 {
		filter.Limit = 50
	}

	res, err := ctrl.service.ListProducts(c.Request.Context(), filter)
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Failed to fetch products", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "Products fetched successfully", gin.H{
		"products": res.Products,
		"pagination": gin.H{
			"limit":       filter.Limit,
			"next_cursor": res.NextCursor,
			"has_more":    res.HasMore,
		},
	})
}

func (ctrl *ProductController) GetProductDetails(c *gin.Context) {
	identifier := c.Param("id")

	var (
		product *Product
		err     error
	)

	if id, parseErr := uuid.Parse(identifier); parseErr == nil {
		product, err = ctrl.service.GetProductByID(c.Request.Context(), id)
	} else {
		product, err = ctrl.service.GetProductBySlug(c.Request.Context(), identifier)
	}

	if err != nil {
		if errors.Is(err, ErrProductNotFound) {
			global.SendError(c, http.StatusNotFound, err.Error())
			return
		}
		global.SendError(c, http.StatusInternalServerError, "Failed to fetch product details", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "Product details fetched successfully", product)
}

func (ctrl *ProductController) ListBrands(c *gin.Context) {
	categoryID := strings.TrimSpace(c.Query("category_id"))

	brands, err := ctrl.service.ListBrands(c.Request.Context(), categoryID)
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Failed to fetch brands", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "Brands fetched successfully", gin.H{
		"brands": brands,
	})
}
