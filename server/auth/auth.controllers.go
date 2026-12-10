package auth
import (
	"Shopkit/global"
	"Shopkit/notification"
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"time"
	"uuid"

	"github.com/gin-gonic/gin"
)


const oauthCookie = "oauth_state"

// setRefreshTokenCookie sets the refresh token cookie.
//
func setRefreshTokenCookie(ctx *gin.Context, refreshToken string) {
	isProd := gin.Mode() == gin.ReleaseMode

	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(
		"refresh_token",
		refreshToken,
		7*24*3600, // 7 days
		"/",
		"",
		isProd,
		true,
	)
}

// setAccessTokenCookie sets the access token cookie.
//
func setAccessTokenCookie(ctx *gin.Context, accessToken string) {
	isProd := gin.Mode() == gin.ReleaseMode

	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(
		"access_token",
		accessToken,
		20*60, // 20 minutes
		"/",
		"",
		isProd,
		true,
	)
}

// EventPublisher publishes realtime events for a user.
//
type EventPublisher interface {
	PublishUserEvent(userID uuid.UUID, eventType string, payload any)
}
// AuthController handles HTTP requests for auth.
//
type AuthController struct {
	service        *AuthService
	otpService     *notification.OTPService
	googleService  *GoogleService
	frontendURL    string
	uploadServices *global.CloudinaryService
	sseHub         EventPublisher
}

// NewAuthController creates an authentication controller and initializes its upload service.
//
func NewAuthController(
	service *AuthService,
	otpService *notification.OTPService,
	googleService *GoogleService,
	frontendURL string,
) *AuthController {
	uploadServices, _ := global.NewCloudinaryService()
	return &AuthController{
		service:        service,
		otpService:     otpService,
		googleService:  googleService,
		frontendURL:    strings.TrimRight(frontendURL, "/"),
		uploadServices: uploadServices,
	}
}

// oauthFailRedirect redirects to the frontend with an OAuth error.
//
func (c *AuthController) oauthFailRedirect(ctx *gin.Context, code string) {
	ctx.Redirect(http.StatusFound, c.frontendURL+"/login?error="+url.QueryEscape(code))
}

// Register creates an account after email verification and starts a session.
//
//	@Summary Register
//	@Description Creates an account after email verification and starts a session.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param request body RegisterReq true "Registration request"
//	@Success 201 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /auth/register [post]
func (c *AuthController) Register(ctx *gin.Context) {
	var req RegisterReq
	req.DeviceID = ctx.GetHeader("X-Device-ID")
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}

	if err := req.RegisterValidetor(); err != nil {
		global.SendError(ctx, http.StatusUnprocessableEntity, "Validation failed", err)
		return
	}

	reqCtx := ctx.Request.Context()

	isVerified, err := c.otpService.IsOTPVerified(reqCtx, notification.PurposeRegister, req.Email)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to check OTP verification", err.Error())
		return
	}
	if !isVerified {
		global.SendError(ctx, http.StatusUnauthorized, "Email is not verified via OTP")
		return
	}

	user, err := c.service.RegisterUser(reqCtx, req)
	if err != nil {
		if errors.Is(err, ErrEmailExists) {
			global.SendError(ctx, http.StatusConflict, "Email address already in use")
			return
		}
		if errors.Is(err, ErrPhoneExists) {
			global.SendError(ctx, http.StatusConflict, "Phone number already in use")
			return
		}
		global.SendError(ctx, http.StatusInternalServerError, "Failed to register user")
		return
	}

	_ = c.otpService.ClearVerification(reqCtx, notification.PurposeRegister, req.Email)

	AccessToken, refreshToken, err := c.service.createSession(
		reqCtx,
		user.ID,
		user.Role,
		ctx.Request.UserAgent(),
		ctx.ClientIP(),
		req.DeviceID,
	)
	if err != nil {
		global.SendSuccess(ctx, http.StatusCreated, "Account created, please login", gin.H{
			"user": gin.H{
				"id":    user.ID,
				"name":  user.Name,
				"email": user.Email,
				"phone": user.Phone,
				"role":  user.Role,
			},
		})
		return
	}

	setRefreshTokenCookie(ctx, refreshToken)
	setAccessTokenCookie(ctx, AccessToken)

	global.SendSuccess(ctx, http.StatusCreated, "Account created successfully", gin.H{
		"user": gin.H{
			"id":    user.ID,
			"name":  user.Name,
			"email": user.Email,
			"phone": user.Phone,
			"role":  user.Role,
		},
	})
}

