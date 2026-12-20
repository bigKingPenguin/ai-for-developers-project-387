package main

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"regexp"
	"slices"
	"strings"
	"time"

	api "github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
	"github.com/google/uuid"
	openapitypes "github.com/oapi-codegen/runtime/types"
)

const emailAtom = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+"
const domainLabel = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"

var guestAddress = regexp.MustCompile("^" + emailAtom + "(?:\\." + emailAtom + ")*@" + domainLabel + "(?:\\." + domainLabel + ")*$")

func validateContacts(name, email string) api.CreateAppointmentResponseObject {
	if field := invalidText(api.GuestName, name, 100); field != nil {
		return api.CreateAppointment422JSONResponse(validationFailed(*field))
	}
	switch {
	case email == "":
		return invalidAppointment(api.GuestEmail, api.Required)
	case !guestAddress.MatchString(email):
		return invalidAppointment(api.GuestEmail, api.InvalidEmail)
	}
	return nil
}

func invalidAppointment(field api.FieldErrorField, code api.FieldErrorCode) api.CreateAppointment422JSONResponse {
	return api.CreateAppointment422JSONResponse(validationFailed(api.FieldError{Field: field, Code: code}))
}

func appointmentFailure(err error) api.CreateAppointmentResponseObject {
	log.Printf("create appointment: %v", err)
	if sqliteBusy(err) {
		return api.CreateAppointment503JSONResponse{Code: api.ServiceUnavailable}
	}
	return api.CreateAppointment500JSONResponse{Code: api.InternalError}
}

func (c calendarAPI) CreateAppointment(ctx context.Context, req api.CreateAppointmentRequestObject) (api.CreateAppointmentResponseObject, error) {
	input := req.Body
	switch {
	case input.MeetingTypeId == "":
		return invalidAppointment(api.MeetingTypeId, api.Required), nil
	case input.Date == "":
		return invalidAppointment(api.Date, api.Required), nil
	case input.Start == "":
		return invalidAppointment(api.Start, api.Required), nil
	}
	topic := strings.TrimSpace(input.Topic)
	if field := invalidText(api.Topic, topic, 100); field != nil {
		return api.CreateAppointment422JSONResponse(validationFailed(*field)), nil
	}
	purpose := ""
	if input.Purpose != nil {
		purpose = strings.TrimSpace(*input.Purpose)
	}
	if purpose != "" {
		if field := invalidText(api.Purpose, purpose, 250); field != nil {
			return api.CreateAppointment422JSONResponse(validationFailed(*field)), nil
		}
	}
	name, email := strings.TrimSpace(input.GuestName), strings.TrimSpace(input.GuestEmail)
	if invalid := validateContacts(name, email); invalid != nil {
		return invalid, nil
	}
	date, err := time.ParseInLocation(time.DateOnly, input.Date, moscow)
	if err != nil {
		return invalidAppointment(api.Date, api.InvalidDate), nil
	}
	clock, err := time.Parse("15:04", input.Start)
	if err != nil || clock.Format("15:04") != input.Start {
		return invalidAppointment(api.Start, api.InvalidTime), nil
	}
	tx, err := c.db.BeginTx(ctx, nil)
	if err != nil {
		return appointmentFailure(err), nil
	}
	defer func() { _ = tx.Rollback() }()
	first := firstBookingDate(c.now())
	var mt api.MeetingType
	err = tx.QueryRowContext(ctx, `SELECT id, title, description, duration_minutes FROM meeting_types WHERE id = ?`, input.MeetingTypeId).
		Scan(&mt.Id, &mt.Title, &mt.Description, &mt.DurationMinutes)
	if errors.Is(err, sql.ErrNoRows) {
		return api.CreateAppointment404JSONResponse{Code: api.MeetingTypeNotFound}, nil
	}
	if err != nil {
		return appointmentFailure(err), nil
	}
	if date.Before(first) || !date.Before(first.AddDate(0, 0, bookingWindowDays)) {
		return api.CreateAppointment409JSONResponse{Code: api.SlotUnavailable}, nil
	}
	slots := slotsForDate(date, int(mt.DurationMinutes), nil)
	if len(slots) == 0 {
		return invalidAppointment(api.Date, api.NonWorkingDay), nil
	}
	if !slices.ContainsFunc(slots, func(slot api.Slot) bool { return slot.Start == input.Start }) {
		return invalidAppointment(api.Start, api.InvalidStart), nil
	}
	start := date.Add(time.Duration(clock.Hour()*60+clock.Minute()) * time.Minute)
	end := start.Add(time.Duration(mt.DurationMinutes) * time.Minute)
	var overlap bool
	err = tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM appointments
		WHERE starts_at < ? AND ends_at > ?)`, end.Unix(), start.Unix()).Scan(&overlap)
	if err != nil {
		return appointmentFailure(err), nil
	}
	if overlap {
		return api.CreateAppointment409JSONResponse{Code: api.SlotUnavailable}, nil
	}
	result := api.CreateAppointment201JSONResponse{
		Id: uuid.NewString(), MeetingType: mt, Date: openapitypes.Date{Time: date}, Start: input.Start, End: end.Format("15:04"),
		Topic: topic, GuestName: name, GuestEmail: email,
	}
	var storedPurpose sql.NullString
	if purpose != "" {
		storedPurpose = sql.NullString{String: purpose, Valid: true}
		result.Purpose = &purpose
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO appointments (id, meeting_type_id, guest_name, guest_email, starts_at, ends_at, topic, purpose)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, result.Id, mt.Id, result.GuestName, result.GuestEmail, start.Unix(), end.Unix(), result.Topic, storedPurpose)
	if err != nil {
		return appointmentFailure(err), nil
	}
	if err := tx.Commit(); err != nil {
		return appointmentFailure(err), nil
	}
	return result, nil
}
