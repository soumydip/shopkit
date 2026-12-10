package auth

import (
	"Shopkit/global"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"uuid"

	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
)

const (
	BlockedKeyPref      = "user:blocked:"
	ProfileCacheKeyPref = "user_profile:"
)

var (
	ErrInvalidCredentials = errors.New("Email or password is incorrect")
	ErrAccountBlocked     = errors.New("Your account has been blocked")
	ErrAccountDisabled    = errors.New("Your account has been temporarily disabled")
	ErrEmailExists        = errors.New("Email address already in use")
	ErrPhoneExists        = errors.New("Phone number already in use")
	ErrEmailNotFound      = errors.New("Email not found")
	ErrUserNotFound       = errors.New("User not found")
)

// AuthService provides operations for auth.
//
type AuthService struct {
	db        *pgxpool.Pool
	rdb       *redis.Client
	jwtSecret string
	webauthn  *webauthn.WebAuthn
}

// NewAuthService creates auth service.
//
func NewAuthService(db *pgxpool.Pool, rdb *redis.Client, jwtSecret string, webauthn *webauthn.WebAuthn) *AuthService {
	return &AuthService{
		db:        db,
		rdb:       rdb,
		jwtSecret: jwtSecret,
		webauthn:  webauthn,
	}
}

const UserStatusKeyPref = "user:status:"

// IsUserBlocked reports whether the user account is blocked.
//
func (s *AuthService) IsUserBlocked(ctx context.Context, userID uuid.UUID) (bool, error) {
	key := UserStatusKeyPref + userID.String()

	if v, err := s.rdb.Get(ctx, key).Result(); err == nil {
		return v == "blocked", nil
	}

	var blocked bool
	var lockUntil *time.Time
	err := s.db.QueryRow(ctx,
		`SELECT is_blocked, lock_until FROM users WHERE id = $1::uuid AND deleted_at IS NULL`,
		userID.String()).Scan(&blocked, &lockUntil)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return true, nil
		}
		return false, err
	}

	isBlocked := blocked
	ttl := 5 * time.Minute
	if lockUntil != nil && lockUntil.After(time.Now()) {
		isBlocked = true
		if d := time.Until(*lockUntil); d < ttl {
			ttl = d
		}
	}

	val := "ok"
	if isBlocked {
		val = "blocked"
	}
	_ = s.rdb.Set(ctx, key, val, ttl).Err()
	return isBlocked, nil
}

// IsNewEmail reports whether an email address is available for registration.
//
func (s *AuthService) IsNewEmail(ctx context.Context, email string) (bool, error) {
	query := `SELECT EXISTS(SELECT 1 FROM users WHERE email = $1 AND deleted_at IS NULL)`
	var exists bool
	err := s.db.QueryRow(ctx, query, email).Scan(&exists)
	if err != nil {
		return false, err
	}
	return !exists, nil
}

// IsNewPhone reports whether a phone number is available to another user.
//
func (s *AuthService) IsNewPhone(ctx context.Context, phone string, excludeUserID uuid.UUID) (bool, error) {
	query := `
		SELECT EXISTS(
			SELECT 1 FROM users 
			WHERE phone = $1 
			  AND id != $2::uuid 
			  AND deleted_at IS NULL
		)
	`
	var exists bool
	err := s.db.QueryRow(ctx, query, phone, excludeUserID.String()).Scan(&exists)
	if err != nil {
		return false, err
	}
	return !exists, nil
}

