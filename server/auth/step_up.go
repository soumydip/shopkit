package auth
import (
	"Shopkit/global"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"uuid"

	"github.com/gin-gonic/gin"
	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/jackc/pgx/v5"
)


// StepUpVerificationReq contains credentials for additional account verification.
//
type StepUpVerificationReq struct {
	MFACode            string          `json:"mfa_code,omitempty"`
	PasskeyChallengeID string          `json:"passkey_challenge_id,omitempty"`
	PasskeyAssertion   json.RawMessage `json:"passkey_assertion,omitempty"`
}

// StepUpMethodsStatus describes the additional verification methods available to a user.
//
type StepUpMethodsStatus struct {
	RequiresStepUp bool `json:"requires_step_up"`
	HasTOTP        bool `json:"has_totp"`
	HasPasskey     bool `json:"has_passkey"`
}

// GetUserStepUpMethods retrieves user step up methods.
//
func (s *AuthService) GetUserStepUpMethods(ctx context.Context, userID uuid.UUID) (*StepUpMethodsStatus, error) {
	mfaStatus, err := s.GetMFAStatus(ctx, userID)
	if err != nil {
		return nil, err
	}
	passkeys, err := s.ListPasskeys(ctx, userID)
	if err != nil {
		return nil, err
	}

	hasTOTP := mfaStatus != nil && mfaStatus.IsEnabled
	hasPasskey := len(passkeys) > 0

	return &StepUpMethodsStatus{
		RequiresStepUp: hasTOTP || hasPasskey,
		HasTOTP:        hasTOTP,
		HasPasskey:     hasPasskey,
	}, nil
}

// BeginStepUpPasskeyVerification begins step up passkey verification.
//
func (s *AuthService) BeginStepUpPasskeyVerification(ctx context.Context, userID uuid.UUID) (*protocol.CredentialAssertion, string, error) {
	wUser, err := s.loadWebAuthnUser(ctx, userID)
	if err != nil {
		return nil, "", fmt.Errorf("failed to load user: %w", err)
	}
	if len(wUser.credentials) == 0 {
		return nil, "", fmt.Errorf("no passkeys registered for this account")
	}

	// Restrict the challenge to passkeys registered to this user.
	allowed := make([]protocol.CredentialDescriptor, 0, len(wUser.credentials))
	for _, cred := range wUser.credentials {
		allowed = append(allowed, cred.Descriptor())
	}

	options, sessionData, err := s.webauthn.BeginLogin(
		wUser,
		webauthn.WithAllowedCredentials(allowed),
	)
	if err != nil {
		return nil, "", fmt.Errorf("failed to begin passkey verification: %w", err)
	}

	sessionData.UserID = wUser.WebAuthnID()

	challengeID, err := randomToken()
	if err != nil {
		return nil, "", err
	}

	raw, err := json.Marshal(sessionData)
	if err != nil {
		return nil, "", err
	}
	if err := s.rdb.Set(ctx, "passkey:stepup:"+challengeID, raw, 5*time.Minute).Err(); err != nil {
		return nil, "", err
	}

	return options, challengeID, nil
}

// FinishStepUpPasskeyVerification finishes step up passkey verification.
//
func (s *AuthService) FinishStepUpPasskeyVerification(ctx context.Context, userID uuid.UUID, challengeID string, parsedResponse *protocol.ParsedCredentialAssertionData) error {
	raw, err := s.rdb.GetDel(ctx, "passkey:stepup:"+strings.TrimSpace(challengeID)).Result()
	if err != nil {
		return fmt.Errorf("passkey verification challenge expired or invalid")
	}

	var sessionData webauthn.SessionData
	if err := json.Unmarshal([]byte(raw), &sessionData); err != nil {
		return err
	}

	wUser, err := s.loadWebAuthnUser(ctx, userID)
	if err != nil {
		return err
	}
	if len(wUser.credentials) == 0 {
		return fmt.Errorf("no passkeys registered for this account")
	}

	if !bytes.Equal(sessionData.UserID, wUser.WebAuthnID()) {
		return fmt.Errorf("passkey challenge does not match this user")
	}

	credential, err := s.webauthn.ValidateLogin(wUser, sessionData, parsedResponse)
	if err != nil {
		return fmt.Errorf("passkey verification failed: %w", err)
	}

	_, _ = s.db.Exec(ctx, `
		UPDATE user_passkeys
		SET sign_count = $1, last_used_at = NOW()
		WHERE credential_id = $2 AND user_id = $3
	`, credential.Authenticator.SignCount, credential.ID, userID)

	return nil
}

