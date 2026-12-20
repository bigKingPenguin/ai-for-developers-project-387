package main

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"
)

type lockWatch struct {
	busy, resume chan struct{}
	once         sync.Once
	attempts     atomic.Int32
	acquired     atomic.Int32
	timedOut     atomic.Bool
}

type lockContext struct {
	context.Context
	*lockWatch
}

func (c lockContext) Done() <-chan struct{} {
	// In modernc v1.64.0 this callback checks Done after SQLite reports
	// SQLITE_BUSY. Other callers of Done do not establish lock contention.
	var pcs [1]uintptr
	if runtime.Callers(2, pcs[:]) == 1 {
		frame, _ := runtime.CallersFrames(pcs[:]).Next()
		if frame.Function == "modernc.org/sqlite.busyHandler" {
			c.once.Do(func() {
				close(c.busy)
				select {
				case <-c.resume:
				case <-c.Context.Done():
				}
			})
		}
	}
	return c.Context.Done()
}

type lockSQLiteConn interface {
	driver.Conn
	driver.ConnBeginTx
	driver.ConnPrepareContext
	driver.ExecerContext
	driver.QueryerContext
	driver.Pinger
	driver.SessionResetter
	driver.Validator
}

type lockConnector struct {
	driver.Connector
	*lockWatch
}

type lockConn struct {
	lockSQLiteConn
	*lockWatch
}

func (c lockConnector) Connect(ctx context.Context) (driver.Conn, error) {
	raw, err := c.Connector.Connect(ctx)
	if err != nil {
		return nil, err
	}
	return lockConn{raw.(lockSQLiteConn), c.lockWatch}, nil
}

func (c lockConn) Unwrap() driver.Conn { return c.lockSQLiteConn }

func (c lockConn) BeginTx(ctx context.Context, opts driver.TxOptions) (driver.Tx, error) {
	c.attempts.Add(1)
	tx, err := c.lockSQLiteConn.BeginTx(lockContext{ctx, c.lockWatch}, opts)
	if err == nil {
		c.acquired.Add(1)
	} else {
		var se *sqlite.Error
		c.timedOut.Store(errors.As(err, &se) && se.Code()&0xff == sqlite3.SQLITE_BUSY && ctx.Err() == nil)
	}
	return tx, err
}

type lockFixture struct {
	*lockWatch
	db     *sql.DB
	server *httptest.Server
	clock  atomic.Int64
	reads  atomic.Int32
	// Snapshot of the successful BEGIN count at the instant now was read.
	acquiredAtRead atomic.Int32
	timeAtRead     atomic.Int64
}

func lockSetup(t *testing.T) *lockFixture {
	t.Helper()
	path := filepath.Join(t.TempDir(), "calendar.sqlite")
	db, err := openCalendar(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	_, err = db.Exec(`INSERT INTO meeting_types
		(id, title, description, duration_minutes, title_key, description_key, created_at)
		VALUES ('half', 'Тип', 'Полчаса', 30, 'тип', 'полчаса', 1)`)
	if err != nil {
		t.Fatal(err)
	}
	base, err := sqlite.NewConnector(calendarDSN(path))
	if err != nil {
		t.Fatal(err)
	}
	f := &lockFixture{db: db, lockWatch: &lockWatch{busy: make(chan struct{}), resume: make(chan struct{})}}
	serverDB := sql.OpenDB(lockConnector{base, f.lockWatch})
	t.Cleanup(func() { _ = serverDB.Close() })
	if err := serverDB.Ping(); err != nil {
		t.Fatal(err)
	}
	f.clock.Store(time.Date(2026, 12, 13, 23, 59, 0, 0, time.FixedZone("MSK", 3*3600)).Unix())
	now := func() time.Time {
		f.acquiredAtRead.Store(f.acquired.Load())
		seconds := f.clock.Load()
		f.timeAtRead.Store(seconds)
		f.reads.Add(1)
		return time.Unix(seconds, 0)
	}
	mux := http.NewServeMux()
	if err := registerAPI(mux, calendarAPI{db: serverDB, now: now}); err != nil {
		t.Fatal(err)
	}
	f.server = httptest.NewServer(mux)
	f.server.Client().Timeout = 20 * time.Second
	t.Cleanup(f.server.Close)
	return f
}

func (f *lockFixture) lockWriter(t *testing.T) *sql.Tx {
	t.Helper()
	tx, err := f.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback() })
	return tx
}

type lockResponse struct {
	status int
	media  string
	body   []byte
	err    error
}

