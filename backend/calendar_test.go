package main

import (
	"slices"
	"testing"
	"time"

	"github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
)

func TestBookingWindowMovesAtMoscowMidnight(t *testing.T) {
	for _, tt := range []struct {
		name, utc, first, last string
	}{
		{"before midnight", "2026-12-13T20:59:59Z", "2026-12-14", "2026-12-27"},
		{"at midnight", "2026-12-13T21:00:00Z", "2026-12-15", "2026-12-28"},
		{"across new year", "2026-12-31T10:00:00Z", "2027-01-01", "2027-01-14"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			now, err := time.Parse(time.RFC3339, tt.utc)
			if err != nil {
				t.Fatal(err)
			}
			days := availableDays(firstBookingDate(now), 30, nil)
			if len(days) != 14 || days[0].Date.String() != tt.first || days[13].Date.String() != tt.last {
				t.Fatalf("want exactly %s through %s, got %v", tt.first, tt.last, days)
			}
		})
	}
}

func TestWorkingIntervals(t *testing.T) {
	first := firstBookingDate(time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC)) // Monday
	for _, tt := range []struct {
		name                      string
		duration, count           int
		lastMorning, firstInvalid string
		lastEvening, tooLate      string
	}{
		{"quarter hour", 15, 32, "13:45", "14:00", "18:45", "19:00"},
		{"half hour", 30, 30, "13:30", "13:45", "18:30", "18:45"},
		{"hour", 60, 26, "13:00", "13:15", "18:00", "18:15"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			days := availableDays(first, tt.duration, nil)
			for i, day := range days {
				if i%7 >= 5 {
					if day.Slots == nil || len(day.Slots) != 0 {
						t.Errorf("%s: weekend has slots %v", day.Date, day.Slots)
					}
					continue
				}
				slots := day.Slots
				if len(slots) != tt.count {
					t.Fatalf("%s: want %d slots, got %d", day.Date, tt.count, len(slots))
				}
				if slots[0].Start != "10:00" || slots[1].Start != "10:15" || slots[tt.count/2].Start != "15:00" ||
					slots[tt.count/2-1] != (generated.Slot{Start: tt.lastMorning, End: "14:00"}) ||
					slots[tt.count-1] != (generated.Slot{Start: tt.lastEvening, End: "19:00"}) {
					t.Errorf("%s: incorrect interval boundaries: %v", day.Date, slots)
				}
				if slices.ContainsFunc(slots, func(s generated.Slot) bool {
					return s.Start == tt.firstInvalid || s.Start == tt.tooLate || (s.Start >= "14:00" && s.Start < "15:00")
				}) {
					t.Errorf("%s: offers a start outside working intervals", day.Date)
				}
			}
		})
	}
}

func TestSlotsAroundAnAppointment(t *testing.T) {
	first := firstBookingDate(time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC))
	start := time.Date(2026, 12, 14, 8, 0, 0, 0, time.UTC) // 11:00–12:00 Moscow
	busy := []interval{{start: start.Unix(), end: start.Add(time.Hour).Unix()}}
	for _, tt := range []struct {
		name        string
		duration    int
		start       string
		isAvailable bool
	}{
		{"ends when appointment starts", 30, "10:30", true},
		{"overlaps start", 30, "10:45", false},
		{"same interval", 60, "11:00", false},
		{"inside appointment", 15, "11:15", false},
		{"overlaps end", 30, "11:45", false},
		{"starts when appointment ends", 30, "12:00", true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			day := availableDays(first, tt.duration, busy)[0]
			found := slices.ContainsFunc(day.Slots, func(slot generated.Slot) bool { return slot.Start == tt.start })
			if found != tt.isAvailable {
				t.Errorf("start %s, duration %d: available = %t", tt.start, tt.duration, found)
			}
		})
	}
}
