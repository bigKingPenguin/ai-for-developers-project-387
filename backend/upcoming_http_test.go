package main

import (
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"sync/atomic"
	"testing"
	"time"
)

func readUpcoming(t *testing.T, server *httptest.Server) []map[string]any {
	t.Helper()
	resp, err := server.Client().Get(server.URL + "/api/appointments/upcoming")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "application/json" {
		t.Fatalf("unexpected response: %s %s", resp.Status, resp.Header.Get("Content-Type"))
	}
	var result []map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		t.Fatal(err)
	}
	return result
}

func TestEmptyUpcomingAppointments(t *testing.T) {
	_, server := appointmentFixture(t)
	if got := readUpcoming(t, server); got == nil || len(got) != 0 {
		t.Fatalf("expected empty array, got %#v", got)
	}
}

func TestUpcomingAppointmentsAtBoundaryAfterRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "calendar.sqlite")
	db, server := appointmentServer(t, path)
	seedAppointmentTypes(t, db)
	_, err := db.Exec(`INSERT INTO meeting_types
		(id, title, description, duration_minutes, title_key, description_key, created_at)
		VALUES ('c','Разбор','План',30,'разбор','план',3)`)
	if err != nil {
		t.Fatal(err)
	}
	day := "2026-12-15"
	// Book out of chronological order, across three meeting types.
	future := book(t, server, appointmentBody("a", day, "11:00"))
	current := book(t, server, appointmentBody("b", day, "10:30"))
	ended := book(t, server, appointmentBody("c", day, "10:00"))
	if future.status != 201 || current.status != 201 || ended.status != 201 {
		t.Fatalf("booking failed: %v %v %v", future, current, ended)
	}
	server.Close()
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	var reads atomic.Int32
	reopened, restarted := appointmentServerAt(t, path, func() time.Time {
		reads.Add(1)
		return time.Date(2026, 12, 15, 7, 30, 0, 0, time.UTC)
	})
	want := []map[string]any{
		{"id": current.body["id"], "date": day, "start": "10:30", "end": "11:00", "isCurrent": true,
			"meetingType": map[string]any{"id": "b", "title": "Тип", "description": "Полчаса", "durationMinutes": 30.0},
			"topic":       "Обсуждение", "guestName": "Анна", "guestEmail": "anna+work@example.org"},
		{"id": future.body["id"], "date": day, "start": "11:00", "end": "12:00", "isCurrent": false,
			"meetingType": map[string]any{"id": "a", "title": "Тип", "description": "Час", "durationMinutes": 60.0},
			"topic":       "Обсуждение", "guestName": "Анна", "guestEmail": "anna+work@example.org"},
	}
	if got := readUpcoming(t, restarted); !reflect.DeepEqual(got, want) {
		t.Errorf("upcoming after restart: got %v, want %v", got, want)
	}
	if reads.Load() != 1 {
		t.Errorf("one load read the clock %d times", reads.Load())
	}
	var typeID string
	if err := reopened.QueryRow(`SELECT meeting_type_id FROM appointments WHERE id = ?`, ended.body["id"]).Scan(&typeID); err != nil || typeID != "c" {
		t.Errorf("ended appointment: type %q, err %v", typeID, err)
	}
}
