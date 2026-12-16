import type { Appointment, AppointmentFieldError, CreateAppointmentError, CreateAppointmentInput, Slot } from '../api/generated'
import { contactMessage, type ContactErrors } from './guestContacts'
import { isCodeOnly, usableMeetingType } from '../meetingType'

export function usableAppointment(data: Appointment | undefined, body: CreateAppointmentInput, slot: Slot, duration: number): data is Appointment {
  return !!data && typeof data.id === 'string' && data.id.length > 0 && usableMeetingType(data.meetingType) &&
    data.meetingType.id === body.meetingTypeId && data.meetingType.durationMinutes === duration &&
    data.date === body.date && data.start === body.start && data.end === slot.end &&
    data.guestName === body.guestName && data.guestEmail === body.guestEmail
}

type Recovery =
  | { step: 'catalog' }
  | { step: 'time' | 'contacts', message: string, errors?: ContactErrors, resetDate?: boolean }

function validationRecovery(fields: AppointmentFieldError[]): Recovery | undefined {
  if (!Array.isArray(fields) || !fields.length) return
  const seen = new Set<string>()
  const errors: ContactErrors = {}
  for (const reason of fields) {
    if (!reason || seen.has(reason.field)) return
    const { field, code } = reason
    seen.add(field)
    if (field === 'guestName' || field === 'guestEmail') {
      const message = contactMessage(field, code)
      if (!message) return
      errors[field] = message
    } else if (field === 'date') {
      if (!['invalid_date', 'non_working_day', 'required', 'invalid_type'].includes(code)) return
    } else if (field === 'start') {
      if (!['invalid_start', 'invalid_time', 'required', 'invalid_type'].includes(code)) return
    } else if (field !== 'meetingTypeId' || !['required', 'invalid_type'].includes(code)) return
  }
  if (seen.has('meetingTypeId')) return { step: 'catalog' }
  if (seen.has('date') || seen.has('start')) {
    return { step: 'time', message: 'Выберите доступную дату и время.', resetDate: seen.has('date'), errors }
  }
  return { step: 'contacts', message: 'Исправьте контакты.', errors }
}

export function appointmentRecovery(status: number, error: CreateAppointmentError): Recovery | undefined {
  if (error.code !== 'validation_failed' && !isCodeOnly(error)) return
  if (status === 404 && error.code === 'meeting_type_not_found') return { step: 'catalog' }
  if (status === 409 && error.code === 'slot_unavailable') return { step: 'time', message: 'Это время больше недоступно. Выберите другой слот' }
  if (status === 422 && error.code === 'validation_failed') return validationRecovery(error.fields)
  if (status === 413 && error.code === 'request_body_too_large') return { step: 'contacts', message: 'Встреча не забронирована: запрос слишком большой. Сократите контактные данные.' }
  if ((status === 400 && error.code === 'invalid_request') || (status === 415 && error.code === 'unsupported_media_type')) {
    return { step: 'contacts', message: 'Встреча не забронирована: сервер отклонил формат запроса. Обратитесь к владельцу календаря.' }
  }
}
