package auth

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/pquerna/otp/totp"
	"golang.org/x/crypto/bcrypt"
)

// MFASetupResponse contains the secret and provisioning URL used to configure MFA.
//
type MFASetupResponse struct {
	Secret     string `json:"secret"`
	OTPAuthURL string `json:"otpauth_url"`
}

// MFAStatusResponse reports MFA status and the number of remaining backup codes.
//
type MFAStatusResponse struct {
	IsEnabled            bool `json:"is_enabled"`
	RemainingBackupCodes int  `json:"remaining_backup_codes"`
}

// generateBackupCodes generates backup codes.
//
func generateBackupCodes(count int) (plain []string, hashed []string, err error) {
	plain = make([]string, 0, count)
	hashed = make([]string, 0, count)

	for i := 0; i < count; i++ {
		b := make([]byte, 4)
		if _, err := rand.Read(b); err != nil {
			return nil, nil, err
		}
		rawHex := strings.ToUpper(hex.EncodeToString(b))
		formatted := rawHex[:4] + "-" + rawHex[4:]

		h, err := bcrypt.GenerateFromPassword([]byte(formatted), bcrypt.DefaultCost)
		if err != nil {
			return nil, nil, err
		}
		plain = append(plain, formatted)
		hashed = append(hashed, string(h))
	}
	return plain, hashed, nil
}

// GetMFAStatus retrieves mfastatus.
//
func (s *AuthService) GetMFAStatus(ctx context.Context, userID uuid.UUID) (*MFAStatusResponse, error) {
	var isEnabled bool
	var codes []string
	err := s.db.QueryRow(ctx, `
		SELECT is_enabled, backup_codes FROM user_mfa WHERE user_id = $1
	`, userID).Scan(&isEnabled, &codes)

	if errors.Is(err, pgx.ErrNoRows) {
		return &MFAStatusResponse{IsEnabled: false, RemainingBackupCodes: 0}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("failed to fetch MFA status: %w", err)
	}
	return &MFAStatusResponse{
		IsEnabled:            isEnabled,
		RemainingBackupCodes: len(codes),
	}, nil
}

// SetupMFA sets up mfa.
//
func (s *AuthService) SetupMFA(ctx context.Context, userID uuid.UUID, email string) (*MFASetupResponse, error) {
	var alreadyEnabled bool
	_ = s.db.QueryRow(ctx, `SELECT is_enabled FROM user_mfa WHERE user_id = $1`, userID).Scan(&alreadyEnabled)
	if alreadyEnabled {
		return nil, fmt.Errorf("two-factor authentication is already enabled")
	}

	accountEmail := strings.TrimSpace(email)
	if accountEmail == "" {
		err := s.db.QueryRow(ctx, `SELECT email FROM users WHERE id = $1`, userID).Scan(&accountEmail)
		if err != nil || strings.TrimSpace(accountEmail) == "" {
			return nil, fmt.Errorf("failed to resolve user email for 2FA setup")
		}
	}

	key, err := totp.Generate(totp.GenerateOpts{
		Issuer:      "Shopkit",
		AccountName: accountEmail,
	})
	if err != nil {
		return nil, fmt.Errorf("failed to generate TOTP key: %w", err)
	}

	_, err = s.db.Exec(ctx, `
		INSERT INTO user_mfa (user_id, totp_secret, is_enabled, backup_codes, created_at, updated_at)
		VALUES ($1, $2, FALSE, '{}', NOW(), NOW())
		ON CONFLICT (user_id) DO UPDATE
		SET totp_secret = EXCLUDED.totp_secret, is_enabled = FALSE, backup_codes = '{}', updated_at = NOW()
	`, userID, key.Secret())
	if err != nil {
		return nil, fmt.Errorf("failed to save pending MFA secret: %w", err)
	}

	return &MFASetupResponse{
		Secret:     key.Secret(),
		OTPAuthURL: key.URL(),
	}, nil
}

// EnableMFA enables mfa.
//
func (s *AuthService) EnableMFA(ctx context.Context, userID uuid.UUID, code string) ([]string, error) {
	var secret string
	var isEnabled bool
	err := s.db.QueryRow(ctx, `
		SELECT totp_secret, is_enabled FROM user_mfa WHERE user_id = $1
	`, userID).Scan(&secret, &isEnabled)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("MFA setup not initiated")
	}
	if err != nil {
		return nil, err
	}
	if isEnabled {
		return nil, fmt.Errorf("2FA is already enabled")
	}

	if !totp.Validate(strings.TrimSpace(code), secret) {
		return nil, fmt.Errorf("invalid 6-digit verification code")
	}

	plainCodes, hashedCodes, err := generateBackupCodes(8)
	if err != nil {
		return nil, fmt.Errorf("failed to generate backup codes: %w", err)
	}

	_, err = s.db.Exec(ctx, `
		UPDATE user_mfa
		SET is_enabled = TRUE, backup_codes = $2, updated_at = NOW()
		WHERE user_id = $1
	`, userID, hashedCodes)
	if err != nil {
		return nil, fmt.Errorf("failed to enable 2FA: %w", err)
	}

	return plainCodes, nil
}

