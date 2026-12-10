package order

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

var (
	ErrEmptyCart            = errors.New("your cart is empty")
	ErrItemOutOfStock       = errors.New("one or more items in your cart are out of stock or unavailable")
	ErrOrderNotFound        = errors.New("order not found")
	ErrForbiddenOrderAccess = errors.New("you do not have permission to access this order")
	ErrOrderCannotBeChanged = errors.New("order cannot be cancelled or modified in its current status")
)

// OrderService provides operations for order.
//
type OrderService struct {
	db  *pgxpool.Pool
	rdb *redis.Client
}

// NewOrderService creates order service.
//
func NewOrderService(db *pgxpool.Pool, rdb *redis.Client) *OrderService {
	return &OrderService{
		db:  db,
		rdb: rdb,
	}
}

// generateOrderNumber generates order number.
//
func generateOrderNumber() string {
	b := make([]byte, 3)
	_, _ = rand.Read(b)
	return fmt.Sprintf("ORD-%s-%s", time.Now().Format("20060102"), strings.ToUpper(hex.EncodeToString(b)))
}

// invalidateCachesAfterStockChange invalidates caches after stock change.
//
func (s *OrderService) invalidateCachesAfterStockChange(ctx context.Context, userID uuid.UUID, productIDs []uuid.UUID) {
	if s.rdb == nil {
		return
	}
	_ = s.rdb.Del(ctx, "cart:user:"+userID.String()).Err()

	for _, pid := range productIDs {
		_ = s.rdb.Del(ctx, "products:detail:"+pid.String()).Err()
	}

	iter := s.rdb.Scan(ctx, 0, "products:list:*", 100).Iterator()
	for iter.Next(ctx) {
		_ = s.rdb.Del(ctx, iter.Val()).Err()
	}
}

// attachItemsToOrders loads product details and attaches them to each order.
//
func (s *OrderService) attachItemsToOrders(ctx context.Context, orders []Order) error {
	if len(orders) == 0 {
		return nil
	}

	orderIDs := make([]uuid.UUID, len(orders))
	orderIndex := make(map[uuid.UUID]int, len(orders))
	for i := range orders {
		orders[i].Items = make([]OrderItem, 0)
		orderIDs[i] = orders[i].ID
		orderIndex[orders[i].ID] = i
	}

	rows, err := s.db.Query(ctx, `
		SELECT
			id, order_id, product_id, category_id, COALESCE(category_name, ''),
			seller_id, product_name, COALESCE(product_slug, ''), product_sku,
			COALESCE(product_image, ''), COALESCE(product_attributes, '{}'::jsonb),
			unit_price, quantity, subtotal
		FROM order_items
		WHERE order_id = ANY($1)
	`, orderIDs)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var (
			it      OrderItem
			orderID uuid.UUID
			attrRaw []byte
		)
		if err := rows.Scan(
			&it.ID, &orderID, &it.ProductID, &it.CategoryID, &it.CategoryName,
			&it.SellerID, &it.ProductName, &it.ProductSlug, &it.ProductSKU,
			&it.ProductImage, &attrRaw, &it.UnitPrice, &it.Quantity, &it.Subtotal,
		); err != nil {
			return err
		}

		if len(attrRaw) > 0 {
			_ = json.Unmarshal(attrRaw, &it.ProductAttributes)
		}

		if idx, exists := orderIndex[orderID]; exists {
			orders[idx].Items = append(orders[idx].Items, it)
		}
	}

	return rows.Err()
}

var (
	ErrOnlinePaymentLimitExceeded = errors.New("online payment is limited to ₹5,00,000 per order; please reduce item quantities or choose COD")
)

const MaxRazorpayOrderAmountINR = 500000.0

