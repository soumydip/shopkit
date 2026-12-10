package users

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

const (
	userCacheKeyPref    = "admin:user:"
	userCacheTTL        = 10 * time.Minute
	profileCacheKeyPref = "user_profile:"
	blockedKeyPref      = "user:blocked:"
	blockedKeyTTL       = 15 * time.Minute

	defaultPageSize = 20
	maxPageSize     = 30
)

var ErrInvalidCursor = errors.New("invalid cursor")
var ErrUserNotFound = errors.New("user not found")

// sortSpec represents sort spec data.
//
type sortSpec struct{ expr, cast string }

var sortSpecs = map[string]sortSpec{
	"name":       {"LOWER(u.full_name)", "text"},
	"id":         {"u.id", "uuid"},
	"created_at": {"u.created_at", "timestamptz"},
}

// UserManagementService provides operations for user management.
//
type UserManagementService struct {
	pg  *pgxpool.Pool
	rds *redis.Client
}

// NewUserManagementService creates user management service.
//
func NewUserManagementService(pg *pgxpool.Pool, rds *redis.Client) *UserManagementService {
	return &UserManagementService{pg: pg, rds: rds}
}

// normalize normalizes user-list filters and pagination defaults.
//
func (p *ListUsersParams) normalize() {
	if p.Limit <= 0 {
		p.Limit = defaultPageSize
	}
	if p.Limit > maxPageSize {
		p.Limit = maxPageSize
	}
	if _, ok := sortSpecs[p.SortBy]; !ok {
		p.SortBy = "name"
	}
	if p.Order != "desc" {
		p.Order = "asc"
	}
	p.Search = strings.TrimSpace(p.Search)
}

// ListUsers lists users.
//
func (s *UserManagementService) ListUsers(ctx context.Context, p ListUsersParams) (*UsersPage, error) {
	p.normalize()

	ids, keys, err := s.queryPageIDs(ctx, p)
	if err != nil {
		return nil, err
	}

	hasMore := len(ids) > p.Limit
	if hasMore {
		ids, keys = ids[:p.Limit], keys[:p.Limit]
	}

	users, err := s.loadUsers(ctx, ids)
	if err != nil {
		return nil, err
	}

	page := &UsersPage{Users: users, HasMore: hasMore}
	if hasMore {
		last := len(ids) - 1
		page.NextCursor = encodeCursor(cursor{
			SortBy: p.SortBy, Order: p.Order, Value: keys[last], ID: ids[last],
		})
	}
	return page, nil
}

// queryPageIDs queries page ids.
//
func (s *UserManagementService) queryPageIDs(ctx context.Context, p ListUsersParams) (ids, keys []string, err error) {
	spec := sortSpecs[p.SortBy]
	dir, cmp := "ASC", ">"
	if p.Order == "desc" {
		dir, cmp = "DESC", "<"
	}

	var args []any
	add := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}

	where := []string{"u.deleted_at IS NULL"}

	if p.Search != "" {
		ph := add("%" + escapeLike(p.Search) + "%")
		where = append(where, fmt.Sprintf("(u.full_name ILIKE %s OR u.email ILIKE %s)", ph, ph))
	}
	if p.Role != "" {
		where = append(where, "u.role::text = "+add(p.Role))
	}
	if p.Blocked != nil {
		where = append(where, "u.is_blocked = "+add(*p.Blocked))
	}
	if p.Cursor != "" {
		c, err := decodeCursor(p.Cursor)
		if err != nil || c.SortBy != p.SortBy || c.Order != p.Order {
			return nil, nil, ErrInvalidCursor
		}
		v, id := add(c.Value), add(c.ID)
		where = append(where, fmt.Sprintf("(%s, u.id) %s (%s::text::%s, %s::text::uuid)",
			spec.expr, cmp, v, spec.cast, id))
	}

	limitPH := add(p.Limit + 1)

	query := fmt.Sprintf(`
		SELECT u.id::text, (%[1]s)::text
		FROM users u
		WHERE %[2]s
		ORDER BY %[1]s %[3]s, u.id %[3]s
		LIMIT %[4]s`,
		spec.expr, strings.Join(where, " AND "), dir, limitPH)

	rows, err := s.pg.Query(ctx, query, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var id, key string
		if err := rows.Scan(&id, &key); err != nil {
			return nil, nil, err
		}
		ids = append(ids, id)
		keys = append(keys, key)
	}
	return ids, keys, rows.Err()
}

// loadUsers loads users.
//
func (s *UserManagementService) loadUsers(ctx context.Context, ids []string) ([]AdminUser, error) {
	if len(ids) == 0 {
		return []AdminUser{}, nil
	}

	cacheKeys := make([]string, len(ids))
	for i, id := range ids {
		cacheKeys[i] = userCacheKeyPref + id
	}

	found := make(map[string]AdminUser, len(ids))
	var missing []string

	vals, mgetErr := s.rds.MGet(ctx, cacheKeys...).Result()
	for i, id := range ids {
		if mgetErr == nil {
			if str, ok := vals[i].(string); ok {
				var u AdminUser
				if json.Unmarshal([]byte(str), &u) == nil {
					found[id] = u
					continue
				}
			}
		}
		missing = append(missing, id)
	}

	if len(missing) > 0 {
		fresh, err := s.fetchUsersFromDB(ctx, missing)
		if err != nil {
			return nil, err
		}
		pipe := s.rds.Pipeline()
		for id, u := range fresh {
			found[id] = u
			if b, err := json.Marshal(u); err == nil {
				pipe.Set(ctx, userCacheKeyPref+id, b, userCacheTTL)
			}
		}
		_, _ = pipe.Exec(ctx)
	}

	out := make([]AdminUser, 0, len(ids))
	for _, id := range ids {
		if u, ok := found[id]; ok {
			out = append(out, u)
		}
	}
	return out, nil
}

