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


// ProductController handles HTTP requests for product.
//
type ProductController struct {
	service *ProductService
	sseHub  *realtime.Hub
}

// NewProductController creates a product controller with its service and event hub.
//
func NewProductController(service *ProductService, sseHub *realtime.Hub) *ProductController {
	return &ProductController{
		service: service,
		sseHub:  sseHub,
	}
}

// ListCategories lists active product categories.
//
//	@Summary List Categories
//	@Description Lists active product categories.
//	@Tags Products
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /categories [get]
func (ctrl *ProductController) ListCategories(c *gin.Context) {
	categories, err := ctrl.service.ListCategories(c.Request.Context(), true)
	if err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to fetch categories", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "Categories fetched successfully", categories)
}

// ListProducts lists products matching the supplied filters and cursor.
//
//	@Summary List Products
//	@Description Lists products matching the supplied filters and cursor.
//	@Tags Products
//	@Accept json
//	@Produce json
//	@Param limit query integer false "Maximum number of products"
//	@Param cursor query string false "Pagination cursor"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /products [get]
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

// GetProductDetails returns product details by UUID or slug.
//
//	@Summary Get Product Details
//	@Description Returns product details by UUID or slug.
//	@Tags Products
//	@Accept json
//	@Produce json
//	@Param id path string true "Product ID or slug"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /products/{id} [get]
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

// ListBrands lists available brands, optionally filtered by category.
//
//	@Summary List Brands
//	@Description Lists available brands, optionally filtered by category.
//	@Tags Products
//	@Accept json
//	@Produce json
//	@Param category_id query string false "Category identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /products/brands [get]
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
