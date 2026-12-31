package repository

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/slug"
)

// GameRepository is the data access for one user's library.
type GameRepository struct {
	db *gorm.DB
	// userID is the owner every query is restricted to.
	userID uint64
}

// NewGameRepository builds the game repository for one user's library.
//
// The owner is fixed at construction rather than passed to each call on
// purpose: every query below is scoped to it, so no caller can reach another
// user's games by forgetting an argument. An id belonging to somebody else
// simply does not exist as far as this repository is concerned, which is what
// makes it a 404 rather than a 403.
func NewGameRepository(db *gorm.DB, userID uint64) *GameRepository {
	return &GameRepository{db: db, userID: userID}
}

// scoped starts a query restricted to this repository's user.
func (r *GameRepository) scoped(ctx context.Context) *gorm.DB {
	return r.db.WithContext(ctx).Where("games.user_id = ?", r.userID)
}

// GameRelations carries the ids of the N:M relations to attach to a game.
//
// Relations are passed as ids rather than as populated structs on purpose: it
// makes it impossible to accidentally create or rename a genre while saving a
// game, which is what GORM would do with a fully populated association.
//
// The one way a game write does create a record is on request, through
// NewGenres, NewDevelopers, NewPublishers and NewPlatform: a name the game is to carry
// that the library may not have yet. They are created in the same
// transaction as the game, so a write that fails leaves nothing behind.
type GameRelations struct {
	// The three are in order. The first genre is the game's main one; the
	// first developer or publisher is no more than the first.
	GenreIDs     []uint64
	DeveloperIDs []uint64
	PublisherIDs []uint64

	// NewGenres, NewDevelopers and NewPublishers are found by name, or
	// created, and attached on top of GenreIDs, DeveloperIDs and
	// PublisherIDs, or at their Position among them. A genre has no IGDB
	// record, so NewGenres carry no link.
	NewGenres     []NewLookup
	NewDevelopers []NewLookup
	NewPublishers []NewLookup

	// DeveloperLinks and PublisherLinks tie existing records to the IGDB
	// company they stand for, written along with the game.
	DeveloperLinks []IGDBLink
	PublisherLinks []IGDBLink

	// NewPlatform, when set, is found by name, or created, and takes the
	// place of the game's PlatformID. PlatformLinks tie existing platforms
	// to the IGDB platform they stand for.
	NewPlatform   *NewLookup
	PlatformLinks []IGDBLink
}

// RelationsOf reads back the relations a loaded game has, for an update that
// says nothing about them not to clear them.
func RelationsOf(game *models.Game) GameRelations {
	relations := GameRelations{}

	for _, genre := range game.Genres {
		relations.GenreIDs = append(relations.GenreIDs, genre.ID)
	}
	for _, developer := range game.Developers {
		relations.DeveloperIDs = append(relations.DeveloperIDs, developer.ID)
	}
	for _, publisher := range game.Publishers {
		relations.PublisherIDs = append(relations.PublisherIDs, publisher.ID)
	}

	return relations
}

// GameFilter narrows down a listing. A nil field means "no filter".
type GameFilter struct {
	Status      *models.Status
	PlatformID  *uint64
	GenreID     *uint64
	DeveloperID *uint64
	PublisherID *uint64

	// Sort is a key of sortColumns; empty means the default order.
	Sort string
	// Descending inverts the sort direction.
	Descending bool
}

// sortColumns is the allowlist of sortable fields. Sort keys arrive from query
// strings, so they are matched against this map and never interpolated into
// SQL.
var sortColumns = map[string]string{
	"title":        "games.title",
	"status":       "games.status",
	"score":        "games.score",
	"release_date": "games.release_date",
	"logged_date":  "games.logged_date",
	"created_at":   "games.created_at",
	"updated_at":   "games.updated_at",
}

// SortFields returns the accepted sort keys, for validation and documentation.
func SortFields() []string {
	fields := make([]string, 0, len(sortColumns))
	for field := range sortColumns {
		fields = append(fields, field)
	}
	return fields
}

// GameStats are the aggregates shown in the table footer.
type GameStats struct {
	Count           int64      `json:"count"`
	AverageScore    *float64   `json:"average_score"`
	FirstLoggedDate *time.Time `json:"first_logged_date"`
	LastLoggedDate  *time.Time `json:"last_logged_date"`
}

