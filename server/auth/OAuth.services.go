package auth

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"uuid"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"
	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

const (
	oauthStatePrefix = "oauth:state:"
	oauthStateTTL    = 5 * time.Minute
)

var (
	ErrGoogleInvalidState = errors.New("invalid or expired oauth state")
	ErrGoogleFailed       = errors.New("google authentication failed")
	ErrEmailNotVerified   = errors.New("google email is not verified")
)

// GoogleConfig contains settings used for Google OAuth.
//
type GoogleConfig struct {
	ClientID     string
	ClientSecret string
	RedirectURL  string
}

// GoogleService manages Google OAuth authentication and account linking.
//
type GoogleService struct {
	auth     *AuthService
	rdb      *redis.Client
	oauth    *oauth2.Config
	verifier *oidc.IDTokenVerifier
}

// NewGoogleService creates google service.
//
func NewGoogleService(ctx context.Context, auth *AuthService, rdb *redis.Client, cfg GoogleConfig) (*GoogleService, error) {
	provider, err := oidc.NewProvider(ctx, "https://accounts.google.com")
	if err != nil {
		return nil, err
	}
	return &GoogleService{
		auth: auth,
		rdb:  rdb,
		oauth: &oauth2.Config{
			ClientID:     cfg.ClientID,
			ClientSecret: cfg.ClientSecret,
			RedirectURL:  cfg.RedirectURL,
			Endpoint:     google.Endpoint,
			Scopes:       []string{oidc.ScopeOpenID, "email", "profile"},
		},
		verifier: provider.Verifier(&oidc.Config{ClientID: cfg.ClientID}),
	}, nil
}

// pendingAuth represents pending auth data.
//
type pendingAuth struct {
	Verifier string `json:"v"`
	Nonce    string `json:"n"`
}

// randomToken generates a cryptographically random token.
//
func randomToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// AuthURL builds the Google OAuth authorization URL and state value.
//
func (s *GoogleService) AuthURL(ctx context.Context) (authURL, state string, err error) {
	state, err = randomToken()
	if err != nil {
		return "", "", err
	}
	nonce, err := randomToken()
	if err != nil {
		return "", "", err
	}
	verifier := oauth2.GenerateVerifier()

	data, err := json.Marshal(pendingAuth{Verifier: verifier, Nonce: nonce})
	if err != nil {
		return "", "", err
	}
	if err := s.rdb.Set(ctx, oauthStatePrefix+state, data, oauthStateTTL).Err(); err != nil {
		return "", "", err
	}

	authURL = s.oauth.AuthCodeURL(state,
		oauth2.S256ChallengeOption(verifier),
		oauth2.SetAuthURLParam("nonce", nonce),
		oauth2.SetAuthURLParam("prompt", "select_account"),
	)
	return authURL, state, nil
}

// Login authenticates a user through Google OAuth.
//
func (s *GoogleService) Login(ctx context.Context, state, cookieState, code, userAgent, ip, devicesId string) (*LoginOutcome, error) {
	profile, err := s.VerifyOAuthProfile(ctx, state, cookieState, code)
	if err != nil {
		return nil, err
	}

	return s.auth.LoginWithGoogle(ctx, *profile, userAgent, ip, devicesId)
}