// Login authenticates credentials and returns a session or an MFA challenge.
//
//	@Summary Login
//	@Description Authenticates credentials and returns a session or an MFA challenge.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param request body LoginReq true "Login credentials"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /auth/login [post]
func (c *AuthController) Login(ctx *gin.Context) {
	var req LoginReq
	req.DeviceID = ctx.GetHeader("X-Device-ID")
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}

	if err := req.LoginValidetor(); err != nil {
		global.SendError(ctx, http.StatusUnprocessableEntity, "Validation failed", err)
		return
	}

	isverified, err := c.service.IsEmailVerified(ctx.Request.Context(), req.Email)
	if err != nil {
		if errors.Is(err, ErrEmailNotFound) {
			global.SendError(ctx, http.StatusNotFound, "Email not found")
			return
		}
		if errors.Is(err, ErrOAuthLoginRequired) {
			global.SendError(ctx, http.StatusBadRequest, err.Error())
			return
		}
		global.SendError(ctx, http.StatusInternalServerError, "Failed to check email verification", err.Error())
		return
	}
	if !isverified {
		global.SendError(ctx, http.StatusUnauthorized, "Email is not verified")
		return
	}

	outcome, err := c.service.LoginUser(ctx.Request.Context(), req, ctx.Request.UserAgent(), ctx.ClientIP())
	if err != nil {
		if errors.Is(err, ErrInvalidCredentials) {
			global.SendError(ctx, http.StatusUnauthorized, err.Error())
			return
		}
		if errors.Is(err, ErrAccountDisabled) {
			global.SendError(ctx, http.StatusForbidden, err.Error())
			return
		}
		if errors.Is(err, ErrAccountBlocked) {
			global.SendError(ctx, http.StatusForbidden, err.Error())
			return
		}
		if errors.Is(err, ErrOAuthLoginRequired) {
			global.SendError(ctx, http.StatusBadRequest, err.Error())
			return
		}
		global.SendError(ctx, http.StatusInternalServerError, "Login failed due to server error")
		return
	}

	// Return an MFA challenge without setting session cookies when 2FA is enabled.
	if outcome.Requires2FA {
		global.SendSuccess(ctx, http.StatusOK, "Two-factor verification required", gin.H{
			"requires_2fa": true,
			"mfa_token":    outcome.MFAToken,
		})
		return
	}

	// Set session cookies and return user data when 2FA is disabled.
	setRefreshTokenCookie(ctx, outcome.RefreshToken)
	setAccessTokenCookie(ctx, outcome.AccessToken)

	resData := gin.H{
		"requires_2fa": false,
		"user": gin.H{
			"id":    outcome.User.ID,
			"name":  outcome.User.Name,
			"email": outcome.User.Email,
			"phone": outcome.User.Phone,
			"role":  outcome.User.Role,
		},
	}

	global.SendSuccess(ctx, http.StatusOK, "Login successful", resData)
}

// setOAuthStateCookie sets the OAuth state cookie.
//
func setOAuthStateCookie(ctx *gin.Context, value string, maxAge int) {
	isProd := gin.Mode() == gin.ReleaseMode

	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(
		oauthCookie,
		value,
		maxAge,
		"/api/v1/auth/OAuth/google",
		"",
		isProd,
		true,
	)
}

// GoogleLogin starts Google OAuth sign-in and returns the authorization URL.
//
//	@Summary Google Login
//	@Description Starts Google OAuth sign-in and returns the authorization URL.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /auth/OAuth/google [post]
func (c *AuthController) GoogleLogin(ctx *gin.Context) {
	if c.googleService == nil {
		global.SendError(ctx, http.StatusServiceUnavailable, "Google login is currently disabled")
		return
	}

	authURL, state, err := c.googleService.AuthURL(ctx.Request.Context())
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to initiate Google login")
		return
	}

	setOAuthStateCookie(ctx, state, int(oauthStateTTL.Seconds()))
	global.SendSuccess(ctx, http.StatusOK, "Google OAuth URL generated", gin.H{
		"url": authURL,
	})
}

