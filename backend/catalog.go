package main

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
	"github.com/google/uuid"
	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"
)

func openCalendar(path string) (*sql.DB, error) {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(absolute), 0700); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", calendarDSN(absolute))
	if err != nil {
		return nil, err
	}
	if err := initializeCalendar(db); err != nil {
		_ = db.Close()
		return nil, err
	}
	return db, nil
}

func initializeCalendar(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var newSchema bool
	if err := tx.QueryRow(`SELECT NOT EXISTS (SELECT 1 FROM sqlite_schema WHERE type = 'table')`).Scan(&newSchema); err != nil {
		return err
	}
	_, err = tx.Exec(`CREATE TABLE IF NOT EXISTS meeting_types (
		id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
		title TEXT NOT NULL, description TEXT NOT NULL,
		title_key TEXT NOT NULL, description_key TEXT NOT NULL,
		duration_minutes INTEGER NOT NULL CHECK (duration_minutes IN (15, 30, 60)),
		created_at INTEGER NOT NULL,
		UNIQUE (title_key, description_key, duration_minutes)
	)`)
	if err != nil {
		return err
	}
	var appointmentsExist bool
	if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'appointments')`).Scan(&appointmentsExist); err != nil {
		return err
	}
	if !appointmentsExist {
		_, err = tx.Exec(`CREATE TABLE appointments (
			id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
			meeting_type_id TEXT NOT NULL REFERENCES meeting_types(id),
			topic TEXT NOT NULL,
			purpose TEXT,
			guest_name TEXT NOT NULL, guest_email TEXT NOT NULL,
			starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK (ends_at > starts_at)
		) STRICT`)
		if err != nil {
			return err
		}
	} else if err := migrateAppointments(tx); err != nil {
		return err
	}
	if newSchema {
		for _, item := range []generated.MeetingType{
			{Title: "Консультация", Description: "Обсуждение вопросов, требующих более подробного рассмотрения.", DurationMinutes: 30},
			{Title: "Короткая встреча", Description: "Обсуждение небольших вопросов и уточнение деталей.", DurationMinutes: 15},
		} {
			item.Id = uuid.NewString()
			if err := insertMeetingType(context.Background(), tx, item, time.Now()); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

func appointmentColumns(tx *sql.Tx) (map[string]bool, error) {
	rows, err := tx.Query(`PRAGMA table_info(appointments)`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	columns := map[string]bool{}
	for rows.Next() {
		var cid, notNull, pk int
		var name, columnType string
		var defaultValue sql.NullString
		if err := rows.Scan(&cid, &name, &columnType, &notNull, &defaultValue, &pk); err != nil {
			return nil, err
		}
		columns[name] = true
	}
	return columns, rows.Err()
}

func migrateAppointments(tx *sql.Tx) error {
	columns, err := appointmentColumns(tx)
	if err != nil {
		return err
	}
	if !columns["topic"] {
		purpose := "m.description"
		if columns["purpose"] {
			purpose = "a.purpose"
		}
		_, err = tx.Exec(`DROP TABLE IF EXISTS appointments_migrated;
			CREATE TABLE appointments_migrated (
				id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
				meeting_type_id TEXT NOT NULL REFERENCES meeting_types(id),
				topic TEXT NOT NULL,
				purpose TEXT,
				guest_name TEXT NOT NULL, guest_email TEXT NOT NULL,
				starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK (ends_at > starts_at)
			) STRICT;
			INSERT INTO appointments_migrated (id, meeting_type_id, topic, purpose, guest_name, guest_email, starts_at, ends_at)
			SELECT a.id, a.meeting_type_id, COALESCE(m.title, ''), ` + purpose + `, a.guest_name, a.guest_email, a.starts_at, a.ends_at
			FROM appointments a LEFT JOIN meeting_types m ON m.id = a.meeting_type_id;
			DROP TABLE appointments;
			ALTER TABLE appointments_migrated RENAME TO appointments`)
		return err
	}
	if !columns["purpose"] {
		_, err = tx.Exec(`ALTER TABLE appointments ADD COLUMN purpose TEXT;
			UPDATE appointments
			SET purpose = (SELECT description FROM meeting_types WHERE meeting_types.id = appointments.meeting_type_id)`)
	}
	return err
}

func calendarDSN(absolute string) string {
	dsn := url.URL{Scheme: "file", Path: absolute}
	query := url.Values{"_pragma": {"foreign_keys(ON)", "busy_timeout(5000)"}, "_txlock": {"immediate"}}
	dsn.RawQuery = query.Encode()
	return dsn.String()
}

type calendarAPI struct {
	db  *sql.DB
	now func() time.Time
}

func (c calendarAPI) ListMeetingTypes(ctx context.Context, _ generated.ListMeetingTypesRequestObject) (generated.ListMeetingTypesResponseObject, error) {
	rows, err := c.db.QueryContext(ctx, `SELECT id, title, description, duration_minutes
		FROM meeting_types ORDER BY created_at DESC, id DESC`)
	if err != nil {
		return catalogFailure(err), nil
	}
	defer func() { _ = rows.Close() }()
	types := generated.ListMeetingTypes200JSONResponse{}
	for rows.Next() {
		var item generated.MeetingType
		if err := rows.Scan(&item.Id, &item.Title, &item.Description, &item.DurationMinutes); err != nil {
			return catalogFailure(err), nil
		}
		types = append(types, item)
	}
	if err := rows.Err(); err != nil {
		return catalogFailure(err), nil
	}
	return types, nil
}

func catalogFailure(err error) generated.ListMeetingTypesResponseObject {
	log.Printf("read meeting types: %v", err)
	if sqliteBusy(err) {
		return generated.ListMeetingTypes503JSONResponse{Code: generated.ServiceUnavailable}
	}
	return generated.ListMeetingTypes500JSONResponse{Code: generated.InternalError}
}

func sqliteBusy(err error) bool {
	var sqliteErr *sqlite.Error
	return errors.As(err, &sqliteErr) && sqliteErr.Code()&255 == sqlite3.SQLITE_BUSY
}
