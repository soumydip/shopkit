package product
import (
	"Shopkit/global"
	"context"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	validation "github.com/go-ozzo/ozzo-validation/v4"
	"github.com/go-ozzo/ozzo-validation/v4/is"
)


const (
	maxImageSize   = 5 << 20 // 5MB
	maxUploadFiles = 5
)

var allowedImageMIMEs = map[string]bool{
	"image/jpeg": true,
	"image/png":  true,
	"image/webp": true,
	"image/gif":  true,
}

// DeleteImageReq represents a request for delete image.
//
type DeleteImageReq struct {
	URL string `json:"url"`
}

// Validate checks the receiver fields and reports validation errors.
//
func (r DeleteImageReq) Validate() error {
	return validation.ValidateStruct(&r,
		validation.Field(&r.URL, validation.Required, is.URL),
	)
}

// UploadController handles HTTP requests for upload.
//
type UploadController struct {
	cld     *global.CloudinaryService
	deleter ImageDeleter
}

// NewUploadController creates upload controller.
//
func NewUploadController(cld *global.CloudinaryService, deleter ImageDeleter) *UploadController {
	return &UploadController{
		cld:     cld,
		deleter: deleter,
	}
}

// UploadImages uploads product images.
//
//	@Summary Upload Images
//	@Description Uploads product images.
//	@Tags Media
//	@Accept multipart/form-data
//	@Produce json
//	@Param images formData file true "Image files"
//	@Param type query string false "Upload destination type"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /manage/upload [post]
func (ctrl *UploadController) UploadImages(c *gin.Context) {
	uploadType := c.DefaultQuery("type", "product")
	folder := "shopkit/products"
	if uploadType == "category" {
		folder = "shopkit/categories"
	}

	form, err := c.MultipartForm()
	if err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid multipart form data", err.Error())
		return
	}

	files := form.File["images"]
	if len(files) == 0 {
		global.SendError(c, http.StatusBadRequest, "No images provided. Use 'images' field key")
		return
	}
	if len(files) > maxUploadFiles {
		global.SendError(c, http.StatusBadRequest, fmt.Sprintf("Maximum %d images allowed per request", maxUploadFiles))
		return
	}

	for _, fileHeader := range files {
		if fileHeader.Size > maxImageSize {
			global.SendError(c, http.StatusBadRequest, fmt.Sprintf("File '%s' exceeds 5MB limit", fileHeader.Filename))
			return
		}
		if err := validateImageContent(fileHeader); err != nil {
			global.SendError(c, http.StatusBadRequest, fmt.Sprintf("Invalid image '%s': %s", fileHeader.Filename, err.Error()))
			return
		}
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
	defer cancel()

	uploadedURLs := make([]string, len(files))
	var wg sync.WaitGroup
	var mu sync.Mutex
	var uploadErr error

	for i, fileHeader := range files {
		wg.Add(1)
		go func(idx int, fh *multipart.FileHeader) {
			defer wg.Done()

			file, err := fh.Open()
			if err != nil {
				mu.Lock()
				if uploadErr == nil {
					uploadErr = err
					cancel()
				}
				mu.Unlock()
				return
			}
			defer file.Close()

			secureURL, err := ctrl.cld.UploadImage(ctx, file, folder)
			if err != nil {
				mu.Lock()
				if uploadErr == nil {
					uploadErr = err
					cancel()
				}
				mu.Unlock()
				return
			}

			uploadedURLs[idx] = secureURL
		}(i, fileHeader)
	}

	wg.Wait()

	if uploadErr != nil {
		for _, u := range uploadedURLs {
			if u != "" && ctrl.deleter != nil {
				if pubID, err := global.ExtractCloudinaryPublicID(u); err == nil && pubID != "" {
					_ = ctrl.deleter(context.Background(), pubID)
				}
			}
		}
		global.SendError(c, http.StatusInternalServerError, "Failed to upload images to cloud", uploadErr.Error())
		return
	}

	global.SendSuccess(c, http.StatusOK, "Images uploaded successfully", gin.H{
		"urls": uploadedURLs,
	})
}

// DeleteImage deletes an uploaded product image.
//
//	@Summary Delete Image
//	@Description Deletes an uploaded product image.
//	@Tags Media
//	@Accept json
//	@Produce json
//	@Param request body DeleteImageReq true "Image URL to delete"
//	@Success 200 {object} global.SuccessResponse "Successful response"
//	@Failure 400 {object} global.ErrorResponse "Invalid request"
//	@Failure 401 {object} global.ErrorResponse "Authentication required or request unauthorized"
//	@Failure 500 {object} global.ErrorResponse "Internal server error"
//	@Security CookieAuth
//	@Router /manage/upload [delete]
func (ctrl *UploadController) DeleteImage(c *gin.Context) {
	var req DeleteImageReq
	if err := c.ShouldBindJSON(&req); err != nil {
		global.SendError(c, http.StatusBadRequest, "Invalid request payload", err.Error())
		return
	}
	if err := req.Validate(); err != nil {
		global.SendError(c, http.StatusBadRequest, "Validation failed", err.Error())
		return
	}

	publicID, err := global.ExtractCloudinaryPublicID(req.URL)
	if err != nil || publicID == "" {
		global.SendError(c, http.StatusBadRequest, "Invalid Cloudinary image URL")
		return
	}

	if !strings.HasPrefix(publicID, "shopkit/") {
		global.SendError(c, http.StatusForbidden, "You are not allowed to delete images outside shopkit directory")
		return
	}

	if ctrl.deleter != nil {
		if err := ctrl.deleter(c.Request.Context(), publicID); err != nil {
			global.SendError(c, http.StatusInternalServerError, "Failed to queue image deletion", err.Error())
			return
		}
	}

	global.SendSuccess(c, http.StatusOK, "Image scheduled for deletion", nil)
}

// validateImageContent validates image content.
//
func validateImageContent(fh *multipart.FileHeader) error {
	file, err := fh.Open()
	if err != nil {
		return err
	}
	defer file.Close()

	buf := make([]byte, 512)
	n, err := file.Read(buf)
	if err != nil && err != io.EOF {
		return err
	}

	mimeType := http.DetectContentType(buf[:n])
	if !allowedImageMIMEs[mimeType] {
		return fmt.Errorf("unsupported file type '%s' (only JPEG, PNG, WEBP, GIF allowed)", mimeType)
	}

	return nil
}