// relationTable is the join table of one of the three N:M relations, and
// its column for the other side, so that the three share one code path.
type relationTable struct{ table, column string }

var (
	genresTable     = relationTable{"game_genres", "genre_id"}
	developersTable = relationTable{"game_developers", "developer_id"}
	publishersTable = relationTable{"game_publishers", "publisher_id"}
)

// Create inserts a game together with its relations, in a transaction.
func (r *GameRepository) Create(ctx context.Context, game *models.Game, rel GameRelations) error {
	// The owner is the repository's, never the caller's: a request body has no
	// say in which library a game lands in.
	owner := r.userID
	game.UserID = &owner

	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rel, err := r.resolveNewLookups(ctx, tx, game, rel)
		if err != nil {
			return err
		}
		if err := r.checkOwnership(tx, game.PlatformID, rel); err != nil {
			return err
		}

		assigned, err := r.assignSlug(ctx, tx, game.Title, 0)
		if err != nil {
			return err
		}
		game.Slug = assigned

		// Omit the associations: they are written below, by id.
		if err := tx.Omit("Genres", "Developers", "Publishers", "Platform").Create(game).Error; err != nil {
			return err
		}
		if err := replaceRelations(tx, game.ID, rel); err != nil {
			return err
		}
		return r.linkIGDB(ctx, tx, rel)
	}, GameWrites)
	return translate(err)
}

// checkOwnership makes sure every platform, genre, developer and publisher id
// a game names belongs to this repository's user, returning ErrInvalidReference
// otherwise. Since migration 00013 these four are one account's own records
// rather than shared, so a stray id from another account must be rejected the
// same way a nonexistent one already is: an id that exists but is not yours
// is, as far as your library is concerned, no id at all.
func (r *GameRepository) checkOwnership(tx *gorm.DB, platformID *uint64, rel GameRelations) error {
	if platformID != nil {
		var count int64
		if err := tx.Model(&models.Platform{}).
			Where("id = ? AND user_id = ?", *platformID, r.userID).
			Count(&count).Error; err != nil {
			return err
		}
		if count == 0 {
			return ErrInvalidReference
		}
	}

	checks := []struct {
		table string
		ids   []uint64
	}{
		{"genres", dedupe(rel.GenreIDs)},
		{"developers", dedupe(rel.DeveloperIDs)},
		{"publishers", dedupe(rel.PublisherIDs)},
	}
	for _, check := range checks {
		if len(check.ids) == 0 {
			continue
		}
		var count int64
		if err := tx.Table(check.table).
			Where("id IN ? AND user_id = ?", check.ids, r.userID).
			Count(&count).Error; err != nil {
			return err
		}
		if int(count) != len(check.ids) {
			return ErrInvalidReference
		}
	}
	return nil
}

// Get returns a game with its platform and its three relations loaded.
func (r *GameRepository) Get(ctx context.Context, id uint64) (*models.Game, error) {
	return r.loadOne(ctx, r.scoped(ctx).Where("games.id = ?", id))
}

// GetForUpdate is Get for a transaction that goes on to save the game: until
// it ends, any other save of the game waits. Update writes every field, so a
// save in between would otherwise be undone by what was read before it.
func (r *GameRepository) GetForUpdate(ctx context.Context, id uint64) (*models.Game, error) {
	var game models.Game
	err := r.scoped(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).Select("games.id").Take(&game, id).Error
	if err != nil {
		return nil, translate(err)
	}
	return r.Get(ctx, id)
}

// GetBySlug returns a game by its slug, loaded as Get loads one.
func (r *GameRepository) GetBySlug(ctx context.Context, gameSlug string) (*models.Game, error) {
	return r.loadOne(ctx, r.scoped(ctx).Where("slug = ?", gameSlug))
}

// Resolve turns a path segment that is either a numeric id or a slug into the
// game's id, so a handler can accept a URL shaped either way without caring
// which it got.
func (r *GameRepository) Resolve(ctx context.Context, ref string) (uint64, error) {
	if id, err := strconv.ParseUint(ref, 10, 64); err == nil {
		return id, nil
	}
	var game models.Game
	if err := r.scoped(ctx).Select("games.id").Where("slug = ?", ref).Take(&game).Error; err != nil {
		return 0, translate(err)
	}
	return game.ID, nil
}

