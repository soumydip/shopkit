package notification
import (
	"Shopkit/global"
	"context"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
)


// OTPController handles HTTP requests for otp.
//
type OTPController struct {
	otpService   *OTPService
	emailChecker interface {
		IsNewEmail(context.Context, string) (bool, error)
	}
}

// NewOTPController creates an OTP controller with its service and optional email checker.
//
func NewOTPController(otpService *OTPService, emailChecker ...interface {
	IsNewEmail(context.Context, string) (bool, error)
}) *OTPController {
	ctrl := &OTPController{otpService: otpService}
	if len(emailChecker) > 0 {
		ctrl.emailChecker = emailChecker[0]
	}
	return ctrl
}

// SendOTPReq represents a request for send otp.
//
type SendOTPReq struct {
	Email string `json:"email"`
}

// VerifyOTPReq represents a request for verify otp.
//
type VerifyOTPReq struct {
	Email string `json:"email"`
	OTP   string `json:"otp"`
}

// sendOTPByPurpose sends an OTP for the specified purpose.
//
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

// verifyOTPByPurpose verifies otpby purpose.
//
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

// SendRegisterOTP sends an email verification code for account registration.
//
//	@Summary Send Register OTP
//	@Description Sends an email verification code for account registration.
//	@Tags OTP
//	@Accept json
//	@Produce json
//	@Param request body SendOTPReq true "Registration email"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /otp/send-register [post]
func (ctrl *OTPController) SendRegisterOTP(ctx *gin.Context) {

	ctrl.sendOTPByPurpose(ctx, PurposeRegister)
}

// VerifyRegisterOTP verifies the registration email code.
//
//	@Summary Verify Register OTP
//	@Description Verifies the registration email code.
//	@Tags OTP
//	@Accept json
//	@Produce json
//	@Param request body VerifyOTPReq true "Registration email and OTP"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /otp/verify-register [post]
func (ctrl *OTPController) VerifyRegisterOTP(ctx *gin.Context) {
	ctrl.verifyOTPByPurpose(ctx, PurposeRegister)

}

// SendResetPasswordOTP sends a code to verify a password reset request.
//
//	@Summary Send Reset Password OTP
//	@Description Sends a code to verify a password reset request.
//	@Tags OTP
//	@Accept json
//	@Produce json
//	@Param request body SendOTPReq true "Password reset email"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /otp/send-reset-password [post]
func (ctrl *OTPController) SendResetPasswordOTP(ctx *gin.Context) {
	ctrl.sendOTPByPurpose(ctx, PurposeResetPassword)
}

// VerifyResetPasswordOTP verifies the password reset email code.
//
//	@Summary Verify Reset Password OTP
//	@Description Verifies the password reset email code.
//	@Tags OTP
//	@Accept json
//	@Produce json
//	@Param request body VerifyOTPReq true "Password reset email and OTP"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /otp/verify-reset-password [post]
func (ctrl *OTPController) VerifyResetPasswordOTP(ctx *gin.Context) {
	ctrl.verifyOTPByPurpose(ctx, PurposeResetPassword)
}

// SendEmailChangeOTP sends a verification code to the new email address.
//
//	@Summary Send Email Change OTP
//	@Description Sends a verification code to the new email address.
//	@Tags OTP
//	@Accept json
//	@Produce json
//	@Param request body SendOTPReq true "New email address"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /otp/send-email-change [post]
func (ctrl *OTPController) SendEmailChangeOTP(ctx *gin.Context) {
	ctrl.sendOTPByPurpose(ctx, EmailChange)
}

// VerifyEmailChangeOTP verifies the email change code for the authenticated user.
//
//	@Summary Verify Email Change OTP
//	@Description Verifies the email change code for the authenticated user.
//	@Tags OTP
//	@Accept json
//	@Produce json
//	@Param request body VerifyOTPReq true "New email address and OTP"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /otp/verify-email-change [post]
func (ctrl *OTPController) VerifyEmailChangeOTP(ctx *gin.Context) {
	ctrl.verifyOTPByPurpose(ctx, EmailChange)
}
