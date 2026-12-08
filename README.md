# ShopKit

**ShopKit** is a modern, high-performance, and flexible e-commerce platform built with **Next.js** and **Go (Golang)**. It delivers a seamless, real-time shopping experience for customers while equipping developers, sellers, and administrators with robust tools for inventory management, concurrent order processing, secure payments, and role-based access control.

---

## Functional Requirements

1. **Authentication & Authorization (RBAC):**
   - Users can register, log in (Email/Password & Google OAuth), verify emails via OTP, and refresh sessions securely.
   - Strict Role-Based Access Control separating **Customer**, **Seller**, and **Admin** privileges.
   - Device-aware session tracking with instant session revocation on logout or password change.
2. **Product & Inventory Management:**
   - Admins and sellers can create, update, and soft-delete products along with stock counts, discounts, and dynamic JSONB attributes.
   - Customers can browse products with pagination, full-text/trigram search, and hierarchical category/subcategory filtering.
   - Client-side WebP compression and asynchronous product image upload pipeline with Cloudinary media optimization.
3. **Shopping Cart:**
   - Authenticated users can add, update quantities, and remove items from their persistent cart with low latency.
4. **Order Processing & Checkout:**
   - Customers can place orders from their cart with guaranteed stock validation (zero overselling).
   - Order lifecycle tracking (`pending`, `confirmed`, `processing`, `shipped`, `delivered`, `cancelled`).
5. **Payment Integration:**
   - Supports Cash on Delivery (COD) and online payments (Razorpay) with idempotent verification and duplicate-charge protection.
6. **Real-Time Updates:**
   - Live inventory stock updates and instant order alerts pushed directly to connected clients via Server-Sent Events (SSE).

---

## Non-Functional Requirements

1. **High Concurrency & Data Consistency:**
   - Handles simultaneous checkout requests for limited-stock items using ACID transactions and row-level locking without race conditions.
2. **Low Latency & High Throughput:**
   - Sub-50ms read latency for frequently accessed user profiles, catalog listings, and cart data via Redis caching.
   - Non-blocking background cleanup and media uploads so heavy file processing never degrades API performance.
3. **Reliability & Fault Tolerance:**
   - Idempotent payment verification endpoints to safely handle client retries during network drops.
   - OTP and authentication rate limiting to prevent abuse and spam.
4. **Security:**
   - Passwords hashed with `bcrypt`; short-lived JWT Access Tokens paired with `HttpOnly`, `Secure` Refresh Cookies.
   - Account lockout protection after repeated failed login attempts.
5. **Scalability & Maintainability:**
   - Stateless Go backend services using `pgxpool` connection pooling, ready for horizontal scaling behind a reverse proxy.

---

## High-Level Design (HLD)

### 1. Architectural Pattern

ShopKit follows a **Modular Monolith** architecture in Go paired with a **Next.js (App Router)** client. Business domains (`Auth`, `Users`, `Product`, `Cart`, `Order`, `Payment`, `Notification`) are cleanly decoupled while sharing a unified infrastructure backbone (**PostgreSQL** + **Redis**).

