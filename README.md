# Shopkit

An e-commerce platform built as microservices to explore distributed-systems patterns: event-driven communication with Kafka, the saga pattern, the outbox pattern, idempotent consumers, and inventory consistency under load.


## Why this project

Most e-commerce clones are CRUD apps. This one focuses on the hard parts:

- Preventing overselling when many users buy the last items at once
- Rolling back stock when a payment fails (saga compensation)
- Handling duplicate events safely (idempotency)
- Publishing events reliably with the outbox pattern
- Observing a request across services (tracing)

## Architecture

| Service      | Language | Data store                        | Responsibility                                                 |
| ------------ | -------- | --------------------------------- | -------------------------------------------------------------- |
| Gateway      | Node/TS  | none                              | Routing, JWT verification, rate limiting, trace ID             |
| Auth         | Node/TS  | Postgres (`auth_db`)              | Register, login, roles (customer/seller/admin), refresh tokens |
| Catalog      | Node/TS  | MongoDB                           | Products, categories, search, filters                          |
| Order        | Go       | Postgres (`order_db`) + Redis     | Cart, checkout, order state machine, saga orchestrator, outbox |
| Inventory    | Go       | Postgres (`inventory_db`) + Redis | Stock, reservations, hold expiry, flash sale                   |
| Payment      | Go       | Postgres (`payment_db`)           | Razorpay (test mode), webhooks, idempotency keys               |
| Notification | Go       | none                              | Sends email from order events                                  |

Rules:

- Each service owns its data. No service reads another service's database.
- Services talk through Kafka events (async) and gRPC (sync, where needed).
- Order stores a price snapshot per item, so later price changes do not alter old orders.

## Order flow (saga)

1. Customer checks out. Order service creates the order and publishes `order.created` (via outbox).
2. Inventory reserves stock and publishes `stock.reserved`, or `stock.reservation_failed`.
3. Order asks Payment to start. Payment creates a Razorpay order.
4. Razorpay webhook arrives. Payment publishes `payment.succeeded` or `payment.failed`.
5. Order marks the order `confirmed`, or `cancelled` and asks Inventory to release the stock.
6. Notification sends an email.

Order states: `pending -> stock_reserved -> paid -> confirmed` (or `cancelled`).

## Tech stack

- **Go**:  Gin, pgx + sqlc, franz-go (Kafka client)
- **Node/TypeScript**: Express or Fastify, kafkajs
- **Frontend**: React + TypeScript
- **Messaging**: Kafka (Redpanda locally), Protobuf or Avro events
- **Databases**: PostgreSQL, MongoDB, Redis
- **Infra**: Docker Compose, later Kubernetes (kind) and GitHub Actions
- **Observability**: OpenTelemetry, Prometheus, Grafana, Jaeger
- **Testing**: Go `testing` + testcontainers-go, k6 for load tests

## Features

**Core**

- Auth with roles, JWT
- Product catalog with search, filters, pagination
- Cart, checkout, order history and tracking
- Inventory reservation and overselling prevention
- Razorpay test-mode payments with webhook and idempotency
- Saga with compensation on failure

**Planned**

- Flash sale mode (Redis atomic counters)
- Stock hold expiry
- Retry and dead-letter topics
- Seller dashboard and admin panel
- Email notifications
- Tracing, metrics, k6 load test results

## Repository layout

```
.
├── docker-compose.yml
├── docs/
│   └── decisions.md
├── infra/
│   └── postgres/init.sql
├── services/
│   ├── gateway/
│   ├── auth/
│   ├── catalog/
│   ├── order/
│   ├── inventory/
│   ├── payment/
│   └── notification/
└── web/
```

## Getting started

Requirements: Docker Desktop, Go, Node.js, Git.

```bash
# start infrastructure (Postgres, Redis, MongoDB, Redpanda, Redpanda Console)
docker compose up -d
```

- Postgres: `localhost:5433` (user `dev`, password `dev`). Mapped to 5433 to avoid clashing with a local Postgres on 5432.
- Redis: `localhost:6379`
- MongoDB: `localhost:27017`
- Kafka (Redpanda): `localhost:9092`
- Redpanda Console: http://localhost:8080

Each service reads its configuration from a `.env` file:

```
DATABASE_URL=postgres://dev:dev@localhost:5433/order_db
KAFKA_BROKERS=localhost:9092
REDIS_URL=localhost:6379
```

Run a service locally:

```bash
# Go service
cd services/order && go run ./cmd/server

# Node service
cd services/auth && npm install && npm run dev
```

## Roadmap

- [ ] Auth service
- [ ] Gateway
- [ ] Catalog service
- [ ] React storefront
- [ ] Order service and outbox
- [ ] Inventory service and first saga
- [ ] Payment service and webhooks
- [ ] Flash sale, retry, dead-letter topics
- [ ] Observability and load testing
- [ ] Kubernetes and deployment

## Design decisions

Key decisions (why Kafka, why orchestration, why database per service) are recorded in [`docs/decisions.md`](docs/decisions.md).

## License

MIT
