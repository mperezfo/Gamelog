package auth

import (
	"fmt"
	"sync"
	"testing"
	"time"
)

// clock is a time a test turns forward by hand.
type clock struct{ now time.Time }

func (c *clock) Now() time.Time           { return c.now }
func (c *clock) advance(by time.Duration) { c.now = c.now.Add(by) }
func newClock() *clock                    { return &clock{now: time.Date(2026, 10, 24, 12, 0, 0, 0, time.UTC)} }

func TestLoginLimiterLocksAfterTheFreeAttempts(t *testing.T) {
	c := newClock()
	limiter := NewLoginLimiter(c.Now)

	for i := range freeFailures - 1 {
		limiter.Failed("martin", "192.0.2.1")
		if wait := limiter.Wait("martin", "192.0.2.1"); wait != 0 {
			t.Fatalf("after %d failures wait = %v, want none", i+1, wait)
		}
	}

	limiter.Failed("martin", "192.0.2.1")
	if wait := limiter.Wait("MARTIN", "192.0.2.1"); wait != firstLock {
		t.Errorf("after %d failures wait = %v, want %v whatever the case of the username", freeFailures, wait, firstLock)
	}
	// Someone else, or the same name from another address, is not held back.
	if wait := limiter.Wait("martin", "192.0.2.2"); wait != 0 {
		t.Errorf("another address waits %v, want none", wait)
	}
	if wait := limiter.Wait("ana", "192.0.2.1"); wait != 0 {
		t.Errorf("another username waits %v, want none", wait)
	}

	c.advance(firstLock)
	if wait := limiter.Wait("martin", "192.0.2.1"); wait != 0 {
		t.Errorf("once the lock is over wait = %v, want none", wait)
	}

	// Every further failure doubles the lock, up to the cap.
	want := firstLock
	for range 8 {
		limiter.Failed("martin", "192.0.2.1")
		want = min(want*2, maxLock)
		if wait := limiter.Wait("martin", "192.0.2.1"); wait != want {
			t.Fatalf("wait = %v, want %v", wait, want)
		}
		c.advance(want)
	}
}

func TestLoginLimiterForgets(t *testing.T) {
	c := newClock()
	limiter := NewLoginLimiter(c.Now)

	for range freeFailures {
		limiter.Failed("martin", "192.0.2.1")
	}
	limiter.Succeeded("martin", "192.0.2.1")
	if wait := limiter.Wait("martin", "192.0.2.1"); wait != 0 {
		t.Errorf("after a success wait = %v, want none", wait)
	}

	for range freeFailures - 1 {
		limiter.Failed("martin", "192.0.2.1")
	}
	c.advance(forgetAfter)
	limiter.Failed("martin", "192.0.2.1")
	if wait := limiter.Wait("martin", "192.0.2.1"); wait != 0 {
		t.Errorf("a failure after the count expired waits %v, want it counted from scratch", wait)
	}
	if len(limiter.failures) != 1 {
		t.Errorf("%d counts kept, want the expired ones swept", len(limiter.failures))
	}
}

func TestLoginLimiterIsBounded(t *testing.T) {
	c := newClock()
	limiter := NewLoginLimiter(c.Now)

	for i := range maxTracked + 10 {
		limiter.Failed(fmt.Sprintf("user%d", i), "192.0.2.1")
		c.advance(time.Millisecond)
	}
	if len(limiter.failures) != maxTracked {
		t.Errorf("%d counts kept, want at most %d", len(limiter.failures), maxTracked)
	}
	if _, ok := limiter.failures[loginKey("user0", "192.0.2.1")]; ok {
		t.Error("the oldest count was kept, want it dropped to make room")
	}
}

