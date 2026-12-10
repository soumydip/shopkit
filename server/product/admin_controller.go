package product
import (
	"Shopkit/global"
	"Shopkit/realtime"
	"errors"
	"net/http"
	"uuid"

	"github.com/gin-gonic/gin"
)


// getUserFromContext retrieves the authenticated user ID and role from the request context.
//
func getUserFromContext(c *gin.Context) (uuid.UUID, string, bool) {
	rawID, idExists := c.Get("userID")
	userID, idOK := rawID.(uuid.UUID)

	rawRole, roleExists := c.Get("role")
	role, roleOK := rawRole.(string)

	if !idExists || !idOK || !roleExists || !roleOK {
		return uuid.Nil(), "", false
	}
	return userID, role, true
}

// handleServiceError writes a response for a product service error.
//
func handleServiceError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, ErrCategoryNotFound), errors.Is(err, ErrProductNotFound):
		global.SendError(c, http.StatusNotFound, err.Error())
	case errors.Is(err, ErrCategoryHasProducts), errors.Is(err, ErrDuplicateSKU):
		global.SendError(c, http.StatusConflict, err.Error())
	case errors.Is(err, ErrForbiddenAction):
		global.SendError(c, http.StatusForbidden, err.Error())
	case errors.Is(err, ErrInvalidDiscount):
		global.SendError(c, http.StatusBadRequest, err.Error())
	default:
		global.SendError(c, http.StatusInternalServerError, "Operation failed", err.Error())
	}
}

// AdminListCategories lists all product categories, including inactive categories.
//
//	@Summary Admin List Categories
//	@Description Lists all product categories, including inactive categories.
//	@Tags Catalog
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/categories [get]
func (ctrl *ProductController) AdminListCategories(c *gin.Context) {
	categories, err := ctrl.service.ListCategories(c.Request.Context(), false)
	if err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to fetch categories", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "All categories fetched successfully", categories)
}

// CreateCategory creates a product category.
//
//	@Summary Create Category
//	@Description Creates a product category.
//	@Tags Catalog
//	@Accept json
//	@Produce json
//	@Param request body CreateCategoryReq true "Category data"
//	@Success 201 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/categories [post]
func (ctrl *ProductController) CreateCategory(c *gin.Context) {
	var req CreateCategoryReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	cat, err := ctrl.service.CreateCategory(c.Request.Context(), req)
	if err != nil {
		handleServiceError(c, err)
		return
	}

	if ctrl.sseHub != nil && cat != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope: realtime.ScopeBroadcast,
			Type:  "category.updated",
			Payload: gin.H{
				"action":      "created",
				"category_id": cat.ID,
			},
		})
	}

	global.SendSuccess(c, http.StatusCreated, "Category created successfully", cat)
}

// UpdateCategory updates a product category.
//
//	@Summary Update Category
//	@Description Updates a product category.
//	@Tags Catalog
//	@Accept json
//	@Produce json
//	@Param id path string true "Category identifier"
//	@Param request body UpdateCategoryReq true "Category update"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/categories/{id} [put]
func (ctrl *ProductController) UpdateCategory(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid category ID format")
		return
	}

	var req UpdateCategoryReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	cat, err := ctrl.service.UpdateCategory(c.Request.Context(), id, req)
	if err != nil {
		handleServiceError(c, err)
		return
	}

	if ctrl.sseHub != nil && cat != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope: realtime.ScopeBroadcast,
			Type:  "category.updated",
			Payload: gin.H{
				"action":      "updated",
				"category_id": cat.ID,
			},
		})
	}

	global.SendSuccess(c, http.StatusOK, "Category updated successfully", cat)
}

// DeleteCategory deletes a product category.
//
//	@Summary Delete Category
//	@Description Deletes a product category.
//	@Tags Catalog
//	@Accept json
//	@Produce json
//	@Param id path string true "Category identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/categories/{id} [delete]
func (ctrl *ProductController) DeleteCategory(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid category ID format")
		return
	}

	if err := ctrl.service.DeleteCategory(c.Request.Context(), id); err != nil {
		handleServiceError(c, err)
		return
	}

	if ctrl.sseHub != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope: realtime.ScopeBroadcast,
			Type:  "category.updated",
			Payload: gin.H{
				"action":      "deleted",
				"category_id": id,
			},
		})
	}

	global.SendSuccess(c, http.StatusOK, "Category deleted successfully", nil)
}

// CreateProduct creates a product for the authenticated seller or administrator.
//
//	@Summary Create Product
//	@Description Creates a product for the authenticated seller or administrator.
//	@Tags Products
//	@Accept json
//	@Produce json
//	@Param request body CreateProductReq true "Product data"
//	@Success 201 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /manage/products [post]
func (ctrl *ProductController) CreateProduct(c *gin.Context) {
	userID, _, ok := getUserFromContext(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	var req CreateProductReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	prod, err := ctrl.service.CreateProduct(c.Request.Context(), userID, req)
	if err != nil {
		handleServiceError(c, err)
		return
	}

	if ctrl.sseHub != nil && prod != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope: realtime.ScopeBroadcast,
			Type:  "product.updated",
			Payload: gin.H{
				"action":     "created",
				"product_id": prod.ID,
			},
		})
	}

	global.SendSuccess(c, http.StatusCreated, "Product created successfully", prod)
}

// UpdateProduct updates a product the authenticated seller or administrator can manage.
//
//	@Summary Update Product
//	@Description Updates a product the authenticated seller or administrator can manage.
//	@Tags Products
//	@Accept json
//	@Produce json
//	@Param id path string true "Product identifier"
//	@Param request body UpdateProductReq true "Product update"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /manage/products/{id} [put]
func (ctrl *ProductController) UpdateProduct(c *gin.Context) {
	productID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid product ID format")
		return
	}

	userID, userRole, ok := getUserFromContext(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	var req UpdateProductReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	prod, err := ctrl.service.UpdateProduct(c.Request.Context(), productID, userID, userRole, req)
	if err != nil {
		handleServiceError(c, err)
		return
	}

	if ctrl.sseHub != nil && prod != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope: realtime.ScopeBroadcast,
			Type:  "product.updated",
			Payload: gin.H{
				"action":     "updated",
				"product_id": prod.ID,
			},
		})
	}

	global.SendSuccess(c, http.StatusOK, "Product updated successfully", prod)
}

// DeleteProduct deletes a product the authenticated seller or administrator can manage.
//
//	@Summary Delete Product
//	@Description Deletes a product the authenticated seller or administrator can manage.
//	@Tags Products
//	@Accept json
//	@Produce json
//	@Param id path string true "Product identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /manage/products/{id} [delete]
func (ctrl *ProductController) DeleteProduct(c *gin.Context) {
	productID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid product ID format")
		return
	}

	userID, userRole, ok := getUserFromContext(c)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized user context")
		return
	}

	if err := ctrl.service.DeleteProduct(c.Request.Context(), productID, userID, userRole); err != nil {
		handleServiceError(c, err)
		return
	}

	if ctrl.sseHub != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope: realtime.ScopeBroadcast,
			Type:  "product.updated",
			Payload: gin.H{
				"action":     "deleted",
				"product_id": productID,
			},
		})
	}

	global.SendSuccess(c, http.StatusOK, "Product deleted successfully", nil)
}
