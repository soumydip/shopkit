package notification

import (
	validation "github.com/go-ozzo/ozzo-validation/v4"
	"github.com/go-ozzo/ozzo-validation/v4/is"
)

func (r SendOTPReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.Email,
			validation.Required.Error("Email is required"),
			is.Email.Error("Please provide a valid email address"),
		),
	)
}
func (r VerifyOTPReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.Email,
			validation.Required.Error("Email is required"),
			is.Email.Error("Please provide a valid email address"),
		),
		validation.Field(&r.OTP,
			validation.Required.Error("OTP is required"),
			validation.Length(6, 6).Error("OTP must be 6 digits"),
		),
	)
}
