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

type SessionInfo struct {
	UserID    uuid.UUID
	SessionID uuid.UUID
	Role      string
}

type AuthProvider interface {
	VerifyAccessToken(tokenStr string) (*SessionInfo, error)
	IsSessionRevoked(ctx context.Context, sessionID uuid.UUID) (bool, error)
	RefreshSession(ctx context.Context, rawRefreshToken string) (string, *SessionInfo, error)
}

func AuthMiddleware(provider AuthProvider) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx := c.Request.Context()
		authHeader := c.GetHeader("Authorization")

		var tokenStr string
		if strings.HasPrefix(authHeader, "Bearer ") {
			tokenStr = strings.TrimPrefix(authHeader, "Bearer ")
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
					SendError(c, http.StatusUnauthorized, "Session expired, please login again")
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
				SendError(c, http.StatusUnauthorized, "Invalid access token")
				c.Abort()
				return
			}
		}

		rawRefreshToken, err := c.Cookie("refresh_token")
		if err != nil || rawRefreshToken == "" {
			SendError(c, http.StatusUnauthorized, "Unauthorized: login required")
			c.Abort()
			return
		}

		newAccessToken, sessionInfo, err := provider.RefreshSession(ctx, rawRefreshToken)
		if err != nil {
			isProd := gin.Mode() == gin.ReleaseMode
			c.SetSameSite(http.SameSiteLaxMode)
			c.SetCookie("refresh_token", "", -1, "/", "", isProd, true)
			SendError(c, http.StatusUnauthorized, "Session expired, please login again")
			c.Abort()
			return
		}

		c.Header("X-New-Access-Token", newAccessToken)

		c.Set("userID", sessionInfo.UserID)
		c.Set("sessionID", sessionInfo.SessionID)
		c.Set("role", sessionInfo.Role)
		c.Next()
	}
}

// RequireRole is a middleware that checks if the user has one of the allowed roles.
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
