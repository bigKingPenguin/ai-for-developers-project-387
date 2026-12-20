// Compile-time examples of the generated SDK contract; no requests are sent.
import type { CreateAppointmentData, CreateAppointmentErrors, CreateMeetingTypeData, CreateMeetingTypeErrors } from '../src/api/generated'

declare function createType(body: CreateMeetingTypeData['body']): void
declare function book(body: CreateAppointmentData['body']): void

const type = { title: 'Встреча', description: 'Обсуждение', durationMinutes: 30 } as const
const booking = { meetingTypeId: 'm', date: '2026-12-14', start: '10:00', topic: 'Встреча', guestName: 'Аня', guestEmail: 'a@example.org' }
createType(type)
book(booking)
book({ ...booking, purpose: 'Подробности' })
// @ts-expect-error The server assigns the meeting type ID.
createType({ ...type, id: 'my-id' })
// @ts-expect-error The server computes the end of the appointment.
book({ ...booking, end: '10:30' })

declare function bookingFailure(body: CreateAppointmentErrors[422]): void
declare function typeFailure(body: CreateMeetingTypeErrors[422]): void
bookingFailure({ code: 'validation_failed', fields: [{ field: 'guestEmail', code: 'invalid_email' }] })
bookingFailure({ code: 'validation_failed', fields: [{ field: 'purpose', code: 'too_long' }] })
typeFailure({ code: 'validation_failed', fields: [{ field: 'title', code: 'too_long' }] })
// @ts-expect-error Purpose is optional and cannot be reported as required.
bookingFailure({ code: 'validation_failed', fields: [{ field: 'purpose', code: 'required' }] })
// @ts-expect-error Purpose may span multiple lines.
bookingFailure({ code: 'validation_failed', fields: [{ field: 'purpose', code: 'must_be_single_line' }] })
// @ts-expect-error Title belongs to the meeting type request.
bookingFailure({ code: 'validation_failed', fields: [{ field: 'title', code: 'required' }] })
// @ts-expect-error An email format error cannot refer to a date.
bookingFailure({ code: 'validation_failed', fields: [{ field: 'date', code: 'invalid_email' }] })
// @ts-expect-error Guest contacts belong to the appointment request.
typeFailure({ code: 'validation_failed', fields: [{ field: 'guestName', code: 'required' }] })
// @ts-expect-error A description may contain paragraphs.
typeFailure({ code: 'validation_failed', fields: [{ field: 'description', code: 'must_be_single_line' }] })