// VerifyOAuthProfile verifies oauth profile.
//
func (s *GoogleService) VerifyOAuthProfile(ctx context.Context, state, cookieState, code string) (*GoogleProfile, error) {
	if state == "" || code == "" || cookieState == "" || cookieState != state {
		return nil, ErrGoogleInvalidState
	}

	raw, err := s.rdb.GetDel(ctx, oauthStatePrefix+state).Result()
	if err != nil {
		return nil, ErrGoogleInvalidState
	}
	var p pendingAuth
	if json.Unmarshal([]byte(raw), &p) != nil {
		return nil, ErrGoogleInvalidState
	}

	tok, err := s.oauth.Exchange(ctx, code, oauth2.VerifierOption(p.Verifier))
	if err != nil {
		return nil, ErrGoogleFailed
	}
	rawID, ok := tok.Extra("id_token").(string)
	if !ok {
		return nil, ErrGoogleFailed
	}
	idToken, err := s.verifier.Verify(ctx, rawID)
	if err != nil || idToken.Nonce != p.Nonce {
		return nil, ErrGoogleFailed
	}

	var claims struct {
		Sub           string `json:"sub"`
		Email         string `json:"email"`
		EmailVerified bool   `json:"email_verified"`
		Name          string `json:"name"`
	}
	if err := idToken.Claims(&claims); err != nil || claims.Sub == "" || claims.Email == "" {
		return nil, ErrGoogleFailed
	}
	if !claims.EmailVerified {
		return nil, ErrEmailNotVerified
	}
	if claims.Name == "" {
		claims.Name = claims.Email
	}

	return &GoogleProfile{
		Sub:           claims.Sub,
		Email:         strings.ToLower(strings.TrimSpace(claims.Email)),
		Name:          claims.Name,
		EmailVerified: claims.EmailVerified,
	}, nil
}

// LoginWithGoogle authenticates with google.
//
func (s *AuthService) LoginWithGoogle(ctx context.Context, p GoogleProfile, userAgent, ip, devicesId string) (*LoginOutcome, error) {
	if !p.EmailVerified {
		return nil, ErrEmailNotVerified
	}
	email := strings.ToLower(strings.TrimSpace(p.Email))

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var user User
	var lockUntil *time.Time

	err = tx.QueryRow(ctx, `
		SELECT u.id, u.full_name, u.email, u.role, u.is_active, u.is_blocked, u.lock_until
		FROM auth_identities i
		JOIN users u ON u.id = i.user_id
		WHERE i.provider = 'google' AND i.provider_user_id = $1 AND u.deleted_at IS NULL`,
		p.Sub,
	).Scan(&user.ID, &user.Name, &user.Email, &user.Role, &user.IsActive, &user.IsBlocked, &lockUntil)

	switch {
	case err == nil:
		if user.IsBlocked {
			return nil, ErrAccountBlocked
		}
		if !user.IsActive || (lockUntil != nil && lockUntil.After(time.Now())) {
			return nil, ErrAccountDisabled
		}

	case errors.Is(err, pgx.ErrNoRows):
		// Prevent automatic account linking when the email is already registered.
		var existingID uuid.UUID
		checkErr := tx.QueryRow(ctx, `
			SELECT id FROM users WHERE email = $1 AND deleted_at IS NULL`,
			email,
		).Scan(&existingID)

		if checkErr == nil {
			return nil, ErrInvalidCredentials
		}
		if !errors.Is(checkErr, pgx.ErrNoRows) {
			return nil, checkErr
		}

		// Create an account and Google identity for a new user.
		user = User{
			ID:       uuid.NewV7(),
			Name:     p.Name,
			Email:    email,
			Role:     RoleCustomer,
			IsActive: true,
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO users (id, full_name, email, role, is_active, is_email_verified)
			VALUES ($1, $2, $3, $4, TRUE, TRUE)`,
			user.ID, user.Name, user.Email, user.Role,
		); err != nil {
			return nil, fmt.Errorf("failed to create user: %w", err)
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO auth_identities (id, user_id, provider, provider_user_id)
			VALUES ($1, $2, 'google', $3)`,
			uuid.NewV7(), user.ID, p.Sub,
		); err != nil {
			return nil, fmt.Errorf("failed to link google account: %w", err)
		}

	default:
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	// Check whether 2FA is enabled before creating a session.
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

	access, refresh, err := s.createSession(ctx, user.ID, user.Role, userAgent, ip, devicesId)
	if err != nil {
		return nil, fmt.Errorf("failed to create session: %w", err)
	}

	return &LoginOutcome{
		User:         &user,
		AccessToken:  access,
		RefreshToken: refresh,
	}, nil
}