// GoogleCallback handles the Google OAuth callback and redirects to the frontend.
//
//	@Summary Google Callback
//	@Description Handles the Google OAuth callback and redirects to the frontend.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param state query string false "OAuth state"
//	@Param code query string false "Authorization code"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /auth/OAuth/google/callback [get]
func (c *AuthController) GoogleCallback(ctx *gin.Context) {
	if c.googleService == nil {
		c.oauthFailRedirect(ctx, "disabled")
		return
	}

	cookieState, _ := ctx.Cookie(oauthCookie)
	setOAuthStateCookie(ctx, "", -1)

	if ctx.Query("error") != "" {
		c.oauthFailRedirect(ctx, "cancelled")
		return
	}

	state := ctx.Query("state")
	code := ctx.Query("code")

	if targetUserID, err := c.service.ConsumeOAuthLinkState(ctx.Request.Context(), state); err == nil {
		profile, err := c.googleService.VerifyOAuthProfile(ctx.Request.Context(), state, cookieState, code)
		if err != nil {
			ctx.Redirect(http.StatusFound, c.frontendURL+"/profile/security?link_error=invalid_state")
			return
		}

		linkToken, err := c.service.SavePendingOAuthLink(ctx.Request.Context(), PendingOAuthLink{
			UserID:         targetUserID,
			Provider:       "google",
			ProviderUserID: profile.Sub,
			Email:          profile.Email,
		})
		if err != nil {
			ctx.Redirect(http.StatusFound, c.frontendURL+"/profile/security?link_error=server_error")
			return
		}

		redirectURL := fmt.Sprintf(
			"%s/profile/security?link_token=%s&link_email=%s",
			c.frontendURL,
			url.QueryEscape(linkToken),
			url.QueryEscape(profile.Email),
		)
		ctx.Redirect(http.StatusFound, redirectURL)
		return
	}

	outcome, err := c.googleService.Login(
		ctx.Request.Context(),
		state,
		cookieState,
		code,
		ctx.Request.UserAgent(),
		ctx.ClientIP(),
		ctx.Request.Header.Get("X-Device-ID"),
	)
	if err != nil {
		switch {
		case errors.Is(err, ErrGoogleInvalidState):
			c.oauthFailRedirect(ctx, "invalid_state")
		case errors.Is(err, ErrAccountBlocked):
			c.oauthFailRedirect(ctx, "blocked")
		case errors.Is(err, ErrAccountDisabled):
			c.oauthFailRedirect(ctx, "disabled")
		case errors.Is(err, ErrEmailNotVerified):
			c.oauthFailRedirect(ctx, "email_not_verified")
		case errors.Is(err, ErrInvalidCredentials):
			c.oauthFailRedirect(ctx, "link_failed")
		default:
			c.oauthFailRedirect(ctx, "failed")
		}
		return
	}

	if outcome.Requires2FA {
		redirectURL := fmt.Sprintf(
			"%s/login?mfa_token=%s",
			c.frontendURL,
			url.QueryEscape(outcome.MFAToken),
		)
		ctx.Redirect(http.StatusFound, redirectURL)
		return
	}

	setRefreshTokenCookie(ctx, outcome.RefreshToken)
	setAccessTokenCookie(ctx, outcome.AccessToken)
	ctx.Redirect(http.StatusFound, c.frontendURL+"/")
}

// GetProfile returns the authenticated user profile.
//
//	@Summary Get Profile
//	@Description Returns the authenticated user profile.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/me [get]
func (c *AuthController) GetProfile(ctx *gin.Context) {
	rawUserID, exists := ctx.Get("userID")
	if !exists {
		global.SendError(ctx, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}

	userID := rawUserID.(uuid.UUID)
	userData, err := c.service.GetOwnProfile(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to fetch user profile", err.Error())
		return
	}

	global.SendSuccess(ctx, http.StatusOK, "User profile fetched successfully", userData)
}

// LogoutAll revokes all sessions for the authenticated user.
//
//	@Summary Logout All
//	@Description Revokes all sessions for the authenticated user.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/logout-all [post]
func (ctrl *AuthController) LogoutAll(c *gin.Context) {
	rawUserID, exists := c.Get("userID")
	if !exists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}

	userID := rawUserID.(uuid.UUID)

	if err := ctrl.service.RevokeAllUserSessions(c.Request.Context(), userID); err != nil {
		global.SendError(c, http.StatusInternalServerError, "All sessions revoke failed: "+err.Error())
		return
	}

	c.SetCookie("refresh_token", "", -1, "/", "", false, true)
	global.SendSuccess(c, http.StatusOK, "All sessions revoked successfully")
}

