package backups

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/service"
)

// Stored is one backup an account has on disk.
type Stored struct {
	// Day is the day it was taken on, as its name gives it, with the time
	// for one the admin made. Only List and ListByAdmin set it.
	Day time.Time
	// Size is its size in bytes.
	Size int64
	// TakenAt is when it was written.
	TakenAt time.Time
	// Path is where it is.
	Path string
	// Games is how many games it holds, or nil when it cannot be read. Find
	// and FindByAdmin leave it out.
	Games *int
}

// List returns the scheduled backups an account has under dir, newest first:
// the files named like one in its directory, a backup still being written
// left out. An account with no directory yet has none.
func List(dir string, user *models.User) ([]Stored, error) {
	return list(dir, user, parseName)
}

// list is List for the kind of backup whose names parse reads.
func list(dir string, user *models.User, parse func(string) (Backup, bool)) ([]Stored, error) {
	accountPath := filepath.Join(dir, accountDir(user))
	entries, err := os.ReadDir(accountPath)
	if errors.Is(err, os.ErrNotExist) {
		return []Stored{}, nil
	}
	if err != nil {
		return nil, err
	}

	stored := []Stored{}
	for _, entry := range entries {
		backup, ok := parse(entry.Name())
		if !ok || !entry.Type().IsRegular() {
			continue
		}
		info, err := entry.Info()
		if errors.Is(err, os.ErrNotExist) {
			// Pruned since the directory was read.
			continue
		}
		if err != nil {
			return nil, err
		}
		path := filepath.Join(accountPath, backup.Name)
		stored = append(stored, Stored{
			Day:     backup.Day,
			Size:    info.Size(),
			TakenAt: info.ModTime(),
			Path:    path,
			Games:   countGames(path),
		})
	}
	slices.SortFunc(stored, func(a, b Stored) int { return b.Day.Compare(a.Day) })
	return stored, nil
}

// Find returns the account's backup of day, or os.ErrNotExist.
func Find(dir string, user *models.User, day time.Time) (Stored, error) {
	return storedAt(filepath.Join(dir, accountDir(user), service.BackupFilename(day)))
}

// storedAt is the backup in a file, without what takes opening it, or
// os.ErrNotExist.
func storedAt(path string) (Stored, error) {
	info, err := os.Stat(path)
	if err != nil {
		return Stored{}, err
	}
	if !info.Mode().IsRegular() {
		return Stored{}, os.ErrNotExist
	}
	return Stored{Size: info.Size(), TakenAt: info.ModTime(), Path: path}, nil
}

// Overdue says whether an account's newest backup is older than the
// schedule allows, from the backups List gives: when there is none, or the
// newest was taken more than a day and an hourly check ago. A server started
// less than an hour ago is never overdue, since its first run may still be
// taking the backup.
func Overdue(stored []Stored, started, now time.Time) bool {
	if now.Sub(started) < Every {
		return false
	}
	if len(stored) == 0 {
		return true
	}
	return now.Sub(stored[0].TakenAt) > 24*time.Hour+Every
}

// maxDocument caps the library document countGames reads out of a backup,
// far above what any library writes.
const maxDocument = 64 << 20

// countGames reads how many games a backup holds out of its library
// document, which is small and stored apart from the images: reading it
// takes milliseconds, whatever the size of the backup. Nil for a file that
// is not a backup it can read.
func countGames(path string) *int {
	archive, err := zip.OpenReader(path)
	if err != nil {
		return nil
	}
	defer archive.Close()
	file, err := archive.Open(service.BackupDocumentName)
	if err != nil {
		return nil
	}
	defer file.Close()

	var document struct {
		Games []json.RawMessage `json:"games"`
	}
	if err := json.NewDecoder(io.LimitReader(file, maxDocument)).Decode(&document); err != nil {
		return nil
	}
	count := len(document.Games)
	return &count
}

// Kept is why a backup is kept, and until about when.
type Kept struct {
	// For is the kind of backup it is kept as: "day", "week" or "month".
	// The longest of a week or a month that is over, or else the shortest
	// it is kept as: the newest of the week or month still going on is
	// there only until a newer backup takes its place.
	For string
	// Until is the last day it is expected to be kept, if a backup is taken
	// every day from now on.
	Until time.Time
}

// KeptFor says why each backup is kept, and until when, by path.
func KeptFor(stored []Stored, retention Retention, now time.Time) map[string]Kept {
	backups := make([]Backup, len(stored))
	byName := map[string]Stored{}
	for i, backup := range stored {
		name := filepath.Base(backup.Path)
		backups[i] = Backup{Name: name, Day: backup.Day}
		byName[name] = backup
	}
	// The day the server is on, the same way backups are named.
	today, _ := time.Parse(time.DateOnly, now.Format(time.DateOnly))

	kept := map[string]Kept{}
	for name, reasons := range keptFor(backups, retention) {
		day := byName[name].Day
		weekOver := reasons.Week && weekOf(day) != weekOf(today)
		monthOver := reasons.Month && monthOf(day) != monthOf(today)

		var why Kept
		switch {
		case monthOver:
			why.For = "month"
		case weekOver:
			why.For = "week"
		case reasons.Day:
			why.For = "day"
		case reasons.Week:
			why.For = "week"
		default:
			why.For = "month"
		}

		// Each reason that will last keeps it until its period leaves the
		// ones kept: a day's backup is the only one of its day, while the
		// newest of a week or month going on may still give way.
		if reasons.Day {
			why.Until = later(why.Until, day.AddDate(0, 0, retention.Daily-1))
		}
		if weekOver {
			sunday := day.AddDate(0, 0, (7-int(day.Weekday()))%7)
			why.Until = later(why.Until, sunday.AddDate(0, 0, 7*(retention.Weekly-1)))
		}
		if monthOver {
			first := time.Date(day.Year(), day.Month(), 1, 0, 0, 0, 0, time.UTC)
			why.Until = later(why.Until, first.AddDate(0, retention.Monthly, -1))
		}
		kept[byName[name].Path] = why
	}

	// A backup Keep would not keep (the retention changed since the last
	// run) goes at the next one.
	for _, backup := range stored {
		if _, ok := kept[backup.Path]; !ok {
			kept[backup.Path] = Kept{For: "day", Until: today}
		}
	}
	return kept
}

func later(a, b time.Time) time.Time {
	if b.After(a) {
		return b
	}
	return a
}

// RenameAccount moves an account's backups to the directory its new
// username names, so that a rename keeps them listed and pruned. Nothing
// moves when the directory name stays the same (a change of case or
// accents) or there is none yet. It refuses to merge into a directory that
// is already there, which no account should have.
//
// A backup the scheduler is writing at that moment fails to land and is
// taken again on its next run, in the new directory.
func RenameAccount(dir string, from, to *models.User) (moved bool, err error) {
	oldPath := filepath.Join(dir, accountDir(from))
	newPath := filepath.Join(dir, accountDir(to))
	if oldPath == newPath {
		return false, nil
	}
	if _, err := os.Stat(oldPath); errors.Is(err, os.ErrNotExist) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	if _, err := os.Stat(newPath); err == nil {
		return false, fmt.Errorf("%s is there already", newPath)
	} else if !errors.Is(err, os.ErrNotExist) {
		return false, err
	}
	if err := os.Rename(oldPath, newPath); err != nil {
		return false, err
	}
	return true, nil
}
