import type { Appointment, AppointmentFieldError, CreateAppointmentError, CreateAppointmentInput, Slot } from '../api/generated'
import { contactMessage, type ContactErrors } from './guestContacts'
import { detailMessage, usablePurpose, usableTopic, type DetailErrors } from './appointmentDetails'
import { isCodeOnly, usableMeetingType } from '../meetingType'

type AppointmentErrors = ContactErrors & DetailErrors

export function usableAppointment(data: Appointment | undefined, body: CreateAppointmentInput, slot: Slot, duration: number): data is Appointment {
  const purposeValid = data?.purpose === undefined || usablePurpose(data.purpose)
  return !!data && typeof data.id === 'string' && data.id.length > 0 && usableMeetingType(data.meetingType) &&
    data.meetingType.id === body.meetingTypeId && data.meetingType.durationMinutes === duration &&
    usableTopic(data.topic) && data.topic === body.topic &&
    purposeValid && data.purpose === body.purpose &&
    data.date === body.date && data.start === body.start && data.end === slot.end &&
    data.guestName === body.guestName && data.guestEmail === body.guestEmail
}

type Recovery =
  | { step: 'catalog' }
  | { step: 'time' | 'booking' | 'contacts', message: string, errors?: AppointmentErrors, resetDate?: boolean }

function validationRecovery(fields: AppointmentFieldError[]): Recovery | undefined {
  if (!Array.isArray(fields) || !fields.length) return
  const seen = new Set<string>()
  const errors: AppointmentErrors = {}
  for (const reason of fields) {
    if (!reason || seen.has(reason.field)) return
    const { field, code } = reason
    seen.add(field)
    if (field === 'guestName' || field === 'guestEmail') {
      const message = contactMessage(field, code)
      if (!message) return
      errors[field] = message
    } else if (field === 'topic') {
      const message = detailMessage('topic', code)
      if (!message) return
      errors.topic = message
    } else if (field === 'purpose') {
      const message = detailMessage('purpose', code)
      if (!message) return
      errors.purpose = message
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
  if (seen.has('topic') || seen.has('purpose')) {
    const message = seen.has('topic') && seen.has('purpose') ? 'Исправьте тему и цель встречи.'
      : seen.has('topic') ? 'Исправьте тему встречи.' : 'Исправьте цель встречи.'
    return { step: 'booking', message, errors }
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
