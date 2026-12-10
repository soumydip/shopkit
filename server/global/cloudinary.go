package global

import (
	"context"
	"fmt"
	"io"
	"net/url"
	"os"
	"path"
	"regexp"
	"strings"
	"sync"

	"github.com/cloudinary/cloudinary-go/v2"
	"github.com/cloudinary/cloudinary-go/v2/api/uploader"
)

var cloudinaryVersionRegex = regexp.MustCompile(`^v\d+$`)

// CloudinaryService provides operations for cloudinary.
//
type CloudinaryService struct {
	cld *cloudinary.Cloudinary
}

// NewCloudinaryService creates cloudinary service.
//
func NewCloudinaryService() (*CloudinaryService, error) {
	if cldURL := strings.TrimSpace(os.Getenv("CLOUDINARY_URL")); cldURL != "" {
		cld, err := cloudinary.NewFromURL(cldURL)
		if err != nil {
			return nil, fmt.Errorf("failed to init cloudinary from URL: %w", err)
		}
		cld.Config.URL.Secure = true
		return &CloudinaryService{cld: cld}, nil
	}

	cloudName := strings.TrimSpace(os.Getenv("CLOUDINARY_CLOUD_NAME"))
	apiKey := strings.TrimSpace(os.Getenv("CLOUDINARY_API_KEY"))
	apiSecret := strings.TrimSpace(os.Getenv("CLOUDINARY_API_SECRET"))

	if cloudName == "" || apiKey == "" || apiSecret == "" {
		return nil, fmt.Errorf("cloudinary credentials are missing in environment variables")
	}

	cld, err := cloudinary.NewFromParams(cloudName, apiKey, apiSecret)
	if err != nil {
		return nil, fmt.Errorf("failed to init cloudinary from params: %w", err)
	}
	cld.Config.URL.Secure = true

	return &CloudinaryService{cld: cld}, nil
}

// UploadImage uploads one image to Cloudinary and returns its secure URL.
//
func (s *CloudinaryService) UploadImage(ctx context.Context, file io.Reader, folder string) (string, error) {
	if folder == "" {
		folder = "shopkit/products"
	}

	resp, err := s.cld.Upload.Upload(ctx, file, uploader.UploadParams{
		Folder:         folder,
		ResourceType:   "image",
		Transformation: "c_limit,w_1400,h_1400,q_auto:good",
	})
	if err != nil {
		return "", fmt.Errorf("cloudinary upload failed: %w", err)
	}
	if resp == nil {
		return "", fmt.Errorf("cloudinary returned empty response")
	}
	if resp.Error.Message != "" {
		return "", fmt.Errorf("cloudinary API error: %s", resp.Error.Message)
	}
	if resp.SecureURL != "" {
		return resp.SecureURL, nil
	}
	if resp.URL != "" {
		return resp.URL, nil
	}

	return "", fmt.Errorf("cloudinary returned empty URL")
}

// DeleteImage deletes image.
//
func (s *CloudinaryService) DeleteImage(ctx context.Context, publicID string) error {
	publicID = strings.TrimSpace(publicID)
	if publicID == "" {
		return nil
	}

	// If the publicID is a full URL, extract the actual public ID from it
	if strings.HasPrefix(publicID, "http://") || strings.HasPrefix(publicID, "https://") {
		extracted, err := ExtractCloudinaryPublicID(publicID)
		if err != nil {
			return err
		}
		publicID = extracted
	}

	resp, err := s.cld.Upload.Destroy(ctx, uploader.DestroyParams{
		PublicID:     publicID,
		ResourceType: "image",
	})
	if err != nil {
		return fmt.Errorf("cloudinary delete failed: %w", err)
	}
	if resp != nil && resp.Error.Message != "" {
		return fmt.Errorf("cloudinary delete API error: %s", resp.Error.Message)
	}

	return nil
}

// DeleteImageByURL deletes image by url.
//
func (s *CloudinaryService) DeleteImageByURL(ctx context.Context, imageURL string) error {
	publicID, err := ExtractCloudinaryPublicID(imageURL)
	if err != nil {
		return err
	}
	return s.DeleteImage(ctx, publicID)
}

// ExtractCloudinaryPublicID extracts cloudinary public id.
//
func ExtractCloudinaryPublicID(imageURL string) (string, error) {
	parsedURL, err := url.Parse(imageURL)
	if err != nil {
		return "", fmt.Errorf("invalid Cloudinary image URL: %w", err)
	}

	parts := strings.Split(strings.Trim(parsedURL.Path, "/"), "/")
	uploadIndex := -1
	for i := 0; i+1 < len(parts); i++ {
		if parts[i] == "image" && parts[i+1] == "upload" {
			uploadIndex = i + 2
			break
		}
	}
	if uploadIndex < 0 {
		return "", fmt.Errorf("invalid Cloudinary image URL: upload path not found")
	}

	publicIDStart := -1
	for i := uploadIndex; i < len(parts); i++ {
		if cloudinaryVersionRegex.MatchString(parts[i]) {
			publicIDStart = i + 1
			break
		}
	}
	if publicIDStart < 0 || publicIDStart >= len(parts) {
		return "", fmt.Errorf("invalid Cloudinary image URL: version or public ID not found")
	}

	publicID := strings.TrimSuffix(strings.Join(parts[publicIDStart:], "/"), path.Ext(parts[len(parts)-1]))
	return publicID, nil
}

// uploadResult represents upload result data.
//
type uploadResult struct {
	index int
	url   string
	err   error
}

// UploadImagesParallel uploads images concurrently and returns their secure URLs.
//
func (s *CloudinaryService) UploadImagesParallel(ctx context.Context, files []io.Reader, folder string) ([]string, error) {
	if len(files) == 0 {
		return []string{}, nil
	}

	results := make([]string, len(files))
	resCh := make(chan uploadResult, len(files))

	var wg sync.WaitGroup
	sem := make(chan struct{}, 5) // max 5 concurrent uploads

	for i, f := range files {
		wg.Add(1)
		go func(idx int, reader io.Reader) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			uploadedURL, err := s.UploadImage(ctx, reader, folder)
			resCh <- uploadResult{index: idx, url: uploadedURL, err: err}
		}(i, f)
	}

	wg.Wait()
	close(resCh)

	var firstErr error
	for res := range resCh {
		if res.err != nil {
			if firstErr == nil {
				firstErr = res.err
			}
			continue
		}
		results[res.index] = res.url
	}

	// If any upload failed, delete all successfully uploaded images to avoid orphaned files
	if firstErr != nil {
		for _, u := range results {
			if u != "" {
				_ = s.DeleteImageByURL(context.Background(), u)
			}
		}
		return nil, firstErr
	}

	return results, nil
}



// UploadProfileImage uploads a profile image to Cloudinary.
//
func (s *CloudinaryService) UploadProfileImage(ctx context.Context, file io.Reader) (string, error) {
	return s.UploadImage(ctx, file, "shopkit/profile")
}

// DeleteProfileImage deletes profile image.
//
func (s *CloudinaryService) DeleteProfileImage(ctx context.Context, publicID string) error {
	return s.DeleteImage(ctx, publicID)
}