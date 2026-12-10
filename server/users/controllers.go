package users
import (
	"Shopkit/global"
	"Shopkit/realtime"
	"errors"
	"uuid"

	"github.com/gin-gonic/gin"
)


// UserController handles HTTP requests for user.
//
type UserController struct {
	service *UserManagementService
	sseHub  *realtime.Hub
}

// NewUserController creates user controller.
//
func NewUserController(service *UserManagementService, sseHub *realtime.Hub) *UserController {
	return &UserController{
		service: service,
		sseHub:  sseHub,
	}
}

// parseUserID parses a user ID from the route parameters.
//
func parseUserID(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		global.SendError(c, 400, "Invalid user ID", err)
		return uuid.UUID{}, false
	}
	return id, true
}

// isSelf reports whether the target user is the authenticated user.
//
func isSelf(c *gin.Context, target uuid.UUID) bool {
	v, ok := c.Get("userID")
	if !ok {
		return false
	}
	me, ok := v.(uuid.UUID)
	return ok && me == target
}

// sendServiceError writes a standardized service error response.
//
func sendServiceError(c *gin.Context, err error, failMsg string) {
	switch {
	case errors.Is(err, ErrUserNotFound):
		global.SendError(c, 404, "User not found", err)
	case errors.Is(err, ErrInvalidCursor):
		global.SendError(c, 400, "Invalid cursor", err)
	default:
		global.SendError(c, 500, failMsg, err)
	}
}

// ListUsers lists users with optional filters and cursor pagination.
//
//	@Summary List Users
//	@Description Lists users with optional filters and cursor pagination.
//	@Tags Users
//	@Accept json
//	@Produce json
//	@Param q query string false "Search query"
//	@Param sort_by query string false "Sort field"
//	@Param order query string false "Sort direction"
//	@Param role query string false "Role filter"
//	@Param blocked query boolean false "Blocked status"
//	@Param limit query integer false "Page size"
//	@Param cursor query string false "Pagination cursor"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/users [get]
func (ctrl *UserController) ListUsers(c *gin.Context) {
	var params ListUsersParams
	if err := c.ShouldBindQuery(&params); err != nil {
		global.SendError(c, 400, "Invalid query parameters", err)
		return
	}
	if err := ValidateListUsersParams(params); err != nil {
		global.SendError(c, 400, "Invalid query parameters", err)
		return
	}

	page, err := ctrl.service.ListUsers(c.Request.Context(), params)
	if err != nil {
		sendServiceError(c, err, "Failed to list users")
		return
	}
	global.SendSuccess(c, 200, "Users listed successfully", page)
}

// BlockUser blocks or unblocks a user account.
//
//	@Summary Block User
//	@Description Blocks or unblocks a user account.
//	@Tags Users
//	@Accept json
//	@Produce json
//	@Param id path string true "User identifier"
//	@Param request body BlockUserReq true "User block state"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/users/{id}/block [patch]
func (ctrl *UserController) BlockUser(c *gin.Context) {
	id, ok := parseUserID(c)
	if !ok {
		return
	}
	var req BlockUserReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, 400, "Invalid request body", err)
		return
	}
	if err := ValidateBlockUserReq(req); err != nil {
		global.SendError(c, 400, "Invalid request body", err)
		return
	}
	if isSelf(c, id) {
		global.SendError(c, 403, "You cannot block your own account", errors.New("self action not allowed"))
		return
	}

	if err := ctrl.service.SetBlocked(c.Request.Context(), id, *req.IsBlocked); err != nil {
		sendServiceError(c, err, "Failed to update block status")
		return
	}

	if ctrl.sseHub != nil {
		// Send an immediate warning and logout signal to the user's open browser tabs when blocking the account.
		if *req.IsBlocked {
			ctrl.sseHub.Publish(realtime.Message{
				Scope:   realtime.ScopeUser,
				UserID:  id,
				Type:    "account.blocked",
				Payload: gin.H{"user_id": id, "is_blocked": true},
			})
		}

		// Refresh the user list in all admin consoles.
		ctrl.sseHub.Publish(realtime.Message{
			Scope: realtime.ScopeRole,
			Role:  "admin",
			Type:  "admin.user_updated",
			Payload: gin.H{
				"action":     "block_updated",
				"user_id":    id,
				"is_blocked": *req.IsBlocked,
			},
		})
	}

	if *req.IsBlocked {
		global.SendSuccess(c, 200, "User blocked successfully", nil)
		return
	}
	global.SendSuccess(c, 200, "User unblocked successfully", nil)
}

