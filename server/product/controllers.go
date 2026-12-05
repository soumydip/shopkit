package product

import (
	"Shopkit/global"
	"errors"
	"math"
	"net/http"
	"uuid"

	"github.com/gin-gonic/gin"
)

type ProductController struct {
	service *ProductService
}

func NewProductController(service *ProductService) *ProductController {
	return &ProductController{service: service}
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

	if filter.Page < 1 {
		filter.Page = 1
	}
	if filter.Limit < 1 {
		filter.Limit = 12
	} else if filter.Limit > 50 {
		filter.Limit = 50
	}

	products, total, err := ctrl.service.ListProducts(c.Request.Context(), filter)
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Failed to fetch products", err.Error())
		return
	}

	totalPages := int(math.Ceil(float64(total) / float64(filter.Limit)))

	global.SendSuccess(c, http.StatusOK, "Products fetched successfully", gin.H{
		"products": products,
		"pagination": gin.H{
			"page":        filter.Page,
			"limit":       filter.Limit,
			"total":       total,
			"total_pages": totalPages,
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
