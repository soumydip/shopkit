package users

import (
	"Shopkit/auth"
	"time"
	"uuid"

	validation "github.com/go-ozzo/ozzo-validation/v4"
)

// AdminUser represents admin user data.
//
type AdminUser struct {
	ID         uuid.UUID     `json:"id"`
	Name       string        `json:"name"`
	Email      string        `json:"email"`
	Role       auth.UserRole `json:"role"`
	IsBlocked  bool          `json:"is_blocked"`
	LockUntil  *time.Time    `json:"lock_until,omitempty"`
	OrderCount int           `json:"order_count"`
	TotalSpent float64       `json:"total_spent"`
	CreatedAt  time.Time     `json:"created_at"`
}

// ---------- requests ----------

// BlockUserReq represents a request for block user.
//
type BlockUserReq struct {
	IsBlocked *bool `json:"is_blocked"` // *bool: false (unblock) so nil is not treated as an empty value
}

// LockUserReq represents a request for lock user.
//
type LockUserReq struct {
	Until time.Time `json:"until"`
}

// UpdateRoleReq represents a request for update role.
//
type UpdateRoleReq struct {
	Role string `json:"role"`
}

// ListUsersParams represents list users params data.
//
type ListUsersParams struct {
	Limit   int    `form:"limit"`
	Cursor  string `form:"cursor"`
	SortBy  string `form:"sort_by"`
	Order   string `form:"order"`
	Search  string `form:"q"`
	Role    string `form:"role"`
	Blocked *bool  `form:"blocked"`
}

// ---------- responses ----------

// UsersPage represents users page data.
//
type UsersPage struct {
	Users      []AdminUser `json:"users"`
	NextCursor string      `json:"next_cursor,omitempty"`
	HasMore    bool        `json:"has_more"`
}

// cursor represents cursor data.
//
type cursor struct {
	SortBy string `json:"s"`
	Order  string `json:"o"`
	Value  string `json:"v"`
	ID     string `json:"i"`
}

// ---------- validation ----------

// ValidateListUsersParams validates list users params.
//
func ValidateListUsersParams(p ListUsersParams) error {
	return validation.ValidateStruct(&p,
		validation.Field(&p.Limit, validation.Min(1), validation.Max(30)),
		validation.Field(&p.SortBy, validation.In("name", "id", "created_at")),
		validation.Field(&p.Order, validation.In("asc", "desc")),
		validation.Field(&p.Role, validation.In("customer", "seller", "admin")),
		validation.Field(&p.Search, validation.Length(0, 100)),
	)
}

// ValidateBlockUserReq validates block user req.
//
func ValidateBlockUserReq(req BlockUserReq) error {
	return validation.ValidateStruct(&req,
		validation.Field(&req.IsBlocked, validation.NotNil),
	)
}

// ValidateLockUserReq validates lock user req.
//
func ValidateLockUserReq(req LockUserReq) error {
	return validation.ValidateStruct(&req,
		validation.Field(&req.Until,
			validation.Required,
			validation.Min(time.Now()).Error("must be in the future"),
		),
	)
}

// ValidateUpdateRoleReq validates update role req.
//
func ValidateUpdateRoleReq(req UpdateRoleReq) error {
	return validation.ValidateStruct(&req,
		validation.Field(&req.Role, validation.Required, validation.In("customer", "seller", "admin")),
	)
}
