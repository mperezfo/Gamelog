package models

import (
	"encoding/json"
	"time"
)

// DeletedKind is what a deleted item was.
type DeletedKind string

// The kinds of deleted item.
const (
	DeletedGame      DeletedKind = "game"
	DeletedPlatform  DeletedKind = "platform"
	DeletedGenre     DeletedKind = "genre"
	DeletedDeveloper DeletedKind = "developer"
	DeletedPublisher DeletedKind = "publisher"
)

// DeletedKinds returns every kind, for validation and documentation.
func DeletedKinds() []DeletedKind {
	return []DeletedKind{DeletedGame, DeletedPlatform, DeletedGenre, DeletedDeveloper, DeletedPublisher}
}

// DeletedItem is a copy of a deleted game or record, kept so that it can be
// restored. See migration 00030.
type DeletedItem struct {
	ID     uint64      `gorm:"column:id;primaryKey"`
	UserID uint64      `gorm:"column:user_id"`
	Kind   DeletedKind `gorm:"column:kind"`
	Name   string      `gorm:"column:name"`
	// ImageURL is a deleted game's cover, kept out of Snapshot.
	ImageURL  *string   `gorm:"column:image_url"`
	DeletedAt time.Time `gorm:"column:deleted_at"`
	// Snapshot is the item in the interchange format of the export: a
	// service.GameEntry or a service.LookupEntry.
	Snapshot json.RawMessage `gorm:"column:snapshot"`
}

// TableName is the table DeletedItem is stored in.
func (DeletedItem) TableName() string { return "deleted_items" }