// VerifyStepUpAuth verifies step up auth.
//
func (s *AuthService) VerifyStepUpAuth(ctx context.Context, userID uuid.UUID, stepUp StepUpVerificationReq) error {
	methods, err := s.GetUserStepUpMethods(ctx, userID)
	if err != nil {
		return fmt.Errorf("failed to check security methods: %w", err)
	}

	// No additional verification is required when the account has no configured step-up method.
	if !methods.RequiresStepUp {
		return nil
	}

	// Verify with a passkey when one is available and supplied.
	if methods.HasPasskey && strings.TrimSpace(stepUp.PasskeyChallengeID) != "" && len(stepUp.PasskeyAssertion) > 0 {
		parsedResponse, err := protocol.ParseCredentialRequestResponseBody(strings.NewReader(string(stepUp.PasskeyAssertion)))
		if err != nil {
			return fmt.Errorf("invalid passkey verification payload")
		}
		return s.FinishStepUpPasskeyVerification(ctx, userID, stepUp.PasskeyChallengeID, parsedResponse)
	}

	// Otherwise, verify with an authenticator or backup code.
	if methods.HasTOTP && strings.TrimSpace(stepUp.MFACode) != "" {
		valid, err := s.VerifyMFACode(ctx, userID, stepUp.MFACode)
		if err != nil {
			return err
		}
		if !valid {
			return fmt.Errorf("invalid authenticator or backup code")
		}
		return nil
	}

	return fmt.Errorf("security verification required: please verify with your authenticator code or passkey")
}

// CheckStepUpMethods reports which additional verification methods are configured for an email.
//
//	@Summary Check Step Up Methods
//	@Description Reports which additional verification methods are configured for an email.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param request body object true "Email address to check"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /auth/step-up/methods [post]
func (c *AuthController) CheckStepUpMethods(ctx *gin.Context) {
	var req struct {
		Email string `json:"email" binding:"required,email"`
	}
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Valid email is required")
		return
	}

	email := strings.ToLower(strings.TrimSpace(req.Email))
	var userID uuid.UUID
	err := c.service.db.QueryRow(ctx.Request.Context(),
		`SELECT id FROM users WHERE email = $1 AND deleted_at IS NULL`, email,
	).Scan(&userID)
	if err != nil {
		global.SendSuccess(ctx, http.StatusOK, "Checked", StepUpMethodsStatus{})
		return
	}

	methods, err := c.service.GetUserStepUpMethods(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to check security methods")
		return
	}

	global.SendSuccess(ctx, http.StatusOK, "Security methods checked", methods)
}

// BeginStepUpPasskey creates a passkey verification challenge for an account.
//
//	@Summary Begin Step Up Passkey
//	@Description Creates a passkey verification challenge for an account.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param request body object false "Email address for public verification"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /auth/step-up/passkey/begin [post]
//	@Router /auth/step-up/protected/passkey/begin [post]
//	@Security CookieAuth
func (c *AuthController) BeginStepUpPasskey(ctx *gin.Context) {
	var userID uuid.UUID

	if rawID, exists := ctx.Get("userID"); exists {
		userID = rawID.(uuid.UUID)
	} else {
		var req struct {
			Email string `json:"email" binding:"required,email"`
		}
		if err := ctx.ShouldBindJSON(&req); err != nil {
			global.SendError(ctx, http.StatusBadRequest, "Email is required")
			return
		}
		email := strings.ToLower(strings.TrimSpace(req.Email))
		err := c.service.db.QueryRow(ctx.Request.Context(),
			`SELECT id FROM users WHERE email = $1 AND deleted_at IS NULL`, email,
		).Scan(&userID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				global.SendError(ctx, http.StatusNotFound, "Account not found")
				return
			}
			global.SendError(ctx, http.StatusInternalServerError, "Failed to find account")
			return
		}
	}

	options, challengeID, err := c.service.BeginStepUpPasskeyVerification(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusBadRequest, err.Error())
		return
	}

	global.SendSuccess(ctx, http.StatusOK, "Passkey challenge created", gin.H{
		"challenge_id": challengeID,
		"options":      options,
	})
}