// Logout revokes the current session and clears authentication cookies.
//
//	@Summary Logout
//	@Description Revokes the current session and clears authentication cookies.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/logout [post]
func (ctrl *AuthController) Logout(c *gin.Context) {
	rawSessionID, exists := c.Get("sessionID")
	if !exists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: session ID not found in context")
		return
	}

	sessionID := rawSessionID.(uuid.UUID)

	if err := ctrl.service.RevokeSession(c.Request.Context(), sessionID); err != nil {
		global.SendError(c, http.StatusInternalServerError, "Session revoke failed: "+err.Error())
		return
	}

	c.SetCookie("refresh_token", "", -1, "/", "", false, true)
	c.SetCookie("access_token", "", -1, "/", "", false, true)
	global.SendSuccess(c, http.StatusOK, "Session revoked successfully")
}

// ResetPassword resets a password after email OTP and step-up verification.
//
//	@Summary Reset Password
//	@Description Resets a password after email OTP and step-up verification.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param request body object true "Password reset and verification data"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Router /auth/reset-password [post]
func (ctrl *AuthController) ResetPassword(c *gin.Context) {
	var req struct {
		ResetPasswordReq
		StepUpVerificationReq
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.ValidateResetPassword(); err != nil {
		global.SendError(c, http.StatusUnprocessableEntity, "Validation failed", err)
		return
	}

	isVerified, err := ctrl.otpService.IsOTPVerified(c.Request.Context(), notification.PurposeResetPassword, req.Email)
	if err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to check OTP verification", err.Error())
		return
	}
	if !isVerified {
		global.SendError(c, http.StatusUnauthorized, "Email is not verified via OTP")
		return
	}

	if err := ctrl.service.ResetUserPassword(c.Request.Context(), req.Email, req.Password, req.StepUpVerificationReq); err != nil {
		global.SendError(c, http.StatusBadRequest, err.Error())
		return
	}

	_ = ctrl.otpService.ClearVerification(c.Request.Context(), notification.PurposeResetPassword, req.Email)
	global.SendSuccess(c, http.StatusOK, "Password reset successfully")
}

// ChangePassword changes the authenticated user password.
//
//	@Summary Change Password
//	@Description Changes the authenticated user password.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param request body UpdateUserPasswordReq true "Password change request"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/change-password [put]
func (ctrl *AuthController) ChangePassword(c *gin.Context) {
	var req UpdateUserPasswordReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.ChangePasswordValidetor(); err != nil {
		global.SendError(c, http.StatusUnprocessableEntity, "Validation failed", err)
		return
	}

	rawUserID, exists := c.Get("userID")
	if !exists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	userID := rawUserID.(uuid.UUID)

	if err := ctrl.service.UpdateUserPassword(c.Request.Context(), userID, req); err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to update user password", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "Password updated successfully")
}

// UpdateProfile updates the authenticated user profile.
//
//	@Summary Update Profile
//	@Description Updates the authenticated user profile.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param request body UpdateUserDetailsReq true "Profile update request"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/update-profile [patch]
func (ctrl *AuthController) UpdateProfile(c *gin.Context) {
	var req UpdateUserDetailsReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, err.Error())
		return
	}
	if err := req.UpdateProfileValidetor(); err != nil {
		global.SendError(c, http.StatusUnprocessableEntity, err.Error(), err)
		return
	}

	rawUserID, exists := c.Get("userID")
	if !exists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	userID, ok := rawUserID.(uuid.UUID)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Invalid user ID format")
		return
	}

	if req.Phone != nil {
		trimmed := strings.TrimSpace(*req.Phone)
		if trimmed == "" {
			req.Phone = nil
		} else {
			req.Phone = &trimmed
		}
	}

	if req.Phone != nil {
		isAvailable, err := ctrl.service.IsNewPhone(c.Request.Context(), *req.Phone, userID)
		if err != nil {
			global.SendError(c, http.StatusInternalServerError, "Failed to check phone number", err.Error())
			return
		}
		if !isAvailable {
			global.SendError(c, http.StatusConflict, "Phone number is already in use")
			return
		}
	}

	updateUserData, err := ctrl.service.UpdateUserProfile(c.Request.Context(), userID, req)
	if err != nil {
		if errors.Is(err, ErrPhoneExists) {
			global.SendError(c, http.StatusConflict, "Phone number is already in use")
			return
		}
		global.SendError(c, http.StatusInternalServerError, "Failed to update user details", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "Profile updated successfully", updateUserData)
}

