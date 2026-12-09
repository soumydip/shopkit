package product

import (
	"Shopkit/global"
	"Shopkit/realtime"
	"errors"
	"net/http"
	"uuid"

	"github.com/gin-gonic/gin"
)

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

func (ctrl *ProductController) AdminListCategories(c *gin.Context) {
	categories, err := ctrl.service.ListCategories(c.Request.Context(), false)
	if err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to fetch categories", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "All categories fetched successfully", categories)
}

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