- See [HLD Diagram on Draw.io](https://viewer.diagrams.net/?tags=%7B%7D&lightbox=1&viewer-ui=modern&highlight=0000ff&edit=_blank&layers=1&nav=1&title=shopkit.drawio&dark=auto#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) for a visual overview.

### 2. Core Components & Responsibilities

- **Client Layer (Next.js):**
  - Separates server state (**React Query**) from client UI state (**Zustand**).
  - Maintains a persistent **Server-Sent Events (SSE)** connection to receive live stock and order updates.
- **API Middleware Layer:**
  - Intercepts incoming HTTPS requests to enforce **Sliding-Window Rate Limiting** (backed by Redis) and **JWT + RBAC verification** before routing to domain handlers.
- **Multi-Purpose Redis Engine:**
  - **Cache-Aside Store:** Caches hot product listings and active user profiles/carts.
  - **Session & OTP Store:** Tracks active user sessions, revoked tokens, and email verification OTPs.
  - **Pub/Sub Broker:** Broadcasts real-time stock and order updates across connected backend instances.
- **Media Storage (Cloudinary):**
  - Handles optimized WebP image hosting and asynchronous background cleanup of replaced assets.
- **Primary Data Store (PostgreSQL):**
  - Single source of truth for users, sessions, categories, products, carts, orders, and payment ledgers.

---

## Tech Stack

| Layer                | Technologies                                                                                           |
| :------------------- | :----------------------------------------------------------------------------------------------------- |
| **Frontend**         | Next.js (App Router), TypeScript, TanStack React Query, Zustand, Tailwind CSS, Shadcn UI, Lucide React |
| **Backend**          | Go (Golang), Gin Framework, `pgx/v5`, Server-Sent Events (SSE)                                         |
| **Database & Cache** | PostgreSQL (`pg_trgm`), Redis                                                                          |
| **Media & Payments** | Cloudinary CDN, Razorpay                                                                               |
| **DevOps**           | Air (Hot Reload)                                                                                       |

---

## Getting Started

### Prerequisites

- **Go** `1.22+`
- **Node.js** `20+` & `npm` / `pnpm`
- **PostgreSQL** `15+`
- **Redis** `7+`
- **Cloudinary** & **Razorpay** API credentials

### 1. Clone the Repository

```bash
git clone https://github.com/soumydip/shopkit.git
cd shopkit
```

### 2. Database Setup (SQL Schema)

All database tables, indexes, extensions (`pg_trgm`), and triggers are located in the [`sql/schema.sql`](./sql/schema.sql) file.

1. Create a new PostgreSQL database:
   ```bash
   createdb -U postgres shopkit
   ```
2. Run the schema file from the [`sql/`](./sql) folder:
   ```bash
   psql -U postgres -d shopkit -f ./sql/schema.sql
   ```

### 3. Backend Setup (`/server`)

1. Navigate to the server directory and create a `.env` file:
   ```bash
   cd server
   cp .env.example .env
   ```
2. Fill in your environment variables in `server/.env`:

   ```env
   DATABASE_URL=postgres://postgres:2005@localhost:5432/shopkit?sslmode=disable
   REDIS_ADDR=localhost:6379
   JWT_SECRET=YOUR_JWT_SECRET_KEY
   FRONTEND_URL=http://localhost:3000
   PORT=8080
   CLOUDINARY_CLOUD_NAME= YOUR_CLOUDINARY_CLOUD_NAME
   CLOUDINARY_API_KEY=YOUR_CLOUDINARY_API_KEY
   CLOUDINARY_API_SECRET=YOUR_CLOUDINARY_API_SECRET
   RAZORPAY_KEY_ID=YOUR_RAZORPAY_KEY_ID
   RAZORPAY_KEY_SECRET=YOUR_RAZORPAY_KEY_SECRET
   RAZORPAY_WEBHOOK_SECRET=YOUR_RAZORPAY_WEBHOOK_SECRET
   GOOGLE_CLIENT_ID=YOUR_GOOGLE_CLIENT_ID
   GOOGLE_CLIENT_SECRET=YOUR_GOOGLE_CLIENT_SECRET
   GOOGLE_REDIRECT_URL=http://localhost:8080/api/v1/auth/OAuth/google/callback
   FRONTEND_URL=http://localhost:3000
   ```

3. Install dependencies and start the Go server:

```bash
go mod tidy
go run main.go
# Or run with hot-reload using Air:
air
```

### 4. Seed Sample Categories & Products (Optional)

To populate parent categories, subcategories, and sample products with Cloudinary-hosted images:

```bash
cd server
go run ./seed/seeder.go
```

### 5. Creating an Admin or Seller User

1. Register a normal user account through the frontend (`/register`) or `POST /api/v1/auth/register`.
2. Promote the user to `admin` or `seller` in PostgreSQL:
   ```sql
   UPDATE users
   SET role = 'admin', is_email_verified = TRUE
   WHERE email = 'admin@example.com';
   ```

### 6. Frontend Setup (`/client`)

1. Navigate to the frontend directory, configure `.env.local`, and start the development server:
   ```bash
   cd ../client
   cp .env.example .env.local
   npm install
   npm run dev
   ```
2. Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## License

This project is open-source and available under the [MIT License](./LICENSE).
