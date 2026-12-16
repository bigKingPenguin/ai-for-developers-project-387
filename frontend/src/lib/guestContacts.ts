import type { CreateAppointmentInput } from '../api/generated'

export type Contacts = Pick<CreateAppointmentInput, 'guestName' | 'guestEmail'>
export type ContactErrors = Partial<Record<keyof Contacts, string>>

const atom = "[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+"
const label = '[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?'
const emailAddress = new RegExp(`^${atom}(?:\\.${atom})*@${label}(?:\\.${label})*$`)

export function contactMessage(field: keyof Contacts, code: string) {
  if (code === 'required') return 'Заполните поле'
  if (code === 'invalid_type') return 'Введите текст'
  if (field === 'guestEmail' && code === 'invalid_email') return 'Введите один корректный email'
  if (field === 'guestName' && code === 'too_long') return 'Введите не более 100 символов'
  if (field === 'guestName' && code === 'must_be_single_line') return 'Введите имя в одну строку'
}

export function validateContacts({ guestName, guestEmail }: Contacts): ContactErrors {
  const errors: ContactErrors = {}
  if (!guestName) errors.guestName = contactMessage('guestName', 'required')
  else if ([...guestName].length > 100) errors.guestName = contactMessage('guestName', 'too_long')
  else if (/[\n\r\v\f\u0085\u2028\u2029]/u.test(guestName)) errors.guestName = contactMessage('guestName', 'must_be_single_line')
  if (!guestEmail) errors.guestEmail = contactMessage('guestEmail', 'required')
  else if (!emailAddress.test(guestEmail)) errors.guestEmail = contactMessage('guestEmail', 'invalid_email')
  return errors
}