// VerifyMFACode verifies mfacode.
//
func (s *AuthService) VerifyMFACode(ctx context.Context, userID uuid.UUID, inputCode string) (bool, error) {
	var secret string
	var isEnabled bool
	var hashedCodes []string

	err := s.db.QueryRow(ctx, `
		SELECT totp_secret, is_enabled, backup_codes FROM user_mfa WHERE user_id = $1
	`, userID).Scan(&secret, &isEnabled, &hashedCodes)
	if err != nil || !isEnabled {
		return false, fmt.Errorf("2FA is not enabled for this account")
	}

	cleaned := strings.ToUpper(strings.TrimSpace(inputCode))

	if len(cleaned) == 6 && totp.Validate(cleaned, secret) {
		return true, nil
	}

	for i, h := range hashedCodes {
		if bcrypt.CompareHashAndPassword([]byte(h), []byte(cleaned)) == nil {
			remaining := append(append([]string{}, hashedCodes[:i]...), hashedCodes[i+1:]...)
			_, err := s.db.Exec(ctx, `
				UPDATE user_mfa SET backup_codes = $2, updated_at = NOW() WHERE user_id = $1
			`, userID, remaining)
			if err != nil {
				return false, err
			}
			return true, nil
		}
	}

	return false, nil
}

// DisableMFA disables mfa.
//
func (s *AuthService) DisableMFA(ctx context.Context, userID uuid.UUID, code string) error {
	valid, err := s.VerifyMFACode(ctx, userID, code)
	if err != nil {
		return err
	}
	if !valid {
		return fmt.Errorf("invalid authenticator or backup code")
	}

	_, err = s.db.Exec(ctx, `DELETE FROM user_mfa WHERE user_id = $1`, userID)
	if err != nil {
		return fmt.Errorf("failed to disable 2FA: %w", err)
	}
	return nil
}

// RegenerateBackupCodes replaces the user backup codes after verifying the current code.
//
func (s *AuthService) RegenerateBackupCodes(ctx context.Context, userID uuid.UUID, code string) ([]string, error) {
	var secret string
	var isEnabled bool
	err := s.db.QueryRow(ctx, `
		SELECT totp_secret, is_enabled FROM user_mfa WHERE user_id = $1
	`, userID).Scan(&secret, &isEnabled)
	if err != nil || !isEnabled {
		return nil, fmt.Errorf("2FA is not enabled")
	}
	if !totp.Validate(strings.TrimSpace(code), secret) {
		return nil, fmt.Errorf("invalid 6-digit authenticator code")
	}

	plainCodes, hashedCodes, err := generateBackupCodes(8)
	if err != nil {
		return nil, err
	}
	_, err = s.db.Exec(ctx, `
		UPDATE user_mfa SET backup_codes = $2, updated_at = NOW() WHERE user_id = $1
	`, userID, hashedCodes)
	if err != nil {
		return nil, err
	}
	return plainCodes, nil
}

// CreateMFALoginChallenge creates mfalogin challenge.
//
func (s *AuthService) CreateMFALoginChallenge(ctx context.Context, userID uuid.UUID) (string, error) {
	token, err := randomToken()
	if err != nil {
		return "", err
	}
	if err := s.rdb.Set(ctx, "mfa:challenge:"+token, userID.String(), 5*time.Minute).Err(); err != nil {
		return "", err
	}
	return token, nil
}

// ConsumeMFALoginChallenge consumes mfalogin challenge.
//
func (s *AuthService) ConsumeMFALoginChallenge(ctx context.Context, token string) (uuid.UUID, error) {
	val, err := s.rdb.GetDel(ctx, "mfa:challenge:"+token).Result()
	if err != nil {
		return uuid.Nil(), fmt.Errorf("MFA challenge expired or invalid")
	}
	return uuid.Parse(val)
}

// PeekMFALoginChallenge reads mfalogin challenge.
//
func (s *AuthService) PeekMFALoginChallenge(ctx context.Context, token string) (uuid.UUID, error) {
	val, err := s.rdb.Get(ctx, "mfa:challenge:"+strings.TrimSpace(token)).Result()
	if err != nil {
		return uuid.Nil(), fmt.Errorf("MFA challenge expired or invalid")
	}
	return uuid.Parse(val)
}
