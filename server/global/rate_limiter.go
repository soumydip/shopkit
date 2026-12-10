package global

import (
	"fmt"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

// clientEntry represents client entry data.
//
type clientEntry struct {
	limiter  *rate.Limiter
	lastSeen time.Time
}

// BucketRule represents bucket rule data.
//
type BucketRule struct {
	Rate    rate.Limit                // per second requests (Token Generation Rate)
	Burst   int                       // maximum burst size (Token Bucket Size)
	KeyFunc func(*gin.Context) string // default: userID if exists, otherwise ClientIP
}

// GoogleRateLimiter represents google rate limiter data.
//
type GoogleRateLimiter struct {
	defaultRule BucketRule
}

var defaultLimiter *GoogleRateLimiter

// InitRateLimiter initializes the shared token-bucket rate limiter.
//
func InitRateLimiter(defaultRule BucketRule) *GoogleRateLimiter {
	defaultLimiter = NewGoogleRateLimiter(defaultRule)
	return defaultLimiter
}

// DefaultRateLimit provides default behavior for rate limit.
//
func DefaultRateLimit() gin.HandlerFunc {
	if defaultLimiter == nil {
		defaultLimiter = NewGoogleRateLimiter(BucketRule{})
	}
	return defaultLimiter.Default()
}

// CustomRateLimit creates a custom rate limit.
//
func CustomRateLimit(rule BucketRule) gin.HandlerFunc {
	if defaultLimiter == nil {
		defaultLimiter = NewGoogleRateLimiter(BucketRule{})
	}
	return defaultLimiter.Limit(rule)
}

// NewGoogleRateLimiter creates google rate limiter.
//
func NewGoogleRateLimiter(defaultRule BucketRule) *GoogleRateLimiter {
	if defaultRule.Rate <= 0 {
		defaultRule.Rate = rate.Every(time.Second) // per second 1 token (60 tokens per minute)
	}
	if defaultRule.Burst <= 0 {
		defaultRule.Burst = 60 // maximum burst size of 60 tokens
	}
	if defaultRule.KeyFunc == nil {
		defaultRule.KeyFunc = defaultClientKey
	}

	return &GoogleRateLimiter{
		defaultRule: defaultRule,
	}
}

// defaultClientKey determines the default client key used for rate limiting.
//
func defaultClientKey(c *gin.Context) string {
	if uid, exists := c.Get("userID"); exists && uid != nil {
		return fmt.Sprintf("user:%v", uid)
	}
	return "ip:" + c.ClientIP()
}

// Default returns middleware using the default rate-limit rule.
//
func (g *GoogleRateLimiter) Default() gin.HandlerFunc {
	return g.Limit(g.defaultRule)
}

// Limit returns middleware using the supplied rate-limit rule.
//
func (g *GoogleRateLimiter) Limit(rule BucketRule) gin.HandlerFunc {
	if rule.Rate <= 0 {
		rule.Rate = g.defaultRule.Rate
	}
	if rule.Burst <= 0 {
		rule.Burst = g.defaultRule.Burst
	}
	if rule.KeyFunc == nil {
		rule.KeyFunc = g.defaultRule.KeyFunc
	}

	var (
		mu      sync.Mutex
		clients = make(map[string]*clientEntry)
	)

	// Clean up old clients every 5 minutes
	go func() {
		ticker := time.NewTicker(5 * time.Minute)
		defer ticker.Stop()
		for range ticker.C {
			mu.Lock()
			for key, entry := range clients {
				if time.Since(entry.lastSeen) > 10*time.Minute {
					delete(clients, key)
				}
			}
			mu.Unlock()
		}
	}()

	return func(c *gin.Context) {
		key := rule.KeyFunc(c)
		if key == "" {
			key = "ip:" + c.ClientIP()
		}

		mu.Lock()
		entry, exists := clients[key]
		if !exists {
			entry = &clientEntry{
				limiter: rate.NewLimiter(rule.Rate, rule.Burst),
			}
			clients[key] = entry
		}
		entry.lastSeen = time.Now()
		limiter := entry.limiter
		mu.Unlock()

		// Reserve a token and check how long to wait
		res := limiter.Reserve()
		if !res.OK() {
			SendError(c, http.StatusTooManyRequests, "Rate limit exceeded.")
			c.Abort()
			return
		}

		delay := res.Delay()
		if delay > 0 {
			res.Cancel()
			retryAfterSec := int(delay.Seconds()) + 1
			c.Header("Retry-After", strconv.Itoa(retryAfterSec))
			SendError(
				c,
				http.StatusTooManyRequests,
				fmt.Sprintf("Too many requests. Please try again in %d seconds.", retryAfterSec),
			)
			c.Abort()
			return
		}

		c.Next()
	}
}