// IsEmailVerified reports whether the email address has been verified.
//
func (s *AuthService) IsEmailVerified(ctx context.Context, email string) (bool, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	emailCacheKey := "email_verify:" + email
	if s.rdb != nil {
		cachedData, err := s.rdb.Get(ctx, emailCacheKey).Result()
		if err == nil {
			var isVerified bool
			if jsonErr := json.Unmarshal([]byte(cachedData), &isVerified); jsonErr == nil && isVerified {
				return true, nil
			}
		}
	}

	var isVerified bool
	query := `SELECT COALESCE(is_email_verified, FALSE) FROM users WHERE email = $1 AND deleted_at IS NULL`
	err := s.db.QueryRow(ctx, query, email).Scan(&isVerified)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, ErrEmailNotFound
		}
		return false, fmt.Errorf("failed to fetch user: %w", err)
	}

	if s.rdb != nil && isVerified {
		if serializedData, marshalErr := json.Marshal(true); marshalErr == nil {
			_ = s.rdb.Set(ctx, emailCacheKey, serializedData, 1*time.Hour).Err()
		}
	}

	return isVerified, nil
}

// RegisterUser registers user.
//
func (s *AuthService) RegisterUser(ctx context.Context, req RegisterReq) (*User, error) {
	isNewEmail, err := s.IsNewEmail(ctx, req.Email)
	if err != nil {
		return nil, fmt.Errorf("email check failed: %w", err)
	}
	if !isNewEmail {
		return nil, ErrEmailExists
	}

	if req.Phone != nil && *req.Phone != "" {
		isNewPhone, err := s.IsNewPhone(ctx, *req.Phone, uuid.Nil())
		if err != nil {
			return nil, fmt.Errorf("phone check failed: %w", err)
		}
		if !isNewPhone {
			return nil, ErrPhoneExists
		}
	}

	hashedBytes, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("password hash failed: %w", err)
	}

	user := &User{
		ID:              uuid.NewV7(),
		Name:            req.Name,
		Email:           req.Email,
		Phone:           req.Phone,
		PasswordHash:    string(hashedBytes),
		Role:            RoleCustomer,
		IsActive:        true,
		IsEmailVerified: true,
	}

	query := `
		INSERT INTO users (id, full_name, email, phone, password_hash, role, is_email_verified)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING created_at, updated_at
	`
	err = s.db.QueryRow(ctx, query,
		user.ID, user.Name, user.Email, user.Phone, user.PasswordHash, user.Role, user.IsEmailVerified,
	).Scan(&user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		return nil, fmt.Errorf("failed to create user: %w", err)
	}

	return user, nil
}

var ErrOAuthLoginRequired = errors.New("this account uses Google sign-in, please continue with Google")

// LoginOutcome contains the user session result or an MFA challenge.
//
type LoginOutcome struct {
	User         *User
	AccessToken  string
	RefreshToken string
	Requires2FA  bool
	MFAToken     string
}

// LoginUser authenticates user.
//
func (s *AuthService) LoginUser(ctx context.Context, req LoginReq, userAgent, ipStr string) (*LoginOutcome, error) {
	email := strings.TrimSpace(strings.ToLower(req.Email))

	var user User
	var lockUntil *time.Time
	query := `
		SELECT id, full_name, email, COALESCE(phone, ''), COALESCE(password_hash, ''), role, is_active, is_blocked, lock_until
		FROM users
		WHERE email = $1 AND deleted_at IS NULL
	`
	err := s.db.QueryRow(ctx, query, email).Scan(
		&user.ID,
		&user.Name,
		&user.Email,
		&user.Phone,
		&user.PasswordHash,
		&user.Role,
		&user.IsActive,
		&user.IsBlocked,
		&lockUntil,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidCredentials
		}
		return nil, fmt.Errorf("failed to fetch user: %w", err)
	}

	if user.IsBlocked {
		return nil, ErrAccountBlocked
	}
	if !user.IsActive || (lockUntil != nil && lockUntil.After(time.Now())) {
		return nil, ErrAccountDisabled
	}

	if user.PasswordHash == "" {
		return nil, ErrOAuthLoginRequired
	}

	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		return nil, ErrInvalidCredentials
	}

	// Check 2FA status after validating the password.
	mfaStatus, err := s.GetMFAStatus(ctx, user.ID)
	if err != nil {
		return nil, fmt.Errorf("failed to check MFA status: %w", err)
	}

	if mfaStatus.IsEnabled {
		mfaToken, err := s.CreateMFALoginChallenge(ctx, user.ID)
		if err != nil {
			return nil, fmt.Errorf("failed to create 2FA challenge: %w", err)
		}
		return &LoginOutcome{
			Requires2FA: true,
			MFAToken:    mfaToken,
		}, nil
	}

	accessToken, refreshToken, err := s.createSession(ctx, user.ID, user.Role, userAgent, ipStr, req.DeviceID)
	if err != nil {
		return nil, fmt.Errorf("failed to create session: %w", err)
	}

	return &LoginOutcome{
		User:         &user,
		AccessToken:  accessToken,
		RefreshToken: refreshToken,
	}, nil
}

