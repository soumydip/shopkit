package realtime
import (
	"Shopkit/auth"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"
	"uuid"

	"github.com/gin-gonic/gin"
)


// Event represents event data.
//
type Event struct {
	Type      string `json:"type"`
	Payload   any    `json:"payload"`
	Timestamp int64  `json:"timestamp"`
}

// Client represents client data.
//
type Client struct {
	ID     uuid.UUID
	UserID uuid.UUID
	Role   auth.UserRole
	Send   chan Event
}

// Hub represents hub data.
//
type Hub struct {
	mu      sync.RWMutex
	clients map[uuid.UUID]*Client
}

// NewHub creates hub.
//
func NewHub() *Hub {
	return &Hub{
		clients: make(map[uuid.UUID]*Client),
	}
}

// Register registers a client with the realtime event hub.
//
func (h *Hub) Register(c *Client) {
	h.mu.Lock()
	h.clients[c.ID] = c
	h.mu.Unlock()
}

// Unregister removes a client from the realtime event hub.
//
func (h *Hub) Unregister(clientID uuid.UUID) {
	h.mu.Lock()
	if c, ok := h.clients[clientID]; ok {
		close(c.Send)
		delete(h.clients, clientID)
	}
	h.mu.Unlock()
}

// SendToUser sends to user.
//
func (h *Hub) SendToUser(userID uuid.UUID, event Event) {
	if h == nil || userID == uuid.Nil() {
		return
	}
	event.Timestamp = time.Now().UnixMilli()

	h.mu.RLock()
	defer h.mu.RUnlock()

	for _, c := range h.clients {
		if c.UserID == userID {
			select {
			case c.Send <- event:
			default:
			}
		}
	}
}

// SendToRole sends to role.
//
func (h *Hub) SendToRole(role string, event Event) {
	if h == nil || role == "" {
		return
	}
	event.Timestamp = time.Now().UnixMilli()

	h.mu.RLock()
	defer h.mu.RUnlock()

	for _, c := range h.clients {
		if string(c.Role) == role {
			select {
			case c.Send <- event:
			default:
			}
		}
	}
}

// Broadcast sends an event to all connected clients.
//
func (h *Hub) Broadcast(event Event) {
	if h == nil {
		return
	}
	event.Timestamp = time.Now().UnixMilli()

	h.mu.RLock()
	defer h.mu.RUnlock()

	for _, c := range h.clients {
		select {
		case c.Send <- event:
		default:
		}
	}
}

// StreamHandler streams authenticated realtime events using server-sent events.
//
//	@Summary Stream Handler
//	@Description Streams authenticated realtime events using server-sent events.
//	@Tags Realtime
//	@Accept json
//	@Produce text/event-stream
//	@Success 200 {string} string "Server-sent event stream"
//	@Failure 400 {string} string "Invalid request"
//	@Failure 401 {string} string "Authentication required or request unauthorized"
//	@Failure 500 {string} string "Internal server error"
//	@Security CookieAuth
//	@Router /events/stream [get]
func (h *Hub) StreamHandler(c *gin.Context) {
	userIDVal, exists := c.Get("userID")
	if !exists {
		c.AbortWithStatus(http.StatusUnauthorized)
		return
	}

	var userID uuid.UUID
	switch v := userIDVal.(type) {
	case uuid.UUID:
		userID = v
	case string:
		parsed, err := uuid.Parse(v)
		if err != nil {
			c.AbortWithStatus(http.StatusUnauthorized)
			return
		}
		userID = parsed
	default:
		c.AbortWithStatus(http.StatusUnauthorized)
		return
	}

	roleVal, _ := c.Get("role")
	var role auth.UserRole
	switch r := roleVal.(type) {
	case auth.UserRole:
		role = r
	case string:
		role = auth.UserRole(r)
	}

	rc := http.NewResponseController(c.Writer)
	_ = rc.SetWriteDeadline(time.Time{})

	c.Writer.Header().Set("Content-Type", "text/event-stream")
	c.Writer.Header().Set("Cache-Control", "no-cache")
	c.Writer.Header().Set("Connection", "keep-alive")
	c.Writer.Header().Set("X-Accel-Buffering", "no")

	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}

	client := &Client{
		ID:     uuid.New(),
		UserID: userID,
		Role:   role,
		Send:   make(chan Event, 32),
	}
	h.Register(client)
	defer h.Unregister(client.ID)

	_, _ = fmt.Fprintf(c.Writer, "event: connected\ndata: {\"status\":\"connected\",\"role\":%q}\n\n", string(role))
	flusher.Flush()

	heartbeat := time.NewTicker(25 * time.Second)
	defer heartbeat.Stop()

	ctx := c.Request.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case <-heartbeat.C:
			_, _ = fmt.Fprintf(c.Writer, ": ping\n\n")
			flusher.Flush()
		case ev, open := <-client.Send:
			if !open {
				return
			}
			raw, err := json.Marshal(ev)
			if err != nil {
				continue
			}
			_, _ = fmt.Fprintf(c.Writer, "event: %s\ndata: %s\n\n", ev.Type, raw)
			flusher.Flush()
		}
	}
}


// PublishUserEvent publishes user event.
//
func (h *Hub) PublishUserEvent(userID uuid.UUID, eventType string, payload any) {
	h.Publish(Message{
		Scope:   ScopeUser,
		UserID:  userID,
		Type:    eventType,
		Payload: payload,
	})
}