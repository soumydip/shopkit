package auth

import (
	"Shopkit/global"
	"net/http"
	"strings"
	"uuid"

	"github.com/gin-gonic/gin"
)

func (c *AuthController) GetMFAStatus(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)

	status, err := c.service.GetMFAStatus(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to get 2FA status", err.Error())
		return
	}
	global.SendSuccess(ctx, http.StatusOK, "2FA status retrieved", status)
}

// POST /api/v1/auth/2fa/setup
func (c *AuthController) SetupMFA(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)
	email := ctx.GetString("userEmail")

	res, err := c.service.SetupMFA(ctx.Request.Context(), userID, email)
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, err.Error())
		return
	}
	global.SendSuccess(ctx, http.StatusOK, "2FA setup initialized", res)
}

// POST /api/v1/auth/2fa/enable
func (c *AuthController) EnableMFA(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)

	var req struct {
		Code string `json:"code" binding:"required"`
	}
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Verification code is required")
		return
	}

	backupCodes, err := c.service.EnableMFA(ctx.Request.Context(), userID, req.Code)
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, err.Error())
		return
	}

	if c.sseHub != nil {
		c.sseHub.PublishUserEvent(userID, "mfa.updated", gin.H{"is_enabled": true})
	}

	global.SendSuccess(ctx, http.StatusOK, "Two-factor authentication enabled", gin.H{
		"backup_codes": backupCodes,
	})
}

// POST /api/v1/auth/2fa/disable (2FA কোড অথবা Passkey দিয়ে ভেরিফাই করে 2FA বন্ধ করবে)
func (c *AuthController) DisableMFA(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)

	var req struct {
		Code string `json:"code"`
		StepUpVerificationReq
	}
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid request payload")
		return
	}

	// Passkey দিয়ে ভেরিফাই করতে চাইলে
	if req.PasskeyChallengeID != "" && len(req.PasskeyAssertion) > 0 {
		if err := c.service.VerifyStepUpAuth(ctx.Request.Context(), userID, req.StepUpVerificationReq); err != nil {
			global.SendError(ctx, http.StatusBadRequest, err.Error())
			return
		}
		if _, err := c.service.db.Exec(ctx.Request.Context(), `DELETE FROM user_mfa WHERE user_id = $1`, userID); err != nil {
			global.SendError(ctx, http.StatusInternalServerError, "Failed to disable 2FA")
			return
		}
	} else {
		// নাহলে TOTP বা Backup Code চেক করবে
		code := strings.TrimSpace(req.Code)
		if code == "" {
			code = strings.TrimSpace(req.MFACode)
		}
		if code == "" {
			global.SendError(ctx, http.StatusBadRequest, "Authenticator code, backup code, or passkey is required")
			return
		}
		if err := c.service.DisableMFA(ctx.Request.Context(), userID, code); err != nil {
			global.SendError(ctx, http.StatusBadRequest, err.Error())
			return
		}
	}

	if c.sseHub != nil {
		c.sseHub.PublishUserEvent(userID, "mfa.updated", gin.H{"is_enabled": false})
	}

	global.SendSuccess(ctx, http.StatusOK, "Two-factor authentication disabled")
}

// POST /api/v1/auth/2fa/backup-codes/regenerate (2FA কোড অথবা Passkey দিয়ে নতুন ব্যাকআপ কোড তৈরি করবে)
func (c *AuthController) RegenerateMFABackupCodes(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)

	var req struct {
		Code string `json:"code"`
		StepUpVerificationReq
	}
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid request payload")
		return
	}

	// Passkey দিয়ে ভেরিফাই করতে চাইলে
	if req.PasskeyChallengeID != "" && len(req.PasskeyAssertion) > 0 {
		if err := c.service.VerifyStepUpAuth(ctx.Request.Context(), userID, req.StepUpVerificationReq); err != nil {
			global.SendError(ctx, http.StatusBadRequest, err.Error())
			return
		}
		plainCodes, hashedCodes, err := generateBackupCodes(8)
		if err != nil {
			global.SendError(ctx, http.StatusInternalServerError, "Failed to generate backup codes")
			return
		}
		_, err = c.service.db.Exec(ctx.Request.Context(), `
			UPDATE user_mfa SET backup_codes = $2, updated_at = NOW() WHERE user_id = $1
		`, userID, hashedCodes)
		if err != nil {
			global.SendError(ctx, http.StatusInternalServerError, "Failed to save backup codes")
			return
		}
		global.SendSuccess(ctx, http.StatusOK, "Backup codes regenerated", gin.H{
			"backup_codes": plainCodes,
		})
		return
	}

	// নাহলে TOTP কোড চেক করবে
	code := strings.TrimSpace(req.Code)
	if code == "" {
		code = strings.TrimSpace(req.MFACode)
	}
	if code == "" {
		global.SendError(ctx, http.StatusBadRequest, "Current 6-digit code or passkey is required")
		return
	}

	codes, err := c.service.RegenerateBackupCodes(ctx.Request.Context(), userID, code)
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, err.Error())
		return
	}
	global.SendSuccess(ctx, http.StatusOK, "Backup codes regenerated", gin.H{
		"backup_codes": codes,
	})
}

func (c *AuthController) VerifyMFALogin(ctx *gin.Context) {
	var req struct {
		MFAToken string `json:"mfa_token" binding:"required"`
		Code     string `json:"code" binding:"required"`
		DeviceID string `json:"device_id"`
	}
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "MFA token and code are required", err.Error())
		return
	}

	deviceID := strings.TrimSpace(ctx.GetHeader("X-Device-ID"))
	if deviceID == "" {
		deviceID = strings.TrimSpace(req.DeviceID)
	}

	userID, err := c.service.PeekMFALoginChallenge(ctx.Request.Context(), req.MFAToken)
	if err != nil {
		global.SendError(ctx, http.StatusUnauthorized, "2FA session expired, please sign in again")
		return
	}

	valid, err := c.service.VerifyMFACode(ctx.Request.Context(), userID, req.Code)
	if err != nil || !valid {
		global.SendError(ctx, http.StatusUnauthorized, "Invalid verification code")
		return
	}

	_, _ = c.service.ConsumeMFALoginChallenge(ctx.Request.Context(), req.MFAToken)

	user, err := c.service.GetOwnProfile(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to retrieve user", err.Error())
		return
	}

	accessToken, refreshToken, err := c.service.createSession(
		ctx.Request.Context(),
		userID,
		user.Role,
		ctx.Request.UserAgent(),
		ctx.ClientIP(),
		deviceID,
	)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to generate tokens", err.Error())
		return
	}

	setRefreshTokenCookie(ctx, refreshToken)
	setAccessTokenCookie(ctx, accessToken)
	global.SendSuccess(ctx, http.StatusOK, "Login successful", gin.H{"user": user})
}