// IssueSessionForUser issues session for user.
//
func (s *AuthService) IssueSessionForUser(ctx context.Context, userID uuid.UUID, userAgent, ipStr, deviceID string) (*User, string, string, error) {
	var user User
	err := s.db.QueryRow(ctx, `
		SELECT id, full_name, email, COALESCE(phone, ''), role
		FROM users
		WHERE id = $1 AND deleted_at IS NULL
	`, userID).Scan(&user.ID, &user.Name, &user.Email, &user.Phone, &user.Role)
	if err != nil {
		return nil, "", "", err
	}

	accessToken, refreshToken, err := s.createSession(ctx, user.ID, user.Role, userAgent, ipStr, deviceID)
	if err != nil {
		return nil, "", "", err
	}
	return &user, accessToken, refreshToken, nil
}

// GetOwnProfile retrieves own profile.
//
func (s *AuthService) GetOwnProfile(ctx context.Context, userID uuid.UUID) (*User, error) {
	cacheKey := ProfileCacheKeyPref + userID.String()
	// Check Redis cache first
	cachedData, err := s.rdb.Get(ctx, cacheKey).Result()
	if err == nil {
		var user User
		if jsonErr := json.Unmarshal([]byte(cachedData), &user); jsonErr == nil {
			return &user, nil
		}
	}

	var user User
	query := `
		SELECT id, full_name, email, phone, role,profile_picture, is_active, is_blocked, created_at, updated_at
		FROM users
		WHERE id = $1::uuid AND deleted_at IS NULL
	`
	err = s.db.QueryRow(ctx, query, userID.String()).Scan(
		&user.ID,
		&user.Name,
		&user.Email,
		&user.Phone,
		&user.Role,
		&user.ProfilePicture,
		&user.IsActive,
		&user.IsBlocked,
		&user.CreatedAt,
		&user.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("user not found: %w", err)
		}
		return nil, fmt.Errorf("failed to fetch user: %w", err)
	}

	// Cache the user data in Redis
	serializedUser, marshalErr := json.Marshal(user)
	if marshalErr == nil {
		s.rdb.Set(ctx, cacheKey, serializedUser, 1*time.Hour)
	}

	return &user, nil
}

// VerifyAccessToken verifies access token.
//
func (s *AuthService) VerifyAccessToken(tokenStr string) (*global.SessionInfo, error) {
	claims, err := s.verifyAccessToken(tokenStr)
	if err != nil {
		return nil, err
	}
	return &global.SessionInfo{
		UserID:    claims.UserID,
		SessionID: claims.SessionID,
		Role:      string(claims.Role),
	}, nil
}

// IsSessionRevoked reports whether a session has been revoked.
//
func (s *AuthService) IsSessionRevoked(ctx context.Context, sessionID uuid.UUID) (bool, error) {
	revoked, err := s.rdb.Exists(ctx, "revoked_session:"+sessionID.String()).Result()
	if err != nil {
		return false, err
	}
	return revoked > 0, nil
}

// RefreshSession refreshes session.
//
func (s *AuthService) RefreshSession(ctx context.Context, rawRefreshToken string) (string, *global.SessionInfo, error) {
	newAccessToken, sessionData, err := s.RefreshAccessToken(ctx, rawRefreshToken)
	if err != nil {
		return "", nil, err
	}
	return newAccessToken, &global.SessionInfo{
		UserID:          sessionData.UserID,
		SessionID:       sessionData.SessionID,
		Role:            string(sessionData.Role),
		NewRefreshToken: sessionData.NewRefreshToken,
	}, nil
}

