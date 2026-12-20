import { hasLineBreak, trimMeetingText } from '../meetingType'

export type BookingDetails = { topic: string }
export type DetailErrors = Partial<Record<keyof BookingDetails, string>>

export function detailMessage(field: keyof BookingDetails, code: string) {
  if (field !== 'topic') return
  if (code === 'required') return 'Заполните поле'
  if (code === 'invalid_type') return 'Введите текст'
  if (code === 'too_long') return 'Введите не более 100 символов'
  if (code === 'must_be_single_line') return 'Введите тему в одну строку'
}

export function normalizeDetails({ topic }: BookingDetails): BookingDetails {
  return { topic: trimMeetingText(topic) }
}

export function validateDetails({ topic }: BookingDetails): DetailErrors {
  if (!topic) return { topic: detailMessage('topic', 'required') }
  if ([...topic].length > 100) return { topic: detailMessage('topic', 'too_long') }
  if (hasLineBreak(topic)) return { topic: detailMessage('topic', 'must_be_single_line') }
  return {}
}

export function usableTopic(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value === trimMeetingText(value) &&
    !hasLineBreak(value) && [...value].length <= 100
}
