package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
)

// GetConnectedMethods fetches whether the user has a password set and all linked OAuth providers
func (s *AuthService) GetConnectedMethods(ctx context.Context, userID uuid.UUID) (*ConnectedMethodsResponse, error) {
	var passwordHash *string
	err := s.db.QueryRow(ctx, `SELECT password_hash FROM users WHERE id = $1`, userID).Scan(&passwordHash)
	if err != nil {
		return nil, fmt.Errorf("failed to check password status: %w", err)
	}

	rows, err := s.db.Query(ctx, `
		SELECT provider, provider_user_id, created_at
		FROM auth_identities
		WHERE user_id = $1
		ORDER BY created_at ASC
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch linked identities: %w", err)
	}
	defer rows.Close()

	identities := make([]LinkedIdentity, 0)
	for rows.Next() {
		var item LinkedIdentity
		if err := rows.Scan(&item.Provider, &item.ProviderUserID, &item.CreatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan identity: %w", err)
		}
		identities = append(identities, item)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("error iterating identities: %w", err)
	}

	hasPassword := passwordHash != nil && strings.TrimSpace(*passwordHash) != ""
	return &ConnectedMethodsResponse{
		HasPassword: hasPassword,
		Identities:  identities,
	}, nil
}

// SaveOAuthLinkState stores temporary OAuth state -> userID mapping in Redis (10 min TTL)
func (s *AuthService) SaveOAuthLinkState(ctx context.Context, state string, userID uuid.UUID) error {
	return s.rdb.Set(ctx, "oauth_link_state:"+state, userID.String(), 10*time.Minute).Err()
}

// ConsumeOAuthLinkState atomically retrieves and deletes the userID for an OAuth link state
func (s *AuthService) ConsumeOAuthLinkState(ctx context.Context, state string) (uuid.UUID, error) {
	key := "oauth_link_state:" + state
	val, err := s.rdb.GetDel(ctx, key).Result()
	if err != nil {
		return uuid.Nil(), fmt.Errorf("invalid or expired link state")
	}
	return uuid.Parse(val)
}

// SavePendingOAuthLink temporarily caches Google account details until user confirms in UI (5 min TTL)
func (s *AuthService) SavePendingOAuthLink(ctx context.Context, data PendingOAuthLink) (string, error) {
	token := uuid.New().String()
	raw, err := json.Marshal(data)
	if err != nil {
		return "", fmt.Errorf("failed to marshal pending link: %w", err)
	}
	if err := s.rdb.Set(ctx, "pending_oauth_link:"+token, raw, 5*time.Minute).Err(); err != nil {
		return "", fmt.Errorf("failed to store pending link: %w", err)
	}
	return token, nil
}

// ConsumePendingOAuthLink atomically retrieves and deletes pending link details upon user confirmation
func (s *AuthService) ConsumePendingOAuthLink(ctx context.Context, token string) (*PendingOAuthLink, error) {
	key := "pending_oauth_link:" + token
	raw, err := s.rdb.GetDel(ctx, key).Result()
	if err != nil {
		return nil, fmt.Errorf("link confirmation expired or already used")
	}
	var data PendingOAuthLink
	if err := json.Unmarshal([]byte(raw), &data); err != nil {
		return nil, fmt.Errorf("failed to parse pending link data: %w", err)
	}
	return &data, nil
}

// LinkOAuthProvider permanently saves the verified external provider into auth_identities
func (s *AuthService) LinkOAuthProvider(ctx context.Context, userID uuid.UUID, provider, providerUserID string) error {
	var existingUserID uuid.UUID
	err := s.db.QueryRow(ctx, `
		SELECT user_id FROM auth_identities
		WHERE provider = $1 AND provider_user_id = $2
	`, provider, providerUserID).Scan(&existingUserID)

	if err == nil {
		if existingUserID == userID {
			return nil // Already linked to this same account
		}
		return fmt.Errorf("this %s account is already linked to another user", provider)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("failed to verify existing identity: %w", err)
	}

	_, err = s.db.Exec(ctx, `
		INSERT INTO auth_identities (id, user_id, provider, provider_user_id)
		VALUES ($1, $2, $3, $4)
	`, uuid.New(), userID, provider, providerUserID)
	if err != nil {
		return fmt.Errorf("failed to link %s account: %w", provider, err)
	}
	return nil
}

// UnlinkOAuthProvider removes a linked provider while preventing user lockout
func (s *AuthService) UnlinkOAuthProvider(ctx context.Context, userID uuid.UUID, provider string) error {
	methods, err := s.GetConnectedMethods(ctx, userID)
	if err != nil {
		return err
	}

	if !methods.HasPassword && len(methods.Identities) <= 1 {
		return fmt.Errorf("set a password first before unlinking your only sign-in method")
	}

	cmdTag, err := s.db.Exec(ctx, `
		DELETE FROM auth_identities
		WHERE user_id = $1 AND provider = $2
	`, userID, provider)
	if err != nil {
		return fmt.Errorf("failed to unlink %s: %w", provider, err)
	}
	if cmdTag.RowsAffected() == 0 {
		return fmt.Errorf("%s account is not linked", provider)
	}
	return nil
}
