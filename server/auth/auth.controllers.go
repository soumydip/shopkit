package auth

import (
	"Shopkit/global"
	"Shopkit/notification"
	"errors"
	"net/http"
	"uuid"

	"github.com/gin-gonic/gin"
)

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

type AuthController struct {
	service    *AuthService
	otpService *notification.OTPService
}

func NewAuthController(service *AuthService, otpService *notification.OTPService) *AuthController {
	return &AuthController{
		service:    service,
		otpService: otpService,
	}
}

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
		global.SendError(ctx, http.StatusInternalServerError, "Failed to check email verification", err.Error())
		return
	}
	if !isverified {
		global.SendError(ctx, http.StatusUnauthorized, "Email is not verified")
		return
	}

	user, AccessToken, refreshToken, err := c.service.LoginUser(
		ctx.Request.Context(),
		req,
		ctx.Request.UserAgent(),
		ctx.ClientIP(),
	)
	if err != nil {
		if errors.Is(err, ErrInvalidCredentials) {
			global.SendError(ctx, http.StatusUnauthorized, err.Error())
			return
		}
		if errors.Is(err, ErrAccountDisabled) {
			global.SendError(ctx, http.StatusForbidden, err.Error())
			return
		}
		global.SendError(ctx, http.StatusInternalServerError, "Login failed due to server error")
		return
	}

	setRefreshTokenCookie(ctx, refreshToken)
	setAccessTokenCookie(ctx, AccessToken)

	resData := gin.H{
		"user": gin.H{
			"id":    user.ID,
			"name":  user.Name,
			"email": user.Email,
			"phone": user.Phone,
			"role":  user.Role,
		},
	}

	global.SendSuccess(ctx, http.StatusOK, "Login successful", resData)
}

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