// load runs query for games, every read's way: with the platform, the genres,
// developers and publishers in the game's own order, and the name of the IGDB
// game each is linked to.
func (r *GameRepository) load(ctx context.Context, query *gorm.DB) ([]models.Game, error) {
	var games []models.Game
	err := query.
		Preload("Platform").
		Preload("Genres").
		Preload("Developers").
		Preload("Publishers").
		Find(&games).Error
	if err != nil {
		return nil, translate(err)
	}
	loaded := make([]*models.Game, 0, len(games))
	for i := range games {
		loaded = append(loaded, &games[i])
	}
	db := r.db.WithContext(ctx)
	if err := sortRelation(db, genresTable, loaded, func(game *models.Game) []models.Genre { return game.Genres }); err != nil {
		return nil, err
	}
	if err := sortRelation(db, developersTable, loaded, func(game *models.Game) []models.Developer { return game.Developers }); err != nil {
		return nil, err
	}
	if err := sortRelation(db, publishersTable, loaded, func(game *models.Game) []models.Publisher { return game.Publishers }); err != nil {
		return nil, err
	}
	if err := r.attachIGDBNames(ctx, loaded); err != nil {
		return nil, err
	}
	return games, nil
}

// sortRelation puts one of the three relations of each game in the game's own
// order (see migrations 00037 and 00038). Preload cannot: it reads the records
// on their own, without the join table that has their position.
func sortRelation[T Lookup](db *gorm.DB, rel relationTable, games []*models.Game, of func(*models.Game) []T) error {
	var several []uint64
	for _, game := range games {
		if len(of(game)) > 1 {
			several = append(several, game.ID)
		}
	}
	if len(several) == 0 {
		return nil
	}

	var rows []struct {
		GameID   uint64
		RecordID uint64
		Position int
	}
	err := db.Table(rel.table).
		Select("game_id, "+rel.column+" AS record_id, position").
		Where("game_id IN ?", several).
		Find(&rows).Error
	if err != nil {
		return translate(err)
	}
	type pair struct{ game, record uint64 }
	positions := make(map[pair]int, len(rows))
	for _, row := range rows {
		positions[pair{row.GameID, row.RecordID}] = row.Position
	}
	for _, game := range games {
		position := func(record T) int { return positions[pair{game.ID, RecordOf(&record).ID}] }
		slices.SortStableFunc(of(game), func(a, b T) int { return cmp.Compare(position(a), position(b)) })
	}
	return nil
}

// loadOne is load for the one game query finds, or ErrNotFound.
func (r *GameRepository) loadOne(ctx context.Context, query *gorm.DB) (*models.Game, error) {
	games, err := r.load(ctx, query.Limit(1))
	if err != nil {
		return nil, err
	}
	if len(games) == 0 {
		return nil, ErrNotFound
	}
	return &games[0], nil
}

// assignSlug computes a unique slug for a title, scoped to this repository's
// user: two accounts on the same deployment are free to both have a game
// that folds to the same slug. excludeID lets Update recompute a game's own
// slug without colliding with the row it is already on.
func (r *GameRepository) assignSlug(ctx context.Context, tx *gorm.DB, title string, excludeID uint64) (string, error) {
	base := slug.Make(title)
	candidate := base

	for suffix := 2; ; suffix++ {
		// A reserved slug is as good as taken: the suffix makes it the
		// game's own. Only the bare base can be one, never a suffixed form.
		if slug.Reserved(candidate) {
			candidate = fmt.Sprintf("%s-%d", base, suffix)
			continue
		}

		query := tx.WithContext(ctx).Model(&models.Game{}).Where("user_id = ? AND slug = ?", r.userID, candidate)
		if excludeID != 0 {
			query = query.Where("id != ?", excludeID)
		}

		var count int64
		if err := query.Count(&count).Error; err != nil {
			return "", err
		}
		if count == 0 {
			return candidate, nil
		}
		candidate = fmt.Sprintf("%s-%d", base, suffix)
	}
}

