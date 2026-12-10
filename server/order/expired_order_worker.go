package order

import (
	"context"
	"log"
	"time"
	"uuid"
)

// StartExpiredOrderWorker starts expired order worker.
//
func (s *OrderService) StartExpiredOrderWorker(ctx context.Context) {
	ticker := time.NewTicker(2 * time.Minute)

	go func() {
		defer ticker.Stop()
		log.Println("Expired unpaid order worker started")
		s.processExpiredUnpaidOrders(ctx)

		for {
			select {
			case <-ctx.Done():
				log.Println("Expired unpaid order worker stopped")
				return
			case <-ticker.C:
				s.processExpiredUnpaidOrders(ctx)
			}
		}
	}()
}

// processExpiredUnpaidOrders cancels expired unpaid orders and restores reserved inventory.
//
func (s *OrderService) processExpiredUnpaidOrders(ctx context.Context) {
	rows, err := s.db.Query(ctx, `
		SELECT id
		FROM orders
		WHERE payment_method IN ('online', 'razorpay')
		  AND payment_status IN ('pending', 'failed')
		  AND status = 'pending'
		  AND created_at < NOW() - INTERVAL '30 minutes'
		LIMIT 50
	`)
	if err != nil {
		log.Printf("Expired order worker query error: %v", err)
		return
	}

	var expiredIDs []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err == nil {
			expiredIDs = append(expiredIDs, id)
		}
	}
	rows.Close()

	if err := rows.Err(); err != nil {
		log.Printf("Expired order worker rows error: %v", err)
		return
	}

	if len(expiredIDs) == 0 {
		return
	}

	expiredPaymentStatus := "expired"
	for _, orderID := range expiredIDs {
		if ctx.Err() != nil {
			return
		}

		_, err := s.changeStatusWithStockRestore(
			ctx,
			orderID,
			uuid.Nil(),
			"admin",
			"cancelled",
			&expiredPaymentStatus,
		)
		if err != nil {
			log.Printf("Failed to auto-cancel expired order %s: %v", orderID.String(), err)
			continue
		}

		log.Printf("Auto-cancelled unpaid expired order & restored stock: %s", orderID.String())
	}
}