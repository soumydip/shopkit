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


// GetPasskeys lists passkeys registered to the authenticated user.
//
//	@Summary Get Passkeys
//	@Description Lists passkeys registered to the authenticated user.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/passkeys [get]
func (c *AuthController) GetPasskeys(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)
	items, err := c.service.ListPasskeys(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to fetch passkeys", err.Error())
		return
	}
	global.SendSuccess(ctx, http.StatusOK, "Passkeys retrieved", gin.H{"passkeys": items})
}

// DeletePasskey deletes a registered passkey after step-up verification.
//
//	@Summary Delete Passkey
//	@Description Deletes a registered passkey after step-up verification.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param id path string true "Passkey identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/passkeys/{id} [delete]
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

// BeginPasskeyRegister creates options for registering a passkey.
//
//	@Summary Begin Passkey Register
//	@Description Creates options for registering a passkey.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/passkeys/register/begin [post]
func (c *AuthController) BeginPasskeyRegister(ctx *gin.Context) {
	userID := ctx.MustGet("userID").(uuid.UUID)
	options, err := c.service.BeginPasskeyRegistration(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, err.Error())
		return
	}
	global.SendSuccess(ctx, http.StatusOK, "Passkey registration challenge created", options)
}

// FinishPasskeyRegister verifies and saves a new passkey credential.
//
//	@Summary Finish Passkey Register
//	@Description Verifies and saves a new passkey credential.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param request body object true "WebAuthn credential creation response"
//	@Param X-Passkey-Name header string false "Optional passkey device name"
//	@Success 201 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/passkeys/register/finish [post]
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

// BeginPasskeyLogin creates a challenge for discoverable passkey sign-in.
//
//	@Summary Begin Passkey Login
//	@Description Creates a challenge for discoverable passkey sign-in.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /auth/passkeys/login/begin [post]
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

// FinishPasskeyLogin verifies a passkey assertion and starts a session.
//
//	@Summary Finish Passkey Login
//	@Description Verifies a passkey assertion and starts a session.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param request body object true "WebAuthn credential assertion response"
//	@Param X-Passkey-Challenge header string true "Passkey login challenge ID"
//	@Param X-Device-ID header string false "Optional device identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /auth/passkeys/login/finish [post]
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
