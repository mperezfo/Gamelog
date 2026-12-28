package imagefile

import (
	"context"

	"golang.org/x/sync/semaphore"
)

// Budget bounds how many pixels the backend holds decoded at once, across
// every request that decodes an image: an upload being scaled down, a
// thumbnail being made. Small images go through side by side, while one near
// MaxDecodePixels waits until it has the budget to itself, so a single huge
// cover cannot add to a page's worth of thumbnails and run the server out of
// memory.
//
// One Budget is made for the whole server and handed to whatever decodes. A
// nil Budget bounds nothing, for a one-off task that runs on its own.
type Budget struct {
	pixels *semaphore.Weighted
}

// NewBudget makes the budget of a whole server: MaxDecodePixels.
func NewBudget() *Budget {
	return &Budget{pixels: semaphore.NewWeighted(MaxDecodePixels)}
}

// Acquire waits until an image of this many pixels can be decoded (with those
// of scaling it, see ScalingPixels), and returns what gives them back. It
// fails only when ctx ends first.
func (b *Budget) Acquire(ctx context.Context, pixels int) (release func(), err error) {
	if b == nil {
		return func() {}, nil
	}
	weight := min(int64(pixels), MaxDecodePixels)
	if err := b.pixels.Acquire(ctx, weight); err != nil {
		return nil, err
	}
	return func() { b.pixels.Release(weight) }, nil
}
