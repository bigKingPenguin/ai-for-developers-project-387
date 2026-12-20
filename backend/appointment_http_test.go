package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

func appointmentServer(t *testing.T, path string) (*sql.DB, *httptest.Server) {
	t.Helper()
	return appointmentServerAt(t, path, func() time.Time { return time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC) })
}

func appointmentServerAt(t *testing.T, path string, now func() time.Time) (*sql.DB, *httptest.Server) {
	t.Helper()
	db, err := openCalendar(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	mux := http.NewServeMux()
	if err := registerAPI(mux, calendarAPI{db: db, now: now}); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return db, server
}

func appointmentFixture(t *testing.T) (*sql.DB, *httptest.Server) {
	t.Helper()
	db, server := appointmentServer(t, filepath.Join(t.TempDir(), "calendar.sqlite"))
	seedAppointmentTypes(t, db)
	return db, server
}

func seedAppointmentTypes(t *testing.T, db *sql.DB) {
	t.Helper()
	_, err := db.Exec(`INSERT INTO meeting_types
		(id, title, description, duration_minutes, title_key, description_key, created_at) VALUES
		('a','Тип','Час',60,'тип','час',1), ('b','Тип','Полчаса',30,'тип','полчаса',2)`)
	if err != nil {
		t.Fatal(err)
	}
}

func appointmentBody(typeID, date, start string) string {
	return fmt.Sprintf(`{"meetingTypeId":%q,"date":%q,"start":%q,"topic":" Обсуждение ","guestName":" Анна ","guestEmail":" anna+work@example.org "}`, typeID, date, start)
}

type appointmentReply struct {
	status int
	body   map[string]any
}

func postAppointment(client *http.Client, url, mediaType string, body io.Reader) (appointmentReply, error) {
	req, err := http.NewRequest(http.MethodPost, url+"/api/appointments", body)
	if err != nil {
		return appointmentReply{}, err
	}
	if mediaType != "" {
		req.Header.Set("Content-Type", mediaType)
	}
	resp, err := client.Do(req)
	if err != nil {
		return appointmentReply{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	if got := resp.Header.Get("Content-Type"); got != "application/json" {
		return appointmentReply{}, fmt.Errorf("HTTP %s: Content-Type %q, want application/json", resp.Status, got)
	}
	result := appointmentReply{status: resp.StatusCode}
	err = json.NewDecoder(resp.Body).Decode(&result.body)
	return result, err
}

func book(t *testing.T, server *httptest.Server, body string) appointmentReply {
	t.Helper()
	result, err := postAppointment(server.Client(), server.URL, "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func wantAppointmentCount(t *testing.T, db *sql.DB, want int) {
	t.Helper()
	var got int
	if err := db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&got); err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Errorf("appointments: got %d rows, want %d", got, want)
	}
}

func TestAppointmentRejectsPartialOverlapAcrossTypes(t *testing.T) {
	db, server := appointmentFixture(t)
	first := book(t, server, appointmentBody("a", "2026-12-15", "10:00"))
	if first.status != 201 {
		t.Fatalf("first appointment: got %d %v, want 201", first.status, first.body)
	}
	second := book(t, server, appointmentBody("b", "2026-12-15", "10:45"))
	if second.status != 409 || second.body["code"] != "slot_unavailable" {
		t.Errorf("partial overlap: got %d %v, want 409 slot_unavailable", second.status, second.body)
	}
	wantAppointmentCount(t, db, 1)
}

func TestAppointmentTextExamples(t *testing.T) {
	data, err := os.ReadFile("../contract/examples/appointment-text.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Field, Input, Value, Code string
		Absent                    bool
	}
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	for i, example := range cases {
		t.Run(fmt.Sprintf("%s/%d", example.Field, i), func(t *testing.T) {
			db, server := appointmentFixture(t)
			input := map[string]any{
				"meetingTypeId": "a", "date": "2026-12-15", "start": "10:00", "topic": "Тема", "guestName": "Гость", "guestEmail": "guest@example.org",
			}
			input[example.Field] = example.Input
			body, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			reply := book(t, server, string(body))
			if example.Code != "" {
				wantFieldError(t, reply, example.Field, example.Code)
				wantAppointmentCount(t, db, 0)
				return
			}
			wantAppointmentCount(t, db, 1)
			actual, present := reply.body[example.Field]
			if example.Absent {
				if reply.status != 201 || present {
					t.Errorf("got %d %v, want 201 without %s", reply.status, reply.body, example.Field)
				}
			} else if reply.status != 201 || actual != example.Value {
				t.Errorf("got %d %v, want 201 and %s=%q", reply.status, reply.body, example.Field, example.Value)
			}
			if example.Field == "purpose" {
				var stored sql.NullString
				if err := db.QueryRow(`SELECT purpose FROM appointments WHERE id = ?`, reply.body["id"]).Scan(&stored); err != nil {
					t.Fatal(err)
				}
				wantValid := !example.Absent
				wantValue := example.Value
				if stored.Valid != wantValid || (wantValid && stored.String != wantValue) {
					t.Errorf("stored purpose %v (valid=%t), want %q (valid=%t)", stored.String, stored.Valid, wantValue, wantValid)
				}
			}
		})
	}
}

func TestAppointmentContactExamples(t *testing.T) {
	data, err := os.ReadFile("../contract/examples/guest-contacts.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct{ Field, Input, Value, Code string }
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	for i, example := range cases {
		t.Run(fmt.Sprintf("%s/%d", example.Field, i), func(t *testing.T) {
			db, server := appointmentFixture(t)
			input := map[string]string{
				"meetingTypeId": "a", "date": "2026-12-15", "start": "10:00", "topic": "Тема", "guestName": "Гость", "guestEmail": "guest@example.org",
			}
			input[example.Field] = example.Input
			body, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			reply := book(t, server, string(body))
			if example.Code != "" {
				wantFieldError(t, reply, example.Field, example.Code)
				wantAppointmentCount(t, db, 0)
				return
			}
			if reply.status != 201 || reply.body[example.Field] != example.Value {
				t.Errorf("got %d %v, want 201 and %s=%q", reply.status, reply.body, example.Field, example.Value)
			}
			wantAppointmentCount(t, db, 1)
		})
	}
}

func wantFieldError(t *testing.T, reply appointmentReply, field, reason string) {
	t.Helper()
	want := map[string]any{"code": "validation_failed", "fields": []any{map[string]any{"field": field, "code": reason}}}
	if reply.status != 422 || !reflect.DeepEqual(reply.body, want) {
		t.Errorf("got %d %v, want 422 %v", reply.status, reply.body, want)
	}
}

func TestAppointmentCalendar(t *testing.T) {
	tests := []struct {
		name, id, date, start string
		status                int
		field, code           string
	}{
		{"tomorrow", "a", "2026-12-15", "13:00", 201, "", ""},
		{"last date", "a", "2026-12-28", "13:00", 201, "", ""},
		{"today", "a", "2026-12-14", "10:00", 409, "", "slot_unavailable"},
		{"day 15", "a", "2026-12-29", "10:00", 409, "", "slot_unavailable"},
		{"weekend", "a", "2026-12-19", "10:00", 422, "date", "non_working_day"},
		{"off grid", "a", "2026-12-15", "10:07", 422, "start", "invalid_start"},
		{"crosses lunch", "a", "2026-12-15", "13:15", 422, "start", "invalid_start"},
		{"after hours", "a", "2026-12-15", "18:15", 422, "start", "invalid_start"},
		{"impossible date", "a", "2026-02-29", "10:00", 422, "date", "invalid_date"},
		{"date format", "a", "2026-1-5", "10:00", 422, "date", "invalid_date"},
		{"impossible time", "a", "2026-12-15", "24:00", 422, "start", "invalid_time"},
		{"time format", "a", "2026-12-15", "9:00", 422, "start", "invalid_time"},
		{"no type", "zzz", "2026-12-15", "10:00", 404, "", "meeting_type_not_found"},
		{"empty ID", "", "2026-12-15", "10:00", 422, "meetingTypeId", "required"},
		{"empty date", "a", "", "10:00", 422, "date", "required"},
		{"empty time", "a", "2026-12-15", "", 422, "start", "required"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			db, server := appointmentFixture(t)
			reply := book(t, server, appointmentBody(test.id, test.date, test.start))
			switch test.status {
			case 201:
				id, ok := reply.body["id"].(string)
				if !ok || id == "" {
					t.Fatalf("no appointment ID: %v", reply)
				}
				want := map[string]any{
					"id": id, "meetingType": map[string]any{"id": "a", "title": "Тип", "description": "Час", "durationMinutes": 60.0},
					"topic": "Обсуждение", "date": test.date, "start": "13:00", "end": "14:00", "guestName": "Анна", "guestEmail": "anna+work@example.org",
				}
				if reply.status != 201 || !reflect.DeepEqual(reply.body, want) {
					t.Errorf("got %d %v, want 201 %v", reply.status, reply.body, want)
				}
				wantAppointmentCount(t, db, 1)
			case 422:
				wantFieldError(t, reply, test.field, test.code)
				wantAppointmentCount(t, db, 0)
			default:
				if reply.status != test.status || !reflect.DeepEqual(reply.body, map[string]any{"code": test.code}) {
					t.Errorf("got %d %v, want %d %s", reply.status, reply.body, test.status, test.code)
				}
				wantAppointmentCount(t, db, 0)
			}
		})
	}
}

func TestConcurrentAppointments(t *testing.T) {
	for _, test := range []struct {
		startB string
		count  int
	}{{"10:45", 1}, {"11:00", 2}} {
		t.Run(test.startB, func(t *testing.T) {
			db, server := appointmentFixture(t)
			var ready sync.WaitGroup
			start := make(chan struct{})
			type outcome struct {
				reply appointmentReply
				err   error
			}
			done := make(chan outcome, 2)
			for _, body := range []string{
				appointmentBody("a", "2026-12-15", "10:00"),
				appointmentBody("b", "2026-12-15", test.startB),
			} {
				ready.Add(1)
				go func() {
					client := &http.Client{Transport: &http.Transport{}, Timeout: 15 * time.Second}
					defer client.CloseIdleConnections()
					ready.Done()
					<-start
					reply, err := postAppointment(client, server.URL, "application/json", strings.NewReader(body))
					done <- outcome{reply, err}
				}()
			}
			ready.Wait()
			close(start)
			results := []outcome{<-done, <-done}
			created := 0
			for _, result := range results {
				if result.err != nil {
					t.Fatal(result.err)
				}
				if result.reply.status == 201 {
					created++
					var typeID string
					err := db.QueryRow(`SELECT meeting_type_id FROM appointments WHERE id = ?`, result.reply.body["id"]).Scan(&typeID)
					mt, ok := result.reply.body["meetingType"].(map[string]any)
					if err != nil || !ok || mt["id"] != typeID {
						t.Errorf("stored type %q, err=%v; response %v", typeID, err, result.reply)
					}
				} else if result.reply.status != 409 || !reflect.DeepEqual(result.reply.body, map[string]any{"code": "slot_unavailable"}) {
					t.Errorf("unexpected response: %v", result.reply)
				}
			}
			if created != test.count {
				t.Errorf("got %d successful POSTs, want %d", created, test.count)
			}
			wantAppointmentCount(t, db, test.count)
		})
	}
}

func TestConfirmedAppointmentSurvivesRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "calendar.sqlite")
	db, server := appointmentServer(t, path)
	seedAppointmentTypes(t, db)
	reply := book(t, server, appointmentBody("a", "2026-12-15", "10:00"))
	if reply.status != 201 {
		t.Fatal(reply)
	}
	server.Close()
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, restarted := appointmentServer(t, path)
	var name, email, topic, title, typeID string
	var starts, ends int64
	err := reopened.QueryRow(`SELECT guest_name, guest_email, starts_at, ends_at, a.topic, m.title, m.id
		FROM appointments a JOIN meeting_types m ON m.id = a.meeting_type_id WHERE a.id = ?`, reply.body["id"]).
		Scan(&name, &email, &starts, &ends, &topic, &title, &typeID)
	wantStart := time.Date(2026, 12, 15, 7, 0, 0, 0, time.UTC).Unix()
	if err != nil || name != "Анна" || email != "anna+work@example.org" || starts != wantStart || ends != wantStart+3600 || topic != "Обсуждение" || title != "Тип" || typeID != "a" {
		t.Fatalf("reopened row: %s %s %d %d %s %s %s, error %v", name, email, starts, ends, topic, title, typeID, err)
	}
	resp, err := restarted.Client().Get(restarted.URL + "/api/meeting-types/b/availability")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var availability struct {
		Days []struct {
			Date  string
			Slots []struct{ Start, End string }
		}
	}
	if err := json.NewDecoder(resp.Body).Decode(&availability); err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != 200 || len(availability.Days) != 14 || availability.Days[0].Date != "2026-12-15" {
		t.Fatalf("unexpected availability: HTTP %s, body %v", resp.Status, availability)
	}
	slots := availability.Days[0].Slots
	if slices.ContainsFunc(slots, func(s struct{ Start, End string }) bool { return s.Start < "11:00" }) ||
		!slices.Contains(slots, struct{ Start, End string }{"11:00", "11:30"}) {
		t.Fatalf("availability after restart includes an overlapping slot or omits adjacent slot: %v", slots)
	}
}

