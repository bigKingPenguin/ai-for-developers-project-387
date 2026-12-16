package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	middleware "github.com/oapi-codegen/nethttp-middleware"
)

const maxPostBytes = 16_384

// ServeMux matches decoded segments; the OpenAPI router matches escaped paths.
// Use the matched route's spelling for literals, preserving opaque parameters.
func canonicalRoutePath(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.RawPath != "" {
			_, pattern, _ := strings.Cut(r.Pattern, " ")
			segments := strings.Split(r.URL.EscapedPath(), "/")
			for i, literal := range strings.Split(pattern, "/") {
				if !strings.HasPrefix(literal, "{") {
					segments[i] = literal
				}
			}
			r.URL.RawPath = strings.Join(segments, "/")
		}
		next.ServeHTTP(w, r)
	})
}

// Берём свойства тела каждого POST из той же схемы, что проверяет middleware.
// Привязка по шаблону ServeMux работает и для маршрутов с параметрами.
func checkPostBody(spec *openapi3.T) generated.MiddlewareFunc {
	fieldsByRoute := make(map[string]openapi3.Schemas)
	for path, item := range spec.Paths.Map() {
		if post := item.Post; post != nil {
			schema := post.RequestBody.Value.Content.Get("application/json").Schema.Value
			fieldsByRoute["POST "+path] = schema.Properties
		}
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPost && !readPostObject(w, r, fieldsByRoute[r.Pattern]) {
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func readPostObject(w http.ResponseWriter, r *http.Request, fields openapi3.Schemas) bool {
	if fields == nil {
		internalError(w, r, errors.New("POST route has no object schema"))
		return false
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPostBytes))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeJSON(w, http.StatusRequestEntityTooLarge, generated.RequestBodyTooLargeBody{Code: generated.RequestBodyTooLarge})
		} else {
			invalidRequest(w)
		}
		return false
	}
	if len(body) == 0 {
		invalidRequest(w)
		return false
	}
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		writeJSON(w, http.StatusUnsupportedMediaType, generated.UnsupportedMediaTypeBody{Code: generated.UnsupportedMediaType})
		return false
	}
	var object map[string]json.RawMessage
	if !utf8.Valid(body) || json.Unmarshal(body, &object) != nil || object == nil {
		invalidRequest(w)
		return false
	}
	for name := range object {
		if _, ok := fields[name]; !ok {
			invalidRequest(w)
			return false
		}
	}
	r.Header.Set("Content-Type", mediaType)
	r.Body = io.NopCloser(bytes.NewReader(body))
	return true
}

func apiValidationError(_ context.Context, err error, w http.ResponseWriter, r *http.Request, _ middleware.ErrorHandlerOpts) {
	var parse *openapi3filter.ParseError
	if errors.As(err, &parse) && parse.Kind == openapi3filter.KindInvalidFormat {
		invalidRequest(w)
		return
	}
	var schema *openapi3.SchemaError
	if errors.As(err, &schema) && len(schema.JSONPointer()) == 1 {
		field := generated.FieldErrorField(schema.JSONPointer()[0])
		if code := fieldErrorCode(field, schema); field.Valid() && code != "" {
			writeJSON(w, http.StatusUnprocessableEntity, validationFailed(generated.FieldError{Field: field, Code: code}))
			return
		}
	}
	internalError(w, r, err)
}

func fieldErrorCode(field generated.FieldErrorField, err *openapi3.SchemaError) generated.FieldErrorCode {
	switch err.SchemaField {
	case "required":
		return generated.Required
	case "type", "nullable":
		return generated.InvalidType
	case "format", "pattern":
		if err.Value == "" {
			return generated.Required
		}
		switch field {
		case generated.Date:
			return generated.InvalidDate
		case generated.Start:
			return generated.InvalidTime
		}
	case "enum":
		if field == generated.DurationMinutes {
			// kin-openapi проверяет enum раньше type. "30" и 45 дают один
			// keyword, но Value хранит string и json.Number соответственно.
			n, ok := err.Value.(json.Number)
			if !ok {
				return generated.InvalidType
			}
			_, code := meetingDuration(n)
			return code
		}
	}
	return ""
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		log.Printf("write API response: %v", err)
	}
}

func invalidRequest(w http.ResponseWriter) {
	writeJSON(w, http.StatusBadRequest, generated.InvalidRequestBody{Code: generated.InvalidRequest})
}

func internalError(w http.ResponseWriter, _ *http.Request, err error) {
	log.Printf("API error: %v", err)
	writeJSON(w, http.StatusInternalServerError, generated.InternalErrorBody{Code: generated.InternalError})
}