// fetchUsersFromDB fetches users from db.
//
func (s *UserManagementService) fetchUsersFromDB(ctx context.Context, ids []string) (map[string]AdminUser, error) {
	const query = `
		SELECT u.id::text, u.full_name, u.email, u.role::text, u.is_blocked, u.lock_until,
		       u.created_at, COALESCE(o.cnt, 0), COALESCE(o.total, 0)::float8
		FROM users u
		LEFT JOIN LATERAL (
			SELECT COUNT(*) AS cnt, SUM(total_amount) AS total
			FROM orders
			WHERE user_id = u.id AND status <> 'cancelled'
		) o ON TRUE
		WHERE u.id = ANY($1::uuid[]) AND u.deleted_at IS NULL`

	rows, err := s.pg.Query(ctx, query, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[string]AdminUser, len(ids))
	for rows.Next() {
		var u AdminUser
		var idStr string
		if err := rows.Scan(&idStr, &u.Name, &u.Email, &u.Role, &u.IsBlocked, &u.LockUntil,
			&u.CreatedAt, &u.OrderCount, &u.TotalSpent); err != nil {
			return nil, err
		}
		if u.ID, err = uuid.Parse(idStr); err != nil {
			return nil, err
		}
		out[idStr] = u
	}
	return out, rows.Err()
}

// SetBlocked sets blocked.
//
func (s *UserManagementService) SetBlocked(ctx context.Context, userID uuid.UUID, blocked bool) error {
	tx, err := s.pg.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx,
		`UPDATE users SET is_blocked = $2 WHERE id = $1::uuid AND deleted_at IS NULL`,
		userID.String(), blocked)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("user not found")
	}

	if blocked {
		if _, err := tx.Exec(ctx,
			`UPDATE sessions SET is_revoked = TRUE WHERE user_id = $1::uuid AND is_revoked = FALSE`,
			userID.String()); err != nil {
			return err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return err
	}

	if blocked {
		_ = s.rds.Set(ctx, blockedKeyPref+userID.String(), "1", blockedKeyTTL).Err()
	} else {
		_ = s.rds.Del(ctx, blockedKeyPref+userID.String()).Err()
	}
	s.InvalidateUser(ctx, userID)
	return nil
}

// LockUser locks user.
//
func (s *UserManagementService) LockUser(ctx context.Context, userID uuid.UUID, until time.Time) error {
	if !until.After(time.Now()) {
		return errors.New("lock time must be in the future")
	}

	tx, err := s.pg.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx,
		`UPDATE users SET lock_until = $2 WHERE id = $1::uuid AND deleted_at IS NULL`,
		userID.String(), until)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("user not found")
	}

	if _, err := tx.Exec(ctx,
		`UPDATE sessions SET is_revoked = TRUE WHERE user_id = $1::uuid AND is_revoked = FALSE`,
		userID.String()); err != nil {
		return err
	}

	if err := tx.Commit(ctx); err != nil {
		return err
	}

	_ = s.rds.Set(ctx, blockedKeyPref+userID.String(), "1", time.Until(until)).Err()
	s.InvalidateUser(ctx, userID)
	return nil
}

// UnlockUser unlocks user.
//
func (s *UserManagementService) UnlockUser(ctx context.Context, userID uuid.UUID) error {
	tag, err := s.pg.Exec(ctx,
		`UPDATE users SET lock_until = NULL WHERE id = $1::uuid AND deleted_at IS NULL`,
		userID.String())
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("user not found")
	}

	var blocked bool
	if err := s.pg.QueryRow(ctx,
		`SELECT is_blocked FROM users WHERE id = $1::uuid`, userID.String()).Scan(&blocked); err == nil && !blocked {
		_ = s.rds.Del(ctx, blockedKeyPref+userID.String()).Err()
	}
	s.InvalidateUser(ctx, userID)
	return nil
}

// UpdateRole updates role.
//
func (s *UserManagementService) UpdateRole(ctx context.Context, userID uuid.UUID, role string) error {
	tag, err := s.pg.Exec(ctx,
		`UPDATE users SET role = $2::user_role WHERE id = $1::uuid AND deleted_at IS NULL`,
		userID.String(), role)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("user not found")
	}
	s.InvalidateUser(ctx, userID)
	return nil
}

// InvalidateUser invalidates user.
//
func (s *UserManagementService) InvalidateUser(ctx context.Context, userID uuid.UUID) {
	id := userID.String()
	_ = s.rds.Del(ctx, userCacheKeyPref+id, profileCacheKeyPref+id).Err()
}

// escapeLike escapes like.
//
func escapeLike(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

// encodeCursor encodes cursor.
//
func encodeCursor(c cursor) string {
	b, _ := json.Marshal(c)
	return base64.RawURLEncoding.EncodeToString(b)
}

// decodeCursor decodes cursor.
//
func decodeCursor(s string) (cursor, error) {
	var c cursor
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return c, err
	}
	if err := json.Unmarshal(b, &c); err != nil {
		return c, err
	}
	if _, err := uuid.Parse(c.ID); err != nil {
		return c, err
	}
	return c, nil
}
