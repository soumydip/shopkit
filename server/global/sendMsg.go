package global

import "github.com/gin-gonic/gin"

type ErrorResponse struct {
	OK      bool   `json:"ok"`
	Message string `json:"message"`
	Errors  any    `json:"errors,omitempty"`
}

type SuccessResponse struct {
	OK      bool   `json:"ok"`
	Message string `json:"message"`
	Data    any    `json:"data,omitempty"`
}

func SendError(c *gin.Context, status int, message string, errs ...any) {
	res := ErrorResponse{
		OK:      false,
		Message: message,
	}
	if len(errs) > 0 && errs[0] != nil {
		res.Errors = errs[0]
	}
	c.JSON(status, res)
}

func SendSuccess(c *gin.Context, status int, message string, data ...any) {
	res := SuccessResponse{
		OK:      true,
		Message: message,
	}
	if len(data) > 0 && data[0] != nil {
		res.Data = data[0]
	}
	c.JSON(status, res)
}
