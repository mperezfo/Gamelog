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
		slog.Error("deleting expired deleted items", "error", err)
	}
}

// deleteOutput answers the delete of a game or a record with its copy in
// Deleted, to undo it with.
type deleteOutput struct {
	Body struct {
		DeletedID uint64 `json:"deleted_id" doc:"Id of the copy in Deleted, to restore it from." example:"12"`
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
		Description: "Returns every game, platform, genre, developer and publisher deleted from the " +
			"library and not yet deleted for good, most recently deleted first, each as an export " +
			"writes it. Each is deleted for good once it has been kept as many days as the server's " +
			"GAMELOG_DELETED_DAYS says (30 unless set; 0 keeps it until deleted by hand). Not part of " +
			"an export or a backup, and a backup restore leaves it alone.",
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
			"comes back with its cover, platform, genres, developers and publishers; one of those " +
			"deleted after it comes back too, and one in the library again is linked to.\n\n" +
			"Nothing is written over: while a game with the same title, or a record with the same " +
			"name, is in the library, the restore is refused with 409, saying which, and the item " +
			"stays in Deleted.\n\n" +
			"An API token with permission to delete games, and without full access, can only " +
			"restore a game.",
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
				return nil, huma.Error403Forbidden("this API token can only restore games: the rest needs full access")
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
