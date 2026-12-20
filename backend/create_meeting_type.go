package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
	"github.com/google/uuid"
	"golang.org/x/text/cases"
)

func (c calendarAPI) CreateMeetingType(ctx context.Context, req generated.CreateMeetingTypeRequestObject) (generated.CreateMeetingTypeResponseObject, error) {
	duration, code := meetingDuration(req.Body.DurationMinutes)
	if code != "" {
		return validationFailed(generated.FieldError{Field: generated.DurationMinutes, Code: code}), nil
	}
	item := generated.MeetingType{
		Id:              uuid.NewString(),
		Title:           strings.TrimSpace(req.Body.Title),
		Description:     strings.TrimSpace(req.Body.Description),
		DurationMinutes: duration,
	}
	if field := invalidText(generated.Title, item.Title, 100); field != nil {
		return validationFailed(*field), nil
	}
	if field := invalidText(generated.Description, item.Description, 500); field != nil {
		return validationFailed(*field), nil
	}
	err := insertMeetingType(ctx, c.db, item, c.now())
	if errors.Is(err, sql.ErrNoRows) {
		return generated.CreateMeetingType409JSONResponse{Code: generated.DuplicateMeetingType}, nil
	}
	if err != nil {
		log.Printf("create meeting type: %v", err)
		if sqliteBusy(err) {
			return generated.CreateMeetingType503JSONResponse{Code: generated.ServiceUnavailable}, nil
		}
		return generated.CreateMeetingType500JSONResponse{Code: generated.InternalError}, nil
	}
	return generated.CreateMeetingType201JSONResponse(item), nil
}

type meetingTypeWriter interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func insertMeetingType(ctx context.Context, db meetingTypeWriter, item generated.MeetingType, createdAt time.Time) error {
	fold := cases.Fold()
	return db.QueryRowContext(ctx, `INSERT INTO meeting_types
		(id, title, description, duration_minutes, title_key, description_key, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(title_key, description_key, duration_minutes) DO NOTHING RETURNING id`,
		item.Id, item.Title, item.Description, item.DurationMinutes,
		fold.String(item.Title), fold.String(item.Description), createdAt.UnixNano()).Scan(&item.Id)
}

func meetingDuration(n json.Number) (generated.MeetingTypeDurationMinutes, generated.FieldErrorCode) {
	mantissa, power, _ := strings.Cut(strings.ToLower(n.String()), "e")
	whole, fraction, _ := strings.Cut(strings.TrimPrefix(mantissa, "-"), ".")
	digits := strings.TrimRight(whole+fraction, "0")
	if digits == "" {
		return 0, generated.UnsupportedDuration
	}
	// После последней ненулевой цифры точка может сдвинуться влево только
	// на число завершающих нулей. Степень не разворачиваем: при переполнении
	// ParseInt насыщается, а мантисса ограничена размером тела запроса.
	exponent, _ := strconv.ParseInt(power, 10, 32)
	if exponent < int64(len(digits)-len(whole)) {
		return 0, generated.InvalidType
	}
	// Целое уже проверено точно: только 15, 30 и 60 могут округлиться в эти значения.
	number, _ := n.Float64()
	value := generated.MeetingTypeDurationMinutes(number)
	if value.Valid() {
		return value, ""
	}
	return 0, generated.UnsupportedDuration
}

func invalidText(field generated.FieldErrorField, value string, limit int) *generated.FieldError {
	var reason generated.FieldErrorCode
	switch {
	case value == "":
		reason = generated.Required
	case utf8.RuneCountInString(value) > limit:
		reason = generated.TooLong
	case (field == generated.Title || field == generated.Topic || field == generated.GuestName) && strings.ContainsAny(value, "\r\n\v\f\u0085\u2028\u2029"):
		reason = generated.MustBeSingleLine
	default:
		return nil
	}
	return &generated.FieldError{Field: field, Code: reason}
}

func validationFailed(field generated.FieldError) generated.CreateMeetingType422JSONResponse {
	return generated.CreateMeetingType422JSONResponse{Code: generated.ValidationFailed, Fields: []generated.FieldError{field}}
}
