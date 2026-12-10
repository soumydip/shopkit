package notification

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

// OTPPurpose represents otppurpose data.
//
type OTPPurpose string

const (
	PurposeRegister      OTPPurpose = "register"
	PurposeLogin         OTPPurpose = "login"
	PurposeResetPassword OTPPurpose = "reset_password"
	EmailChange          OTPPurpose = "email_change"

	otpTTL         = 5 * time.Minute
	otpCooldownTTL = 60 * time.Second
	otpVerifiedTTL = 10 * time.Minute
	maxOTPAttempts = 5
)

var (
	ErrOTPCooldown    = errors.New("Please wait before requesting a new OTP")
	ErrOTPExpired     = errors.New("OTP has expired or is invalid")
	ErrOTPInvalid     = errors.New("Invalid OTP, please try again")
	ErrOTPMaxAttempts = errors.New("Too many invalid OTP attempts, please request a new OTP")
)

// otpRecord represents otp record data.
//
type otpRecord struct {
	Hash     string `json:"hash"`
	Attempts int    `json:"attempts"`
}

// OTPService provides operations for otp.
//
type OTPService struct {
	rdb       *redis.Client
	jwtSecret string
}

// NewOTPService creates otpservice.
//
func NewOTPService(rdb *redis.Client, jwtSecret string) *OTPService {
	return &OTPService{
		rdb:       rdb,
		jwtSecret: jwtSecret,
	}
}

// generateSixDigitOTP generates six digit otp.
//
func generateSixDigitOTP() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(900000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()+100000), nil
}

// HashOTP hashes otp.
//
func (s *OTPService) HashOTP(purpose OTPPurpose, identifier, rawOTP string) string {
	mac := hmac.New(sha256.New, []byte(s.jwtSecret))
	mac.Write(fmt.Appendf(nil, "%s:%s:%s", string(purpose), identifier, rawOTP))
	return hex.EncodeToString(mac.Sum(nil))
}

// GenerateAndStoreOTP generates and store otp.
//
func (s *OTPService) GenerateAndStoreOTP(ctx context.Context, purpose OTPPurpose, identifier string) (string, error) {
	cleanID := strings.TrimSpace(strings.ToLower(identifier))
	cooldownKey := fmt.Sprintf("otp_cooldown:%s:%s", purpose, cleanID)
	otpKey := fmt.Sprintf("otp:%s:%s", purpose, cleanID)
	verifiedKey := fmt.Sprintf("otp_verified:%s:%s", purpose, cleanID)

	exists, err := s.rdb.Exists(ctx, cooldownKey).Result()
	if err != nil {
		return "", fmt.Errorf("redis check failed: %w", err)
	}
	if exists > 0 {
		return "", ErrOTPCooldown
	}

	rawOTP, err := generateSixDigitOTP()
	if err != nil {
		return "", fmt.Errorf("failed to generate otp: %w", err)
	}

	record := otpRecord{
		Hash:     s.HashOTP(purpose, cleanID, rawOTP),
		Attempts: 0,
	}

	payload, err := json.Marshal(record)
	if err != nil {
		return "", err
	}

	pipe := s.rdb.Pipeline()
	pipe.Set(ctx, otpKey, payload, otpTTL)
	pipe.Set(ctx, cooldownKey, "1", otpCooldownTTL)
	pipe.Del(ctx, verifiedKey)
	if _, err := pipe.Exec(ctx); err != nil {
		return "", fmt.Errorf("failed to store otp in redis: %w", err)
	}

	return rawOTP, nil
}

// VerifyOTP verifies otp.
//
func (s *OTPService) VerifyOTP(ctx context.Context, purpose OTPPurpose, identifier, inputOTP string) error {
	cleanID := strings.TrimSpace(strings.ToLower(identifier))
	otpKey := fmt.Sprintf("otp:%s:%s", purpose, cleanID)
	verifiedKey := fmt.Sprintf("otp_verified:%s:%s", purpose, cleanID)

	val, err := s.rdb.Get(ctx, otpKey).Result()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return ErrOTPExpired
		}
		return fmt.Errorf("redis get error: %w", err)
	}

	var record otpRecord
	if err := json.Unmarshal([]byte(val), &record); err != nil {
		return err
	}

	if record.Attempts >= maxOTPAttempts {
		_ = s.rdb.Del(ctx, otpKey).Err()
		return ErrOTPMaxAttempts
	}

	expectedHash := s.HashOTP(purpose, cleanID, strings.TrimSpace(inputOTP))

	if subtle.ConstantTimeCompare([]byte(record.Hash), []byte(expectedHash)) != 1 {
		record.Attempts++
		if record.Attempts >= maxOTPAttempts {
			_ = s.rdb.Del(ctx, otpKey).Err()
			return ErrOTPMaxAttempts
		}

		updated, _ := json.Marshal(record)
		_ = s.rdb.Set(ctx, otpKey, updated, redis.KeepTTL).Err()
		return ErrOTPInvalid
	}
	pipe := s.rdb.Pipeline()
	pipe.Del(ctx, otpKey)
	pipe.Set(ctx, verifiedKey, "1", otpVerifiedTTL)
	if _, err := pipe.Exec(ctx); err != nil {
		return fmt.Errorf("failed to mark otp verified: %w", err)
	}

	return nil
}

// IsOTPVerified reports whether the identifier has a verified OTP for the given purpose.
//
func (s *OTPService) IsOTPVerified(ctx context.Context, purpose OTPPurpose, identifier string) (bool, error) {
	cleanID := strings.TrimSpace(strings.ToLower(identifier))
	verifiedKey := fmt.Sprintf("otp_verified:%s:%s", purpose, cleanID)

	exists, err := s.rdb.Exists(ctx, verifiedKey).Result()
	if err != nil {
		return false, fmt.Errorf("redis check failed: %w", err)
	}

	return exists > 0, nil
}

// ClearVerification clears verification.
//
func (s *OTPService) ClearVerification(ctx context.Context, purpose OTPPurpose, identifier string) error {
	cleanID := strings.TrimSpace(strings.ToLower(identifier))
	verifiedKey := fmt.Sprintf("otp_verified:%s:%s", purpose, cleanID)

	return s.rdb.Del(ctx, verifiedKey).Err()
}
