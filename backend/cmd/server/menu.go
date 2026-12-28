package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/term"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/backups"
	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
)

// The menu that `manage` opens in the image: the maintenance runs, for
// whoever does not remember their flags. The ones about images first say
// what they would change, and ask.

// The app's colours, in the same tones as ./dev.
const (
	bold   = "\x1b[1m"
	faint  = "\x1b[38;5;244m"
	accent = "\x1b[38;5;32m"
	danger = "\x1b[38;5;167m"
	off    = "\x1b[0m"
)

const menuText = `
  ` + bold + `Gamelog server menu` + off + `

  ` + faint + `IMAGES` + off + `
  ` + accent + `1` + off + `  Delete unused images      ` + faint + `Those no game or account uses` + off + `
  ` + accent + `2` + off + `  Shrink large images       ` + faint + `Scale down the heavy ones, and convert AVIF` + off + `

  ` + faint + `ACCOUNTS` + off + `
  ` + accent + `3` + off + `  Back up every account     ` + faint + `For example, before an update` + off + `
  ` + accent + `4` + off + `  Reset the admin password  ` + faint + `For when it is lost` + off + `

  ` + accent + `q` + off + `  Quit
`

type menu struct {
	db             *gorm.DB
	cfg            config.Config
	authentication *auth.Service
	stdin          *bufio.Reader
}

// run shows the menu and does what is picked, until q, Ctrl+C or Ctrl+D.
func (m *menu) run(ctx context.Context) error {
	if !term.IsTerminal(int(os.Stdin.Fd())) {
		return errors.New("the menu needs a terminal: with docker exec, add -it")
	}

	fmt.Print(menuText)
	for {
		fmt.Println()
		option, err := m.ask(ctx, "Option: ")
		if err != nil {
			fmt.Println()
			return nil
		}

		switch strings.ToLower(option) {
		case "1":
			err = m.pruneImages(ctx)
		case "2":
			err = m.shrinkImages(ctx)
		case "3":
			err = m.backUp(ctx)
		case "4":
			err = m.resetAdmin(ctx)
		case "q":
			return nil
		default:
			fmt.Print(menuText)
		}
		// Ctrl+C or Ctrl+D halfway through an option.
		if ctx.Err() != nil || errors.Is(err, io.EOF) {
			fmt.Println()
			return nil
		}
		if err != nil {
			say("%sNot done: %v%s", danger, err, off)
		}
	}
}

func (m *menu) pruneImages(ctx context.Context) error {
	found, err := imagefile.PruneStored(ctx, m.db, m.cfg.ImagesDir, time.Now(), true)
	if err != nil {
		return err
	}

	fmt.Println()
	if found.Recent > 0 {
		say("Unused images kept for now because they are from the last hour: %d.", found.Recent)
	}
	checked := count(found.Checked, "image")
	switch {
	case len(found.Pruned) > 0:
		say("%s checked, %d not used (%s).", checked, len(found.Pruned), size(found.Freed()))
	case found.StrayThumbnails > 0:
		say("%s checked, none to delete. %s left from deleted ones (%s).",
			checked, count(found.StrayThumbnails, "thumbnail"), size(found.Freed()))
	default:
		say("%s checked, none to delete.", checked)
	}
	if len(found.Pruned) == 0 && found.StrayThumbnails == 0 {
		return nil
	}

	if yes, err := m.confirm(ctx, "Delete them?"); err != nil || !yes {
		return err
	}
	done, err := imagefile.PruneStored(ctx, m.db, m.cfg.ImagesDir, time.Now(), false)
	if err != nil {
		return err
	}
	deleted := count(len(done.Pruned), "image")
	if len(done.Pruned) == 0 {
		deleted = count(done.StrayThumbnails, "thumbnail")
	}
	say("Deleted %s. %s freed.", deleted, size(done.Freed()))
	return nil
}

func (m *menu) shrinkImages(ctx context.Context) error {
	names, err := imagefile.StoredNames(m.cfg.ImagesDir)
	if err != nil {
		return err
	}
	fmt.Println()
	say(faint + "Checking the images..." + off)
	found, err := imagefile.NormalizeStored(ctx, m.db, nil, m.cfg.ImagesDir, names, m.cfg.ImageMaxSide, true)
	if err != nil {
		return err
	}

	sayFailures(found)
	if len(found.Converted) == 0 {
		say("%s checked, none to convert.", count(found.Checked, "image"))
		return nil
	}
	say("%s checked, %d to convert (%s).", count(found.Checked, "image"), len(found.Converted), change(found))

	if yes, err := m.confirm(ctx, "Convert them?"); err != nil || !yes {
		return err
	}
	say(faint + "Converting them..." + off)
	names = names[:0]
	for _, conversion := range found.Converted {
		names = append(names, conversion.From)
	}
	done, err := imagefile.NormalizeStored(ctx, m.db, nil, m.cfg.ImagesDir, names, m.cfg.ImageMaxSide, false)
	if err != nil {
		return err
	}
	sayFailures(done)
	say("Converted %s (%s).", count(len(done.Converted), "image"), change(done))
	say("Reload Gamelog in every tab that has it open, before changing a game there.")
	return nil
}