// GetAllSessions retrieves all sessions.
//
func (s *AuthService) GetAllSessions(ctx context.Context, userID uuid.UUID) ([]Session, error) {
	query := `
		SELECT 
			id, 
			user_id, 
			COALESCE(device_id, ''), 
			COALESCE(host(ip_address), ''), 
			COALESCE(user_agent, ''), 
			created_at
		FROM sessions
		WHERE user_id = $1
		ORDER BY created_at DESC
	`

	rows, err := s.db.Query(ctx, query, userID)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch login devices: %w", err)
	}
	defer rows.Close()

	sessions := make([]Session, 0)
	for rows.Next() {
		var session Session
		err := rows.Scan(
			&session.ID,
			&session.UserID,
			&session.DeviceID,
			&session.IP,
			&session.UserAgent,
			&session.CreatedAt,
		)
		if err != nil {
			return nil, fmt.Errorf("failed to scan session: %w", err)
		}
		sessions = append(sessions, session)
	}

	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf("error occurred while iterating over sessions: %w", err)
	}

	return sessions, nil
}

// DeleteParticularSession deletes particular session.
//
func (s *AuthService) DeleteParticularSession(ctx context.Context, sessionID uuid.UUID, userID uuid.UUID) error {
	query := `
		DELETE FROM sessions
		WHERE id = $1 AND user_id = $2
	`
	cmdTag, err := s.db.Exec(ctx, query, sessionID, userID)
	if err != nil {
		return fmt.Errorf("failed to delete session: %w", err)
	}
	if cmdTag.RowsAffected() == 0 {
		return fmt.Errorf("session not found or already revoked")
	}
	return nil
}

// DeleteAllOthersSessions deletes all others sessions.
//
func (s *AuthService) DeleteAllOthersSessions(ctx context.Context, userID uuid.UUID, currentSessionID uuid.UUID) error {
	query := `
		DELETE FROM sessions
		WHERE user_id = $1 AND id != $2
	`
	_, err := s.db.Exec(ctx, query, userID, currentSessionID)
	if err != nil {
		return fmt.Errorf("failed to delete other sessions: %w", err)
	}
	return nil
}
// UpdateUserProfile updates user profile.
//
func (s *AuthService) UpdateUserProfile(ctx context.Context, userID uuid.UUID, req UpdateUserDetailsReq) (*User, error) {
	query := `
	UPDATE users
	SET full_name = COALESCE($1, full_name),
		phone = COALESCE($2, phone),
		profile_picture = COALESCE($3, profile_picture)
		WHERE id = $4::uuid
		returning id, full_name, email, phone, role, is_active, is_blocked, profile_picture, created_at, updated_at
	`
	var user User
	err := s.db.QueryRow(ctx, query, req.Name, req.Phone, req.ProfilePicture, userID.String()).Scan(
		&user.ID,
		&user.Name,
		&user.Email,
		&user.Phone,
		&user.Role,
		&user.IsActive,
		&user.IsBlocked,
		&user.ProfilePicture,
		&user.CreatedAt,
		&user.UpdatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("failed to scan user: %w", err)
	}
	return &user, nil
}

// UpdateUserPassword updates user password.
//
func (s *AuthService) UpdateUserPassword(ctx context.Context, userID uuid.UUID, req UpdateUserPasswordReq) error {
	var currentPasswordHash string
	err := s.db.QueryRow(ctx, `SELECT password_hash FROM users WHERE id = $1::uuid`, userID.String()).Scan(&currentPasswordHash)
	if err != nil {
		return fmt.Errorf("failed to fetch current password hash: %w", err)
	}

	// Check if the current password is correct
	if err := bcrypt.CompareHashAndPassword([]byte(currentPasswordHash), []byte(req.CurrentPassword)); err != nil {
		return fmt.Errorf("current password is incorrect")
	}

	// Hash the new password
	passwordHash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("failed to hash new password: %w", err)
	}

	// Update the user's password
	query := `
	UPDATE users
	SET password_hash = $1
	WHERE id = $2::uuid
	`
	_, err = s.db.Exec(ctx, query, string(passwordHash), userID.String())
	if err != nil {
		return fmt.Errorf("failed to update user password: %w", err)
	}
	return nil
}