// Checkout checks out.
//
func (s *OrderService) Checkout(ctx context.Context, userID uuid.UUID, req CheckoutReq) (*Order, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	rows, err := tx.Query(ctx, `
		SELECT
			ci.product_id,
			ci.quantity,
			p.category_id,
			COALESCE(c.name, '') AS category_name,
			p.seller_id,
			p.name,
			p.slug,
			p.sku,
			p.images,
			COALESCE(p.attributes, '{}'::jsonb),
			p.price,
			p.discount_price,
			p.stock,
			(p.is_active AND p.deleted_at IS NULL) AS is_active
		FROM cart_items ci
		JOIN products p ON p.id = ci.product_id
		LEFT JOIN categories c ON c.id = p.category_id
		WHERE ci.user_id = $1
		FOR UPDATE OF p
	`, userID)
	if err != nil {
		return nil, err
	}

	type lockedCartItem struct {
		productID     uuid.UUID
		categoryID    *uuid.UUID
		categoryName  string
		sellerID      uuid.UUID
		quantity      int
		name          string
		slug          string
		sku           string
		image         string
		attributesRaw []byte
		attributes    map[string]any
		price         float64
		discountPrice *float64
		unitPrice     float64
		subtotal      float64
	}

	var lockedItems []lockedCartItem
	var originalSubtotal, finalSubtotal float64

	for rows.Next() {
		var (
			item     lockedCartItem
			images   []string
			stock    int
			isActive bool
		)
		if err := rows.Scan(
			&item.productID,
			&item.quantity,
			&item.categoryID,
			&item.categoryName,
			&item.sellerID,
			&item.name,
			&item.slug,
			&item.sku,
			&images,
			&item.attributesRaw,
			&item.price,
			&item.discountPrice,
			&stock,
			&isActive,
		); err != nil {
			rows.Close()
			return nil, err
		}

		if !isActive || stock < item.quantity {
			rows.Close()
			return nil, fmt.Errorf("%w: '%s' (available: %d)", ErrItemOutOfStock, item.name, stock)
		}

		if len(images) > 0 {
			item.image = images[0]
		}
		if len(item.attributesRaw) > 0 {
			_ = json.Unmarshal(item.attributesRaw, &item.attributes)
		} else {
			item.attributesRaw = []byte("{}")
		}

		item.unitPrice = item.price
		if item.discountPrice != nil {
			item.unitPrice = *item.discountPrice
		}
		item.subtotal = item.unitPrice * float64(item.quantity)

		originalSubtotal += item.price * float64(item.quantity)
		finalSubtotal += item.subtotal
		lockedItems = append(lockedItems, item)
	}
	rows.Close()

	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(lockedItems) == 0 {
		return nil, ErrEmptyCart
	}

	shippingFee := 0.0
	if finalSubtotal < 500 {
		shippingFee = 50.0
	}
	discountTotal := originalSubtotal - finalSubtotal
	totalAmount := finalSubtotal + shippingFee

	// Validate online payment limit before creating order or deducting stock
	method := strings.ToLower(strings.TrimSpace(req.PaymentMethod))
	if (method == "razorpay" || method == "online") && totalAmount > MaxRazorpayOrderAmountINR {
		return nil, ErrOnlinePaymentLimitExceeded
	}

	orderID := uuid.NewV7()
	orderNumber := generateOrderNumber()

	addrJSON, err := json.Marshal(req.ShippingAddress)
	if err != nil {
		return nil, err
	}

	var createdAt, updatedAt time.Time
	err = tx.QueryRow(ctx, `
		INSERT INTO orders (
			id, order_number, user_id, status, payment_method, payment_status,
			subtotal, discount_total, shipping_fee, total_amount, shipping_address, notes
		)
		VALUES ($1, $2, $3, 'pending', $4, 'pending', $5, $6, $7, $8, $9, $10)
		RETURNING created_at, updated_at
	`, orderID, orderNumber, userID, req.PaymentMethod, originalSubtotal, discountTotal, shippingFee, totalAmount, addrJSON, req.Notes).Scan(&createdAt, &updatedAt)
	if err != nil {
		return nil, err
	}

	orderItems := make([]OrderItem, 0, len(lockedItems))
	var affectedProductIDs []uuid.UUID

	for _, item := range lockedItems {
		itemID := uuid.NewV7()

		pid := item.productID
		_, err = tx.Exec(ctx, `
			INSERT INTO order_items (
				id, order_id, product_id, category_id, category_name, seller_id,
				product_name, product_slug, product_sku, product_image,
				product_attributes, unit_price, quantity, subtotal
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
		`, itemID, orderID, pid, item.categoryID, item.categoryName, item.sellerID, item.name, item.slug, item.sku, item.image, item.attributesRaw, item.unitPrice, item.quantity, item.subtotal)
		if err != nil {
			return nil, err
		}

		_, err = tx.Exec(ctx, `
			UPDATE products
			SET stock = stock - $1, updated_at = NOW()
			WHERE id = $2
		`, item.quantity, pid)
		if err != nil {
			return nil, err
		}

		affectedProductIDs = append(affectedProductIDs, pid)
		orderItems = append(orderItems, OrderItem{
			ID:                itemID,
			ProductID:         &pid,
			CategoryID:        item.categoryID,
			CategoryName:      item.categoryName,
			SellerID:          item.sellerID,
			ProductName:       item.name,
			ProductSlug:       item.slug,
			ProductSKU:        item.sku,
			ProductImage:      item.image,
			ProductAttributes: item.attributes,
			UnitPrice:         item.unitPrice,
			Quantity:          item.quantity,
			Subtotal:          item.subtotal,
		})
	}

	if _, err := tx.Exec(ctx, `DELETE FROM cart_items WHERE user_id = $1`, userID); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	s.invalidateCachesAfterStockChange(ctx, userID, affectedProductIDs)

	return &Order{
		ID:              orderID,
		OrderNumber:     orderNumber,
		UserID:          userID,
		Status:          "pending",
		PaymentMethod:   req.PaymentMethod,
		PaymentStatus:   "pending",
		Subtotal:        originalSubtotal,
		DiscountTotal:   discountTotal,
		ShippingFee:     shippingFee,
		TotalAmount:     totalAmount,
		ShippingAddress: req.ShippingAddress,
		Notes:           req.Notes,
		Items:           orderItems,
		CreatedAt:       createdAt,
		UpdatedAt:       updatedAt,
	}, nil
}

