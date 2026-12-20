package main

import (
	"testing"

	"github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
)

func TestPostErrorContracts(t *testing.T) {
	spec, err := generated.GetSpec()
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		path, status, code, field, reason string
		valid                             bool
	}{
		{"/api/meeting-types", "422", "validation_failed", "title", "too_long", true},
		{"/api/meeting-types", "422", "validation_failed", "title", "invalid_email", false},
		{"/api/meeting-types", "422", "validation_failed", "guestEmail", "invalid_email", false},
		{"/api/appointments", "422", "validation_failed", "guestEmail", "invalid_email", true},
		{"/api/appointments", "422", "validation_failed", "guestEmail", "too_long", false},
		{"/api/appointments", "422", "validation_failed", "topic", "required", true},
		{"/api/appointments", "422", "validation_failed", "topic", "invalid_type", true},
		{"/api/appointments", "422", "validation_failed", "topic", "too_long", true},
		{"/api/appointments", "422", "validation_failed", "topic", "must_be_single_line", true},
		{"/api/appointments", "422", "validation_failed", "topic", "invalid_email", false},
		{"/api/appointments", "422", "validation_failed", "purpose", "invalid_type", true},
		{"/api/appointments", "422", "validation_failed", "purpose", "too_long", true},
		{"/api/appointments", "422", "validation_failed", "purpose", "required", false},
		{"/api/appointments", "422", "validation_failed", "purpose", "must_be_single_line", false},
		{"/api/appointments", "422", "validation_failed", "purpose", "invalid_email", false},
		{"/api/appointments", "422", "validation_failed", "title", "too_long", false},
		{"/api/appointments", "409", "slot_unavailable", "start", "invalid_start", false},
		{"/api/meeting-types", "409", "duplicate_meeting_type", "title", "required", false},
	} {
		schema := spec.Paths.Value(test.path).Post.Responses.Value(test.status).Value.Content["application/json"].Schema.Value
		body := map[string]any{"code": test.code, "fields": []any{map[string]any{"field": test.field, "code": test.reason}}}
		if err := schema.VisitJSON(body); (err == nil) != test.valid {
			t.Errorf("%s %s %v: want valid=%t, got %v", test.path, test.status, body, test.valid, err)
		}
	}
}
