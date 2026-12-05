package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"
)

type CachedSession struct {
	UserID    uuid.UUID `json:"user_id"`
	SessionID uuid.UUID `json:"session_id"`
	Role      UserRole  `json:"role"`
}

func (s *AuthService) createSession(
	ctx context.Context,
	userID uuid.UUID,
	role UserRole,
	userAgent, ipStr, deviceID string,
) (string, string, error) {
	sessionID := uuid.NewV7()

	rawRefreshToken, refreshTokenHash, err := generateRefreshToken()
	if err != nil {
		return "", "", fmt.Errorf("refresh token error: %w", err)
	}

	accessToken, err := s.generateAccessToken(userID, sessionID, role)
	if err != nil {
		return "", "", fmt.Errorf("access token error: %w", err)
	}

	var ipAddr *netip.Addr
	if parsedIP, err := netip.ParseAddr(ipStr); err == nil {
		ipAddr = &parsedIP
	}

	var ua, devID *string
	if userAgent != "" {
		ua = &userAgent
	}
	if deviceID != "" {
		devID = &deviceID
	}

	ttl := 7 * 24 * time.Hour
	expiresAt := time.Now().Add(ttl)

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return "", "", fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var oldSessID uuid.UUID
	var oldTokenHash string
	hasOldSession := false

	if deviceID != "" {
		revokeQuery := `
			UPDATE sessions
			SET is_revoked = TRUE
			WHERE user_id = $1 AND device_id = $2 AND is_revoked = FALSE
			RETURNING id, refresh_token_hash
		`
		err := tx.QueryRow(ctx, revokeQuery, userID, deviceID).Scan(&oldSessID, &oldTokenHash)
		if err == nil {
			hasOldSession = true
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return "", "", fmt.Errorf("failed to revoke existing device session: %w", err)
		}
	}

	insertQuery := `
		INSERT INTO sessions (id, user_id, refresh_token_hash, user_agent, ip_address, expires_at, device_id)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
	`
	_, err = tx.Exec(ctx, insertQuery,
		sessionID, userID, refreshTokenHash, ua, ipAddr, expiresAt, devID,
	)
	if err != nil {
		return "", "", fmt.Errorf("failed to save session: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return "", "", fmt.Errorf("failed to commit session transaction: %w", err)
	}

	pipe := s.rdb.Pipeline()
	if hasOldSession {
		pipe.Del(ctx, "refresh_token:"+oldTokenHash)
		pipe.Set(ctx, "revoked_session:"+oldSessID.String(), "1", 15*time.Minute)
	}

	cacheData, _ := json.Marshal(CachedSession{
		UserID:    userID,
		SessionID: sessionID,
		Role:      role,
	})
	pipe.Set(ctx, "refresh_token:"+refreshTokenHash, cacheData, ttl)
	_, _ = pipe.Exec(ctx)

	return accessToken, rawRefreshToken, nil
}

func (s *AuthService) RefreshAccessToken(ctx context.Context, rawRefreshToken string) (string, *CachedSession, error) {
	tokenHash := hashRefreshToken(rawRefreshToken)
	redisKey := "refresh_token:" + tokenHash

	var sessionData CachedSession

	val, err := s.rdb.Get(ctx, redisKey).Result()
	if err == nil {
		if jsonErr := json.Unmarshal([]byte(val), &sessionData); jsonErr == nil {
			revoked, _ := s.rdb.Exists(ctx, "revoked_session:"+sessionData.SessionID.String()).Result()
			if revoked > 0 {
				_ = s.rdb.Del(ctx, redisKey).Err()
				return "", nil, errors.New("সেশনটি বাতিল হয়ে গেছে")
			}

			newAccessToken, err := s.generateAccessToken(sessionData.UserID, sessionData.SessionID, sessionData.Role)
			return newAccessToken, &sessionData, err
		}
	} else if !errors.Is(err, redis.Nil) {
		return "", nil, err
	}

	var expiresAt time.Time
	query := `
		SELECT s.id, s.user_id, s.expires_at, u.role
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.refresh_token_hash = $1
		  AND s.is_revoked = FALSE
		  AND s.expires_at > NOW()
		  AND u.is_active = TRUE
		  AND u.deleted_at IS NULL
	`
	err = s.db.QueryRow(ctx, query, tokenHash).Scan(
		&sessionData.SessionID, &sessionData.UserID, &expiresAt, &sessionData.Role,
	)
	if err != nil {
		return "", nil, errors.New("Invalid or expired refresh token")
	}

	remainingTTL := time.Until(expiresAt)
	if remainingTTL > 0 {
		cacheBytes, _ := json.Marshal(sessionData)
		_ = s.rdb.Set(ctx, redisKey, cacheBytes, remainingTTL).Err()
	}

	newAccessToken, err := s.generateAccessToken(sessionData.UserID, sessionData.SessionID, sessionData.Role)
	if err != nil {
		return "", nil, err
	}

	return newAccessToken, &sessionData, nil
}

func (s *AuthService) RevokeSession(ctx context.Context, sessionID uuid.UUID) error {
	var tokenHash string
	query := `
		UPDATE sessions
		SET is_revoked = TRUE
		WHERE id = $1 AND is_revoked = FALSE
		RETURNING refresh_token_hash
	`
	err := s.db.QueryRow(ctx, query, sessionID).Scan(&tokenHash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return fmt.Errorf("failed to revoke session: %w", err)
	}

	pipe := s.rdb.Pipeline()
	pipe.Del(ctx, "refresh_token:"+tokenHash)
	pipe.Set(ctx, "revoked_session:"+sessionID.String(), "1", 15*time.Minute)
	_, err = pipe.Exec(ctx)

	return err
}

func (s *AuthService) RevokeAllUserSessions(ctx context.Context, userID uuid.UUID) error {
	query := `
		UPDATE sessions
		SET is_revoked = TRUE
		WHERE user_id = $1 AND is_revoked = FALSE
		RETURNING id, refresh_token_hash
	`
	rows, err := s.db.Query(ctx, query, userID)
	if err != nil {
		return fmt.Errorf("failed to revoke all sessions: %w", err)
	}
	defer rows.Close()

	pipe := s.rdb.Pipeline()
	for rows.Next() {
		var sessID uuid.UUID
		var tokenHash string
		if err := rows.Scan(&sessID, &tokenHash); err != nil {
			return err
		}
		pipe.Del(ctx, "refresh_token:"+tokenHash)
		pipe.Set(ctx, "revoked_session:"+sessID.String(), "1", 15*time.Minute)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	_, err = pipe.Exec(ctx)
	return err
}
