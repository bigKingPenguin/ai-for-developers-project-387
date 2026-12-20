package main

import (
	"context"
	"database/sql"
	"log"
	"time"

	api "github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
)

func (c calendarAPI) ListUpcomingAppointments(ctx context.Context, _ api.ListUpcomingAppointmentsRequestObject) (api.ListUpcomingAppointmentsResponseObject, error) {
	now := c.now().Unix()
	rows, err := c.db.QueryContext(ctx, `SELECT a.id, m.id, m.title, m.description, m.duration_minutes,
		a.topic, a.purpose, a.guest_name, a.guest_email, a.starts_at, a.ends_at
		FROM appointments a JOIN meeting_types m ON m.id = a.meeting_type_id
		WHERE a.ends_at > ? ORDER BY a.starts_at`, now)
	if err != nil {
		return upcomingFailure(err), nil
	}
	defer func() { _ = rows.Close() }()
	result := api.ListUpcomingAppointments200JSONResponse{}
	for rows.Next() {
		var item api.UpcomingAppointment
		var purpose sql.NullString
		var start, end int64
		mt := &item.MeetingType
		if err := rows.Scan(&item.Id, &mt.Id, &mt.Title, &mt.Description, &mt.DurationMinutes,
			&item.Topic, &purpose, &item.GuestName, &item.GuestEmail, &start, &end); err != nil {
			return upcomingFailure(err), nil
		}
		if purpose.Valid {
			item.Purpose = &purpose.String
		}
		localStart := time.Unix(start, 0).In(moscow)
		item.Date.Time = localStart
		item.Start = localStart.Format("15:04")
		item.End = time.Unix(end, 0).In(moscow).Format("15:04")
		item.IsCurrent = start <= now
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return upcomingFailure(err), nil
	}
	return result, nil
}

func upcomingFailure(err error) api.ListUpcomingAppointmentsResponseObject {
	log.Printf("read upcoming appointments: %v", err)
	if sqliteBusy(err) {
		return api.ListUpcomingAppointments503JSONResponse{Code: api.ServiceUnavailable}
	}
	return api.ListUpcomingAppointments500JSONResponse{Code: api.InternalError}
}
