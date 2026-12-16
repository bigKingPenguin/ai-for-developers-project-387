import type { MeetingType } from './api/generated'

export const durationOptions: readonly MeetingType['durationMinutes'][] = [15, 30, 60]

// Unicode White_Space соответствует strings.TrimSpace на сервере (включая U+0085).
export const trimMeetingText = (text: string) => text.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '')

export const hasLineBreak = (text: string) => /[\r\n\v\f\u0085\u2028\u2029]/u.test(text)

function usableText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length > 0 && value === trimMeetingText(value) && [...value].length <= limit
}

export function usableMeetingType(item: MeetingType | null | undefined) {
  return item != null && typeof item.id === 'string' && item.id.length > 0 &&
    usableText(item.title, 100) && !hasLineBreak(item.title) && usableText(item.description, 500) &&
    durationOptions.includes(item.durationMinutes)
}

export function isCodeOnly(error: unknown) {
  return error !== null && typeof error === 'object' && Object.hasOwn(error, 'code') && Object.keys(error).length === 1
}

export function isJson(response: Response | undefined) {
  return response?.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json'
}
