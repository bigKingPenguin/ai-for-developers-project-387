package main

import (
	"database/sql"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func createLegacyCalendar(t *testing.T, path, title, description string, start, end time.Time) {
	t.Helper()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	_, err = db.Exec(`CREATE TABLE meeting_types (
		id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
		title TEXT NOT NULL, description TEXT NOT NULL,
		title_key TEXT NOT NULL, description_key TEXT NOT NULL,
		duration_minutes INTEGER NOT NULL CHECK (duration_minutes IN (15, 30, 60)),
		created_at INTEGER NOT NULL,
		UNIQUE (title_key, description_key, duration_minutes)
	);
	CREATE TABLE appointments (
		id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
		meeting_type_id TEXT NOT NULL REFERENCES meeting_types(id),
		guest_name TEXT NOT NULL, guest_email TEXT NOT NULL,
		starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK (ends_at > starts_at)
	)`)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`INSERT INTO meeting_types (id, title, description, duration_minutes, title_key, description_key, created_at)
		VALUES ('legacy-type', ?, ?, 60, ?, ?, 1)`,
		title, description, strings.ToLower(title), strings.ToLower(description))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`INSERT INTO appointments (id, meeting_type_id, guest_name, guest_email, starts_at, ends_at)
		VALUES ('legacy', 'legacy-type', 'Старый гость', 'old@example.org', ?, ?)`, start.Unix(), end.Unix())
	if err != nil {
		t.Fatal(err)
	}
}

func TestLegacyAppointmentMigratesTopic(t *testing.T) {
	path := filepath.Join(t.TempDir(), "calendar.sqlite")
	title := "Старый формат"
	description := strings.Repeat("я", 300)
	start := time.Date(2026, 12, 15, 7, 0, 0, 0, time.UTC)
	createLegacyCalendar(t, path, title, description, start, start.Add(60*time.Minute))

	db, server := appointmentServerAt(t, path, func() time.Time { return time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC) })
	if got := readUpcoming(t, server); len(got) != 1 || got[0]["topic"] != title || got[0]["id"] != "legacy" {
		t.Fatalf("migrated appointment: %v", got)
	}
	var storedTitle, storedDescription string
	if err := db.QueryRow(`SELECT title, description FROM meeting_types WHERE id = 'legacy-type'`).
		Scan(&storedTitle, &storedDescription); err != nil || storedTitle != title || storedDescription != description {
		t.Fatalf("meeting type changed: %q %q, error %v", storedTitle, storedDescription, err)
	}
	reopened, restarted := appointmentServerAt(t, path, func() time.Time { return time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC) })
	if got := readUpcoming(t, restarted); !reflect.DeepEqual(got, readUpcoming(t, server)) {
		t.Fatalf("upcoming changed after restart: %v", got)
	}
	var storedTopic string
	if err := reopened.QueryRow(`SELECT topic FROM appointments WHERE id = 'legacy'`).Scan(&storedTopic); err != nil || storedTopic != title {
		t.Fatalf("stored topic %q, error %v", storedTopic, err)
	}
}
