package main

import (
	"Shopkit/auth"
	"Shopkit/cart"
	"Shopkit/config"
	"Shopkit/global"
	"Shopkit/notification"
	"Shopkit/order"
	"Shopkit/payment"
	"Shopkit/product"
	"Shopkit/routes"
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/joho/godotenv"
)

type Services struct {
	Auth         *auth.AuthService
	Notification *notification.OTPService
	Product      *product.ProductService
}

func main() {
	if err := godotenv.Load(); err != nil {
		log.Println("Warning: .env file not found")
	}

	// Graceful shutdown context
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// PostgreSQL Connect
	pgDSN := os.Getenv("DATABASE_URL")
	pgPool, err := config.ConnectPostgres(pgDSN)
	if err != nil {
		log.Fatalf("Postgres error: %v", err)
	}
	defer pgPool.Close()
	log.Println("PostgreSQL connected")

	// Redis Connect
	redisAddr := os.Getenv("REDIS_ADDR")
	redisClient, err := config.ConnectRedis(redisAddr, "", 0)
	if err != nil {
		log.Fatalf("Redis error: %v", err)
	}
	defer redisClient.Close()
	log.Println("Redis connected")

	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		log.Fatal("JWT_SECRET environment variable is required")
	}

	// Cloudinary worker initialization
	cldService, err := global.NewCloudinaryService()
	if err != nil {
		log.Fatalf("Cloudinary init failed: %v", err)
	}

	bgWorker := global.NewBackgroundWorker(redisClient, cldService)
	bgWorker.Start(ctx, 3)

	// Services initialization
	svcs := &Services{
		Auth:         auth.NewAuthService(pgPool, redisClient, jwtSecret),
		Notification: notification.NewOTPService(redisClient, jwtSecret),
		Product:      product.NewProductService(pgPool, redisClient, nil, bgWorker.EnqueueImageDelete),
	}

	authCtrl := auth.NewAuthController(svcs.Auth, svcs.Notification)
	notificationCtrl := notification.NewOTPController(svcs.Notification, svcs.Auth)
	productCtrl := product.NewProductController(svcs.Product)
	uploadCtrl := product.NewUploadController(cldService, bgWorker.EnqueueImageDelete)
	cartService := cart.NewCartService(pgPool, redisClient)
	cartCtrl := cart.NewCartController(cartService)
	orderService := order.NewOrderService(pgPool, redisClient)
	orderCtrl := order.NewOrderController(orderService)
	paymentService := payment.NewPaymentService(pgPool)
	paymentCtrl := payment.NewPaymentController(paymentService)

	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery())

	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:3000"
	}

	allowedOrigins := []string{frontendURL}
	if adminURL := os.Getenv("ADMIN_URL"); adminURL != "" {
		allowedOrigins = append(allowedOrigins, adminURL)
	}

	r.Use(cors.New(cors.Config{
		AllowOrigins:     allowedOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Authorization", "X-Device-ID"},
		ExposeHeaders:    []string{"X-New-Access-Token"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	r.GET("/health", func(c *gin.Context) {
		global.SendSuccess(c, http.StatusOK, "Shopkit API is running")
	})

	// API v1 Routes
	v1 := r.Group("/api/v1")
	{
		routes.RegisterRoutes(v1, authCtrl, svcs.Auth)
		routes.RegisterNotificationRoutes(v1, notificationCtrl, svcs.Notification)

		routes.RegisterProductRoutes(v1, svcs.Auth, productCtrl, uploadCtrl)
		routes.RegisterCartRoutes(v1, svcs.Auth, cartCtrl)
		order.RegisterOrderRoutes(v1, svcs.Auth, orderCtrl)
		payment.RegisterRoutes(v1, svcs.Auth, paymentCtrl)
	}

	// 404 handler
	r.NoRoute(func(c *gin.Context) {
		global.SendError(c, http.StatusNotFound, "Route not found")
	})

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	srv := &http.Server{
		Addr:         ":" + port,
		Handler:      r,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 30 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		log.Printf("Server running on port %s", port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("Server failed: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("Shutting down server...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("Server forced to shutdown: %v", err)
	}
	bgWorker.Stop()
}