// GetAllSessions lists active sessions for the authenticated user.
//
//	@Summary Get All Sessions
//	@Description Lists active sessions for the authenticated user.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/sessions [get]
func (ctrl *AuthController) GetAllSessions(c *gin.Context) {
	rawUserID, exists := c.Get("userID")
	if !exists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	userID := rawUserID.(uuid.UUID)

	var currentSessionID string
	if rawSessionID, ok := c.Get("sessionID"); ok {
		if sid, valid := rawSessionID.(uuid.UUID); valid {
			currentSessionID = sid.String()
		}
	}

	sessions, err := ctrl.service.GetAllSessions(c.Request.Context(), userID)
	if err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to get user sessions", err.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "Sessions retrieved successfully", gin.H{
		"sessions":           sessions,
		"current_session_id": currentSessionID,
	})
}

// DeleteParticulerSession revokes one session belonging to the authenticated user.
//
//	@Summary Delete Particuler Session
//	@Description Revokes one session belonging to the authenticated user.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Param session_id path string true "Session identifier"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/sessions/{session_id} [delete]
func (ctrl *AuthController) DeleteParticulerSession(c *gin.Context) {
	deleteSessionId := c.Param("session_id")
	if deleteSessionId == "" {
		global.SendError(c, http.StatusBadRequest, "Session ID is required")
		return
	}
	rawUserID, exists := c.Get("userID")
	if !exists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	userID := rawUserID.(uuid.UUID)

	sessionID, err := uuid.Parse(deleteSessionId)
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid session ID")
		return
	}

	if err := ctrl.service.DeleteParticularSession(c.Request.Context(), sessionID, userID); err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to delete user session", err.Error())
		return
	}

	if ctrl.sseHub != nil {
		if ctrl.sseHub != nil {
			ctrl.sseHub.PublishUserEvent(userID, "session.revoked", gin.H{
				"revoked_session_id": sessionID.String(),
			})
		}
	}

	global.SendSuccess(c, http.StatusOK, "Session deleted successfully")
}

// DeleteAllOtheerSessions revokes all sessions except the current session.
//
//	@Summary Delete All Otheer Sessions
//	@Description Revokes all sessions except the current session.
//	@Tags Authentication
//	@Accept json
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/sessions [delete]
func (ctrl *AuthController) DeleteAllOtheerSessions(c *gin.Context) {
	rawUserID, userExists := c.Get("userID")
	if !userExists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	sessionId, sessionExists := c.Get("sessionID")
	if !sessionExists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: session ID not found in context")
		return
	}
	userID := rawUserID.(uuid.UUID)
	sessionID := sessionId.(uuid.UUID)

	if err := ctrl.service.DeleteAllOthersSessions(c.Request.Context(), userID, sessionID); err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to delete other sessions", err.Error())
		return
	}

	if ctrl.sseHub != nil {
		if ctrl.sseHub != nil {
			ctrl.sseHub.PublishUserEvent(userID, "session.revoked", gin.H{
				"except_session_id": sessionID.String(),
			})
		}
	}

	global.SendSuccess(c, http.StatusOK, "Other sessions deleted successfully")
}

