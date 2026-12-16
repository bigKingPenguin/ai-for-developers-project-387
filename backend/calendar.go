package main

import (
	"slices"
	"time"
	_ "time/tzdata" // The production scratch image has no system zoneinfo.

	"github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
	openapitypes "github.com/oapi-codegen/runtime/types"
)

var moscow = func() *time.Location {
	location, err := time.LoadLocation("Europe/Moscow")
	if err != nil {
		panic(err)
	}
	return location
}()

const bookingWindowDays = 14

func firstBookingDate(now time.Time) time.Time {
	year, month, day := now.In(moscow).Date()
	return time.Date(year, month, day+1, 0, 0, 0, 0, moscow)
}

type interval struct {
	start, end int64 // UTC Unix seconds
}

func availableDays(first time.Time, duration int, busy []interval) []generated.AvailabilityDay {
	days := make([]generated.AvailabilityDay, bookingWindowDays)
	for i := range days {
		date := first.AddDate(0, 0, i)
		days[i] = generated.AvailabilityDay{Date: openapitypes.Date{Time: date}, Slots: slotsForDate(date, duration, busy)}
	}
	return days
}

func slotsForDate(date time.Time, minutes int, busy []interval) []generated.Slot {
	slots := []generated.Slot{}
	if date.Weekday() == time.Saturday || date.Weekday() == time.Sunday {
		return slots
	}
	duration := time.Duration(minutes) * time.Minute
	for _, hour := range []int{10, 15} {
		open := date.Add(time.Duration(hour) * time.Hour)
		lastStart := open.Add(4*time.Hour - duration)
		for start := open; !start.After(lastStart); start = start.Add(15 * time.Minute) {
			end := start.Add(duration)
			if slices.ContainsFunc(busy, func(b interval) bool {
				return b.start < end.Unix() && start.Unix() < b.end
			}) {
				continue
			}
			slots = append(slots, generated.Slot{Start: start.Format("15:04"), End: end.Format("15:04")})
		}
	}
	return slots
}
