package auth

import (
	"io"
	"time"
	"uuid"
)

// UserRole identifies an application user authorization role.
//
type UserRole string

const (
	RoleCustomer UserRole = "customer"
	RoleAdmin    UserRole = "admin"
	RoleSeller   UserRole = "seller"
)

// RegisterReq represents a request for register.
//
type RegisterReq struct {
	Name     string  `json:"name"`
	Email    string  `json:"email"`
	Phone    *string `json:"phone"`
	Password string  `json:"password"`
	DeviceID string  `json:"device_id"`
}

// LoginReq represents a request for login.
//
type LoginReq struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	DeviceID string `json:"device_id"`
}
// GoogleProfile represents google profile data.
//
type GoogleProfile struct {
	Sub           string
	Email         string
	Name          string
	EmailVerified bool
}
// User represents user data.
//
type User struct {
	ID              uuid.UUID `json:"id"`
	Name            string    `json:"name"`
	Email           string    `json:"email"`
	Phone           *string   `json:"phone"`
	PasswordHash    string    `json:"-"`
	IsBlocked       bool      `json:"-"`
	Role            UserRole  `json:"role"`
	ProfilePicture  *string   `json:"profile_picture"`
	IsEmailVerified bool      `json:"is_email_verified"`
	IsActive        bool      `json:"is_active"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

// Session represents session data.
//
type Session struct {
	ID        uuid.UUID `json:"id"`
	UserID    uuid.UUID `json:"user_id"`
	DeviceID  string    `json:"device_id"`
	IP        string    `json:"ip"`
	UserAgent string    `json:"user_agent"`
	CreatedAt time.Time `json:"created_at"`
}

// UpdateUserDetailsReq represents a request for update user details.
//
type UpdateUserDetailsReq struct {
	Name           *string `json:"name"`
	Phone          *string `json:"phone"`
	ProfilePicture *string `json:"profile_picture"`
}

// UpdateUserPasswordReq represents a request for update user password.
//
type UpdateUserPasswordReq struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

// ResetPasswordReq represents a request for reset password.
//
type ResetPasswordReq struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// UploadProfilePicReq represents a request for upload profile pic.
//
type UploadProfilePicReq struct {
	File io.Reader `json:"file"`
}

// ChangeEmailReq represents a request for change email.
//
type ChangeEmailReq struct {
	Email    string `json:"email"`
	NewEmail string `json:"new_email"`
}

// LinkedIdentity represents linked identity data.
//
type LinkedIdentity struct {
	Provider       string    `json:"provider"`
	ProviderUserID string    `json:"provider_user_id"`
	CreatedAt      time.Time `json:"created_at"`
}

// ConnectedMethodsResponse represents the response for connected methods.
//
type ConnectedMethodsResponse struct {
	HasPassword bool             `json:"has_password"`
	Identities  []LinkedIdentity `json:"identities"`
}

// PendingOAuthLink holds verified OAuth identity details until the user confirms the link.
//
type PendingOAuthLink struct {
	UserID         uuid.UUID `json:"user_id"`
	Provider       string    `json:"provider"`
	ProviderUserID string    `json:"provider_user_id"`
	Email          string    `json:"email"`
}