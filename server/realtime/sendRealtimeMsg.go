package realtime

import (
	"Shopkit/auth"
	"uuid"
)

// TargetScope represents target scope data.
//
type TargetScope string

const (
	ScopeUser      TargetScope = "user"      // Only for a specific user
	ScopeRole      TargetScope = "role"      // Only for users with a specific role
	ScopeBroadcast TargetScope = "broadcast" // For all connected users
)

// Message represents message data.
//
type Message struct {
	Scope   TargetScope
	UserID  uuid.UUID     // Required if ScopeUser is used
	Role    auth.UserRole // Required if ScopeRole is used
	Type    string        // e.g., "product.created", "stock.updated", "user.blocked", "order.created"
	Payload any           // Any struct or map
}

// Publish publishes a realtime message to its target scope.
//
func (h *Hub) Publish(msg Message) {
	if h == nil || msg.Type == "" {
		return
	}

	ev := Event{
		Type:    msg.Type,
		Payload: msg.Payload,
	}

	switch msg.Scope {
	case ScopeUser:
		h.SendToUser(msg.UserID, ev)
	case ScopeRole:
		h.SendToRole(string(msg.Role), ev)
	case ScopeBroadcast:
		h.Broadcast(ev)
	}
}
