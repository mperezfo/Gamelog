package handlers

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
)

// deletedTag groups the operations on deleted games and records.
const deletedTag = "Deleted"

// Deleted is how long deleted games and records are kept to be restored.
type Deleted struct {
	// Days is how many days each is kept, 0 for until it is deleted by hand.
	Days int
	Now  func() time.Time
}

// purge deletes for good what has been kept long enough. It runs whenever
// Deleted is read or added to, rather than on a schedule: what is past its
// time is never seen, and nothing piles up while nothing is deleted. A
// failure is logged and left for the next time.
func (d Deleted) purge(ctx context.Context, db *gorm.DB) {
	if d.Days <= 0 {
		return
	}
	if _, err := service.PurgeDeleted(ctx, db, d.Days, d.Now()); err != nil {
		slog.Error("could not delete expired items from Deleted", "error", err)
	}
}

// deleteOutput answers the delete of a game or a record with its copy in
// Deleted, to undo it with.
type deleteOutput struct {
	Body struct {
		DeletedID uint64 `json:"deleted_id" doc:"Id of the item in the list of deleted items (GET /api/deleted). Use it to restore the item." example:"12"`
	}
}

func newDeleteOutput(kept uint64) *deleteOutput {
	output := &deleteOutput{}
	output.Body.DeletedID = kept
	return output
}

type deletedListOutput struct {
	Body struct {
		KeepDays int                    `json:"keep_days" doc:"How many days a deleted item is kept before it is deleted for good. 0 when it is kept until deleted by hand." example:"30"`
		Items    []service.DeletedEntry `json:"items" doc:"The deleted items, most recently deleted first."`
	}
}

type deletedIDInput struct {
	ID uint64 `path:"id" doc:"Id of the deleted item." example:"12"`
}

// registerDeleted registers Deleted: the games, platforms, genres,
// developers and publishers deleted from the library, kept so that they can
// be restored.
func registerDeleted(api huma.API, db *gorm.DB, deleted Deleted) {
	const notFound = "no deleted item with that id"

	huma.Register(api, huma.Operation{
		OperationID: "list-deleted",
		Method:      http.MethodGet,
		Path:        "/api/deleted",
		Summary:     "List deleted games and records",
		Description: "Returns every game, platform, genre, developer and publisher that was deleted from " +
			"the library and is not yet deleted for good, most recently deleted first. Each one " +
			"has the same format as in an export. An item is deleted for good after the number of " +
			"days set in the server's GAMELOG_DELETED_DAYS (30 by default; with 0, items are kept " +
			"until they are deleted by hand). Deleted items are not part of an export or a " +
			"backup, and restoring a backup does not change them.",
		Tags:   []string{deletedTag},
		Errors: []int{http.StatusUnauthorized},
	}, func(ctx context.Context, _ *struct{}) (*deletedListOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		deleted.purge(ctx, db)
		entries, err := service.ListDeleted(ctx, db, user.ID, deleted.Days)
		if err != nil {
			return nil, apiError(err, notFound)
		}
		output := &deletedListOutput{}
		output.Body.KeepDays = deleted.Days
		output.Body.Items = entries
		return output, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "restore-deleted",
		Method:      http.MethodPost,
		Path:        "/api/deleted/{id}/restore",
		Summary:     "Restore a deleted game or record",
		Description: "Puts the item back in the library as it was, and takes it out of Deleted. A game " +
			"comes back with its cover, platform, genres, developers and publishers. If any of " +
			"those records was deleted after the game, it is restored too. If any of them is " +
			"already in the library again, the game is linked to that one.\n\n" +
			"Nothing is overwritten: if the library has a game with the same title, or a record " +
			"with the same name, the restore is refused with 409, the response says which one it " +
			"is, and the item stays in Deleted.\n\n" +
			"An API token that has permission to delete games, but not full access, can restore " +
			"games but not other records.",
		Tags:          []string{deletedTag},
		Metadata:      auth.AllowTokens(auth.DeleteGames),
		DefaultStatus: http.StatusNoContent,
		Errors:        []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict},
	}, func(ctx context.Context, input *deletedIDInput) (*struct{}, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		// Past its time, it is gone already, as the list would have shown.
		deleted.purge(ctx, db)
		if !auth.FullAccess(ctx) {
			item, err := repository.NewDeletedRepository(db, user.ID).Get(ctx, input.ID)
			if err != nil {
				return nil, apiError(err, notFound)
			}
			if item.Kind != models.DeletedGame {
				return nil, huma.Error403Forbidden("this API token can only restore games: restoring anything else needs full access")
			}
		}
		if err := service.RestoreDeleted(ctx, db, user.ID, input.ID); err != nil {
			return nil, apiError(err, notFound)
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "forget-deleted",
		Method:        http.MethodDelete,
		Path:          "/api/deleted/{id}",
		Summary:       "Delete a deleted item for good",
		Description:   "Takes the item out of Deleted. It cannot be restored afterwards.",
		Tags:          []string{deletedTag},
		DefaultStatus: http.StatusNoContent,
		Errors:        []int{http.StatusUnauthorized, http.StatusNotFound},
	}, func(ctx context.Context, input *deletedIDInput) (*struct{}, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		if err := service.ForgetDeleted(ctx, db, user.ID, input.ID); err != nil {
			return nil, apiError(err, notFound)
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "empty-deleted",
		Method:        http.MethodDelete,
		Path:          "/api/deleted",
		Summary:       "Empty Deleted",
		Description:   "Deletes every item in Deleted for good. None of them can be restored afterwards.",
		Tags:          []string{deletedTag},
		DefaultStatus: http.StatusNoContent,
		Errors:        []int{http.StatusUnauthorized},
	}, func(ctx context.Context, _ *struct{}) (*struct{}, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		if err := service.EmptyDeleted(ctx, db, user.ID); err != nil {
			return nil, apiError(err, notFound)
		}
		return nil, nil
	})
}
