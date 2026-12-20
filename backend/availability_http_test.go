package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

func TestAvailabilityReadsSharedCalendar(t *testing.T) {
	db, err := openCalendar(filepath.Join(t.TempDir(), "calendar.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	now := func() time.Time { return time.Date(2026, 12, 13, 20, 59, 0, 0, time.UTC) }
	mux := http.NewServeMux()
	if err := registerAPI(mux, calendarAPI{db: db, now: now}); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	_, err = db.Exec(`INSERT INTO meeting_types
		(id, title, description, duration_minutes, title_key, description_key, created_at) VALUES
		('half', 'Тип', 'Полчаса', 30, 'тип', 'полчаса', 1),
		('hour', 'Тип', 'Час', 60, 'тип', 'час', 1)`)
	if err != nil {
		t.Fatal(err)
	}

	count := 0
	bookHour := func(day, utcHour int) {
		t.Helper()
		start := time.Date(2026, 12, day, utcHour, 0, 0, 0, time.UTC)
		_, err := db.Exec(`INSERT INTO appointments (id, meeting_type_id, topic, guest_name, guest_email, starts_at, ends_at)
			VALUES (?, 'hour', 'Обсуждение', 'Тест', 'guest@example.org', ?, ?)`, fmt.Sprint(count), start.Unix(), start.Add(time.Hour).Unix())
		if err != nil {
			t.Fatal(err)
		}
		count++
	}
	type responseDay struct {
		Date  string
		Slots []map[string]string
	}
	get := func() []responseDay {
		t.Helper()
		resp, err := http.Get(server.URL + "/api/meeting-types/half/availability")
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()
		if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "application/json" {
			t.Fatalf("unexpected response: %s %s", resp.Status, resp.Header.Get("Content-Type"))
		}
		var result struct {
			Days []responseDay
		}
		decoder := json.NewDecoder(resp.Body)
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&result); err != nil {
			t.Fatal(err)
		}
		if len(result.Days) != 14 {
			t.Fatalf("want 14 dates, got %d", len(result.Days))
		}
		for i, day := range result.Days {
			if day.Date != fmt.Sprintf("2026-12-%02d", 14+i) || day.Slots == nil {
				t.Fatalf("unexpected date/slots at position %d: %+v", i, day)
			}
		}
		var after int
		if err := db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&after); err != nil || after != count {
			t.Fatalf("after GET: got %d appointments, want %d (error %v)", after, count, err)
		}
		return result.Days
	}

	workHoursUTC := []int{7, 8, 9, 10, 12, 13, 14, 15}
	bookHour(14, 8) // Monday 11:00–12:00 Moscow, other type
	for _, hour := range workHoursUTC {
		bookHour(15, hour)
	}
	days := get()
	if len(days[1].Slots) != 0 || len(days[5].Slots) != 0 || len(days[6].Slots) != 0 {
		t.Fatal("booked Tuesday and weekend must have slots: []")
	}
	starts := []string{"10:00", "10:15", "10:30", "12:00", "12:15", "12:30", "12:45", "13:00", "13:15", "13:30",
		"15:00", "15:15", "15:30", "15:45", "16:00", "16:15", "16:30", "16:45", "17:00", "17:15", "17:30", "17:45", "18:00", "18:15", "18:30"}
	if len(days[0].Slots) != len(starts) {
		t.Fatalf("Monday: unexpected slots %v", days[0].Slots)
	}
	for i, start := range starts {
		at, err := time.Parse("15:04", start)
		if err != nil {
			t.Fatal(err)
		}
		want := map[string]string{"start": start, "end": at.Add(30 * time.Minute).Format("15:04")}
		if !reflect.DeepEqual(days[0].Slots[i], want) {
			t.Fatalf("Monday slot %d: got %v, want %v", i, days[0].Slots[i], want)
		}
	}

	for _, day := range []int{14, 16, 17, 18, 21, 22, 23, 24, 25} {
		for _, hour := range workHoursUTC {
			if day != 14 || hour != 8 {
				bookHour(day, hour)
			}
		}
	}
	for _, day := range get() {
		if len(day.Slots) != 0 {
			t.Errorf("%s unexpectedly offers %v", day.Date, day.Slots)
		}
	}
}