func sayFailures(report imagefile.Report) {
	for _, failure := range report.Failed {
		say("%sCould not read an image: %v%s", danger, failure.Err, off)
		say("%s", failure.Name)
	}
}

func (m *menu) backUp(ctx context.Context) error {
	users, err := m.authentication.Users().List(ctx)
	if err != nil {
		return err
	}
	// The admin owns no library: there is nothing to back up.
	accounts := slices.DeleteFunc(users, func(user models.User) bool { return user.IsAdmin })

	fmt.Println()
	if len(accounts) == 0 {
		say("There are no accounts to back up.")
		return nil
	}
	say("%s. Each backup is a new file.", count(len(accounts), "account"))
	if yes, err := m.confirm(ctx, "Back them up?"); err != nil || !yes {
		return err
	}

	saved, width := 0, 0
	for _, user := range accounts {
		width = max(width, utf8.RuneCountInString(user.Username))
	}
	for _, user := range accounts {
		fmt.Printf("  %-*s  ", width, user.Username)
		backup, err := backups.SaveByAdmin(ctx, m.db, &user, m.cfg.ImagesDir, m.cfg.BackupDir)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			fmt.Printf("%sNot backed up: %v%s\n", danger, err, off)
			continue
		}
		games := ""
		if backup.Games != nil {
			games = count(*backup.Games, "game")
		}
		fmt.Printf("%11s  %10s\n", games, size(backup.Size))
		saved++
	}
	if saved > 0 {
		say("Done. They are in %s, and in the app under Account, Backups.", m.cfg.BackupDir)
	}
	return nil
}

func (m *menu) resetAdmin(ctx context.Context) error {
	fmt.Println()
	password, err := m.askHidden(ctx, "New password: ")
	if err != nil {
		return err
	}
	if err := auth.ValidatePassword(password, m.cfg.PasswordMinLength); err != nil {
		return err
	}
	again, err := m.askHidden(ctx, "The same again: ")
	if err != nil {
		return err
	}
	if password != again {
		return errors.New("the two passwords are different")
	}
	if err := setAdminPassword(ctx, m.authentication, password); err != nil {
		return err
	}
	say("Password changed. Every session and API token of the admin has ended.")
	say("After several failed sign-ins, signing in can still be locked for up to 15 minutes.")
	return nil
}

// confirm asks a question that only a y answers with a yes.
func (m *menu) confirm(ctx context.Context, question string) (bool, error) {
	answer, err := m.ask(ctx, question+" [y/N] ")
	answer = strings.ToLower(answer)
	return answer == "y" || answer == "yes", err
}

func (m *menu) ask(ctx context.Context, question string) (string, error) {
	return prompt(ctx, question, func() (string, error) {
		line, err := m.stdin.ReadString('\n')
		return strings.TrimSpace(line), err
	})
}

// askHidden is ask for a password, which does not show as it is typed.
func (m *menu) askHidden(ctx context.Context, question string) (string, error) {
	stdin := int(os.Stdin.Fd())
	state, err := term.GetState(stdin)
	if err != nil {
		return "", err
	}
	// Ctrl+C leaves the read halfway, with the terminal still hiding.
	defer term.Restore(stdin, state)
	return prompt(ctx, question, func() (string, error) {
		password, err := term.ReadPassword(stdin)
		fmt.Println()
		return string(password), err
	})
}

// prompt asks and waits for an answer, or for Ctrl+C, which ends ctx but not
// a read.
func prompt(ctx context.Context, question string, read func() (string, error)) (string, error) {
	fmt.Print("  " + question)
	var answer string
	var err error
	done := make(chan struct{})
	go func() {
		answer, err = read()
		close(done)
	}()
	select {
	case <-ctx.Done():
		return "", ctx.Err()
	case <-done:
		return answer, err
	}
}

func say(format string, args ...any) {
	fmt.Printf("  "+format+"\n", args...)
}

// count is "1 image" or "3 images".
func count(n int, what string) string {
	if n == 1 {
		return "1 " + what
	}
	return fmt.Sprintf("%d %ss", n, what)
}

func size(bytes int64) string {
	if bytes < 1<<20 {
		return fmt.Sprintf("%d KiB", (bytes+1023)>>10)
	}
	return fmt.Sprintf("%.1f MiB", float64(bytes)/(1<<20))
}

// change is what the converted images weigh before and after.
func change(report imagefile.Report) string {
	var from, to int64
	for _, conversion := range report.Converted {
		from += conversion.FromSize
		to += conversion.ToSize
	}
	return size(from) + " → " + size(to)
}
