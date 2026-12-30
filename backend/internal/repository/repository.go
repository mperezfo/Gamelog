// Package repository provides data access on top of GORM.
//
// Repositories return the sentinel errors below rather than driver- or
// GORM-specific ones, so that callers never need to import GORM to tell a
// missing row from a real failure.
package repository

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/go-sql-driver/mysql"
	"gorm.io/gorm"
)

var (
	// ErrNotFound is returned when no row matches.
	ErrNotFound = errors.New("not found")
	// ErrDuplicate is returned when a unique constraint rejects the write,
	// typically a repeated name on a genre, developer, publisher or platform.
	ErrDuplicate = errors.New("already exists")
	// ErrInvalidReference is returned when a write points at a row that does
	// not exist, typically a platform, genre, developer or publisher id that
	// was deleted or never existed.
	ErrInvalidReference = errors.New("unknown reference")
	// ErrNotEmpty is returned by a write that is only allowed while a table is
	// empty: creating the very first account.
	ErrNotEmpty = errors.New("not empty")
	// ErrInUse is returned when deleting a record that something still points
	// at: a genre, developer, publisher or platform some game still carries.
	ErrInUse = errors.New("still in use")
	// ErrInvalidSort is returned when a caller asks to sort by an unknown
	// column. Sort fields arrive from query strings and are never interpolated
	// into SQL: they are matched against an allowlist first.
	ErrInvalidSort = errors.New("invalid sort field")
)

const (
	// mysqlDuplicateEntry is error 1062, ER_DUP_ENTRY.
	mysqlDuplicateEntry = 1062
	// mysqlNoReferencedRow is error 1452, ER_NO_REFERENCED_ROW_2: a foreign
	// key points at a row that does not exist.
	mysqlNoReferencedRow = 1452
)

// GameWrites is how a transaction that creates or changes games has to run.
//
// By default, a delete that finds nothing still locks the place where the
// rows would be. For a game or an account that is new, that is the end of the
// table. Two accounts can lock it at once, and then neither can add a row
// there, so MariaDB cancels one of the two. Under READ COMMITTED, a delete
// only locks the rows it finds.
var GameWrites = &sql.TxOptions{Isolation: sql.LevelReadCommitted}

// deleteOwned deletes every row a user has in a table, and returns how many
// there were.
//
// It names the index to find them by. With few accounts MariaDB would rather
// read the whole table, and wait for the rows of any other account that is
// being emptied. Two accounts emptied at once would each wait for the other.
// The syntax with two table names is the one that takes an index.
func deleteOwned(ctx context.Context, db *gorm.DB, table string, userID uint64) (int64, error) {
	result := db.WithContext(ctx).Exec(fmt.Sprintf(
		"DELETE %[1]s FROM %[1]s FORCE INDEX (idx_%[1]s_user) WHERE user_id = ?", table), userID)
	return result.RowsAffected, translate(result.Error)
}

// translate maps GORM and driver errors onto this package's sentinels.
func translate(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrNotFound
	}

	var mysqlErr *mysql.MySQLError
	if errors.As(err, &mysqlErr) {
		switch mysqlErr.Number {
		case mysqlDuplicateEntry:
			return fmt.Errorf("%w: %s", ErrDuplicate, mysqlErr.Message)
		case mysqlNoReferencedRow:
			return fmt.Errorf("%w: %s", ErrInvalidReference, mysqlErr.Message)
		}
	}
	return err
}
