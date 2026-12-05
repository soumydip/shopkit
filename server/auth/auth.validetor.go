package auth

import (
	"regexp"

	validation "github.com/go-ozzo/ozzo-validation/v4"
	"github.com/go-ozzo/ozzo-validation/v4/is"
)

var indianPhoneRegex = regexp.MustCompile(`^[6-9]\d{9}$`)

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
