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

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
)

var (
	ErrInvalidCredentials = errors.New("Email or password is incorrect")
	ErrAccountDisabled    = errors.New("Your account has been temporarily disabled")
	ErrEmailExists        = errors.New("Email address already in use")
	ErrPhoneExists        = errors.New("Phone number already in use")
)

type AuthService struct {
	db        *pgxpool.Pool
	rdb       *redis.Client
	jwtSecret string
}

func NewAuthService(db *pgxpool.Pool, rdb *redis.Client, jwtSecret string) *AuthService {
	return &AuthService{
		db:        db,
		rdb:       rdb,
		jwtSecret: jwtSecret,
	}
}

// Email is new or not
func (s *AuthService) IsNewEmail(ctx context.Context, email string) (bool, error) {
	query := `SELECT EXISTS(SELECT 1 FROM users WHERE email = $1 AND deleted_at IS NULL)`
	var exists bool
	err := s.db.QueryRow(ctx, query, email).Scan(&exists)
	if err != nil {
		return false, err
	}
	return !exists, nil
}

func (s *AuthService) IsNewPhone(ctx context.Context, phone string) (bool, error) {
	query := `SELECT EXISTS(SELECT 1 FROM users WHERE phone = $1 AND deleted_at IS NULL)`
	var exists bool
	err := s.db.QueryRow(ctx, query, phone).Scan(&exists)
	if err != nil {
		return false, err
	}
	return !exists, nil
}

// Check if the email is verified
func (s *AuthService) IsEmailVerified(ctx context.Context, email string) (bool, error) {
	emailCacheKey := "email_verify:" + email
	// Check Redis cache first
	cachedData, err := s.rdb.Get(ctx, emailCacheKey).Result()
	if err == nil {
		var isVerified bool
		if jsonErr := json.Unmarshal([]byte(cachedData), &isVerified); jsonErr == nil {
			return isVerified, nil
		}
	}
	// If not in cache, fetch from database
	var isVerified bool
	query := `SELECT is_email_verified FROM users WHERE email = $1 AND deleted_at IS NULL`
	err = s.db.QueryRow(ctx, query, email).Scan(&isVerified)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, fmt.Errorf("user not found: %w", err)
		}
		return false, fmt.Errorf("failed to fetch user: %w", err)
	}
	// Cache the result in Redis
	serializedData, marshalErr := json.Marshal(isVerified)
	if marshalErr == nil {
		s.rdb.Set(ctx, emailCacheKey, serializedData, 1*time.Hour)
	}
	return isVerified, nil
}

func (s *AuthService) RegisterUser(ctx context.Context, req RegisterReq) (*User, error) {
	isNewEmail, err := s.IsNewEmail(ctx, req.Email)
	if err != nil {
		return nil, fmt.Errorf("email check failed: %w", err)
	}
	if !isNewEmail {
		return nil, ErrEmailExists
	}

	if req.Phone != nil && *req.Phone != "" {
		isNewPhone, err := s.IsNewPhone(ctx, *req.Phone)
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

	userID := uuid.NewV7().String()

	user := &User{
		ID:              uuid.MustParse(userID),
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

func (s *AuthService) LoginUser(ctx context.Context, req LoginReq, userAgent, ipStr string) (*User, string, string, error) {
	email := strings.TrimSpace(strings.ToLower(req.Email))

	var user User
	query := `
		SELECT id, full_name, email, phone, password_hash, role, is_active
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
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, "", "", ErrInvalidCredentials
		}
		return nil, "", "", fmt.Errorf("failed to fetch user: %w", err)
	}
	if !user.IsActive {
		return nil, "", "", ErrAccountDisabled
	}

	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		return nil, "", "", ErrInvalidCredentials
	}

	accessToken, refreshToken, err := s.createSession(ctx, user.ID, user.Role, userAgent, ipStr, "")
	if err != nil {
		return nil, "", "", fmt.Errorf("failed to create session: %w", err)
	}

	return &user, accessToken, refreshToken, nil
}

func (s *AuthService) GetOwnProfile(ctx context.Context, userID uuid.UUID) (*User, error) {
	cacheKey := "user_profile:" + userID.String()
	// Check Redis cache first
	cachedData, err := s.rdb.Get(ctx, cacheKey).Result()
	if err == nil {
		var user User
		if jsonErr := json.Unmarshal([]byte(cachedData), &user); jsonErr == nil {
			return &user, nil
		}
	}

	// If not in cache, fetch from database
	var user User
	query := `
		SELECT id, full_name, email, phone, password_hash, role, is_active, created_at, updated_at
		FROM users
		WHERE id = $1 AND deleted_at IS NULL
	`
	err = s.db.QueryRow(ctx, query, userID).Scan(
		&user.ID,
		&user.Name,
		&user.Email,
		&user.Phone,
		&user.PasswordHash,
		&user.Role,
		&user.IsActive,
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

func (s *AuthService) IsSessionRevoked(ctx context.Context, sessionID uuid.UUID) (bool, error) {
	revoked, err := s.rdb.Exists(ctx, "revoked_session:"+sessionID.String()).Result()
	if err != nil {
		return false, err
	}
	return revoked > 0, nil
}

func (s *AuthService) RefreshSession(ctx context.Context, rawRefreshToken string) (string, *global.SessionInfo, error) {
	newAccessToken, sessionData, err := s.RefreshAccessToken(ctx, rawRefreshToken)
	if err != nil {
		return "", nil, err
	}
	return newAccessToken, &global.SessionInfo{
		UserID:    sessionData.UserID,
		SessionID: sessionData.SessionID,
		Role:      string(sessionData.Role),
	}, nil
}
