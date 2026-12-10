package auth

import (
	"regexp"

	validation "github.com/go-ozzo/ozzo-validation/v4"
	"github.com/go-ozzo/ozzo-validation/v4/is"
)

var indianPhoneRegex = regexp.MustCompile(`^[6-9]\d{9}$`)

// RegisterValidetor registers validetor.
//
func (r RegisterReq) RegisterValidetor() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.Name,
			validation.Required.Error("Name must be provided"),
			validation.Length(2, 100).Error("Name must be between 2 and 100 characters"),
		),
		validation.Field(&r.Email,
			validation.Required.Error("Email is required"),
			is.Email.Error("Please provide a valid email address"),
		),
		validation.Field(&r.Phone,
			validation.Match(indianPhoneRegex).Error("Please provide a valid 10-digit phone number"),
		),
		validation.Field(&r.Password,
			validation.Required.Error("Password is required"),
			validation.Length(8, 72).Error("Password must be between 8 and 72 characters"),
			validation.Match(regexp.MustCompile(`[A-Z]`)).Error("Password must contain at least one uppercase letter"),
			validation.Match(regexp.MustCompile(`[a-z]`)).Error("Password must contain at least one lowercase letter"),
			validation.Match(regexp.MustCompile(`[0-9]`)).Error("Password must contain at least one digit"),
			validation.Match(regexp.MustCompile(`[!@#~$%^&*()+|_.,<>?/{}\-]`)).Error("Password must contain at least one special character"),
		),
	)
}

// LoginValidetor authenticates validetor.
//
func (r LoginReq) LoginValidetor() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.Email,
			validation.Required.Error("Email is required"),
			is.Email.Error("Please provide a valid email address"),
		),
		validation.Field(&r.Password,
			validation.Required.Error("Password is required"),
		),
	)
}

// ChangePasswordValidetor validates a password change request.
//
func (r UpdateUserPasswordReq) ChangePasswordValidetor() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.CurrentPassword,
			validation.Required.Error("Current password is required"),
		),
		validation.Field(&r.NewPassword,
			validation.Required.Error("New password is required"),
			validation.Length(8, 72).Error("New password must be between 8 and 72 characters"),
			validation.Match(regexp.MustCompile(`[A-Z]`)).Error("New password must contain at least one uppercase letter"),
			validation.Match(regexp.MustCompile(`[a-z]`)).Error("New password must contain at least one lowercase letter"),
			validation.Match(regexp.MustCompile(`[0-9]`)).Error("New password must contain at least one digit"),
			validation.Match(regexp.MustCompile(`[!@#~$%^&*()+|_.,<>?/{}\-]`)).Error("New password must contain at least one special character"),
		),
	)
}

// UpdateProfileValidetor updates profile validetor.
//
func (r UpdateUserDetailsReq) UpdateProfileValidetor() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.Name,
			validation.Required.Error("Name must be provided"),
			validation.Length(2, 100).Error("Name must be between 2 and 100 characters"),
		),

		validation.Field(&r.Phone,
			validation.Required.Error("Phone is required"),
			validation.Match(indianPhoneRegex).Error("Please provide a valid 10-digit phone number"),
		),
		validation.Field(&r.ProfilePicture, validation.NilOrNotEmpty.Error("Profile picture must be a valid URL"),
			validation.Match(regexp.MustCompile(`^https?://[^\s/$.?#].[^\s]*$`)).Error("Profile picture must be a valid URL"),
		),
	)
}

// ValidateResetPassword validates reset password.
//
func (r ResetPasswordReq) ValidateResetPassword() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.Email,
			validation.Required.Error("Email is required"),
			is.Email.Error("Please provide a valid email address"),
		),
		validation.Field(&r.Password,
			validation.Required.Error("Password is required"),
			validation.Length(8, 72).Error("Password must be between 8 and 72 characters"),
			validation.Match(regexp.MustCompile(`[A-Z]`)).Error("Password must contain at least one uppercase letter"),
			validation.Match(regexp.MustCompile(`[a-z]`)).Error("Password must contain at least one lowercase letter"),
			validation.Match(regexp.MustCompile(`[0-9]`)).Error("Password must contain at least one digit"),
			validation.Match(regexp.MustCompile(`[!@#~$%^&*()+|_.,<>?/{}\-]`)).Error("Password must contain at least one special character"),
		),
	)
}

// ValidateChangeEmail validates change email.
//
func (r ChangeEmailReq) ValidateChangeEmail() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.NewEmail,
			validation.Required.Error("New email is required"),
			is.Email.Error("Please provide a valid email address"),
		),
		validation.Field(&r.Email,
			validation.Required.Error("Current email is required"),
			is.Email.Error("Please provide a valid email address"),
		),
	)

}
