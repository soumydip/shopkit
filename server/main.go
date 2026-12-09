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
	"Shopkit/realtime"
	"Shopkit/users"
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

	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:3000"
	}

	// Cloudinary worker initialization
	cldService, err := global.NewCloudinaryService()
	if err != nil {
		log.Fatalf("Cloudinary init failed: %v", err)
	}

	bgWorker := global.NewBackgroundWorker(redisClient, cldService)
	bgWorker.Start(ctx, 3)
	// realtime SSE Hub initialization
	sseHub := realtime.NewHub()

	// Services initialization
	svcs := &Services{
		Auth:         auth.NewAuthService(pgPool, redisClient, jwtSecret),
		Notification: notification.NewOTPService(redisClient, jwtSecret),
		Product:      product.NewProductService(pgPool, redisClient, nil, bgWorker.EnqueueImageDelete),
	}

	// Google OAuth Service initialization
	var googleService *auth.GoogleService
	googleClientID := os.Getenv("GOOGLE_CLIENT_ID")
	googleClientSecret := os.Getenv("GOOGLE_CLIENT_SECRET")
	googleRedirectURL := os.Getenv("GOOGLE_REDIRECT_URL")

	if googleClientID != "" && googleClientSecret != "" && googleRedirectURL != "" {
		googleService, err = auth.NewGoogleService(ctx, svcs.Auth, redisClient, auth.GoogleConfig{
			ClientID:     googleClientID,
			ClientSecret: googleClientSecret,
			RedirectURL:  googleRedirectURL,
		})
		if err != nil {
			log.Printf("Warning: Google OAuth init failed: %v", err)
		} else {
			log.Println("Google OAuth initialized")
		}
	} else {
		log.Println("Warning: Google OAuth env variables missing, Google login disabled")
	}

	authCtrl := auth.NewAuthController(svcs.Auth, svcs.Notification, googleService, frontendURL)
	notificationCtrl := notification.NewOTPController(svcs.Notification, svcs.Auth)
	productCtrl := product.NewProductController(svcs.Product, sseHub)
	uploadCtrl := product.NewUploadController(cldService, bgWorker.EnqueueImageDelete)
	cartService := cart.NewCartService(pgPool, redisClient)
	cartCtrl := cart.NewCartController(cartService)

	orderService := order.NewOrderService(pgPool, redisClient)
	orderService.StartExpiredOrderWorker(ctx)
	orderCtrl := order.NewOrderController(orderService, sseHub)

	paymentService := payment.NewPaymentService(pgPool)
	paymentCtrl := payment.NewPaymentController(paymentService, sseHub)

	adminUserSrvices := users.NewUserManagementService(pgPool, redisClient)
	AdminUserCtrl := users.NewUserController(adminUserSrvices, sseHub)

	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery())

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
		auth.RegisterAuthRoutes(v1, authCtrl, svcs.Auth)
		notification.RegisterNotificationRoutes(v1, notificationCtrl, svcs.Notification, svcs.Auth)
		product.RegisterProductRoutes(v1, svcs.Auth, productCtrl, uploadCtrl)
		cart.RegisterCartRoutes(v1, svcs.Auth, cartCtrl)
		order.RegisterOrderRoutes(v1, svcs.Auth, orderCtrl)
		payment.RegisterRoutes(v1, svcs.Auth, paymentCtrl)
		users.RegisterUserManagementRoutes(v1, svcs.Auth, AdminUserCtrl)
	}

	// realtime SSE Routes
	v1.GET("/events/stream", global.AuthMiddleware(svcs.Auth), sseHub.StreamHandler)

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
