package global

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	imageCleanupQueue = "shopkit:queue:image_cleanup"
	maxJobRetries     = 3
)

// ImageCleanupJob represents image cleanup job data.
//
type ImageCleanupJob struct {
	PublicID string `json:"public_id"`
	Attempts int    `json:"attempts"`
}

// BackgroundWorker represents background worker data.
//
type BackgroundWorker struct {
	rdb *redis.Client
	cld *CloudinaryService
	wg  sync.WaitGroup
}

// NewBackgroundWorker creates background worker.
//
func NewBackgroundWorker(rdb *redis.Client, cld *CloudinaryService) *BackgroundWorker {
	return &BackgroundWorker{
		rdb: rdb,
		cld: cld,
	}
}

// EnqueueImageDelete queues image delete.
//
func (w *BackgroundWorker) EnqueueImageDelete(ctx context.Context, publicID string) error {
	if publicID == "" || w.rdb == nil {
		return nil
	}

	payload, err := json.Marshal(ImageCleanupJob{
		PublicID: publicID,
		Attempts: 0,
	})
	if err != nil {
		return err
	}

	return w.rdb.LPush(ctx, imageCleanupQueue, payload).Err()
}

// Start starts background image-deletion workers.
//
func (w *BackgroundWorker) Start(ctx context.Context, concurrency int) {
	if w.rdb == nil || w.cld == nil {
		log.Println("BackgroundWorker skipped: Redis or Cloudinary client is nil")
		return
	}
	if concurrency < 1 {
		concurrency = 1
	}

	for i := 1; i <= concurrency; i++ {
		w.wg.Add(1)
		go w.runWorker(ctx, i)
	}
	log.Printf("Started %d background image cleanup workers", concurrency)
}

// runWorker processes queued image-deletion jobs until the context is cancelled.
//
func (w *BackgroundWorker) runWorker(ctx context.Context, workerID int) {
	defer w.wg.Done()

	for {
		result, err := w.rdb.BRPop(ctx, 5*time.Second, imageCleanupQueue).Result()
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			if !errors.Is(err, redis.Nil) {
				log.Printf("[Worker %d] Redis BRPop error: %v", workerID, err)
				time.Sleep(time.Second)
			}
			continue
		}

		if len(result) < 2 {
			continue
		}

		var job ImageCleanupJob
		if err := json.Unmarshal([]byte(result[1]), &job); err != nil {
			log.Printf("[Worker %d] Invalid job payload: %v", workerID, err)
			continue
		}

		jobCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		err = w.cld.DeleteImage(jobCtx, job.PublicID)
		cancel()

		if err != nil {
			job.Attempts++
			if job.Attempts < maxJobRetries {
				if retryData, mErr := json.Marshal(job); mErr == nil {
					_ = w.rdb.LPush(context.Background(), imageCleanupQueue, retryData).Err()
				}
			} else {
				log.Printf("[Worker %d] Failed to delete Cloudinary image '%s' after %d attempts: %v", workerID, job.PublicID, maxJobRetries, err)
			}
		}
	}
}

// Stop stops the background worker and waits for active jobs.
//
func (w *BackgroundWorker) Stop() {
	w.wg.Wait()
	log.Println("Background workers stopped gracefully")
}