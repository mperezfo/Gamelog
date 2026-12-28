package backups

import (
	"archive/zip"
	"context"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// daily is one backup a day from first to last, both included.
func daily(first, last string) []Backup {
	from, _ := time.Parse(time.DateOnly, first)
	to, _ := time.Parse(time.DateOnly, last)
	var backups []Backup
	for day := from; !day.After(to); day = day.AddDate(0, 0, 1) {
		backups = append(backups, Backup{Name: service.BackupFilename(day), Day: day})
	}
	return backups
}

// keptDays lists the days Keep keeps, oldest first.
func keptDays(backups []Backup, retention Retention) []string {
	kept := Keep(backups, retention)
	var days []string
	for _, backup := range backups {
		if kept[backup.Name] {
			days = append(days, backup.Day.Format(time.DateOnly))
		}
	}
	slices.Sort(days)
	return days
}

func TestKeepFollowsEachTier(t *testing.T) {
	// A backup every day from 1 August to Saturday 24 October 2026.
	backups := daily("2026-08-01", "2026-10-24")

	for _, tc := range []struct {
		name      string
		retention Retention
		want      []string
	}{
		{"nothing", Retention{}, nil},
		{"the last three days", Retention{Daily: 3}, []string{"2026-10-22", "2026-10-23", "2026-10-24"}},
		// The newest of each ISO week: Sundays, and this week's Saturday.
		{"the last three weeks", Retention{Weekly: 3}, []string{"2026-10-11", "2026-10-18", "2026-10-24"}},
		{"the last three months", Retention{Monthly: 3}, []string{"2026-08-31", "2026-09-30", "2026-10-24"}},
		{
			"all three, overlapping",
			Retention{Daily: 2, Weekly: 2, Monthly: 2},
			[]string{"2026-09-30", "2026-10-18", "2026-10-23", "2026-10-24"},
		},
	} {
		if got := keptDays(backups, tc.retention); !slices.Equal(got, tc.want) {
			t.Errorf("%s: kept %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestKeepCountsDaysThatHaveABackup(t *testing.T) {
	// A server that was down for most of October still keeps three dailies:
	// the last three days that have one, not the last three on the calendar.
	backups := append(daily("2026-09-28", "2026-09-30"), daily("2026-10-24", "2026-10-24")...)
	want := []string{"2026-09-29", "2026-09-30", "2026-10-24"}
	if got := keptDays(backups, Retention{Daily: 3}); !slices.Equal(got, want) {
		t.Errorf("kept %v, want %v", got, want)
	}
}

func TestRunOnceTakesOneBackupADayAndPrunes(t *testing.T) {
	db := testsupport.NewDatabase(t)
	ctx := context.Background()
	users := repository.NewUserRepository(db)
	player := &models.User{Username: "player", PasswordHash: "hash"}
	accented := &models.User{Username: "Martín", PasswordHash: "hash"}
	odd := &models.User{Username: "../odd name", PasswordHash: "hash"}
	unwritable := &models.User{Username: "日本", PasswordHash: "hash"}
	admin := &models.User{Username: "admin", PasswordHash: "hash", IsAdmin: true}
	for _, user := range []*models.User{player, accented, odd, unwritable, admin} {
		if err := users.Create(ctx, user); err != nil {
			t.Fatalf("creating %q: %v", user.Username, err)
		}
	}

	dir := t.TempDir()
	now := time.Date(2026, 10, 20, 3, 0, 0, 0, time.UTC)
	scheduler := New(db, t.TempDir(), dir, Retention{Daily: 2}, func() time.Time { return now })

	playerDir := filepath.Join(dir, itoa(player.ID)+"-player")
	// Not a backup's name: never touched.
	if err := os.MkdirAll(playerDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(playerDir, "notes.txt"), []byte("mine"), 0o644); err != nil {
		t.Fatal(err)
	}

	for range 4 {
		// Twice a day: the second run finds today's backup already there.
		for range 2 {
			if err := scheduler.RunOnce(ctx); err != nil {
				t.Fatalf("RunOnce on %s: %v", now.Format(time.DateOnly), err)
			}
			now = now.Add(Every)
		}
		now = now.Add(24*time.Hour - 2*Every)
	}

	names := func(dir string) []string {
		entries, err := os.ReadDir(dir)
		if err != nil {
			t.Fatalf("reading %s: %v", dir, err)
		}
		var names []string
		for _, entry := range entries {
			names = append(names, entry.Name())
		}
		return names
	}
	want := []string{"gamelog-backup-2026-10-22.zip", "gamelog-backup-2026-10-23.zip", "notes.txt"}
	if got := names(playerDir); !slices.Equal(got, want) {
		t.Errorf("player's backups = %v, want %v", got, want)
	}
	// Each account goes under its id and its username folded into a safe
	// file name, or its id alone when nothing of the name survives; the
	// admin, who owns no library, has none.
	wantDirs := []string{
		itoa(player.ID) + "-player",
		itoa(accented.ID) + "-martin",
		itoa(odd.ID) + "-odd-name",
		itoa(unwritable.ID),
	}
	slices.Sort(wantDirs)
	if got := names(dir); !slices.Equal(got, wantDirs) {
		t.Errorf("accounts with backups = %v, want %v", got, wantDirs)
	}

	// What is stored is the same backup an export downloads, which restores
	// through the usual restore.
	archive, err := zip.OpenReader(filepath.Join(playerDir, "gamelog-backup-2026-10-23.zip"))
	if err != nil {
		t.Fatalf("opening a backup: %v", err)
	}
	defer archive.Close()
	if len(archive.File) == 0 || archive.File[0].Name != service.BackupDocumentName {
		t.Errorf("the backup holds %v, want %s first", archive.File, service.BackupDocumentName)
	}
}

// The admin's backups and the scheduled ones go together in an account's
// folder, and neither kind counts towards the other or deletes it.
func TestAdminBackupsStayApartFromScheduledOnes(t *testing.T) {
	db := testsupport.NewDatabase(t)
	ctx := context.Background()
	player := &models.User{Username: "player", PasswordHash: "hash"}
	if err := repository.NewUserRepository(db).Create(ctx, player); err != nil {
		t.Fatal(err)
	}
	dir, imagesDir := t.TempDir(), t.TempDir()
	scheduler := New(db, imagesDir, dir, Retention{Daily: 2}, time.Now)
	runOnce := func() {
		t.Helper()
		if err := scheduler.RunOnce(ctx); err != nil {
			t.Fatal(err)
		}
	}

	runOnce()
	today, err := List(dir, player)
	if err != nil || len(today) != 1 {
		t.Fatalf("scheduled backups = %+v, %v, want today's", today, err)
	}
	made, err := SaveByAdmin(ctx, db, player, imagesDir, dir)
	if err != nil {
		t.Fatalf("SaveByAdmin: %v", err)
	}
	if made.Games == nil || *made.Games != 0 || made.Size == 0 {
		t.Errorf("the admin's backup = %+v, want one that reads, with no games", made)
	}
	// Older ones the admin made: two on one day, and one the day before it.
	for _, at := range []string{"2026-10-19_12-00-00", "2026-10-20_09-00-00", "2026-10-20_18-30-00"} {
		name := filepath.Join(dir, accountDir(player), byAdminPrefix+at+".zip")
		if err := os.WriteFile(name, []byte("older"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	if listed, err := List(dir, player); err != nil || len(listed) != 1 || listed[0].Path != today[0].Path {
		t.Errorf("scheduled backups after the admin's = %+v, %v, want the same as before", listed, err)
	}
	if listed, err := ListByAdmin(dir, player); err != nil || len(listed) != 4 || listed[0].Path != made.Path {
		t.Errorf("the admin's backups = %+v, %v, want four, the new one first", listed, err)
	}

	// Two days kept of each kind: the newest of the last two days with one.
	runOnce()
	if listed, err := List(dir, player); err != nil || len(listed) != 1 {
		t.Errorf("scheduled backups after pruning = %+v, %v, want today's", listed, err)
	}
	listed, err := ListByAdmin(dir, player)
	if err != nil || len(listed) != 2 || listed[0].Path != made.Path ||
		filepath.Base(listed[1].Path) != byAdminPrefix+"2026-10-20_18-30-00.zip" {
		t.Errorf("the admin's backups after pruning = %+v, %v, want the new one and the last of 20 October", listed, err)
	}
}

func TestParseByAdminName(t *testing.T) {
	at := time.Date(2026, 12, 28, 10, 15, 7, 0, time.UTC)
	if backup, ok := parseByAdminName(byAdminName(at)); !ok || !backup.Day.Equal(at) {
		t.Errorf("a name read back = %+v, %v, want %v", backup, ok, at)
	}
	for _, name := range []string{
		service.BackupFilename(at), beforeRestoreName, "2026-12-28_10-15-07.zip",
		"gamelog-admin-backup-2026-12-28_10-15-07", "gamelog-admin-backup-2026-12-28_10-15-07.5.zip",
	} {
		if _, ok := parseByAdminName(name); ok {
			t.Errorf("%q was read as a backup the admin made", name)
		}
	}
}

func itoa(id uint64) string { return strconv.FormatUint(id, 10) }

func TestOverdue(t *testing.T) {
	started := time.Date(2026, 12, 10, 14, 30, 0, 0, time.UTC)
	taken := func(at time.Time) []Stored { return []Stored{{TakenAt: at}} }

	for _, tc := range []struct {
		name   string
		stored []Stored
		now    time.Time
		want   bool
	}{
		{"none, just started", nil, started.Add(10 * time.Minute), false},
		{"none, after the first hour", nil, started.Add(2 * time.Hour), true},
		{"taken today", taken(started.Add(10 * time.Hour)), started.Add(20 * time.Hour), false},
		{"taken a day and an hour ago", taken(started), started.Add(25 * time.Hour), false},
		{"taken longer ago", taken(started), started.Add(26 * time.Hour), true},
		{"days old, but just restarted", taken(started.AddDate(0, 0, -5)), started.Add(5 * time.Minute), false},
	} {
		if got := Overdue(tc.stored, started, tc.now); got != tc.want {
			t.Errorf("%s: Overdue() = %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestKeptForGroupsEachBackupAndSaysUntilWhen(t *testing.T) {
	// A year of daily backups up to Sunday 13 December 2026, pruned the way
	// the scheduler prunes them.
	all := daily("2025-12-01", "2026-12-13")
	retention := Retention{Daily: 7, Weekly: 4, Monthly: 12}
	kept := Keep(all, retention)
	var stored []Stored
	for _, backup := range all {
		if kept[backup.Name] {
			stored = append(stored, Stored{Day: backup.Day, Path: "/backups/" + backup.Name})
		}
	}
	// One the retention no longer keeps, and the next run will prune.
	stored = append(stored, Stored{Day: day("2025-12-01"), Path: "/backups/gamelog-backup-2025-12-01.zip"})

	now := time.Date(2026, 12, 13, 18, 0, 0, 0, time.Local)
	got := map[string]string{}
	for path, why := range KeptFor(stored, retention, now) {
		date := strings.TrimSuffix(strings.TrimPrefix(path, "/backups/gamelog-backup-"), ".zip")
		got[date] = why.For + " until " + why.Until.Format(time.DateOnly)
	}

	for date, want := range map[string]string{
		// Today is the newest of its week and month too, but only until
		// tomorrow's backup: one of the last days.
		"2026-12-13": "day until 2026-12-19",
		"2026-12-07": "day until 2026-12-13",
		// Sunday 6 December ends the week before: one of the last days, but
		// the week keeps it longer.
		"2026-12-06": "week until 2026-12-27",
		"2026-11-29": "week until 2026-12-20",
		"2026-11-22": "week until 2026-12-13",
		// The newest of November, which is over.
		"2026-11-30": "month until 2027-10-31",
		"2026-10-31": "month until 2027-09-30",
		"2026-01-31": "month until 2026-12-31",
		"2025-12-01": "day until 2026-12-13",
	} {
		if got[date] != want {
			t.Errorf("%s: kept for %q, want %q", date, got[date], want)
		}
	}
	if len(got) != 22 {
		t.Errorf("%d backups described, want all 22", len(got))
	}
}

// day parses a date for a test.
func day(date string) time.Time {
	parsed, _ := time.Parse(time.DateOnly, date)
	return parsed
}