// BackfillSlugs assigns a slug to any of this user's games that do not have
// one yet, or have one that slug.Reserved has since ruled out. Migration
// 00005 adds the column but leaves existing rows NULL, since computing a
// unique value needs assignSlug's collision handling rather than anything a
// SQL migration can do on its own; see cmd/server/main.go, which calls this
// once per account at startup.
func (r *GameRepository) BackfillSlugs(ctx context.Context) (int, error) {
	// Every game's slug, and only that: telling a reserved one apart is
	// slug.Reserved's job, not something to repeat in SQL.
	var all []models.Game
	if err := r.scoped(ctx).Select("id", "title", "slug").Find(&all).Error; err != nil {
		return 0, translate(err)
	}
	var games []models.Game
	for _, game := range all {
		if game.Slug == "" || slug.Reserved(game.Slug) {
			games = append(games, game)
		}
	}

	count := 0
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for _, game := range games {
			assigned, err := r.assignSlug(ctx, tx, game.Title, game.ID)
			if err != nil {
				return err
			}
			if err := tx.Model(&models.Game{}).Where("id = ?", game.ID).Update("slug", assigned).Error; err != nil {
				return err
			}
			count++
		}
		return nil
	})
	return count, translate(err)
}

// Update overwrites a game and replaces its relations, in a transaction.
func (r *GameRepository) Update(ctx context.Context, game *models.Game, rel GameRelations) error {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rel, err := r.resolveNewLookups(ctx, tx, game, rel)
		if err != nil {
			return err
		}
		if err := r.checkOwnership(tx, game.PlatformID, rel); err != nil {
			return err
		}

		assigned, err := r.assignSlug(ctx, tx, game.Title, game.ID)
		if err != nil {
			return err
		}
		game.Slug = assigned

		// Select("*") writes every column, including zero values, so clearing
		// a score or the notes actually clears them. created_at is excluded
		// because the caller does not own it.
		result := tx.Model(game).
			Where("games.user_id = ?", r.userID).
			Omit("Genres", "Developers", "Publishers", "Platform", "created_at", "user_id").
			Select("*").
			Updates(game)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return ErrNotFound
		}
		if err := replaceRelations(tx, game.ID, rel); err != nil {
			return err
		}
		return r.linkIGDB(ctx, tx, rel)
	}, GameWrites)
	return translate(err)
}

