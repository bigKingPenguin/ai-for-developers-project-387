package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
)

func TestCreateMeetingTypeTextExamples(t *testing.T) {
	raw, err := os.ReadFile("../contract/examples/meeting-type-text.json")
	if err != nil {
		t.Fatal(err)
	}
	var examples []struct {
		Name, Field, Prefix, Text, Suffix, Error string
		Repeat                                   int
	}
	if err := json.Unmarshal(raw, &examples); err != nil {
		t.Fatal(err)
	}
	db, err := openCalendar(filepath.Join(t.TempDir(), "calendar.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	mux := http.NewServeMux()
	if err := registerAPI(mux, calendarAPI{db: db, now: time.Now}); err != nil {
		t.Fatal(err)
	}
	for _, e := range examples {
		t.Run(e.Name, func(t *testing.T) {
			normalized := strings.Repeat(e.Text, max(e.Repeat, 1))
			body := map[string]any{"title": e.Name, "description": e.Name, "durationMinutes": 30}
			body[e.Field] = e.Prefix + normalized + e.Suffix
			payload, err := json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
			r := httptest.NewRequest(http.MethodPost, "/api/meeting-types", bytes.NewReader(payload))
			r.Header.Set("Content-Type", "application/json")
			w := httptest.NewRecorder()
			mux.ServeHTTP(w, r)
			if w.Header().Get("Content-Type") != "application/json" {
				t.Fatalf("Content-Type: %q", w.Header().Get("Content-Type"))
			}
			if e.Error != "" {
				var failure generated.CreateMeetingType422JSONResponse
				if err := json.Unmarshal(w.Body.Bytes(), &failure); err != nil {
					t.Fatal(err)
				}
				if w.Code != 422 || failure.Code != generated.ValidationFailed || len(failure.Fields) != 1 ||
					string(failure.Fields[0].Field) != e.Field || string(failure.Fields[0].Code) != e.Error {
					t.Fatalf("want 422 %s:%s, got %d %s", e.Field, e.Error, w.Code, w.Body)
				}
				return
			}
			var item map[string]any
			if err := json.Unmarshal(w.Body.Bytes(), &item); err != nil {
				t.Fatal(err)
			}
			if w.Code != 201 || item[e.Field] != normalized {
				t.Fatalf("want 201 %s=%q, got %d %s", e.Field, normalized, w.Code, w.Body)
			}
		})
	}
}
