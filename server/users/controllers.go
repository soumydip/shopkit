package users

import (
	"Shopkit/global"
	"Shopkit/realtime"
	"errors"
	"uuid"

	"github.com/gin-gonic/gin"
)

type UserController struct {
	service *UserManagementService
	sseHub  *realtime.Hub
}

func NewUserController(service *UserManagementService, sseHub *realtime.Hub) *UserController {
	return &UserController{
		service: service,
		sseHub:  sseHub,
	}
}

func parseUserID(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		global.SendError(c, 400, "Invalid user ID", err)
		return uuid.UUID{}, false
	}
	return id, true
}

func isSelf(c *gin.Context, target uuid.UUID) bool {
	v, ok := c.Get("userID")
	if !ok {
		return false
	}
	me, ok := v.(uuid.UUID)
	return ok && me == target
}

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

// GET /admin/users?q=&sort_by=name|id|created_at&order=asc|desc&role=&blocked=&limit=&cursor=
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

// PATCH /admin/users/:id/block   body: {"is_blocked": true}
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
		// ১. যদি ইউজারকে ব্লক করা হয়, তার ওপেন ব্রাউজার ট্যাবে সাথে সাথে সতর্কবার্তা/লগআউট সিগন্যাল পাঠান
		if *req.IsBlocked {
			ctrl.sseHub.Publish(realtime.Message{
				Scope:   realtime.ScopeUser,
				UserID:  id,
				Type:    "account.blocked",
				Payload: gin.H{"user_id": id, "is_blocked": true},
			})
		}

		// ২. সব Admin কনসোলে ইউজার লিস্ট রিফ্রেশ করুন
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

// PATCH /admin/users/:id/lock   body: {"until": "2026-12-10T18:00:00Z"}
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

// DELETE /admin/users/:id/lock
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

// PATCH /admin/users/:id/role   body: {"role": "seller"}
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
