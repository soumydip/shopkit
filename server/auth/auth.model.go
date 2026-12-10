package auth

import (
	"io"
	"time"
	"uuid"
)

type UserRole string

const (
	RoleCustomer UserRole = "customer"
	RoleAdmin    UserRole = "admin"
	RoleSeller   UserRole = "seller"
)

type RegisterReq struct {
	Name     string  `json:"name"`
	Email    string  `json:"email"`
	Phone    *string `json:"phone"`
	Password string  `json:"password"`
	DeviceID string  `json:"device_id"`
}

type LoginReq struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	DeviceID string `json:"device_id"`
}
type GoogleProfile struct {
	Sub           string
	Email         string
	Name          string
	EmailVerified bool
}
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

type Session struct {
	ID        uuid.UUID `json:"id"`
	UserID    uuid.UUID `json:"user_id"`
	DeviceID  string    `json:"device_id"`
	IP        string    `json:"ip"`
	UserAgent string    `json:"user_agent"`
	CreatedAt time.Time `json:"created_at"`
}

type UpdateUserDetailsReq struct {
	Name           *string `json:"name"`
	Phone          *string `json:"phone"`
	ProfilePicture *string `json:"profile_picture"`
}

type UpdateUserPasswordReq struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

type ResetPasswordReq struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type UploadProfilePicReq struct {
	File io.Reader `json:"file"`
}

type ChangeEmailReq struct {
	Email    string `json:"email"`
	NewEmail string `json:"new_email"`
}

type LinkedIdentity struct {
	Provider       string    `json:"provider"`
	ProviderUserID string    `json:"provider_user_id"`
	CreatedAt      time.Time `json:"created_at"`
}

type ConnectedMethodsResponse struct {
	HasPassword bool             `json:"has_password"`
	Identities  []LinkedIdentity `json:"identities"`
}

type PendingOAuthLink struct {
	UserID         uuid.UUID `json:"user_id"`
	Provider       string    `json:"provider"`
	ProviderUserID string    `json:"provider_user_id"`
	Email          string    `json:"email"`
}