// LockUser temporarily locks a user account.
//
//	@Summary Lock User
//	@Description Temporarily locks a user account.
//	@Tags Users
//	@Accept json
//	@Produce json
//	@Param id path string true "User identifier"
//	@Param request body LockUserReq true "User lock expiry"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/users/{id}/lock [patch]
func (ctrl *UserController) LockUser(c *gin.Context) {
	id, ok := parseUserID(c)
	if !ok {
		return
	}
	var req LockUserReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, 400, "Invalid request body", err)
		return
	}
	if err := ValidateLockUserReq(req); err != nil {
		global.SendError(c, 400, "Invalid request body", err)
		return
	}
	if isSelf(c, id) {
		global.SendError(c, 403, "You cannot lock your own account", errors.New("self action not allowed"))
		return
	}

	if err := ctrl.service.LockUser(c.Request.Context(), id, req.Until); err != nil {
		sendServiceError(c, err, "Failed to lock user")
		return
	}

	if ctrl.sseHub != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeUser,
			UserID:  id,
			Type:    "account.locked",
			Payload: gin.H{"user_id": id, "until": req.Until},
		})
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeRole,
			Role:    "admin",
			Type:    "admin.user_updated",
			Payload: gin.H{"action": "locked", "user_id": id, "until": req.Until},
		})
	}

	global.SendSuccess(c, 200, "User locked successfully", nil)
}

// UnlockUser removes a user account lock.
//
//	@Summary Unlock User
//	@Description Removes a user account lock.
//	@Tags Users
//	@Accept json
//	@Produce json
//	@Param id path string true "User identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/users/{id}/lock [delete]
func (ctrl *UserController) UnlockUser(c *gin.Context) {
	id, ok := parseUserID(c)
	if !ok {
		return
	}
	if err := ctrl.service.UnlockUser(c.Request.Context(), id); err != nil {
		sendServiceError(c, err, "Failed to unlock user")
		return
	}

	if ctrl.sseHub != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeRole,
			Role:    "admin",
			Type:    "admin.user_updated",
			Payload: gin.H{"action": "unlocked", "user_id": id},
		})
	}

	global.SendSuccess(c, 200, "User unlocked successfully", nil)
}

// UpdateRole changes a user role.
//
//	@Summary Update Role
//	@Description Changes a user role.
//	@Tags Users
//	@Accept json
//	@Produce json
//	@Param id path string true "User identifier"
//	@Param request body UpdateRoleReq true "User role update"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /admin/users/{id}/role [patch]
func (ctrl *UserController) UpdateRole(c *gin.Context) {
	id, ok := parseUserID(c)
	if !ok {
		return
	}
	var req UpdateRoleReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, 400, "Invalid request body", err)
		return
	}
	if err := ValidateUpdateRoleReq(req); err != nil {
		global.SendError(c, 400, "Invalid request body", err)
		return
	}
	if isSelf(c, id) {
		global.SendError(c, 403, "You cannot change your own role", errors.New("self action not allowed"))
		return
	}

	if err := ctrl.service.UpdateRole(c.Request.Context(), id, req.Role); err != nil {
		sendServiceError(c, err, "Failed to update role")
		return
	}

	if ctrl.sseHub != nil {
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeUser,
			UserID:  id,
			Type:    "role.updated",
			Payload: gin.H{"user_id": id, "role": req.Role},
		})
		ctrl.sseHub.Publish(realtime.Message{
			Scope:   realtime.ScopeRole,
			Role:    "admin",
			Type:    "admin.user_updated",
			Payload: gin.H{"action": "role_updated", "user_id": id, "role": req.Role},
		})

	}

	global.SendSuccess(c, 200, "Role updated successfully", nil)
}