func (f *lockFixture) lockPost(date string) lockResponse {
	body := fmt.Sprintf(`{"meetingTypeId":"half","date":%q,"start":"10:00","topic":"Обсуждение","guestName":"Тест","guestEmail":"guest@example.org"}`, date)
	resp, err := f.server.Client().Post(f.server.URL+"/api/appointments", "application/json", strings.NewReader(body))
	if err != nil {
		return lockResponse{err: err}
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	return lockResponse{resp.StatusCode, resp.Header.Get("Content-Type"), data, err}
}

func (r lockResponse) lockCheck(t *testing.T, status int, dest any) {
	t.Helper()
	if r.err != nil || r.status != status || r.media != "application/json" {
		t.Fatalf("want %d JSON; got %d %q %s (err %v)", status, r.status, r.media, r.body, r.err)
	}
	if err := json.Unmarshal(r.body, dest); err != nil {
		t.Fatal(err)
	}
}

func (f *lockFixture) lockCheckFailure(t *testing.T, r lockResponse, status int, code string) {
	t.Helper()
	var result struct{ Code string }
	r.lockCheck(t, status, &result)
	if result.Code != code {
		t.Errorf("want %s, got %s", code, r.body)
	}
	var count int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count); err != nil || count != 0 {
		t.Fatalf("want no appointments; got %d (err %v)", count, err)
	}
}

func (f *lockFixture) lockCheckAvailable(t *testing.T) {
	t.Helper()
	resp, err := f.server.Client().Get(f.server.URL + "/api/meeting-types/half/availability")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var result struct {
		Days []struct {
			Date  string
			Slots []struct{ Start, End string }
		}
	}
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "application/json" {
		t.Fatalf("unexpected availability response: %s %v", resp.Status, resp.Header)
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		t.Fatal(err)
	}
	for _, day := range result.Days {
		if day.Date == "2026-12-14" {
			for _, slot := range day.Slots {
				if slot.Start == "10:00" && slot.End == "10:30" {
					return
				}
			}
		}
	}
	t.Fatal("14 December 10:00–10:30 was not offered before midnight")
}

func TestAppointmentWindowMovesAtMoscowMidnight(t *testing.T) {
	f := lockSetup(t)
	f.lockCheckAvailable(t)
	f.clock.Add(60)
	f.lockCheckFailure(t, f.lockPost("2026-12-14"), 409, "slot_unavailable")
	var appointment struct{ ID, Date, Start, End string }
	f.lockPost("2026-12-15").lockCheck(t, 201, &appointment)
	if appointment.ID == "" || appointment.Date != "2026-12-15" || appointment.Start != "10:00" || appointment.End != "10:30" {
		t.Errorf("unexpected appointment on the 15th: %+v", appointment)
	}
	wantAppointmentCount(t, f.db, 1)
}

func TestAppointmentWaitingAcrossMoscowMidnight(t *testing.T) {
	f := lockSetup(t)
	f.lockCheckAvailable(t)
	f.reads.Store(0)
	f.attempts.Store(0)
	f.acquired.Store(0)
	holder := f.lockWriter(t)
	resume := sync.OnceFunc(func() { close(f.resume) })
	defer resume()
	done := make(chan lockResponse, 1)
	go func() { done <- f.lockPost("2026-12-14") }()
	select {
	case <-f.busy:
	case r := <-done:
		t.Fatalf("POST completed without encountering the SQLite writer: %+v", r)
	case <-time.After(20 * time.Second):
		t.Fatal("no SQLite busy callback during BEGIN")
	}
	if f.acquired.Load() != 0 || f.reads.Load() != 0 {
		t.Fatal("BEGIN succeeded or clock was read before writer release")
	}
	midnight := f.clock.Add(60)
	if err := holder.Rollback(); err != nil {
		t.Fatal(err)
	}
	resume()
	f.lockCheckFailure(t, <-done, 409, "slot_unavailable")
	if f.attempts.Load() != 1 || f.acquired.Load() != 1 || f.reads.Load() != 1 ||
		f.acquiredAtRead.Load() != 1 || f.timeAtRead.Load() != midnight {
		t.Fatalf("want one BEGIN followed by one midnight read: attempts=%d acquired=%d reads=%d acquiredAtRead=%d timeAtRead=%d",
			f.attempts.Load(), f.acquired.Load(), f.reads.Load(), f.acquiredAtRead.Load(), f.timeAtRead.Load())
	}
}

func TestAppointmentWriterTimeout(t *testing.T) {
	f := lockSetup(t)
	close(f.resume) // Let SQLite run its normal busy handler until its own timeout.
	f.lockWriter(t)
	r := f.lockPost("2026-12-14")
	select {
	case <-f.busy:
	default:
		t.Fatal("POST did not encounter the SQLite writer during BEGIN")
	}
	f.lockCheckFailure(t, r, 503, "service_unavailable")
	if !f.timedOut.Load() || f.attempts.Load() != 1 || f.acquired.Load() != 0 || f.reads.Load() != 0 {
		t.Fatalf("want one SQLITE_BUSY, no acquired writer or clock read: timeout=%t attempts=%d acquired=%d reads=%d",
			f.timedOut.Load(), f.attempts.Load(), f.acquired.Load(), f.reads.Load())
	}
}
