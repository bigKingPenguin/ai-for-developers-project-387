package main

import (
	"context"
	"database/sql"
	"errors"
	"log"

	"github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
)

func (c calendarAPI) GetMeetingTypeAvailability(ctx context.Context, req generated.GetMeetingTypeAvailabilityRequestObject) (generated.GetMeetingTypeAvailabilityResponseObject, error) {
	var duration int
	err := c.db.QueryRowContext(ctx, `SELECT duration_minutes FROM meeting_types WHERE id = ?`, req.MeetingTypeId).Scan(&duration)
	if errors.Is(err, sql.ErrNoRows) {
		return generated.GetMeetingTypeAvailability404JSONResponse{Code: generated.MeetingTypeNotFound}, nil
	}
	if err != nil {
		return availabilityFailure(err), nil
	}
	first := firstBookingDate(c.now())
	rows, err := c.db.QueryContext(ctx, `SELECT starts_at, ends_at FROM appointments
		WHERE starts_at < ? AND ends_at > ?`, first.AddDate(0, 0, bookingWindowDays).Unix(), first.Unix())
	if err != nil {
		return availabilityFailure(err), nil
	}
	defer func() { _ = rows.Close() }()
	var busy []interval
	for rows.Next() {
		var b interval
		if err := rows.Scan(&b.start, &b.end); err != nil {
			return availabilityFailure(err), nil
		}
		busy = append(busy, b)
	}
	if err := rows.Err(); err != nil {
		return availabilityFailure(err), nil
	}
	days := availableDays(first, duration, busy)
	return generated.GetMeetingTypeAvailability200JSONResponse{Days: days}, nil
}

func availabilityFailure(err error) generated.GetMeetingTypeAvailabilityResponseObject {
	log.Printf("read availability: %v", err)
	if sqliteBusy(err) {
		return generated.GetMeetingTypeAvailability503JSONResponse{Code: generated.ServiceUnavailable}
	}
	return generated.GetMeetingTypeAvailability500JSONResponse{Code: generated.InternalError}
}
