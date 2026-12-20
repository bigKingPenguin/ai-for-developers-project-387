// @vitest-environment happy-dom
import { createApp, nextTick } from 'vue'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../src/App.vue'
import MeetingAvailability from '../src/components/MeetingAvailability.vue'
import examples from '../../contract/examples/guest-contacts.json'
import appointmentExamples from '../../contract/examples/appointment-text.json'

const sdk = vi.hoisted(() => ({
  listMeetingTypes: vi.fn(), getMeetingTypeAvailability: vi.fn(), createAppointment: vi.fn(),
}))
vi.mock('../src/api/generated', () => sdk)
const meetingType = { id: 'm', title: 'Созвон', description: 'Обсуждение проекта', durationMinutes: 30 }
const defaultTopic = 'Тема встречи'
const date = '2026-12-14'
const slot = { start: '11:00', end: '11:30' }
const days = Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${14 + i}`, slots: i < 2 ? [slot] : [] }))
const contacts = { guestName: 'Анна', guestEmail: 'anna+work@example.org' }
const appointment = { id: 'a', meetingType, topic: defaultTopic, date, ...slot, ...contacts }
const success = (data: unknown, status = 200) => ({ response: Response.json(data, { status }), data })
let app: ReturnType<typeof createApp>
const text = () => document.querySelector('main')!.textContent
function button(label: string) {
  const found = [...document.querySelectorAll('button')].find(el => el.textContent.trim() === label || el.getAttribute('data-value') === label)
  expect(found, label).toBeDefined()
  return found!
}
async function click(label: string) {
  button(label).click()
  await nextTick()
}
const formatLink = () => document.querySelector<HTMLAnchorElement>('main li a[href="/book/m"]')

async function openBooking() {
  history.replaceState(null, '', '/book')
  document.body.innerHTML = '<div id="app"></div>'
  sdk.listMeetingTypes.mockResolvedValue(success([meetingType]))
  sdk.getMeetingTypeAvailability.mockResolvedValue(success({ days }))
  app = createApp(App)
  app.mount('#app')
  await vi.waitFor(() => expect(formatLink()).not.toBeNull())
  formatLink()!.click()
  await vi.waitFor(() => button(date))
}
async function openForm(purpose = '') {
  await openBooking()
  fill('topic', defaultTopic)
  if (purpose) fill('purpose', purpose)
  await click(date)
  await click('11:00')
  expect(document.querySelector('[name=guestEmail]')).toBeNull()
  await click('Продолжить')
}
function field(name: string) {
  const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`)
  expect(el, name).not.toBeNull()
  return el!
}
function fill(name: string, value: string) {
  field(name).value = value
  field(name).dispatchEvent(new Event('input', { bubbles: true }))
}
async function review(purpose = '') {
  await openForm(purpose)
  fill('guestName', ' Анна ')
  fill('guestEmail', ' anna+work@example.org ')
}
const confirm = 'Подтвердить бронирование'
const messages: Record<string, Record<string, string>> = {
  guestName: {
    required: 'Заполните поле', too_long: 'Введите не более 100 символов',
    must_be_single_line: 'Введите имя в одну строку',
  },
  guestEmail: { required: 'Заполните поле', invalid_email: 'Введите один корректный email' },
  topic: {
    required: 'Заполните поле', invalid_type: 'Введите текст',
    too_long: 'Введите не более 100 символов', must_be_single_line: 'Введите тему в одну строку',
  },
  purpose: { invalid_type: 'Введите текст', too_long: 'Введите не более 250 символов' },
}
test.each(examples)('общий пример Go/Vue: контакты, $field, $input', async ({ field: name, input, value, code }) => {
  await openForm()
  fill('guestName', contacts.guestName)
  fill('guestEmail', contacts.guestEmail)
  const multilinePaste = name === 'guestName' && input.includes('\n')
  if (multilinePaste) {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', input)
    const event = new ClipboardEvent('paste', { clipboardData, cancelable: true })
    field(name).dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    await nextTick()
  } else {
    fill(name, input)
  }
  if (code) {
    if (!multilinePaste) await click(confirm)
    const el = field(name)
    expect(el.value).toBe(multilinePaste ? contacts.guestName : input)
    expect(document.getElementById(el.getAttribute('aria-describedby')!)?.textContent).toBe(messages[name][code])
    expect(sdk.createAppointment).not.toHaveBeenCalled()
  } else {
    sdk.createAppointment.mockResolvedValueOnce(success({ ...appointment, [name]: value }, 201))
    await click(confirm)
    expect(sdk.createAppointment).toHaveBeenCalledWith(expect.objectContaining({ body: expect.objectContaining({ [name]: value }) }))
    await vi.waitFor(() => expect(document.body.textContent).toContain('Встреча забронирована'))
  }
})
test.each(appointmentExamples)('общий пример Go/Vue: $field, $input', async ({ field: name, input, value, code, absent }) => {
  await openBooking()
  if (name === 'purpose') fill('topic', defaultTopic)
  await click(date)
  await click('11:00')
  const multilinePaste = name === 'topic' && input.includes('\n')
  if (multilinePaste) {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', input)
    const event = new ClipboardEvent('paste', { clipboardData, cancelable: true })
    field(name).dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    await nextTick()
  } else {
    fill(name, input)
  }
  if (code) {
    if (!multilinePaste) await click('Продолжить')
    const el = field(name)
    expect(el.value).toBe(multilinePaste ? '' : input)
    expect(document.getElementById(el.getAttribute('aria-describedby')!)?.textContent).toBe(messages[name][code])
    expect(location.pathname).toBe('/book/m')
    expect(sdk.createAppointment).not.toHaveBeenCalled()
  } else {
    await click('Продолжить')
    expect(location.pathname).toBe('/book/m/confirm')
    fill('guestName', contacts.guestName)
    fill('guestEmail', contacts.guestEmail)
    const response: Record<string, unknown> = { ...appointment, topic: defaultTopic }
    if (!absent) response[name] = value
    sdk.createAppointment.mockResolvedValueOnce(success(response, 201))
    await click(confirm)
    const body = sdk.createAppointment.mock.calls[0][0].body
    if (absent) expect(body).not.toHaveProperty(name)
    else expect(body[name]).toBe(value)
    await vi.waitFor(() => expect(document.body.textContent).toContain('Встреча забронирована'))
  }
})
test('тема и цель расположены перед календарём, цель необязательна и многострочна', async () => {
  await openBooking()
  const topic = field('topic')
  const purpose = field('purpose')
  const calendar = document.querySelector('[data-slot=calendar-grid]')!
  expect(purpose.tagName).toBe('TEXTAREA')
  expect(purpose.getAttribute('aria-required')).toBeNull()
  expect(topic.compareDocumentPosition(purpose) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(purpose.compareDocumentPosition(calendar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fill('topic', defaultTopic)
  await click(date)
  await click('11:00')
  await click('Продолжить')
  expect(location.pathname).toBe('/book/m/confirm')
  expect([...document.querySelectorAll('main p')].every(p => p.textContent!.trim().length > 0)).toBe(true)
})
afterEach(() => {
  app?.unmount()
  vi.resetAllMocks()
})
test('на подтверждении загрузка доступности показывает тот же скелетон карточки', async () => {
  let resolveAvailability!: (value: unknown) => void
  sdk.getMeetingTypeAvailability.mockReturnValueOnce(new Promise(done => { resolveAvailability = done }))
  const container = document.createElement('div')
  document.body.innerHTML = ''
  document.body.appendChild(container)
  const local = createApp(MeetingAvailability, { meetingType, confirming: true })
  local.mount(container)
  await vi.waitFor(() => expect(sdk.getMeetingTypeAvailability).toHaveBeenCalledTimes(1))
  const skeletons = container.querySelectorAll('[data-slot=skeleton]')
  expect(skeletons).toHaveLength(1)
  expect(skeletons[0].className).toContain('confirmation-skeleton')
  expect(skeletons[0].getAttribute('aria-hidden')).toBe('true')
  const status = container.querySelector('[aria-busy=true] [role=status]')
  expect(status?.textContent).toContain('Загружаются данные для подтверждения бронирования')
  expect(status?.classList.contains('sr-only')).toBe(true)
  expect(container.textContent).not.toContain('Загружаем доступное время…')
  resolveAvailability(success({ days }))
  await vi.waitFor(() => expect(container.querySelectorAll('[data-slot=skeleton]')).toHaveLength(0))
  expect(container.querySelector('[aria-busy=true]')).toBeNull()
  local.unmount()
})

test('подтверждение показывает один скелетон карточки при загрузке каталога', async () => {
  await review('Цель встречи')
  expect(location.pathname).toBe('/book/m/confirm')
  let resolveList!: (value: unknown) => void
  sdk.listMeetingTypes.mockReturnValueOnce(new Promise(done => { resolveList = done }))
  document.querySelector<HTMLAnchorElement>('header a[href="/book"]')!.click()
  await vi.waitFor(() => expect(location.pathname).toBe('/book'))
  await vi.waitFor(() => expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(5))
  history.pushState({ position: 99 }, '', '/book/m/confirm')
  window.dispatchEvent(new PopStateEvent('popstate'))
  await vi.waitFor(() => expect(document.title).toBe('Подтверждение бронирования — By Appointment Only'))
  const skeletons = () => [...document.querySelectorAll('main [data-slot=skeleton]')]
  const status = () => document.querySelector('main [aria-busy=true] [role=status]')
  expect(skeletons()).toHaveLength(1)
  expect(skeletons()[0].className).toContain('confirmation-skeleton')
  expect(status()?.textContent).toContain('Загружаются данные для подтверждения бронирования')
  expect(status()?.classList.contains('sr-only')).toBe(true)
  expect(skeletons()[0].getAttribute('aria-hidden')).toBe('true')
  expect(text()).not.toContain('Загружаем форматы встреч…')
  expect(text()).not.toContain('Загружаем доступное время…')
  resolveList(success([meetingType]))
  await vi.waitFor(() => expect(skeletons()).toHaveLength(0))
  expect(document.querySelector('main [aria-busy=true]')).toBeNull()
  expect(location.pathname).toBe('/book/m/confirm')
  expect(field('guestEmail')).not.toBeNull()
})

test('подтверждение показывает название этапа и возвращает к бронированию', async () => {
  await review()
  expect(location.pathname).toBe('/book/m/confirm')
  expect(document.querySelector('h1')?.textContent).toBe('Подтверждение бронирования')
  expect(document.title).toBe('Подтверждение бронирования — By Appointment Only')
  const back = document.querySelector<HTMLAnchorElement>('main a')
  expect(back?.textContent.trim()).toBe('К бронированию')
  expect(back?.getAttribute('href')).toBe('/book/m')
})
test('гость сверяет сведения, исправляет контакты и однократно подтверждает бронирование', async () => {
  const purpose = 'Подготовить план\nна встречу'
  await review(` ${purpose} `)
  for (const value of [defaultTopic, purpose, '30 минут', '14 декабря, понедельник', '11:00–11:30', 'МСК']) {
    expect(text()).toContain(value)
  }
  expect(text()).not.toContain(meetingType.title)
  expect(text()).not.toContain(meetingType.description)
  expect(field('guestEmail').value.trim()).toBe(contacts.guestEmail)
  fill('guestName', ' Анна П. ')
  let resolve!: (value: unknown) => void
  sdk.createAppointment.mockReturnValueOnce(new Promise(done => { resolve = done }))
  button(confirm).click()
  button(confirm).click()
  await nextTick()
  expect(button('Подтверждаем бронирование…').disabled).toBe(true)
  expect(sdk.createAppointment).toHaveBeenCalledTimes(1)
  expect(sdk.createAppointment).toHaveBeenCalledWith(expect.objectContaining({
    body: { meetingTypeId: 'm', date, start: '11:00', topic: defaultTopic, purpose, ...contacts, guestName: 'Анна П.' },
  }))
  resolve(success({ ...appointment, purpose, guestName: 'Анна П.', meetingType: { ...meetingType, description: 'Сведения сервера' } }, 201))
  await vi.waitFor(() => expect(document.body.textContent).toContain('Встреча забронирована'))
  expect(document.body.textContent).toContain(defaultTopic)
  expect(document.body.textContent).toContain(purpose)
  expect(document.body.textContent).toContain('14 декабря, понедельник · 11:00–11:30 МСК')
  expect(document.body.textContent).not.toContain('Сведения сервера')
  expect(location.pathname).toBe('/book')
  expect(text()).not.toContain(confirm)
  expect(formatLink()).not.toBeNull()
})

const unknown = 'Возможно, встреча уже забронирована'
test('после неизвестного результата явный выбор того же формата начинает новый сценарий', async () => {
  await review('Цель при потере ответа')
  sdk.createAppointment.mockRejectedValueOnce(new Error('offline'))
  await click(confirm)
  await vi.waitFor(() => expect(text()).toContain(unknown))
  expect(text()).toContain('Цель при потере ответа')
  document.querySelector<HTMLAnchorElement>('main a')!.click()
  await vi.waitFor(() => expect(formatLink()).not.toBeNull())
  formatLink()!.click()
  await vi.waitFor(() => button(date))
  expect(location.pathname).toBe('/book/m')
  expect(text()).not.toContain(unknown)
  expect(document.querySelector('[name=guestEmail]')).toBeNull()
  expect(field('topic').value).toBe('')
  expect(field('purpose').value).toBe('')
  expect(sdk.getMeetingTypeAvailability).toHaveBeenCalledTimes(2)
  expect(sdk.createAppointment).toHaveBeenCalledTimes(1)
})
function failure(status: number, error: unknown) {
  return { response: Response.json(error, { status }), error }
}
test('404 после POST обновляет каталог и предлагает выбрать существующий тип', async () => {
  await review()
  sdk.listMeetingTypes.mockResolvedValueOnce(success([{ ...meetingType, id: 'm2', title: 'Другой тип' }]))
  sdk.createAppointment.mockResolvedValueOnce(failure(404, { code: 'meeting_type_not_found' }))
  await click(confirm)
  await vi.waitFor(() => expect(text()).toContain('Другой тип'))
  expect(text()).toContain('Выберите другой формат')
  expect(sdk.listMeetingTypes).toHaveBeenCalledTimes(2)
})
test.each([
  ['start', 'invalid_start'], ['date', 'non_working_day'],
])('422 %s/%s возвращает к выбору времени', async (fieldName, code) => {
  await review()
  sdk.createAppointment.mockResolvedValueOnce(failure(422, { code: 'validation_failed', fields: [{ field: fieldName, code }] }))
  await click(confirm)
  await vi.waitFor(() => button(date))
  expect(text()).not.toContain('Продолжить')
  await click(days[1].date)
  await click('11:00')
  await click('Продолжить')
  expect(field('guestEmail').value).toBe(contacts.guestEmail)
})
test('422 у обоих контактов: сообщения связаны с полями, выбор времени сохранён', async () => {
  await review()
  sdk.createAppointment.mockResolvedValueOnce(failure(422, {
    code: 'validation_failed', fields: [{ field: 'guestName', code: 'too_long' }, { field: 'guestEmail', code: 'invalid_email' }],
  }))
  await click(confirm)
  await vi.waitFor(() => field('guestName'))
  for (const [name, code] of [['guestName', 'too_long'], ['guestEmail', 'invalid_email']] as const) {
    expect(document.getElementById(field(name).getAttribute('aria-describedby')!)?.textContent).toBe(messages[name][code])
  }
  fill('guestEmail', 'li@example.org')
  expect(location.pathname).toBe('/book/m/confirm')
  expect(field('guestEmail').value).toBe('li@example.org')
  expect(text()).toContain('11:00–11:30')
  expect(sdk.getMeetingTypeAvailability).toHaveBeenCalledTimes(1)
})
test.each([
  [400, 'invalid_request'], [415, 'unsupported_media_type'], [413, 'request_body_too_large'],
] as const)('явный отказ %i %s сохраняет ввод для исправления', async (status, code) => {
  await review()
  sdk.createAppointment.mockResolvedValueOnce(failure(status, { code }))
  await click(confirm)
  await vi.waitFor(() => field('guestEmail'))
  await vi.waitFor(() => expect(document.body.textContent).toContain('Встреча не забронирована'))
  expect(text()).not.toContain(unknown)
  expect(field('guestEmail').value).toBe(contacts.guestEmail)
  expect(sdk.createAppointment).toHaveBeenCalledTimes(1)
})
test('422 темы возвращает к бронированию с сохранённым вводом и выбранным слотом', async () => {
  await review('Сохранённая цель')
  sdk.createAppointment.mockResolvedValueOnce(failure(422, {
    code: 'validation_failed', fields: [{ field: 'topic', code: 'too_long' }],
  }))
  await click(confirm)
  await vi.waitFor(() => expect(location.pathname).toBe('/book/m'))
  expect(field('topic').value).toBe(defaultTopic)
  expect(field('purpose').value).toBe('Сохранённая цель')
  expect(document.getElementById(field('topic').getAttribute('aria-describedby')!)?.textContent).toBe(messages.topic.too_long)
  expect(text()).toContain('11:00–11:30')
  expect(button('Продолжить')).toBeDefined()
  expect(sdk.getMeetingTypeAvailability).toHaveBeenCalledTimes(1)
  fill('topic', 'Уточнённая тема')
  await click('Продолжить')
  expect(field('guestEmail').value).toBe(contacts.guestEmail)
})
test('422 цели возвращает к бронированию с сохранённым вводом и выбранным слотом', async () => {
  await review('Слишком длинная цель')
  sdk.createAppointment.mockResolvedValueOnce(failure(422, {
    code: 'validation_failed', fields: [{ field: 'purpose', code: 'too_long' }],
  }))
  await click(confirm)
  await vi.waitFor(() => expect(location.pathname).toBe('/book/m'))
  expect(field('topic').value).toBe(defaultTopic)
  expect(field('purpose').value).toBe('Слишком длинная цель')
  expect(document.getElementById(field('purpose').getAttribute('aria-describedby')!)?.textContent).toBe(messages.purpose.too_long)
  expect(text()).toContain('11:00–11:30')
  expect(button('Продолжить')).toBeDefined()
  expect(sdk.getMeetingTypeAvailability).toHaveBeenCalledTimes(1)
  fill('purpose', 'Исправленная цель')
  await click('Продолжить')
  expect(field('guestName').value).toBe(contacts.guestName)
  expect(field('guestEmail').value).toBe(contacts.guestEmail)
  expect(text()).toContain('Исправленная цель')
})
test.each(['та же дата', 'другая дата', 'пустое окно'])('409: %s после одного обновления', async mode => {
  await review('Цель при конфликте')
  const replacement = { start: '12:00', end: '12:30' }
  const index = mode === 'та же дата' ? 0 : mode === 'другая дата' ? 1 : -1
  sdk.getMeetingTypeAvailability.mockResolvedValueOnce(success({
    days: days.map((day, i) => ({ ...day, slots: i === index ? [replacement] : [] })),
  }))
  sdk.createAppointment.mockResolvedValueOnce(failure(409, { code: 'slot_unavailable' }))
  await click(confirm)
  await vi.waitFor(() => expect(document.body.textContent).toContain('Это время больше недоступно. Выберите другой слот'))
  expect(sdk.getMeetingTypeAvailability).toHaveBeenCalledTimes(2)
  expect(button(date).hasAttribute('data-selected')).toBe(index === 0)
  expect(text()).not.toContain('11:00–11:30')
  if (index < 0) {
    expect(text()).toContain('Нет свободного времени')
    document.querySelector<HTMLAnchorElement>('main a')!.click()
    await vi.waitFor(() => expect(formatLink()).not.toBeNull())
  } else {
    if (index === 1) await click(days[1].date)
    expect(button('12:00').getAttribute('aria-pressed')).toBe('false')
    await click('12:00')
    expect(field('topic').value).toBe(defaultTopic)
    expect(field('purpose').value).toBe('Цель при конфликте')
    await click('Продолжить')
    expect(field('guestName').value).toBe(contacts.guestName)
    expect(field('guestEmail').value).toBe(contacts.guestEmail)
    expect(text()).toContain('Цель при конфликте')
  }
  expect(sdk.createAppointment).toHaveBeenCalledTimes(1)
})
test('при конфликте слота во время повторной загрузки доступности виден скелетон блока', async () => {
  await review('Цель при конфликте')
  let resolveAvailability!: (value: unknown) => void
  sdk.getMeetingTypeAvailability.mockReturnValueOnce(new Promise(done => { resolveAvailability = done }))
  sdk.createAppointment.mockResolvedValueOnce(failure(409, { code: 'slot_unavailable' }))
  await click(confirm)
  await vi.waitFor(() => expect(location.pathname).toBe('/book/m'))
  await vi.waitFor(() => expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(1))
  expect(document.querySelector('main [aria-busy=true] [role=status]')?.textContent).toContain('Загружается доступное время')
  expect(text()).not.toContain('Загружаем доступное время…')
  resolveAvailability(success({ days }))
  await vi.waitFor(() => expect(button('11:00')).toBeDefined())
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
})

test('смена даты сохраняет введённые тему, цель и контакты и требует нового выбора времени', async () => {
  await openForm('Начальная цель')
  fill('guestName', 'Ли')
  fill('guestEmail', 'a@example.org')
  await click('Изменить бронирование')
  expect(field('topic').value).toBe(defaultTopic)
  expect(field('purpose').value).toBe('Начальная цель')
  await click(days[1].date)
  expect(text()).not.toContain('Продолжить')
  await click('11:00')
  await click('Продолжить')
  expect(field('guestName').value).toBe('Ли')
  expect(field('guestEmail').value).toBe('a@example.org')
  expect(text()).toContain('Начальная цель')
})
test('если обновление после конфликта не удалось, повторяется только чтение', async () => {
  await review('Цель после сбоя')
  sdk.getMeetingTypeAvailability.mockRejectedValueOnce(new Error('offline'))
  sdk.createAppointment.mockResolvedValueOnce(failure(409, { code: 'slot_unavailable' }))
  await click(confirm)
  await vi.waitFor(() => expect(text()).toContain('Не удалось загрузить доступное время'))
  expect(text()).not.toContain(unknown)
  await click('Попробовать снова')
  await vi.waitFor(() => button('11:00'))
  expect(button('11:00').getAttribute('aria-pressed')).toBe('false')
  expect(field('topic').value).toBe(defaultTopic)
  expect(field('purpose').value).toBe('Цель после сбоя')
  await click('11:00')
  await click('Продолжить')
  expect(field('guestName').value).toBe(contacts.guestName)
  expect(text()).toContain('Цель после сбоя')
  expect(sdk.createAppointment).toHaveBeenCalledTimes(1)
  expect(sdk.getMeetingTypeAvailability).toHaveBeenCalledTimes(3)
})
test.each([
  ['ответ потерян', new Error('offline')],
  ['нет данных', success(null, 201)],
  ['неожиданный статус', success(appointment)],
  ['нет id', success({ ...appointment, id: '' }, 201)],
  ['нет типа', success({ ...appointment, meetingType: null }, 201)],
  ['нет описания', success({ ...appointment, meetingType: { ...meetingType, description: '' } }, 201)],
  ['многострочное название типа', success({ ...appointment, meetingType: { ...meetingType, title: 'А\nБ' } }, 201)],
  ['неверная длительность', success({ ...appointment, meetingType: { ...meetingType, durationMinutes: 45 } }, 201)],
  ['другой тип', success({ ...appointment, meetingType: { ...meetingType, id: 'm2' } }, 201)],
  ['другое начало', success({ ...appointment, start: '11:15' }, 201)],
  ['другая дата', success({ ...appointment, date: '2026-02-31' }, 201)],
  ['неверное окончание', success({ ...appointment, end: '24:00' }, 201)],
  ['нет имени', success({ ...appointment, guestName: '' }, 201)],
  ['неверный email', success({ ...appointment, guestEmail: 'anna@' }, 201)],
  ['нет темы', success({ ...appointment, topic: '' }, 201)],
  ['тема с краевыми пробелами', success({ ...appointment, topic: ` ${defaultTopic} ` }, 201)],
  ['многострочная тема', success({ ...appointment, topic: 'А\nБ' }, 201)],
  ['слишком длинная тема', success({ ...appointment, topic: 'я'.repeat(101) }, 201)],
  ['другая тема', success({ ...appointment, topic: 'Другая тема' }, 201)],
  ['HTML', { data: appointment, response: new Response('ok', { status: 201 }) }],
  ['409 без JSON', { error: { code: 'slot_unavailable' }, response: new Response('занято', { status: 409 }) }],
  ['409 с запрещённым fields', failure(409, { code: 'slot_unavailable', fields: [] })],
  ['409 с данными записи', failure(409, { code: 'slot_unavailable', appointment: { id: 'a' } })],
  ['503', { response: Response.json({ code: 'service_unavailable' }, { status: 503 }) }],
  ['неверная пара', { error: { code: 'slot_unavailable' }, response: Response.json({}, { status: 500 }) }],
  ['неизвестный код', { error: { code: 'other' }, response: Response.json({}, { status: 409 }) }],
  ['422 без полей', failure(422, { code: 'validation_failed', fields: [] })],
  ['422 с неизвестной парой', failure(422, { code: 'validation_failed', fields: [{ field: 'start', code: 'invalid_email' }] })],
  ['422 с неизвестной парой темы', failure(422, { code: 'validation_failed', fields: [{ field: 'topic', code: 'invalid_email' }] })],
  ['422 с неизвестной парой цели', failure(422, { code: 'validation_failed', fields: [{ field: 'purpose', code: 'invalid_email' }] })],
  ['422 с обязательной целью', failure(422, { code: 'validation_failed', fields: [{ field: 'purpose', code: 'required' }] })],
  ['422 с однострочной целью', failure(422, { code: 'validation_failed', fields: [{ field: 'purpose', code: 'must_be_single_line' }] })],
])('%s: гость уточняет результат у владельца без второго POST', async (_, result) => {
  await review()
  if (result instanceof Error) sdk.createAppointment.mockRejectedValueOnce(result)
  else sdk.createAppointment.mockResolvedValueOnce(result)
  await click(confirm)
  await vi.waitFor(() => expect(text()).toContain(unknown))
  for (const value of ['Обратитесь к владельцу', '14 декабря, понедельник', '11:00–11:30', defaultTopic]) expect(text()).toContain(value)
  expect(field('guestName').value).toBe(contacts.guestName)
  expect(field('guestEmail').value).toBe(contacts.guestEmail)
  expect(text()).not.toContain('Встреча забронирована')
  expect(text()).not.toContain(confirm)
  expect(document.querySelector('main [href="/manage"]')).toBeNull()
  expect(sdk.createAppointment).toHaveBeenCalledTimes(1)
  expect(sdk.getMeetingTypeAvailability).toHaveBeenCalledTimes(1)
})
test('422 цели invalid_type показывает сообщение у поля', async () => {
  await review('Цель встречи')
  sdk.createAppointment.mockResolvedValueOnce(failure(422, {
    code: 'validation_failed', fields: [{ field: 'purpose', code: 'invalid_type' }],
  }))
  await click(confirm)
  await vi.waitFor(() => expect(location.pathname).toBe('/book/m'))
  expect(field('purpose').value).toBe('Цель встречи')
  expect(document.getElementById(field('purpose').getAttribute('aria-describedby')!)?.textContent).toBe(messages.purpose.invalid_type)
})
test.each([
  ['пустая цель', ''],
  ['цель с краевыми пробелами', ' Цель встречи '],
  ['цель null', null],
  ['цель числом', 17],
  ['другая цель', 'Другая цель'],
])('ответ с целью (%s) не считается успехом', async (_, purpose) => {
  await review('Цель встречи')
  sdk.createAppointment.mockResolvedValueOnce(success({ ...appointment, purpose }, 201))
  await click(confirm)
  await vi.waitFor(() => expect(text()).toContain(unknown))
  expect(text()).not.toContain('Встреча забронирована')
  expect(sdk.createAppointment).toHaveBeenCalledTimes(1)
})
