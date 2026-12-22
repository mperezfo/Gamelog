package service

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/repository"
)

// lookupPort is one of the four simple entities as an import sees it: enough
// to write its own section and to turn the names a game uses into ids.
type lookupPort interface {
	// resolve returns the id of the record with that name, creating it when
	// the library does not have it yet.
	resolve(ctx context.Context, name string) (id uint64, created bool, err error)
	// apply writes one entry of the section of the document devoted to the
	// entity, with whichever of the attributes it has.
	apply(ctx context.Context, name string, attributes lookupAttributes) (id uint64, created bool, err error)
	// link ties the record to the IGDB records it stands for. Genres cannot
	// be linked; see section.links.
	link(ctx context.Context, id uint64, igdbIDs []uint64) error
	// deleteAll deletes every record of the entity, for a restore that
	// replaces them (see ImportOptions.ReplaceRecords).
	deleteAll(ctx context.Context) (int64, error)
}

// lookupAttributes are what a simple entity carries besides its name: an
// icon for a genre, a colour for a genre or a platform, a country for a
// developer or a publisher. Each is left out (nil) to keep what is stored,
// and empty to clear it.
type lookupAttributes struct {
	Icon    *string
	Color   *string
	Country *string
}

// hasCountry reports whether the entity of a section is one with a country.
func hasCountry(section string) bool {
	return section == "developers" || section == "publishers"
}

// lookupImporter implements lookupPort for one entity.
//
// build and inspect are the two things generics cannot do for a type
// parameter: set a field and read one. Everything else is shared.
type lookupImporter[T repository.Lookup] struct {
	repo    *repository.LookupRepository[T]
	build   func(id uint64, name string, attributes lookupAttributes) T
	inspect func(*T) (id uint64, attributes lookupAttributes)

	// cache remembers the names already looked up, so that a document naming
	// the same developer on forty games costs one query rather than forty.
	cache map[string]uint64
}

// newLookupImporter binds one entity to a transaction and to one user's
// library.
func newLookupImporter[T repository.Lookup](
	tx *gorm.DB,
	userID uint64,
	build func(id uint64, name string, attributes lookupAttributes) T,
	inspect func(*T) (uint64, lookupAttributes),
) *lookupImporter[T] {
	return &lookupImporter[T]{
		repo:    repository.NewLookupRepository[T](tx, userID),
		build:   build,
		inspect: inspect,
		cache:   map[string]uint64{},
	}
}

// resolve returns the id of the record with that name, creating it if needed.
func (l *lookupImporter[T]) resolve(ctx context.Context, name string) (uint64, bool, error) {
	if id, ok := l.cache[cacheKey(name)]; ok {
		return id, false, nil
	}

	record, err := l.repo.FindByName(ctx, name)
	if err != nil && !errors.Is(err, repository.ErrNotFound) {
		return 0, false, err
	}
	if err == nil {
		id, _ := l.inspect(record)
		l.cache[cacheKey(name)] = id
		return id, false, nil
	}

	created := l.build(0, name, lookupAttributes{})
	if err := l.repo.Create(ctx, &created); err != nil {
		return 0, false, err
	}
	id, _ := l.inspect(&created)
	l.cache[cacheKey(name)] = id
	return id, true, nil
}

// apply writes one entry of the entity own section.
//
// The document wins over the library for what it carries: an entry renames a
// record whose stored spelling differs, and sets the attributes it brings.
// One left out is kept, and an empty one is cleared.
func (l *lookupImporter[T]) apply(ctx context.Context, name string, attributes lookupAttributes) (uint64, bool, error) {
	record, err := l.repo.FindByName(ctx, name)
	if err != nil && !errors.Is(err, repository.ErrNotFound) {
		return 0, false, err
	}

	if errors.Is(err, repository.ErrNotFound) {
		created := l.build(0, name, attributes.cleaned())
		if err := l.repo.Create(ctx, &created); err != nil {
			return 0, false, err
		}
		id, _ := l.inspect(&created)
		l.cache[cacheKey(name)] = id
		return id, true, nil
	}

	id, stored := l.inspect(record)
	if attributes.Icon == nil {
		attributes.Icon = stored.Icon
	}
	if attributes.Color == nil {
		attributes.Color = stored.Color
	}
	if attributes.Country == nil {
		attributes.Country = stored.Country
	}

	updated := l.build(id, name, attributes.cleaned())
	if err := l.repo.Update(ctx, &updated); err != nil {
		return 0, false, err
	}
	l.cache[cacheKey(name)] = id
	return id, false, nil
}

// cleaned is the attributes as they are stored (see CleanOptional).
func (a lookupAttributes) cleaned() lookupAttributes {
	return lookupAttributes{Icon: CleanOptional(a.Icon), Color: CleanOptional(a.Color), Country: CleanOptional(a.Country)}
}

// link ties one record to the IGDB records it stands for, on top of the
// ones it already has.
func (l *lookupImporter[T]) deleteAll(ctx context.Context) (int64, error) {
	return l.repo.DeleteAll(ctx)
}

func (l *lookupImporter[T]) link(ctx context.Context, id uint64, igdbIDs []uint64) error {
	links := make([]repository.IGDBLink, 0, len(igdbIDs))
	for _, igdbID := range igdbIDs {
		links = append(links, repository.IGDBLink{ID: id, IGDBID: igdbID})
	}
	return l.repo.LinkIGDB(ctx, links)
}

// cacheKey is how a name is remembered within one import. The database has the
// last word on which names are the same record (its collation ignores case
// and accents), so this only has to be a key two spellings of the same typing
// agree on.
func cacheKey(name string) string {
	return strings.ToLower(strings.TrimSpace(name))
}