// Delete removes a game. Its rows in the join tables go with it (ON DELETE
// CASCADE).
func (r *GameRepository) Delete(ctx context.Context, id uint64) error {
	result := r.scoped(ctx).Delete(&models.Game{}, id)
	if result.Error != nil {
		return translate(result.Error)
	}
	if result.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

// List returns the games matching filter, with their relations loaded.
func (r *GameRepository) List(ctx context.Context, filter GameFilter) ([]models.Game, error) {
	query, err := r.filtered(ctx, filter)
	if err != nil {
		return nil, err
	}

	order := "games.title"
	if filter.Sort != "" {
		column, ok := sortColumns[filter.Sort]
		if !ok {
			return nil, fmt.Errorf("%w: %q", ErrInvalidSort, filter.Sort)
		}
		order = column
	}
	if filter.Descending {
		order += " DESC"
	}
	// Tie-break on id so paging and repeated reads are stable.
	order += ", games.id"

	return r.load(ctx, query.Order(order))
}

// attachIGDBNames fills in the name of the IGDB game each game is linked
// to, for those igdb_names has one for (see migration 00025), so that a
// read hands it back along with the id.
func (r *GameRepository) attachIGDBNames(ctx context.Context, games []*models.Game) error {
	var ids []uint64
	for _, game := range games {
		if game.IGDBID != nil {
			ids = append(ids, *game.IGDBID)
		}
	}
	names, err := igdbNamesOf(ctx, r.db, IGDBGame, dedupe(ids))
	if err != nil {
		return err
	}
	for _, game := range games {
		if game.IGDBID == nil {
			continue
		}
		if name, ok := names[*game.IGDBID]; ok {
			game.IGDBName = &name
		}
	}
	return nil
}

// CountByPlatform returns how many games the owner has on each platform,
// keyed by platform id. A platform with none is left out.
func (r *GameRepository) CountByPlatform(ctx context.Context) (map[uint64]int, error) {
	var rows []struct {
		PlatformID uint64
		Games      int
	}
	err := r.scoped(ctx).Model(&models.Game{}).
		Select("platform_id, COUNT(*) AS games").
		Where("platform_id IS NOT NULL").
		Group("platform_id").
		Scan(&rows).Error
	if err != nil {
		return nil, translate(err)
	}

	counts := make(map[uint64]int, len(rows))
	for _, row := range rows {
		counts[row.PlatformID] = row.Games
	}
	return counts, nil
}

// Stats returns the footer aggregates for the same filter as List.
func (r *GameRepository) Stats(ctx context.Context, filter GameFilter) (GameStats, error) {
	query, err := r.filtered(ctx, filter)
	if err != nil {
		return GameStats{}, err
	}

	var stats GameStats
	err = query.Select(
		"COUNT(*) AS count",
		"AVG(games.score) AS average_score",
		"MIN(games.logged_date) AS first_logged_date",
		"MAX(games.logged_date) AS last_logged_date",
	).Scan(&stats).Error
	if err != nil {
		return GameStats{}, translate(err)
	}
	return stats, nil
}

// filtered builds the shared WHERE/JOIN clauses used by List and Stats.
func (r *GameRepository) filtered(ctx context.Context, filter GameFilter) (*gorm.DB, error) {
	// The owner is the one filter that is never optional.
	query := r.scoped(ctx).Model(&models.Game{})

	if filter.Status != nil {
		if !filter.Status.Valid() {
			return nil, fmt.Errorf("unknown status %q", *filter.Status)
		}
		query = query.Where("games.status = ?", *filter.Status)
	}
	if filter.PlatformID != nil {
		query = query.Where("games.platform_id = ?", *filter.PlatformID)
	}

	// One join per active relation filter. Each join table has (game_id, x_id)
	// as its primary key, so a game can match at most one row and no DISTINCT
	// is needed.
	for _, by := range []struct {
		rel relationTable
		id  *uint64
	}{
		{genresTable, filter.GenreID},
		{developersTable, filter.DeveloperID},
		{publishersTable, filter.PublisherID},
	} {
		if by.id == nil {
			continue
		}
		rel := by.rel
		query = query.Joins(
			fmt.Sprintf("JOIN %s ON %s.game_id = games.id AND %s.%s = ?", rel.table, rel.table, rel.table, rel.column),
			*by.id,
		)
	}

	return query, nil
}

// resolveNewLookups finds or creates the genres, developers, publishers and
// platform rel names rather than numbers, attaches them to the game, and turns the
// IGDB record each one stands for into a link for linkIGDB to write.
func (r *GameRepository) resolveNewLookups(ctx context.Context, tx *gorm.DB, game *models.Game, rel GameRelations) (GameRelations, error) {
	var err error
	rel.GenreIDs, _, err = findOrCreateLookups[models.Genre](ctx, tx, r.userID, rel.NewGenres, rel.GenreIDs, nil)
	if err != nil {
		return rel, err
	}
	rel.DeveloperIDs, rel.DeveloperLinks, err = findOrCreateLookups[models.Developer](
		ctx, tx, r.userID, rel.NewDevelopers, rel.DeveloperIDs, rel.DeveloperLinks)
	if err != nil {
		return rel, err
	}
	rel.PublisherIDs, rel.PublisherLinks, err = findOrCreateLookups[models.Publisher](
		ctx, tx, r.userID, rel.NewPublishers, rel.PublisherIDs, rel.PublisherLinks)
	if err != nil || rel.NewPlatform == nil {
		return rel, err
	}

	var platform []uint64
	platform, rel.PlatformLinks, err = findOrCreateLookups[models.Platform](
		ctx, tx, r.userID, []NewLookup{*rel.NewPlatform}, nil, rel.PlatformLinks)
	if err != nil {
		return rel, err
	}
	game.PlatformID = &platform[0]
	return rel, nil
}

// findOrCreateLookups resolves one entity's new records into ids, added to ids
// at their Position or at the end, and into links, appended to links. Neither
// slice is modified in place: both belong to the caller.
func findOrCreateLookups[T Lookup](
	ctx context.Context,
	tx *gorm.DB,
	userID uint64,
	news []NewLookup,
	ids []uint64,
	links []IGDBLink,
) ([]uint64, []IGDBLink, error) {
	if len(news) == 0 {
		return ids, links, nil
	}

	ids = slices.Clone(ids)
	links = slices.Clone(links)
	repo := NewLookupRepository[T](tx, userID)
	for _, record := range news {
		id, err := repo.FindOrCreate(ctx, strings.TrimSpace(record.Name))
		if err != nil {
			return nil, nil, err
		}
		at := len(ids)
		if record.Position != nil {
			at = min(*record.Position, at)
		}
		ids = slices.Insert(ids, at, id)
		if record.IGDBID != nil {
			links = append(links, IGDBLink{ID: id, IGDBID: *record.IGDBID, Country: record.Country})
		}
	}
	return ids, links, nil
}

// linkIGDB writes the IGDB links a game write carries.
func (r *GameRepository) linkIGDB(ctx context.Context, tx *gorm.DB, rel GameRelations) error {
	if err := NewLookupRepository[models.Developer](tx, r.userID).LinkIGDB(ctx, rel.DeveloperLinks); err != nil {
		return err
	}
	if err := NewLookupRepository[models.Publisher](tx, r.userID).LinkIGDB(ctx, rel.PublisherLinks); err != nil {
		return err
	}
	return NewLookupRepository[models.Platform](tx, r.userID).LinkIGDB(ctx, rel.PlatformLinks)
}

// replaceRelations rewrites the join-table rows for one game.
//
// The join tables are written directly instead of through GORM associations:
// it is a delete plus one batch insert, and it cannot touch the genre,
// developer or publisher rows themselves.
func replaceRelations(tx *gorm.DB, gameID uint64, rel GameRelations) error {
	for _, relation := range []struct {
		meta relationTable
		ids  []uint64
	}{
		{genresTable, rel.GenreIDs},
		{developersTable, rel.DeveloperIDs},
		{publishersTable, rel.PublisherIDs},
	} {
		meta, ids := relation.meta, relation.ids

		if err := tx.Exec(
			fmt.Sprintf("DELETE FROM %s WHERE game_id = ?", meta.table), gameID,
		).Error; err != nil {
			return err
		}

		unique := dedupe(ids)
		if len(unique) == 0 {
			continue
		}

		values := make([]any, 0, len(unique)*3)
		for position, id := range unique {
			values = append(values, gameID, id, position)
		}
		rows := strings.Repeat(", (?, ?, ?)", len(unique))[2:]

		if err := tx.Exec(
			fmt.Sprintf("INSERT INTO %s (game_id, %s, position) VALUES %s", meta.table, meta.column, rows),
			values...,
		).Error; err != nil {
			return err
		}
	}
	return nil
}

// dedupe removes repeated ids while preserving order, so a caller sending the
// same genre twice does not trip the join table's primary key.
func dedupe(ids []uint64) []uint64 {
	seen := make(map[uint64]struct{}, len(ids))
	out := make([]uint64, 0, len(ids))
	for _, id := range ids {
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	return out
}

// FindByTitle returns the games whose title matches, loaded as Get loads
// one. The comparison is the column's collation, so it
// ignores case and accents.
//
// It returns every match rather than the first one because games have no
// unique title: the import needs to know when a title is ambiguous instead of
// silently overwriting one of two records that share it.
func (r *GameRepository) FindByTitle(ctx context.Context, title string) ([]models.Game, error) {
	return r.load(ctx, r.scoped(ctx).Where("title = ?", title).Order("games.id"))
}

// FindByIGDB returns the games linked to any of those IGDB games, loaded as
// Get loads one.
func (r *GameRepository) FindByIGDB(ctx context.Context, igdbIDs ...uint64) ([]models.Game, error) {
	return r.load(ctx, r.scoped(ctx).Where("igdb_id IN ?", igdbIDs).Order("games.id"))
}

// Covers returns the addresses of the stored covers, each once, in the order
// their games were added.
func (r *GameRepository) Covers(ctx context.Context) ([]string, error) {
	var urls []string
	err := r.scoped(ctx).Model(&models.Game{}).
		Where("cover_image_url LIKE ?", "/api/images/%").
		Group("cover_image_url").Order("MIN(games.id)").
		Pluck("cover_image_url", &urls).Error
	return urls, translate(err)
}

// DeleteAll removes every game of this repository's user, and with it every
// row of the join tables (ON DELETE CASCADE). Other libraries are untouched.
//
// The genres, developers, publishers and platforms stay: a backup restore
// deletes them through their own repository (see LookupRepository.DeleteAll).
func (r *GameRepository) DeleteAll(ctx context.Context) (int64, error) {
	return deleteOwned(ctx, r.db, "games", r.userID)
}
