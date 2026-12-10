package global

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"uuid"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

var ErrUserBlocked = errors.New("account is blocked by admin")

// SessionInfo contains details about session.
//
type SessionInfo struct {
	UserID          uuid.UUID
	SessionID       uuid.UUID
	Role            string
	NewRefreshToken string
}

// AuthProvider exposes authentication operations required by middleware.
//
type AuthProvider interface {
	VerifyAccessToken(tokenStr string) (*SessionInfo, error)
	IsSessionRevoked(ctx context.Context, sessionID uuid.UUID) (bool, error)
	IsUserBlocked(ctx context.Context, userID uuid.UUID) (bool, error)
	RefreshSession(ctx context.Context, rawRefreshToken string) (string, *SessionInfo, error)
}

// ClearRefreshCookie clears refresh cookie.
//
func ClearRefreshCookie(c *gin.Context) {
	isProd := gin.Mode() == gin.ReleaseMode
	c.SetSameSite(http.SameSiteLaxMode)	
	c.SetCookie("refresh_token", "", -1, "/", "", isProd, true)
}

// AuthMiddleware returns middleware that authenticates requests and refreshes sessions.
//
func AuthMiddleware(provider AuthProvider) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx := c.Request.Context()

		tokenStr, _ := c.Cookie("access_token")
		if tokenStr == "" {
			authHeader := c.GetHeader("Authorization")
			if strings.HasPrefix(authHeader, "Bearer ") {
				tokenStr = strings.TrimPrefix(authHeader, "Bearer ")
			}
		}

		if tokenStr != "" {
			info, err := provider.VerifyAccessToken(tokenStr)
			if err == nil {
				revoked, err := provider.IsSessionRevoked(ctx, info.SessionID)
				if err != nil {
					SendError(c, http.StatusInternalServerError, "Failed to verify session status")
					c.Abort()
					return
				}
				if revoked {
					ClearAuthCookies(c)
					SendError(c, http.StatusUnauthorized, "Session expired, please login again")
					c.Abort()
					return
				}

				blocked, err := provider.IsUserBlocked(ctx, info.UserID)
				if err != nil {
					SendError(c, http.StatusInternalServerError, "Failed to verify account status")
					c.Abort()
					return
				}
				if blocked {
					ClearAuthCookies(c)
					SendError(c, http.StatusForbidden, "Your account has been suspended by admin")
					c.Abort()
					return
				}

				c.Set("userID", info.UserID)
				c.Set("sessionID", info.SessionID)
				c.Set("role", info.Role)
				c.Next()
				return
			}

			if !errors.Is(err, jwt.ErrTokenExpired) {
				ClearAuthCookies(c)
				SendError(c, http.StatusUnauthorized, "Invalid access token")
				c.Abort()
				return
			}
		}

		// access Token expire set new access Token
		rawRefreshToken, err := c.Cookie("refresh_token")
		if err != nil || rawRefreshToken == "" {
			SendError(c, http.StatusUnauthorized, "Unauthorized: login required")
			c.Abort()
			return
		}

		newAccessToken, sessionInfo, err := provider.RefreshSession(ctx, rawRefreshToken)
		if err != nil {
			ClearAuthCookies(c)
			if errors.Is(err, ErrUserBlocked) {
				SendError(c, http.StatusForbidden, "Your account has been suspended by admin")
			} else {
				SendError(c, http.StatusUnauthorized, "Session expired, please login again")
			}
			c.Abort()
			return
		}
		SetAuthCookies(c, newAccessToken, sessionInfo.NewRefreshToken)

		c.Set("userID", sessionInfo.UserID)
		c.Set("sessionID", sessionInfo.SessionID)
		c.Set("role", sessionInfo.Role)
		c.Next()
	}
}

// RequireRole requires role.
//
func RequireRole(allowedRoles ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		rawRole, exists := c.Get("role")
		if !exists {
			SendError(c, http.StatusUnauthorized, "Unauthorized: role not found in context")
			c.Abort()
			return
		}

		userRole, ok := rawRole.(string)
		if !ok || userRole == "" {
			SendError(c, http.StatusForbidden, "Invalid role format")
			c.Abort()
			return
		}

		for _, allowed := range allowedRoles {
			if userRole == allowed {
				c.Next()
				return
			}
		}

		SendError(c, http.StatusForbidden, "Forbidden: you do not have permission to access this resource")
		c.Abort()
	}
}