// UpdateAvatar uploads and sets the authenticated user profile image.
//
//	@Summary Update Avatar
//	@Description Uploads and sets the authenticated user profile image.
//	@Tags Authentication
//	@Accept multipart/form-data
//	@Produce json
//	@Param avatar formData file true "Profile avatar image"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/update-avatar [patch]
func (ctrl *AuthController) UpdateAvatar(c *gin.Context) {
	rawUserID, exists := c.Get("userID")
	if !exists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	userID, ok := rawUserID.(uuid.UUID)
	if !ok {
		global.SendError(c, http.StatusUnauthorized, "Invalid user ID format")
		return
	}

	if ctrl.uploadServices == nil {
		global.SendError(c, http.StatusServiceUnavailable, "Image upload service is currently unavailable")
		return
	}

	fileHeader, err := c.FormFile("avatar")
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Avatar image is required", err.Error())
		return
	}

	if fileHeader.Size > 2<<20 {
		global.SendError(c, http.StatusBadRequest, "Image size must be under 2MB")
		return
	}

	ext := strings.ToLower(filepath.Ext(fileHeader.Filename))
	if ext != ".jpg" && ext != ".jpeg" && ext != ".png" && ext != ".webp" {
		global.SendError(c, http.StatusBadRequest, "Only JPG, PNG, and WebP images are allowed")
		return
	}

	file, err := fileHeader.Open()
	if err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to open uploaded file", err.Error())
		return
	}
	defer file.Close()

	reqCtx := c.Request.Context()

	type oldAvatarResult struct {
		url *string
		err error
	}
	oldAvatarCh := make(chan oldAvatarResult, 1)

	go func() {
		url, err := ctrl.service.GetUserAvatarURL(reqCtx, userID)
		oldAvatarCh <- oldAvatarResult{url: url, err: err}
	}()

	newAvatarURL, uploadErr := ctrl.uploadServices.UploadProfileImage(reqCtx, file)
	oldRes := <-oldAvatarCh

	if uploadErr != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to upload profile image", uploadErr.Error())
		return
	}

	if oldRes.err != nil {
		go func(url string) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = ctrl.uploadServices.DeleteProfileImage(bgCtx, url)
		}(newAvatarURL)

		if errors.Is(oldRes.err, ErrUserNotFound) {
			global.SendError(c, http.StatusNotFound, "User not found")
			return
		}
		global.SendError(c, http.StatusInternalServerError, "Failed to fetch user profile", oldRes.err.Error())
		return
	}

	if err := ctrl.service.UpdateUserAvatarURL(reqCtx, userID, newAvatarURL); err != nil {
		go func(url string) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = ctrl.uploadServices.DeleteProfileImage(bgCtx, url)
		}(newAvatarURL)

		global.SendError(c, http.StatusInternalServerError, "Failed to update profile in database", err.Error())
		return
	}

	if oldRes.url != nil && *oldRes.url != "" && *oldRes.url != newAvatarURL {
		oldURL := *oldRes.url
		go func(targetURL string) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			_ = ctrl.uploadServices.DeleteProfileImage(bgCtx, targetURL)
		}(oldURL)
	}

	global.SendSuccess(c, http.StatusOK, "Profile image updated successfully", gin.H{
		"avatarUrl": newAvatarURL,
	})
}

