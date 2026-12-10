package notification

import (
	"Shopkit/global"
	"context"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
)

type OTPController struct {
	otpService   *OTPService
	emailChecker interface {
		IsNewEmail(context.Context, string) (bool, error)
	}
}

func NewOTPController(otpService *OTPService, emailChecker ...interface {
	IsNewEmail(context.Context, string) (bool, error)
}) *OTPController {
	ctrl := &OTPController{otpService: otpService}
	if len(emailChecker) > 0 {
		ctrl.emailChecker = emailChecker[0]
	}
	return ctrl
}

type SendOTPReq struct {
	Email string `json:"email"`
}

type VerifyOTPReq struct {
	Email string `json:"email"`
	OTP   string `json:"otp"`
}

func (ctrl *OTPController) sendOTPByPurpose(ctx *gin.Context, purpose OTPPurpose) {
	var req SendOTPReq
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid request body", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(ctx, http.StatusUnprocessableEntity, "Validation failed", err)
		return
	}

	if purpose == PurposeRegister {
		if ctrl.emailChecker == nil {
			global.SendError(ctx, http.StatusInternalServerError, "Email checker is not configured")
			return
		}
		isNew, err := ctrl.emailChecker.IsNewEmail(ctx.Request.Context(), req.Email)
		if err != nil {
			global.SendError(ctx, http.StatusInternalServerError, "Failed to check email", err.Error())
			return
		}
		if !isNew {
			global.SendError(ctx, http.StatusBadRequest, "Email is already registered", nil)
			return
		}
	}

	otp, err := ctrl.otpService.GenerateAndStoreOTP(ctx.Request.Context(), purpose, req.Email)
	if err != nil {
		switch {
		case errors.Is(err, ErrOTPCooldown):
			global.SendError(ctx, http.StatusTooManyRequests, "Please wait 60 seconds before requesting a new OTP")
		case errors.Is(err, ErrOTPMaxAttempts):
			global.SendError(ctx, http.StatusTooManyRequests, "Too many invalid attempts, please try again later")
		default:
			global.SendError(ctx, http.StatusInternalServerError, "Failed to generate OTP")
		}
		return
	}

	global.SendSuccess(ctx, http.StatusOK, "OTP sent successfully", gin.H{
		"otp": otp,
	})
}

func (ctrl *OTPController) verifyOTPByPurpose(ctx *gin.Context, purpose OTPPurpose) {
	var req VerifyOTPReq
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid request body", err.Error())
		return
	}

	if err := req.Validate(); err != nil {
		global.SendError(ctx, http.StatusUnprocessableEntity, "Validation failed", err)
		return
	}

	if err := ctrl.otpService.VerifyOTP(ctx.Request.Context(), purpose, req.Email, req.OTP); err != nil {
		switch {
		case errors.Is(err, ErrOTPExpired):
			global.SendError(ctx, http.StatusBadRequest, "OTP has expired or is invalid")
		case errors.Is(err, ErrOTPInvalid):
			global.SendError(ctx, http.StatusBadRequest, "Invalid OTP, please try again")
		case errors.Is(err, ErrOTPMaxAttempts):
			global.SendError(ctx, http.StatusTooManyRequests, "Too many invalid OTP attempts, please request a new OTP")
		default:
			global.SendError(ctx, http.StatusInternalServerError, "Failed to verify OTP")
		}
		return
	}

	global.SendSuccess(ctx, http.StatusOK, "OTP verified successfully")
}

func (ctrl *OTPController) SendRegisterOTP(ctx *gin.Context) {

	ctrl.sendOTPByPurpose(ctx, PurposeRegister)
}

func (ctrl *OTPController) VerifyRegisterOTP(ctx *gin.Context) {
	ctrl.verifyOTPByPurpose(ctx, PurposeRegister)

}

func (ctrl *OTPController) SendResetPasswordOTP(ctx *gin.Context) {
	ctrl.sendOTPByPurpose(ctx, PurposeResetPassword)
}

func (ctrl *OTPController) VerifyResetPasswordOTP(ctx *gin.Context) {
	ctrl.verifyOTPByPurpose(ctx, PurposeResetPassword)
}

func (ctrl *OTPController) SendEmailChangeOTP(ctx *gin.Context) {
	ctrl.sendOTPByPurpose(ctx, EmailChange)
}

func (ctrl *OTPController) VerifyEmailChangeOTP(ctx *gin.Context) {
	ctrl.verifyOTPByPurpose(ctx, EmailChange)
}

