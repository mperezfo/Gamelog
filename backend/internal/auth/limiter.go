package auth

import (
	"strings"
	"sync"
	"time"

	"github.com/mperezfo/gamelog/internal/namematch"
)

// How failed logins are held back. A few attempts are free, enough for
// mistyping a password. Once they have all failed, the next attempt is locked
// out for a while, and every further failure locks the next one out for twice
// as long, up to a cap. A lock is short enough that a person who mistyped is
// not locked out for long, and grows fast enough that guessing passwords one
// after another stops being practical.
const (
	freeFailures = 5
	firstLock    = 30 * time.Second
	maxLock      = 15 * time.Minute
	// forgetAfter is how long after its last failure a count is dropped, so
	// that nothing is remembered for good. Longer than the longest lock, so
	// that waiting one out does not also wipe the count.
	forgetAfter = 2 * maxLock
	// maxTracked bounds how many counts are kept at once: past it, the one
	// whose last failure is oldest makes room, unless it is locked (see
	// dropOldest).
	maxTracked = 10_000
	// sweepEvery is how often the expired counts are cleared out, in passing.
	sweepEvery = time.Minute
)

// LoginLimiter counts failed logins for a username from an address, and
// holds further attempts back once there have been too many (see the
// constants above). Counts live in memory: a restart forgets them, and they
// expire on their own. It is safe for concurrent use, and a nil one limits
// nothing, so that a caller never has to ask whether there is one.
type LoginLimiter struct {
	now func() time.Time

	mu        sync.Mutex
	failures  map[string]*failures
	lastSweep time.Time
}

type failures struct {
	count       int
	last        time.Time
	lockedUntil time.Time
}

// NewLoginLimiter builds a limiter that calls now to get the time, so that a
// test can move the clock forward.
func NewLoginLimiter(now func() time.Time) *LoginLimiter {
	return &LoginLimiter{now: now, failures: map[string]*failures{}}
}

// loginKey is what failures are counted against: the username, compared in the
// same way as when telling accounts apart (ignoring case and accents, so that
// "Martín" and "martin" share one count), and the client's address.
func loginKey(username, address string) string {
	return userPrefix(username) + address
}

// userPrefix is what every key of one username starts with.
func userPrefix(username string) string {
	return namematch.Fold(strings.TrimSpace(username)) + "\x00"
}

// Wait returns how long a login for username from address has to wait
// before it is tried at all, or zero when it may go ahead.
func (l *LoginLimiter) Wait(username, address string) time.Duration {
	if l == nil {
		return 0
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	l.sweep(now)
	return l.wait(loginKey(username, address), now)
}

// Failed counts a failed login, and locks the next ones out once the free
// attempts are used up.
func (l *LoginLimiter) Failed(username, address string) {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	l.sweep(now)
	l.fail(loginKey(username, address), now)
}

// Attempt is Wait and Failed at once: it returns how long an attempt has to
// wait, or, when it may go ahead, counts it as failed before it is even
// checked. Succeeded takes the count back. Counted first, many attempts sent
// at once are held back like ones sent one after another: the ones past the
// free attempts wait, rather than all being checked before the first failure
// is counted.
func (l *LoginLimiter) Attempt(username, address string) time.Duration {
	if l == nil {
		return 0
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	l.sweep(now)
	key := loginKey(username, address)
	if wait := l.wait(key, now); wait > 0 {
		return wait
	}
	l.fail(key, now)
	return 0
}

// wait is Wait with the lock held.
func (l *LoginLimiter) wait(key string, now time.Time) time.Duration {
	entry, ok := l.failures[key]
	if !ok || !now.Before(entry.lockedUntil) {
		return 0
	}
	return entry.lockedUntil.Sub(now)
}

// fail is Failed with the lock held.
func (l *LoginLimiter) fail(key string, now time.Time) {
	entry, ok := l.failures[key]
	if !ok {
		if len(l.failures) >= maxTracked {
			l.dropOldest(now)
		}
		entry = &failures{}
		l.failures[key] = entry
	}
	entry.count++
	entry.last = now
	if entry.count >= freeFailures {
		entry.lockedUntil = now.Add(lockFor(entry.count - freeFailures))
	}
}

// Succeeded clears the count of a username from an address.
func (l *LoginLimiter) Succeeded(username, address string) {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.failures, loginKey(username, address))
}

// LockedUntil is when the last of the locks on username, from any address,
// will have ended, or the zero time when none is in force. It is what the
// admin sees.
func (l *LoginLimiter) LockedUntil(username string) time.Time {
	if l == nil {
		return time.Time{}
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	prefix := userPrefix(username)
	var until time.Time
	for key, entry := range l.failures {
		if strings.HasPrefix(key, prefix) && entry.lockedUntil.After(now) && entry.lockedUntil.After(until) {
			until = entry.lockedUntil
		}
	}
	return until
}

// Forget clears every count of username, from every address: the admin
// unlocking the account, or giving it a new password.
func (l *LoginLimiter) Forget(username string) {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	prefix := userPrefix(username)
	for key := range l.failures {
		if strings.HasPrefix(key, prefix) {
			delete(l.failures, key)
		}
	}
}

// Rename moves the counts of a username, from every address, to the name
// the account signs in with now, so that a rename neither lifts a lock nor
// starts the count over. A count the new name already had (from attempts at
// it while no account had it) gives way to the account's own.
func (l *LoginLimiter) Rename(from, to string) {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	fromPrefix, toPrefix := userPrefix(from), userPrefix(to)
	if fromPrefix == toPrefix {
		return
	}
	for key := range l.failures {
		if strings.HasPrefix(key, toPrefix) {
			delete(l.failures, key)
		}
	}
	for key, entry := range l.failures {
		if address, ok := strings.CutPrefix(key, fromPrefix); ok {
			delete(l.failures, key)
			l.failures[toPrefix+address] = entry
		}
	}
}

// lockFor is how long a lock lasts when there have been n failures since the
// last free one: n is zero for the lock that the last free failure sets.
func lockFor(n int) time.Duration {
	lock := firstLock
	for range n {
		lock *= 2
		if lock >= maxLock {
			return maxLock
		}
	}
	return lock
}

// sweep drops the counts whose last failure is long gone, at most once every
// sweepEvery. The caller holds the lock.
func (l *LoginLimiter) sweep(now time.Time) {
	if now.Sub(l.lastSweep) < sweepEvery {
		return
	}
	l.lastSweep = now
	for key, entry := range l.failures {
		if now.Sub(entry.last) >= forgetAfter && !now.Before(entry.lockedUntil) {
			delete(l.failures, key)
		}
	}
}

// dropOldest makes room for one more count. The caller holds the lock.
//
// A lock in force is kept: otherwise a flood of made-up usernames would
// push an account's lock out and buy more guesses at it. Only when every
// entry is locked does the one whose lock ends first go.
func (l *LoginLimiter) dropOldest(now time.Time) {
	var oldestKey, soonestKey string
	var oldest, soonest time.Time
	for key, entry := range l.failures {
		if now.Before(entry.lockedUntil) {
			if soonestKey == "" || entry.lockedUntil.Before(soonest) {
				soonestKey, soonest = key, entry.lockedUntil
			}
			continue
		}
		if oldestKey == "" || entry.last.Before(oldest) {
			oldestKey, oldest = key, entry.last
		}
	}
	if oldestKey == "" {
		oldestKey = soonestKey
	}
	delete(l.failures, oldestKey)
}