// GetUserOrders retrieves user orders.
//
func (s *OrderService) GetUserOrders(ctx context.Context, userID uuid.UUID, page, limit int) ([]Order, int, error) {
	var total int
	if err := s.db.QueryRow(ctx, `SELECT COUNT(*) FROM orders WHERE user_id = $1`, userID).Scan(&total); err != nil {
		return nil, 0, err
	}

	offset := (page - 1) * limit
	rows, err := s.db.Query(ctx, `
		SELECT
			id, order_number, user_id, status, payment_method, payment_status,
			subtotal, discount_total, shipping_fee, total_amount, shipping_address,
			COALESCE(notes, ''), created_at, updated_at
		FROM orders
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT $2 OFFSET $3
	`, userID, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	orders := make([]Order, 0)
	for rows.Next() {
		var o Order
		var addrRaw []byte
		if err := rows.Scan(
			&o.ID, &o.OrderNumber, &o.UserID, &o.Status, &o.PaymentMethod, &o.PaymentStatus,
			&o.Subtotal, &o.DiscountTotal, &o.ShippingFee, &o.TotalAmount, &addrRaw,
			&o.Notes, &o.CreatedAt, &o.UpdatedAt,
		); err != nil {
			return nil, 0, err
		}
		_ = json.Unmarshal(addrRaw, &o.ShippingAddress)
		orders = append(orders, o)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}

	if err := s.attachItemsToOrders(ctx, orders); err != nil {
		return nil, 0, err
	}

	return orders, total, nil
}

// GetOrderDetails retrieves order details.
//
func (s *OrderService) GetOrderDetails(ctx context.Context, orderID, requesterID uuid.UUID, requesterRole string) (*Order, error) {
	var o Order
	var addrRaw []byte
	err := s.db.QueryRow(ctx, `
		SELECT
			id, order_number, user_id, status, payment_method, payment_status,
			subtotal, discount_total, shipping_fee, total_amount, shipping_address,
			COALESCE(notes, ''), created_at, updated_at
		FROM orders
		WHERE id = $1
	`, orderID).Scan(
		&o.ID, &o.OrderNumber, &o.UserID, &o.Status, &o.PaymentMethod, &o.PaymentStatus,
		&o.Subtotal, &o.DiscountTotal, &o.ShippingFee, &o.TotalAmount, &addrRaw,
		&o.Notes, &o.CreatedAt, &o.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrOrderNotFound
		}
		return nil, err
	}

	if requesterRole != "admin" && o.UserID != requesterID {
		return nil, ErrForbiddenOrderAccess
	}

	_ = json.Unmarshal(addrRaw, &o.ShippingAddress)

	singleSlice := []Order{o}
	if err := s.attachItemsToOrders(ctx, singleSlice); err != nil {
		return nil, err
	}

	return &singleSlice[0], nil
}

// CancelOrder cancels an eligible order and restores its reserved stock.
//
func (s *OrderService) CancelOrder(ctx context.Context, orderID, userID uuid.UUID) (*Order, error) {
	return s.changeStatusWithStockRestore(ctx, orderID, userID, "customer", "cancelled", nil)
}

// AdminUpdateOrderStatus updates an order status and applies any required stock changes.
//
func (s *OrderService) AdminUpdateOrderStatus(ctx context.Context, orderID, adminID uuid.UUID, req UpdateOrderStatusReq) (*Order, error) {
	return s.changeStatusWithStockRestore(ctx, orderID, adminID, "admin", req.Status, req.PaymentStatus)
}

