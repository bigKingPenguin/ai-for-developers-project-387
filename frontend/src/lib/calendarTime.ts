// The API returns Moscow calendar dates and wall times independently of the browser zone.
const monthDay = new Intl.DateTimeFormat('ru-RU', { month: 'long', day: 'numeric', timeZone: 'UTC' })
const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', timeZone: 'UTC' })
export function displayDate(date: string) {
  const millis = calendarDateMillis(date)
  return `${monthDay.format(millis)}, ${weekday.format(millis)}`
}

export function calendarDateMillis(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? date.getTime() : NaN
}

export function minutesSinceMidnight(time: unknown) {
  if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export function isWorkday(dateMillis: number) {
  const weekday = new Date(dateMillis).getUTCDay()
  return weekday >= 1 && weekday <= 5
}

export function isWorkingSlot(slot: { start: string, end: string }, duration: number) {
  const start = minutesSinceMidnight(slot.start)
  const end = minutesSinceMidnight(slot.end)
  const withinWorkHours = (start >= 10 * 60 && end <= 14 * 60) || (start >= 15 * 60 && end <= 19 * 60)
  return withinWorkHours && start % 15 === 0 && end - start === duration
}