// ChangeEmail changes email after OTP and step-up verification.
//
//	@Summary Change Email
//	@Description Changes email after OTP and step-up verification.
//	@Tags Authentication
//	@Accept multipart/form-data
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/change-email [put]
func (ctrl *AuthController) ChangeEmail(c *gin.Context) {
	var req struct {
		ChangeEmailReq
		StepUpVerificationReq
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request body", err.Error())
		return
	}

	if err := req.ValidateChangeEmail(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	userID, exists := c.Get("userID")
	if !exists {
		global.SendError(c, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}

	isAvailable, err := ctrl.service.IsNewEmail(c.Request.Context(), req.NewEmail)
	if err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to check email availability", err.Error())
		return
	}
	if !isAvailable {
		global.SendError(c, http.StatusConflict, "Email is already in use")
		return
	}

	isVerified, err := ctrl.otpService.IsOTPVerified(c.Request.Context(), notification.EmailChange, req.NewEmail)
	if err != nil {
		global.SendError(c, http.StatusInternalServerError, "Failed to check OTP verification", err.Error())
		return
	}
	if !isVerified {
		global.SendError(c, http.StatusUnauthorized, "New email is not verified")
		return
	}

	if err := ctrl.service.UpdateUserEmail(c.Request.Context(), userID.(uuid.UUID), req.NewEmail, req.StepUpVerificationReq); err != nil {
		global.SendError(c, http.StatusBadRequest, err.Error())
		return
	}

	_ = ctrl.otpService.ClearVerification(c.Request.Context(), notification.EmailChange, req.NewEmail)
	global.SendSuccess(c, http.StatusOK, "Email updated successfully", nil)
}
// GetConnectedIdentities lists identity providers linked to the authenticated user.
//
//	@Summary Get Connected Identities
//	@Description Lists identity providers linked to the authenticated user.
//	@Tags Authentication
//	@Accept multipart/form-data
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/identities [get]
func (c *AuthController) GetConnectedIdentities(ctx *gin.Context) {
	rawUserID, exists := ctx.Get("userID")
	if !exists {
		global.SendError(ctx, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	userID := rawUserID.(uuid.UUID)

	data, err := c.service.GetConnectedMethods(ctx.Request.Context(), userID)
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to load connected accounts", err.Error())
		return
	}

	global.SendSuccess(ctx, http.StatusOK, "Connected accounts retrieved successfully", data)
}

// InitiateGoogleLink starts Google OAuth account linking.
//
//	@Summary Initiate Google Link
//	@Description Starts Google OAuth account linking.
//	@Tags Authentication
//	@Accept multipart/form-data
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/link/google [get]
func (c *AuthController) InitiateGoogleLink(ctx *gin.Context) {
	if c.googleService == nil {
		global.SendError(ctx, http.StatusServiceUnavailable, "Google login is currently disabled")
		return
	}

	rawUserID, exists := ctx.Get("userID")
	if !exists {
		global.SendError(ctx, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	userID := rawUserID.(uuid.UUID)

	authURL, state, err := c.googleService.AuthURL(ctx.Request.Context())
	if err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to initiate Google linking")
		return
	}

	if err := c.service.SaveOAuthLinkState(ctx.Request.Context(), state, userID); err != nil {
		global.SendError(ctx, http.StatusInternalServerError, "Failed to save link state")
		return
	}

	setOAuthStateCookie(ctx, state, int(oauthStateTTL.Seconds()))
	global.SendSuccess(ctx, http.StatusOK, "Google linking URL generated", gin.H{
		"url": authURL,
	})
}

// ConfirmOAuthLink confirms and saves a pending Google account link.
//
//	@Summary Confirm OAuth Link
//	@Description Confirms and saves a pending Google account link.
//	@Tags Authentication
//	@Accept multipart/form-data
//	@Produce json
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/link/confirm [post]
func (c *AuthController) ConfirmOAuthLink(ctx *gin.Context) {
	rawUserID, exists := ctx.Get("userID")
	if !exists {
		global.SendError(ctx, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	userID := rawUserID.(uuid.UUID)

	var req struct {
		LinkToken string `json:"link_token" binding:"required"`
	}
	if err := ctx.ShouldBindJSON(&req); err != nil {
		global.SendError(ctx, http.StatusBadRequest, "Link token is required")
		return
	}

	pending, err := c.service.ConsumePendingOAuthLink(ctx.Request.Context(), req.LinkToken)
	if err != nil || pending.UserID != userID {
		global.SendError(ctx, http.StatusBadRequest, "Link confirmation expired or invalid")
		return
	}

	if err := c.service.LinkOAuthProvider(ctx.Request.Context(), userID, pending.Provider, pending.ProviderUserID); err != nil {
		global.SendError(ctx, http.StatusConflict, err.Error())
		return
	}

	if c.sseHub != nil {
		c.sseHub.PublishUserEvent(userID, "identity.updated", gin.H{
			"provider": pending.Provider,
			"action":   "linked",
		})
	}

	global.SendSuccess(ctx, http.StatusOK, "Google account linked successfully")
}

// UnlinkProvider removes a linked identity provider.
//
//	@Summary Unlink Provider
//	@Description Removes a linked identity provider.
//	@Tags Authentication
//	@Accept multipart/form-data
//	@Produce json
//	@Param provider path string true "Identity provider"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /auth/link/{provider} [delete]
func (c *AuthController) UnlinkProvider(ctx *gin.Context) {
	rawUserID, exists := ctx.Get("userID")
	if !exists {
		global.SendError(ctx, http.StatusUnauthorized, "Unauthorized: user ID not found in context")
		return
	}
	userID := rawUserID.(uuid.UUID)

	provider := strings.ToLower(strings.TrimSpace(ctx.Param("provider")))
	if provider == "" {
		global.SendError(ctx, http.StatusBadRequest, "Provider is required")
		return
	}

	if err := c.service.UnlinkOAuthProvider(ctx.Request.Context(), userID, provider); err != nil {
		global.SendError(ctx, http.StatusBadRequest, err.Error())
		return
	}

	if c.sseHub != nil {
		c.sseHub.PublishUserEvent(userID, "identity.updated", gin.H{
			"provider": provider,
			"action":   "unlinked",
		})
	}

	global.SendSuccess(ctx, http.StatusOK, "Account unlinked successfully")
}