// A flood of made-up usernames does not push out a lock in force, which
// would buy more guesses at the account it holds.
func TestLoginLimiterKeepsLocksWhenFull(t *testing.T) {
	c := newClock()
	limiter := NewLoginLimiter(c.Now)

	for range freeFailures {
		limiter.Failed("victim", "192.0.2.1")
	}
	// Each one newer than the lock, which is then the oldest count of all,
	// and all within the 30 seconds it lasts.
	for i := range maxTracked + 10 {
		c.advance(time.Millisecond)
		limiter.Failed(fmt.Sprintf("user%d", i), "192.0.2.1")
	}
	if wait := limiter.Wait("victim", "192.0.2.1"); wait <= 0 {
		t.Error("the locked username was dropped to make room, want its lock kept")
	}
	if len(limiter.failures) != maxTracked {
		t.Errorf("%d counts kept, want at most %d", len(limiter.failures), maxTracked)
	}
}

func TestLoginLimiterUnlocksAUsername(t *testing.T) {
	c := newClock()
	limiter := NewLoginLimiter(c.Now)

	if until := limiter.LockedUntil("martin"); !until.IsZero() {
		t.Fatalf("locked until %v before any failure, want not locked", until)
	}

	// Locked from two addresses, the second one later, and under spellings
	// the database takes for the same account.
	for range freeFailures {
		limiter.Failed("martin", "192.0.2.1")
	}
	c.advance(10 * time.Second)
	for range freeFailures {
		limiter.Failed("Martín", "192.0.2.2")
	}
	for range freeFailures {
		limiter.Failed("ana", "192.0.2.1")
	}

	if until, want := limiter.LockedUntil("MARTIN"), c.now.Add(firstLock); !until.Equal(want) {
		t.Errorf("locked until %v, want %v, the end of the latest lock", until, want)
	}

	limiter.Forget("martin")
	for _, address := range []string{"192.0.2.1", "192.0.2.2"} {
		if wait := limiter.Wait("martin", address); wait != 0 {
			t.Errorf("from %s, after unlocking wait = %v, want none", address, wait)
		}
	}
	if until := limiter.LockedUntil("martin"); !until.IsZero() {
		t.Errorf("locked until %v after unlocking, want not locked", until)
	}
	// Somebody else's lock stays.
	if wait := limiter.Wait("ana", "192.0.2.1"); wait != firstLock {
		t.Errorf("another username waits %v after unlocking martin, want %v", wait, firstLock)
	}

	// A lock that is over is not one.
	c.advance(firstLock)
	if until := limiter.LockedUntil("ana"); !until.IsZero() {
		t.Errorf("locked until %v once the lock is over, want not locked", until)
	}
}

func TestLoginLimiterRenameCarriesTheCountOver(t *testing.T) {
	c := newClock()
	limiter := NewLoginLimiter(c.Now)

	for range freeFailures {
		limiter.Failed("martin", "192.0.2.1")
	}
	limiter.Failed("marta", "192.0.2.9")
	limiter.Rename("Martin", "Marta")

	if wait := limiter.Wait("marta", "192.0.2.1"); wait != firstLock {
		t.Errorf("after the rename the new name waits %v, want the old name's lock of %v", wait, firstLock)
	}
	if wait := limiter.Wait("martin", "192.0.2.1"); wait != 0 {
		t.Errorf("after the rename the old name waits %v, want nothing", wait)
	}
	if len(limiter.failures) != 1 {
		t.Errorf("%d counts kept, want only the one carried over", len(limiter.failures))
	}

	// A change of case or accents is the same name.
	limiter.Rename("marta", "Márta")
	if wait := limiter.Wait("marta", "192.0.2.1"); wait != firstLock {
		t.Errorf("after a change of accent the name waits %v, want %v", wait, firstLock)
	}
}

// Attempts sent all at once are counted as they come, not once they have
// been checked: only the free ones go ahead.
func TestLoginLimiterCountsAttemptsBeforeTheyAreChecked(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	limiter := NewLoginLimiter(func() time.Time { return now })

	var wg sync.WaitGroup
	var mu sync.Mutex
	allowed := 0
	for range 50 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if limiter.Attempt("martin", "192.0.2.1") == 0 {
				mu.Lock()
				allowed++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if allowed != freeFailures {
		t.Errorf("%d attempts went ahead at once, want %d", allowed, freeFailures)
	}
}
