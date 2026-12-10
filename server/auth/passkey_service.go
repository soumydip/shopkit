package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"uuid"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/jackc/pgx/v5"
)

// PasskeyInfo contains details about passkey.
//
type PasskeyInfo struct {
	ID         uuid.UUID  `json:"id"`
	DeviceName string     `json:"device_name"`
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at,omitempty"`
}

// webauthnUser represents webauthn user data.
//
type webauthnUser struct {
	id          uuid.UUID
	name        string
	displayName string
	credentials []webauthn.Credential
}

var errPasskeyNotRegistered = errors.New("this passkey is no longer registered on your account; remove it from your browser settings or sign in with password")

// WebAuthnID returns the WebAuthn user identifier.
//
func (u *webauthnUser) WebAuthnID() []byte                         { return u.id[:] }
// WebAuthnName returns the WebAuthn username.
//
func (u *webauthnUser) WebAuthnName() string                       { return u.name }
// WebAuthnDisplayName returns the WebAuthn display name.
//
func (u *webauthnUser) WebAuthnDisplayName() string                { return u.displayName }
// WebAuthnCredentials returns the user WebAuthn credentials.
//
func (u *webauthnUser) WebAuthnCredentials() []webauthn.Credential { return u.credentials }

// NewWebAuthn creates web authn.
//
func NewWebAuthn(rpDisplayName, rpID string, rpOrigins []string) (*webauthn.WebAuthn, error) {
	return webauthn.New(&webauthn.Config{
		RPDisplayName: rpDisplayName, // "Shopkit"
		RPID:          rpID,          // Local: "localhost"; production: "shopkit.in".
		RPOrigins:     rpOrigins,     // []string{"http://localhost:3000"}
	})
}

