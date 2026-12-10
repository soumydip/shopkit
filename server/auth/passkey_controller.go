package auth

import (
	"Shopkit/global"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"uuid"

	"github.com/gin-gonic/gin"
	"github.com/go-webauthn/webauthn/protocol"
	"github.com/jackc/pgx/v5"
)

// GET /api/v1/auth/passkeys
func (c *AuthController) GetPasskeys(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)
	items, err := c.service.ListPasskeys(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to fetch passkeys", err.Error())
		return
	}
	global.SendSuccess(ctx, http.StatusOK, "Passkeys retrieved", gin.H{"passkeys": items})
}

// DELETE /api/v1/auth/passkeys/:id (Passkey বা 2FA কোড দিয়ে ভেরিফাই করে রিমুভ করবে)
func (c *AuthController) DeletePasskey(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)
	passkeyID, err := uuid.Parse(ctx.Param("id"))
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid passkey ID")
		return
	}

	var stepUp StepUpVerificationReq
	_ = ctx.ShouldBindJSON(&stepUp)

	if err := c.service.VerifyStepUpAuth(ctx.Request.Context(), userID, stepUp); err != nil {
		global.SendError(ctx, http.StatusBadRequest, err.Error())
		return
	}

	if err := c.service.DeletePasskey(ctx.Request.Context(), userID, passkeyID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			global.SendError(ctx, http.StatusNotFound, "Passkey not found")
			return
		}
		global.SendError(ctx, http.StatusInternalServerError, "Failed to remove passkey", err.Error())
		return
	}

	if c.sseHub != nil {
		c.sseHub.PublishUserEvent(userID, "passkey.updated", gin.H{})
	}
	global.SendSuccess(ctx, http.StatusOK, "Passkey removed")
}

// POST /api/v1/auth/passkeys/register/begin
func (c *AuthController) BeginPasskeyRegister(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)
	options, err := c.service.BeginPasskeyRegistration(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, err.Error())
		return
	}
	global.SendSuccess(ctx, http.StatusOK, "Passkey registration challenge created", options)
}

// POST /api/v1/auth/passkeys/register/finish
func (c *AuthController) FinishPasskeyRegister(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)
	deviceName := ctx.GetHeader("X-Passkey-Name")

	rawBody, err := io.ReadAll(ctx.Request.Body)
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid request body")
		return
	}

	parsedResponse, err := protocol.ParseCredentialCreationResponseBody(bytes.NewReader(rawBody))
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid passkey attestation payload", err.Error())
		return
	}

	info, err := c.service.FinishPasskeyRegistration(ctx.Request.Context(), userID, deviceName, parsedResponse)
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, err.Error())
		return
	}

	if c.sseHub != nil {
		c.sseHub.PublishUserEvent(userID, "passkey.updated", gin.H{})
	}
	global.SendSuccess(ctx, http.StatusCreated, "Passkey registered successfully", info)
}

// POST /api/v1/auth/passkeys/login/begin (Public)
func (c *AuthController) BeginPasskeyLogin(ctx *gin.Context) {
	options, challengeID, err := c.service.BeginPasskeyLogin(ctx.Request.Context())
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, err.Error())
		return
	}
	global.SendSuccess(ctx, http.StatusOK, "Passkey login challenge created", gin.H{
		"challenge_id": challengeID,
		"options":      options,
	})
}

// POST /api/v1/auth/passkeys/login/finish (Public)
func (c *AuthController) FinishPasskeyLogin(ctx *gin.Context) {
	challengeID := ctx.GetHeader("X-Passkey-Challenge")
	if challengeID == "" {
		global.SendError(ctx, http.StatusBadRequest, "Missing passkey challenge header")
		return
	}

	rawBody, err := io.ReadAll(ctx.Request.Body)
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid request body")
		return
	}

	parsedResponse, err := protocol.ParseCredentialRequestResponseBody(bytes.NewReader(rawBody))
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid passkey assertion payload", err.Error())
		return
	}

	user, accessToken, refreshToken, err := c.service.FinishPasskeyLogin(
		ctx.Request.Context(),
		challengeID,
		parsedResponse,
		ctx.Request.UserAgent(),
		ctx.ClientIP(),
		ctx.GetHeader("X-Device-ID"),
	)
	if err != nil {
		global.SendError(ctx, http.StatusUnauthorized, err.Error())
		return
	}

	_ = json.RawMessage(rawBody)
	setRefreshTokenCookie(ctx, refreshToken)
	setAccessTokenCookie(ctx, accessToken)
	global.SendSuccess(ctx, http.StatusOK, "Login successful", gin.H{
		"user": gin.H{
			"id":    user.ID,
			"name":  user.Name,
			"email": user.Email,
			"phone": user.Phone,
			"role":  user.Role,
		},
	})
}
