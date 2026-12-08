package global

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func SetAuthCookies(c *gin.Context, accessToken, refreshToken string) {
	isProd := gin.Mode() == gin.ReleaseMode
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie("access_token", accessToken, 15*60, "/", "", isProd, true)
	if refreshToken != "" {
		c.SetCookie("refresh_token", refreshToken, 7*24*3600, "/", "", isProd, true)
	}
}

func ClearAuthCookies(c *gin.Context) {
	isProd := gin.Mode() == gin.ReleaseMode
	c.SetSameSite(http.SameSiteLaxMode)

	c.SetCookie("access_token", "", -1, "/", "", isProd, true)
	c.SetCookie("refresh_token", "", -1, "/", "", isProd, true)
}