func TestAppointmentFailedCommitIsNotSuccess(t *testing.T) {
	db, server := appointmentFixture(t)
	// A deferred foreign key fails only at COMMIT, after the appointment INSERT.
	_, err := db.Exec(`CREATE TABLE commit_check (ref TEXT REFERENCES meeting_types(id) DEFERRABLE INITIALLY DEFERRED);
		CREATE TRIGGER check_commit AFTER INSERT ON appointments BEGIN INSERT INTO commit_check VALUES ('missing'); END`)
	if err != nil {
		t.Fatal(err)
	}
	reply := book(t, server, appointmentBody("a", "2026-12-15", "10:00"))
	if reply.status != 500 || !reflect.DeepEqual(reply.body, map[string]any{"code": "internal_error"}) {
		t.Errorf("failed commit: %v", reply)
	}
	wantAppointmentCount(t, db, 0)
}

func TestAppointmentPostBody(t *testing.T) {
	valid := appointmentBody("a", "2026-12-15", "10:00")
	type bodyCase struct {
		name, body, media string
		status            int
		code, field       string
	}
	tests := []bodyCase{
		{"valid", valid, "application/json; charset=utf-8", 201, "", ""},
		{"end supplied", strings.TrimSuffix(valid, "}") + `,"end":"17:00"}`, "application/json", 400, "invalid_request", ""},
		{"second JSON value", valid + " {}", "application/json", 400, "invalid_request", ""},
		{"empty body", "", "", 400, "invalid_request", ""},
		{"malformed JSON", "{", "application/json", 400, "invalid_request", ""},
		{"array", "[]", "application/json", 400, "invalid_request", ""},
		{"null", "null", "application/json", 400, "invalid_request", ""},
		{"number instead of name", strings.Replace(valid, `" Анна "`, `17`, 1), "application/json", 422, "invalid_type", "guestName"},
		{"number instead of topic", strings.Replace(valid, `" Обсуждение "`, `17`, 1), "application/json", 422, "invalid_type", "topic"},
		{"null purpose", strings.TrimSuffix(valid, "}") + `,"purpose":null}`, "application/json", 422, "invalid_type", "purpose"},
		{"number instead of purpose", strings.TrimSuffix(valid, "}") + `,"purpose":17}`, "application/json", 422, "invalid_type", "purpose"},
		{"missing media type", valid, "", 415, "unsupported_media_type", ""},
		{"unsupported media type", valid, "text/plain", 415, "unsupported_media_type", ""},
	}
	var object map[string]any
	if err := json.Unmarshal([]byte(valid), &object); err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"meetingTypeId", "date", "start", "topic", "guestName", "guestEmail"} {
		for _, reason := range []string{"required", "invalid_type"} {
			original := object[field]
			if reason == "required" {
				delete(object, field)
			} else {
				object[field] = nil
			}
			b, err := json.Marshal(object)
			if err != nil {
				t.Fatal(err)
			}
			tests = append(tests, bodyCase{field + " " + reason, string(b), "application/json", 422, reason, field})
			object[field] = original
		}
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			db, server := appointmentFixture(t)
			reply, err := postAppointment(server.Client(), server.URL, test.media, strings.NewReader(test.body))
			if err != nil {
				t.Fatal(err)
			}
			switch test.status {
			case 201:
				if reply.status != 201 || reply.body["end"] != "11:00" {
					t.Errorf("creation: %v", reply)
				}
				wantAppointmentCount(t, db, 1)
			case 422:
				wantFieldError(t, reply, test.field, test.code)
				wantAppointmentCount(t, db, 0)
			default:
				if reply.status != test.status || !reflect.DeepEqual(reply.body, map[string]any{"code": test.code}) {
					t.Errorf("got %d %v, want %d %s", reply.status, reply.body, test.status, test.code)
				}
				wantAppointmentCount(t, db, 0)
			}
		})
	}
}

func TestAppointmentPurposeSurvivesRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "calendar.sqlite")
	db, server := appointmentServer(t, path)
	seedAppointmentTypes(t, db)
	withPurpose := strings.TrimSuffix(appointmentBody("a", "2026-12-15", "10:00"), "}") + `,"purpose":" \u2003Цель встречи\u00a0 "}`
	reply := book(t, server, withPurpose)
	if reply.status != 201 || reply.body["purpose"] != "Цель встречи" {
		t.Fatalf("appointment with purpose: %d %v", reply.status, reply.body)
	}
	withoutPurpose := book(t, server, appointmentBody("b", "2026-12-15", "11:00"))
	if withoutPurpose.status != 201 {
		t.Fatalf("appointment without purpose: %d %v", withoutPurpose.status, withoutPurpose.body)
	}
	if _, present := withoutPurpose.body["purpose"]; present {
		t.Errorf("purpose should be absent from response: %v", withoutPurpose.body)
	}
	server.Close()
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, restarted := appointmentServer(t, path)
	var storedPurpose sql.NullString
	if err := reopened.QueryRow(`SELECT purpose FROM appointments WHERE id = ?`, reply.body["id"]).Scan(&storedPurpose); err != nil {
		t.Fatal(err)
	}
	if !storedPurpose.Valid || storedPurpose.String != "Цель встречи" {
		t.Fatalf("stored purpose %v (valid=%t)", storedPurpose.String, storedPurpose.Valid)
	}
	var missingPurpose sql.NullString
	if err := reopened.QueryRow(`SELECT purpose FROM appointments WHERE id = ?`, withoutPurpose.body["id"]).Scan(&missingPurpose); err != nil {
		t.Fatal(err)
	}
	if missingPurpose.Valid {
		t.Fatalf("absent purpose stored as %q, want NULL", missingPurpose.String)
	}
	upcoming := readUpcoming(t, restarted)
	if len(upcoming) != 2 {
		t.Fatalf("upcoming after restart: %v", upcoming)
	}
	if upcoming[0]["id"] != reply.body["id"] || upcoming[0]["purpose"] != "Цель встречи" {
		t.Errorf("restarted purpose: %v", upcoming[0])
	}
	if _, present := upcoming[1]["purpose"]; present {
		t.Errorf("absent purpose returned after restart: %v", upcoming[1])
	}
}

func TestAppointmentActualByteLimit(t *testing.T) {
	for _, size := range []int{16384, 16385} {
		for _, chunked := range []bool{false, true} {
			t.Run(fmt.Sprintf("%d/chunked=%t", size, chunked), func(t *testing.T) {
				db, server := appointmentFixture(t)
				valid := appointmentBody("a", "2026-12-15", "10:00")
				var body io.Reader = strings.NewReader(valid + strings.Repeat(" ", size-len(valid)))
				if chunked {
					// net/http streams readers of unknown length with chunked encoding.
					body = struct{ io.Reader }{body}
				}
				reply, err := postAppointment(server.Client(), server.URL, "application/json", body)
				if err != nil {
					t.Fatal(err)
				}
				if size == 16384 {
					if reply.status != 201 || reply.body["end"] != "11:00" {
						t.Errorf("at limit: %v", reply)
					}
					wantAppointmentCount(t, db, 1)
				} else {
					if reply.status != 413 || !reflect.DeepEqual(reply.body, map[string]any{"code": "request_body_too_large"}) {
						t.Errorf("over limit: %v", reply)
					}
					wantAppointmentCount(t, db, 0)
				}
			})
		}
	}
}
