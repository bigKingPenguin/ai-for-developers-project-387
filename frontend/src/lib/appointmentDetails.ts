import { hasLineBreak, trimMeetingText } from '../meetingType'

export type BookingDetails = { topic: string, purpose: string }
export type DetailErrors = Partial<Record<keyof BookingDetails, string>>

const topicLimit = 100
const purposeLimit = 250
const withinLimit = (value: string, limit: number) => [...value].length <= limit
const normalizedText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value === trimMeetingText(value)

export function detailMessage(field: keyof BookingDetails, code: string) {
  if (code === 'invalid_type') return 'Введите текст'
  if (field === 'topic') {
    if (code === 'required') return 'Заполните поле'
    if (code === 'too_long') return `Введите не более ${topicLimit} символов`
    if (code === 'must_be_single_line') return 'Введите тему в одну строку'
  }
  if (field === 'purpose' && code === 'too_long') return `Введите не более ${purposeLimit} символов`
}

export function normalizeDetails({ topic, purpose }: BookingDetails): BookingDetails {
  return { topic: trimMeetingText(topic), purpose: trimMeetingText(purpose) }
}

export function validateDetails({ topic, purpose }: BookingDetails): DetailErrors {
  const errors: DetailErrors = {}
  if (!topic) errors.topic = detailMessage('topic', 'required')
  else if (!withinLimit(topic, topicLimit)) errors.topic = detailMessage('topic', 'too_long')
  else if (hasLineBreak(topic)) errors.topic = detailMessage('topic', 'must_be_single_line')
  if (purpose && !withinLimit(purpose, purposeLimit)) errors.purpose = detailMessage('purpose', 'too_long')
  return errors
}

export function usableTopic(value: unknown): value is string {
  return normalizedText(value) && !hasLineBreak(value) && withinLimit(value, topicLimit)
}

export function usablePurpose(value: unknown): value is string {
  return normalizedText(value)
}