// loadWebAuthnUser loads web authn user.
//
func (s *AuthService) loadWebAuthnUser(ctx context.Context, userID uuid.UUID) (*webauthnUser, error) {
	var email, fullName string
	err := s.db.QueryRow(ctx, `
		SELECT email, full_name FROM users WHERE id = $1 AND deleted_at IS NULL
	`, userID).Scan(&email, &fullName)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.Query(ctx, `
		SELECT credential_id, public_key, attestation_type, transport,
		       flags_backup_eligible, flags_backup_state, sign_count, aaguid
		FROM user_passkeys
		WHERE user_id = $1
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var creds []webauthn.Credential
	for rows.Next() {
		var cred webauthn.Credential
		var transports []string
		err := rows.Scan(
			&cred.ID,
			&cred.PublicKey,
			&cred.AttestationType,
			&transports,
			&cred.Flags.BackupEligible,
			&cred.Flags.BackupState,
			&cred.Authenticator.SignCount,
			&cred.Authenticator.AAGUID,
		)
		if err != nil {
			return nil, err
		}
		for _, t := range transports {
			cred.Transport = append(cred.Transport, protocol.AuthenticatorTransport(t))
		}
		creds = append(creds, cred)
	}

	return &webauthnUser{
		id:          userID,
		name:        email,
		displayName: fullName,
		credentials: creds,
	}, nil
}

// BeginPasskeyRegistration begins passkey registration.
//
func (s *AuthService) BeginPasskeyRegistration(ctx context.Context, userID uuid.UUID) (*protocol.CredentialCreation, error) {
	wUser, err := s.loadWebAuthnUser(ctx, userID)
	if err != nil {
		return nil, fmt.Errorf("failed to load user: %w", err)
	}

	var excludeList []protocol.CredentialDescriptor
	for _, c := range wUser.credentials {
		excludeList = append(excludeList, c.Descriptor())
	}

	options, sessionData, err := s.webauthn.BeginRegistration(
		wUser,
		webauthn.WithExclusions(excludeList),
		webauthn.WithResidentKeyRequirement(protocol.ResidentKeyRequirementPreferred),
	)
	if err != nil {
		return nil, fmt.Errorf("failed to begin passkey registration: %w", err)
	}

	raw, err := json.Marshal(sessionData)
	if err != nil {
		return nil, err
	}
	if err := s.rdb.Set(ctx, "passkey:reg:"+userID.String(), raw, 5*time.Minute).Err(); err != nil {
		return nil, err
	}

	return options, nil
}

// FinishPasskeyRegistration finishes passkey registration.
//
func (s *AuthService) FinishPasskeyRegistration(ctx context.Context, userID uuid.UUID, deviceName string, parsedResponse *protocol.ParsedCredentialCreationData) (*PasskeyInfo, error) {
	raw, err := s.rdb.GetDel(ctx, "passkey:reg:"+userID.String()).Result()
	if err != nil {
		return nil, fmt.Errorf("passkey registration session expired")
	}

	var sessionData webauthn.SessionData
	if err := json.Unmarshal([]byte(raw), &sessionData); err != nil {
		return nil, err
	}

	wUser, err := s.loadWebAuthnUser(ctx, userID)
	if err != nil {
		return nil, err
	}

	credential, err := s.webauthn.CreateCredential(wUser, sessionData, parsedResponse)
	if err != nil {
		return nil, fmt.Errorf("failed to verify passkey: %w", err)
	}

	name := strings.TrimSpace(deviceName)
	if name == "" {
		name = "Passkey"
	}

	var transports []string
	for _, t := range credential.Transport {
		transports = append(transports, string(t))
	}

	passkeyID := uuid.NewV7()
	now := time.Now()
	_, err = s.db.Exec(ctx, `
		INSERT INTO user_passkeys (
			id, user_id, credential_id, public_key, attestation_type, transport,
			flags_backup_eligible, flags_backup_state, sign_count, aaguid, device_name, created_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
	`,
		passkeyID,
		userID,
		credential.ID,
		credential.PublicKey,
		credential.AttestationType,
		transports,
		credential.Flags.BackupEligible,
		credential.Flags.BackupState,
		credential.Authenticator.SignCount,
		credential.Authenticator.AAGUID,
		name,
		now,
	)
	if err != nil {
		return nil, fmt.Errorf("failed to save passkey: %w", err)
	}

	return &PasskeyInfo{
		ID:         passkeyID,
		DeviceName: name,
		CreatedAt:  now,
	}, nil
}

// BeginPasskeyLogin begins passkey login.
//
func (s *AuthService) BeginPasskeyLogin(ctx context.Context) (*protocol.CredentialAssertion, string, error) {
	options, sessionData, err := s.webauthn.BeginDiscoverableLogin()
	if err != nil {
		return nil, "", fmt.Errorf("failed to begin passkey login: %w", err)
	}

	challengeID, err := randomToken()
	if err != nil {
		return nil, "", err
	}

	raw, err := json.Marshal(sessionData)
	if err != nil {
		return nil, "", err
	}
	if err := s.rdb.Set(ctx, "passkey:login:"+challengeID, raw, 5*time.Minute).Err(); err != nil {
		return nil, "", err
	}

	return options, challengeID, nil
}

// FinishPasskeyLogin finishes passkey login.
//
func (s *AuthService) FinishPasskeyLogin(ctx context.Context, challengeID string, parsedResponse *protocol.ParsedCredentialAssertionData, userAgent, ipStr, deviceID string) (*User, string, string, error) {
	raw, err := s.rdb.GetDel(ctx, "passkey:login:"+strings.TrimSpace(challengeID)).Result()
	if err != nil {
		return nil, "", "", fmt.Errorf("passkey login challenge expired")
	}

	var sessionData webauthn.SessionData
	if err := json.Unmarshal([]byte(raw), &sessionData); err != nil {
		return nil, "", "", err
	}

	var matchedUserID uuid.UUID
	credential, err := s.webauthn.ValidateDiscoverableLogin(func(rawID, userHandle []byte) (webauthn.User, error) {
		var uID uuid.UUID
		err := s.db.QueryRow(ctx, `
			SELECT user_id FROM user_passkeys WHERE credential_id = $1
		`, rawID).Scan(&uID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, errPasskeyNotRegistered
			}
			return nil, err
		}
		matchedUserID = uID
		return s.loadWebAuthnUser(ctx, uID)
	}, sessionData, parsedResponse)
	if err != nil {
		if errors.Is(err, errPasskeyNotRegistered) {
			return nil, "", "", errPasskeyNotRegistered
		}
		return nil, "", "", fmt.Errorf("passkey verification failed")
	}
	// Update the passkey signature count and last-used timestamp.
	_, _ = s.db.Exec(ctx, `
		UPDATE user_passkeys
		SET sign_count = $1, last_used_at = NOW()
		WHERE credential_id = $2
	`, credential.Authenticator.SignCount, credential.ID)

	var user User
	var lockUntil *time.Time
	err = s.db.QueryRow(ctx, `
		SELECT id, full_name, email, COALESCE(phone, ''), role, is_active, is_blocked, lock_until
		FROM users
		WHERE id = $1 AND deleted_at IS NULL
	`, matchedUserID).Scan(&user.ID, &user.Name, &user.Email, &user.Phone, &user.Role, &user.IsActive, &user.IsBlocked, &lockUntil)
	if err != nil {
		return nil, "", "", err
	}
	if user.IsBlocked {
		return nil, "", "", ErrAccountBlocked
	}
	if !user.IsActive || (lockUntil != nil && lockUntil.After(time.Now())) {
		return nil, "", "", ErrAccountDisabled
	}

	accessToken, refreshToken, err := s.createSession(ctx, user.ID, user.Role, userAgent, ipStr, deviceID)
	if err != nil {
		return nil, "", "", err
	}

	return &user, accessToken, refreshToken, nil
}

// ListPasskeys lists passkeys.
//
func (s *AuthService) ListPasskeys(ctx context.Context, userID uuid.UUID) ([]PasskeyInfo, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, device_name, created_at, last_used_at
		FROM user_passkeys
		WHERE user_id = $1
		ORDER BY created_at DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]PasskeyInfo, 0)
	for rows.Next() {
		var item PasskeyInfo
		if err := rows.Scan(&item.ID, &item.DeviceName, &item.CreatedAt, &item.LastUsedAt); err != nil {
			return nil, err
		}
		list = append(list, item)
	}
	return list, nil
}

// DeletePasskey deletes passkey.
//
func (s *AuthService) DeletePasskey(ctx context.Context, userID, passkeyID uuid.UUID) error {
	res, err := s.db.Exec(ctx, `
		DELETE FROM user_passkeys WHERE id = $1 AND user_id = $2
	`, passkeyID, userID)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return nil
}