// GetUserAvatarURL retrieves user avatar url.
//
func (s *AuthService) GetUserAvatarURL(ctx context.Context, userID uuid.UUID) (*string, error) {
	var avatarURL *string
	err := s.db.QueryRow(
		ctx,
		`SELECT profile_picture FROM users WHERE id = $1::uuid AND deleted_at IS NULL`,
		userID,
	).Scan(&avatarURL)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("failed to fetch user avatar: %w", err)
	}
	return avatarURL, nil
}

// UpdateUserAvatarURL updates user avatar url.
//
func (s *AuthService) UpdateUserAvatarURL(ctx context.Context, userID uuid.UUID, newAvatarURL string) error {
	cmdTag, err := s.db.Exec(
		ctx,
		`UPDATE users SET profile_picture = $1, updated_at = NOW() WHERE id = $2::uuid AND deleted_at IS NULL`,
		newAvatarURL,
		userID,
	)
	if err != nil {
		return fmt.Errorf("failed to update avatar in db: %w", err)
	}
	if cmdTag.RowsAffected() == 0 {
		return ErrUserNotFound
	}

	if s.rdb != nil {
		_ = s.rdb.Del(ctx, ProfileCacheKeyPref+userID.String()).Err()
	}
	return nil
}

// ResetUserPassword resets user password.
//
func (s *AuthService) ResetUserPassword(ctx context.Context, email string, newPassword string, stepUp StepUpVerificationReq) error {
	email = strings.ToLower(strings.TrimSpace(email))
	var userID uuid.UUID
	err := s.db.QueryRow(ctx, `SELECT id FROM users WHERE email = $1 AND deleted_at IS NULL`, email).Scan(&userID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrEmailNotFound
		}
		return fmt.Errorf("failed to fetch user ID: %w", err)
	}

	if err := s.VerifyStepUpAuth(ctx, userID, stepUp); err != nil {
		return err
	}

	passwordHash, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("failed to hash new password: %w", err)
	}

	_, err = s.db.Exec(ctx, `
		UPDATE users
		SET password_hash = $1, updated_at = NOW()
		WHERE id = $2::uuid
	`, string(passwordHash), userID)
	if err != nil {
		return fmt.Errorf("failed to reset user password: %w", err)
	}

	_ = s.RevokeAllUserSessions(ctx, userID)
	return nil
}

// UpdateUserEmail updates user email.
//
func (s *AuthService) UpdateUserEmail(ctx context.Context, userID uuid.UUID, newEmail string, stepUp StepUpVerificationReq) error {
	if err := s.VerifyStepUpAuth(ctx, userID, stepUp); err != nil {
		return err
	}

	newEmail = strings.ToLower(strings.TrimSpace(newEmail))
	query := `
		UPDATE users
		SET email = $1,
		    is_email_verified = true,
		    updated_at = NOW()
		WHERE id = $2::uuid AND deleted_at IS NULL
	`
	cmdTag, err := s.db.Exec(ctx, query, newEmail, userID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return ErrEmailExists
		}
		return fmt.Errorf("failed to update email in db: %w", err)
	}
	if cmdTag.RowsAffected() == 0 {
		return ErrUserNotFound
	}

	if s.rdb != nil {
		profileCacheKey := ProfileCacheKeyPref + userID.String()
		verifyCacheKey := "email_verify:" + newEmail
		_ = s.rdb.Del(ctx, profileCacheKey, verifyCacheKey).Err()
	}

	return nil
}