// changeStatusWithStockRestore updates the order status and restores stock when cancellation requires it.
//
func (s *OrderService) changeStatusWithStockRestore(
	ctx context.Context,
	orderID, actorID uuid.UUID,
	actorRole, newStatus string,
	newPaymentStatus *string,
) (*Order, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var ownerID uuid.UUID
	var currentStatus, currentPaymentStatus string
	err = tx.QueryRow(ctx, `
		SELECT user_id, status, payment_status
		FROM orders
		WHERE id = $1
		FOR UPDATE
	`, orderID).Scan(&ownerID, &currentStatus, &currentPaymentStatus)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrOrderNotFound
		}
		return nil, err
	}

	if actorRole != "admin" && ownerID != actorID {
		return nil, ErrForbiddenOrderAccess
	}

	if actorRole != "admin" && currentStatus != "pending" && currentStatus != "confirmed" {
		return nil, ErrOrderCannotBeChanged
	}
	if currentStatus == "cancelled" || currentStatus == "delivered" {
		return nil, ErrOrderCannotBeChanged
	}

	finalPaymentStatus := currentPaymentStatus
	if newPaymentStatus != nil {
		finalPaymentStatus = *newPaymentStatus
	}

	_, err = tx.Exec(ctx, `
		UPDATE orders
		SET status = $1, payment_status = $2, updated_at = NOW()
		WHERE id = $3
	`, newStatus, finalPaymentStatus, orderID)
	if err != nil {
		return nil, err
	}

	var restoredProductIDs []uuid.UUID
	if newStatus == "cancelled" {
		rows, err := tx.Query(ctx, `
			SELECT product_id, quantity
			FROM order_items
			WHERE order_id = $1 AND product_id IS NOT NULL
		`, orderID)
		if err != nil {
			return nil, err
		}

		type stockRestore struct {
			pid uuid.UUID
			qty int
		}
		var restores []stockRestore
		for rows.Next() {
			var sr stockRestore
			if err := rows.Scan(&sr.pid, &sr.qty); err != nil {
				rows.Close()
				return nil, err
			}
			restores = append(restores, sr)
		}
		rows.Close()

		for _, sr := range restores {
			_, err = tx.Exec(ctx, `
				UPDATE products
				SET stock = stock + $1, updated_at = NOW()
				WHERE id = $2
			`, sr.qty, sr.pid)
			if err != nil {
				return nil, err
			}
			restoredProductIDs = append(restoredProductIDs, sr.pid)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	if len(restoredProductIDs) > 0 {
		s.invalidateCachesAfterStockChange(ctx, ownerID, restoredProductIDs)
	}

	return s.GetOrderDetails(ctx, orderID, actorID, actorRole)
}

// AdminListOrders lists orders visible to the requesting administrator or seller.
//
func (s *OrderService) AdminListOrders(ctx context.Context, statusFilter string, page, limit int) ([]Order, int, error) {
	whereClause := ""
	args := []any{}
	if statusFilter != "" {
		whereClause = "WHERE status = $1"
		args = append(args, statusFilter)
	}

	var total int
	countQuery := "SELECT COUNT(*) FROM orders " + whereClause
	if err := s.db.QueryRow(ctx, countQuery, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	offset := (page - 1) * limit
	limitPos := len(args) + 1
	offsetPos := len(args) + 2
	args = append(args, limit, offset)

	query := fmt.Sprintf(`
		SELECT
			id, order_number, user_id, status, payment_method, payment_status,
			subtotal, discount_total, shipping_fee, total_amount, shipping_address,
			COALESCE(notes, ''), created_at, updated_at
		FROM orders
		%s
		ORDER BY created_at DESC
		LIMIT $%d OFFSET $%d
	`, whereClause, limitPos, offsetPos)

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	orders := make([]Order, 0)
	for rows.Next() {
		var o Order
		var addrRaw []byte
		if err := rows.Scan(
			&o.ID, &o.OrderNumber, &o.UserID, &o.Status, &o.PaymentMethod, &o.PaymentStatus,
			&o.Subtotal, &o.DiscountTotal, &o.ShippingFee, &o.TotalAmount, &addrRaw,
			&o.Notes, &o.CreatedAt, &o.UpdatedAt,
		); err != nil {
			return nil, 0, err
		}
		_ = json.Unmarshal(addrRaw, &o.ShippingAddress)
		orders = append(orders, o)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}

	if err := s.attachItemsToOrders(ctx, orders); err != nil {
		return nil, 0, err
	}

	return orders, total, nil
}
