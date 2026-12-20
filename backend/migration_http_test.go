package main

import (
	"database/sql"
	"fmt"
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

func TestLegacyAppointmentMigratesTopicAndPurpose(t *testing.T) {
	path := filepath.Join(t.TempDir(), "calendar.sqlite")
	title := "Старый формат"
	description := strings.Repeat("я", 300)
	start := time.Date(2026, 12, 15, 7, 0, 0, 0, time.UTC)
	createLegacyCalendar(t, path, title, description, start, start.Add(60*time.Minute))

	now := func() time.Time { return time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC) }
	db, server := appointmentServerAt(t, path, now)
	got := readUpcoming(t, server)
	if len(got) != 1 || got[0]["topic"] != title || got[0]["purpose"] != description || got[0]["id"] != "legacy" {
		t.Fatalf("migrated appointment: %v", got)
	}
	var storedTitle, storedDescription string
	if err := db.QueryRow(`SELECT title, description FROM meeting_types WHERE id = 'legacy-type'`).
		Scan(&storedTitle, &storedDescription); err != nil || storedTitle != title || storedDescription != description {
		t.Fatalf("meeting type changed: %q %q, error %v", storedTitle, storedDescription, err)
	}
	var storedTopic string
	var storedPurpose sql.NullString
	if err := db.QueryRow(`SELECT topic, purpose FROM appointments WHERE id = 'legacy'`).Scan(&storedTopic, &storedPurpose); err != nil ||
		storedTopic != title || !storedPurpose.Valid || storedPurpose.String != description {
		t.Fatalf("stored migrated text %q %v, error %v", storedTopic, storedPurpose, err)
	}

	tooLong := strings.TrimSuffix(appointmentBody("legacy-type", "2026-12-15", "12:00"), "}") +
		fmt.Sprintf(`,"purpose":%q}`, strings.Repeat("я", 251))
	reply := book(t, server, tooLong)
	wantFieldError(t, reply, "purpose", "too_long")
	var appointmentCount int
	if err := db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&appointmentCount); err != nil || appointmentCount != 1 {
		t.Fatalf("appointments after rejected purpose: %d, error %v", appointmentCount, err)
	}
	withoutPurpose := book(t, server, appointmentBody("legacy-type", "2026-12-15", "11:00"))
	if withoutPurpose.status != 201 {
		t.Fatalf("new appointment without purpose: %d %v", withoutPurpose.status, withoutPurpose.body)
	}

	reopened, restarted := appointmentServerAt(t, path, now)
	after := readUpcoming(t, restarted)
	if len(after) != 2 || !reflect.DeepEqual(after[0], got[0]) {
		t.Fatalf("legacy appointment changed after restart: %v", after)
	}
	if _, present := after[1]["purpose"]; present || after[1]["topic"] != "Обсуждение" {
		t.Fatalf("new appointment changed after restart: %v", after[1])
	}
	var newPurpose sql.NullString
	if err := reopened.QueryRow(`SELECT purpose FROM appointments WHERE id = ?`, withoutPurpose.body["id"]).Scan(&newPurpose); err != nil || newPurpose.Valid {
		t.Fatalf("new appointment purpose %v (valid=%t), error %v", newPurpose.String, newPurpose.Valid, err)
	}
}

func TestTopicOnlyAppointmentMigratesPurpose(t *testing.T) {
	path := filepath.Join(t.TempDir(), "calendar.sqlite")
	title := "Тема"
	description := "Старое описание"
	start := time.Date(2026, 12, 15, 7, 0, 0, 0, time.UTC)
	createLegacyCalendar(t, path, title, description, start, start.Add(60*time.Minute))
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`DROP TABLE appointments;
		CREATE TABLE appointments (
			id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
			meeting_type_id TEXT NOT NULL REFERENCES meeting_types(id),
			topic TEXT NOT NULL,
			guest_name TEXT NOT NULL, guest_email TEXT NOT NULL,
			starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK (ends_at > starts_at)
		) STRICT;
		INSERT INTO appointments (id, meeting_type_id, topic, guest_name, guest_email, starts_at, ends_at)
		VALUES ('legacy', 'legacy-type', 'Своя тема', 'Старый гость', 'old@example.org', ?, ?)`,
		start.Unix(), start.Add(60*time.Minute).Unix())
	if err == nil {
		err = db.Close()
	}
	if err != nil {
		t.Fatal(err)
	}
	now := func() time.Time { return time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC) }
	_, server := appointmentServerAt(t, path, now)
	got := readUpcoming(t, server)
	if len(got) != 1 || got[0]["topic"] != "Своя тема" || got[0]["purpose"] != description {
		t.Fatalf("migrated topic-only appointment: %v", got)
	}
	_, restarted := appointmentServerAt(t, path, now)
	if after := readUpcoming(t, restarted); !reflect.DeepEqual(after, got) {
		t.Fatalf("upcoming changed after restart: %v", after)
	}
}
