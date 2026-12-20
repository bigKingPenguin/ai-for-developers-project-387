// @vitest-environment happy-dom
import { createApp } from 'vue'
import { parseDate } from '@internationalized/date'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../src/App.vue'

const { list, availability } = vi.hoisted(() => ({ list: vi.fn(), availability: vi.fn() }))
vi.mock('../src/api/generated', () => ({ listMeetingTypes: list, getMeetingTypeAvailability: availability }))
let app: ReturnType<typeof createApp>

function openCatalog() {
  history.replaceState(null, '', '/book')
  document.body.innerHTML = '<div id="app"></div>'
  app = createApp(App)
  app.mount('#app')
}

test('прямая ссылка на подтверждение без черновика заменяется до ответа каталога', async () => {
  history.replaceState(null, '', '/book/m/confirm')
  document.body.innerHTML = '<div id="app"></div>'
  list.mockRejectedValueOnce(new Error('offline'))
  app = createApp(App)
  app.mount('#app')
  expect(location.pathname).toBe('/book/m')
  expect(document.querySelector('h1')?.textContent).toBe('Бронирование')
  expect(document.title).toBe('Бронирование — By Appointment Only')
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toBe('Не удалось загрузить форматы встреч'))
})

const text = () => document.querySelector('main')!.textContent
const success = (data: unknown) => ({ response: Response.json(data), data })

afterEach(() => {
  app.unmount()
  list.mockReset()
  availability.mockReset()
})

const days = Array.from({ length: 14 }, (_, i) => ({
  date: `2026-12-${14 + i}`,
  slots: i < 2 ? [{ start: '11:00', end: '11:30' }] : [],
}))

function withSlots(...slots: unknown[]) {
  return success({ days: [{ ...days[0], slots }, ...days.slice(1)] })
}

const types = [
  { id: 'a', title: 'Консультация', description: 'Собеседование', durationMinutes: 60 },
  { id: 'z', title: 'Консультация', description: 'Резюме', durationMinutes: 30 },
]

async function selectSecondType() {
  list.mockResolvedValueOnce(success(types))
  openCatalog()
  await vi.waitFor(() => expect(text()).toContain('Резюме'))
  const second = document.querySelectorAll('li')[1]
  const choose = second.querySelector('a')
  expect(choose?.getAttribute('href')).toBe('/book/z')
  choose!.click()
}

function button(label: string) {
  const result = [...document.querySelectorAll('main button')].find(el => el.textContent.trim() === label || el.getAttribute('data-value') === label)
  expect(result, `кнопка «${label}»`).toBeDefined()
  return result as HTMLButtonElement
}

test('гость выбирает одноимённый тип по ID, доступную дату и слот по МСК', async () => {
  availability.mockResolvedValueOnce(success({ days }))
  await selectSecondType()
  await vi.waitFor(() => expect(button('2026-12-27')).toBeDefined())
  expect(document.querySelector('button[aria-label="Предыдущий месяц"]')).toBeNull()
  expect(document.querySelector('button[aria-label="Следующий месяц"]')).toBeNull()
  expect(availability).toHaveBeenCalledWith(expect.objectContaining({ path: { meetingTypeId: 'z' } }))
  expect(text()).toContain('МСК (UTC+3)')
  for (const day of days) expect((button(day.date).getAttribute('aria-disabled') === 'true')).toBe(!day.slots.length)
  button('2026-12-14').click()
  await vi.waitFor(() => button('11:00').click())
  await vi.waitFor(() => expect(button('11:00').getAttribute('aria-pressed')).toBe('true'))
  button('2026-12-15').click()
  await vi.waitFor(() => expect(button('11:00').getAttribute('aria-pressed')).toBe('false'))
})

test('окно на границе года: гость листает только два месяца и возвращается к выбранной дате', async () => {
  const start = parseDate('2026-12-28')
  const windowDays = Array.from({ length: 14 }, (_, i) => ({
    date: start.add({ days: i }).toString(),
    slots: i === 7 ? days[0].slots : [],
  }))
  availability.mockResolvedValueOnce(success({ days: windowDays }))
  await selectSecondType()
  const heading = () => document.querySelector('[data-slot=calendar-heading]')?.textContent
  await vi.waitFor(() => expect(heading()).toMatch(/декабрь 2026/i))
  const prev = document.querySelector<HTMLButtonElement>('button[aria-label="Предыдущий месяц"]')!
  const next = document.querySelector<HTMLButtonElement>('button[aria-label="Следующий месяц"]')!
  expect(prev.disabled).toBe(true)
  next.click()
  await vi.waitFor(() => expect(heading()).toMatch(/январь 2027/i))
  expect(next.disabled).toBe(true)
  expect(document.querySelectorAll('[data-slot=calendar-grid]')).toHaveLength(1)
  button('2027-01-04').click()
  await vi.waitFor(() => expect(button('11:00')).toBeDefined())
  prev.click()
  await vi.waitFor(() => expect(heading()).toMatch(/декабрь 2026/i))

  list.mockResolvedValueOnce(success(types))
  document.querySelector<HTMLAnchorElement>('a[href="/book"]')!.click()
  await vi.waitFor(() => expect(text()).toContain('Собеседование'))
  history.back()
  await vi.waitFor(() => expect(heading()).toMatch(/январь 2027/i))
  expect(button('2027-01-04').hasAttribute('data-selected')).toBe(true)
})

test('всё окно занято: гость видит все даты и при возврате в каталог видит новый тип', async () => {
  availability.mockResolvedValueOnce(success({ days: days.map(day => ({ ...day, slots: [] })) }))
  await selectSecondType()
  await vi.waitFor(() => expect(text()).toContain('Нет свободного времени'))
  for (const day of days) expect((button(day.date).getAttribute('aria-disabled') === 'true')).toBe(true)
  list.mockResolvedValueOnce(success([
    { id: 'new', title: 'Вводная', description: 'Знакомство', durationMinutes: 15 },
    ...types,
  ]))
  document.querySelector<HTMLAnchorElement>('main a')!.click()
  await vi.waitFor(() => expect(text()).toContain('Знакомство'))
  expect(text()).toContain('Собеседование')
  expect(list).toHaveBeenCalledTimes(2)
})

test('по будням доступны смежные слоты и границы обоих рабочих интервалов', async () => {
  const slots = [
    { start: '10:00', end: '10:30' }, { start: '10:30', end: '11:00' },
    { start: '13:30', end: '14:00' }, { start: '15:00', end: '15:30' }, { start: '18:30', end: '19:00' },
  ]
  availability.mockResolvedValueOnce(withSlots(...slots))
  await selectSecondType()
  await vi.waitFor(() => button('2026-12-14').click())
  for (const slot of slots) expect(button(slot.start).disabled).toBe(false)
})

test.each([
  ['нет ответа', { error: new Error('offline') }],
  ['неизвестный тип при неверном статусе', { error: { code: 'meeting_type_not_found' }, response: Response.json({}, { status: 500 }) }],
  ['404 с запрещённым fields', { error: { code: 'meeting_type_not_found', fields: [] }, response: Response.json({}, { status: 404 }) }],
  ['HTML', { data: { days }, response: new Response('ok', { headers: { 'content-type': 'text/html' } }) }],
  ['неполное окно', success({ days: [] })],
  ['14 повторов одной даты', success({ days: Array(14).fill({ date: '2026-12-14', slots: [] }) })],
  ['пропущен день', success({ days: [...days.slice(0, 13), { date: '2026-12-28', slots: [] }] })],
  ['несуществующая дата', success({ days: [...days.slice(0, 13), { date: '2026-12-32', slots: [] }] })],
  ['нет интервала', success({ days: days.map(day => ({ ...day, slots: [{}] })) })],
  ['начало не строка', withSlots({ start: ['10:00'], end: '10:30' })],
  ['конец не строка', withSlots({ start: '10:00', end: ['10:30'] })],
  ['длительность не соответствует типу', withSlots({ start: '10:45', end: '11:00' })],
  ['слот в субботу', success({ days: days.map((day, i) => i === 5 ? { ...day, slots: days[0].slots } : day) })],
  ['начало вне сетки', withSlots({ start: '10:07', end: '10:37' })],
  ['до открытия', withSlots({ start: '09:45', end: '10:15' })],
  ['через обед', withSlots({ start: '13:45', end: '14:15' })],
  ['после закрытия', withSlots({ start: '18:45', end: '19:15' })],
  ['слоты не по порядку', withSlots({ start: '11:00', end: '11:30' }, { start: '10:45', end: '11:15' })],
  ['повтор слота', withSlots({ start: '10:00', end: '10:30' }, { start: '10:00', end: '10:30' })],
])('ошибка доступности (%s): гость отличает сбой от пустого окна и повторяет GET', async (_, result) => {
  availability.mockResolvedValueOnce(result).mockResolvedValueOnce(success({ days }))
  await selectSecondType()
  await vi.waitFor(() => expect(text()).toContain('Не удалось загрузить доступное время'))
  expect(text()).not.toContain('Нет свободного времени')
  button('Попробовать снова').click()
  await vi.waitFor(() => expect(button('2026-12-27')).toBeDefined())
  expect(list).toHaveBeenCalledTimes(1)
  expect(availability).toHaveBeenCalledTimes(2)
})

test('при 404 meeting_type_not_found гость выбирает тип из обновлённого каталога', async () => {
  const error = { code: 'meeting_type_not_found' }
  availability.mockResolvedValueOnce({ error, response: Response.json(error, { status: 404 }) })
  const chosen = selectSecondType()
  list.mockResolvedValueOnce(success([
    { id: 'new', title: 'Вводная', description: 'Знакомство', durationMinutes: 15 },
  ]))
  await chosen
  await vi.waitFor(() => expect(text()).toContain('Знакомство'))
  expect(text()).toContain('Выберите другой формат встречи')
  expect(text()).not.toContain('Резюме')
  expect(document.querySelector('main li a')?.getAttribute('href')).toBe('/book/new')
  expect(list).toHaveBeenCalledTimes(2)
  expect(availability).toHaveBeenCalledTimes(1)
})

test('гость отличает загрузку от пустого каталога', async () => {
  let resolve!: (value: unknown) => void
  const pending = new Promise(done => { resolve = done })
  list.mockReturnValueOnce(pending)
  openCatalog()
  expect(text()).not.toContain('Загружаем форматы встреч…')
  expect(text()).not.toContain('Пока нет форматов встреч')
  const skeletons = [...document.querySelectorAll('main [data-slot=skeleton]')]
  expect(skeletons).toHaveLength(5)
  expect(skeletons.every(el => el.getAttribute('aria-hidden') === 'true')).toBe(true)
  const busy = document.querySelector('main [aria-busy=true]')
  expect(busy).not.toBeNull()
  const status = busy!.querySelector('[role=status]')!
  expect(status.textContent).toContain('Загружаются форматы встреч')
  expect(status.classList.contains('sr-only')).toBe(true)
  expect(document.querySelector('main .list-state')).toBeNull()
  resolve(success([]))
  await vi.waitFor(() => expect(text()).toContain('Пока нет форматов встреч'))
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
  expect(document.querySelector('main [aria-busy=true]')).toBeNull()
  expect(document.querySelector('main [role=status]')).not.toBeNull()
  expect(text()).toContain('Пока нет форматов встреч')
})

test('страница формата показывает один скелетон блока при последовательной загрузке каталога и доступности', async () => {
  let resolveList!: (value: unknown) => void
  let resolveAvailability!: (value: unknown) => void
  list.mockReturnValueOnce(new Promise(done => { resolveList = done }))
  availability.mockReturnValueOnce(new Promise(done => { resolveAvailability = done }))
  history.replaceState(null, '', '/book/z')
  document.body.innerHTML = '<div id="app"></div>'
  app = createApp(App)
  app.mount('#app')
  const skeletons = () => [...document.querySelectorAll('main [data-slot=skeleton]')]
  const status = () => document.querySelector('main [aria-busy=true] [role=status]')
  expect(skeletons()).toHaveLength(1)
  const shape = skeletons()[0].className
  expect(status()?.textContent).toContain('Загружается доступное время')
  expect(status()?.classList.contains('sr-only')).toBe(true)
  expect(skeletons()[0].getAttribute('aria-hidden')).toBe('true')
  expect(text()).not.toContain('Загружаем форматы встреч…')
  expect(text()).not.toContain('Загружаем доступное время…')
  resolveList(success(types))
  await vi.waitFor(() => expect(availability).toHaveBeenCalledTimes(1))
  expect(skeletons()).toHaveLength(1)
  expect(skeletons()[0].className).toBe(shape)
  expect(status()?.textContent).toContain('Загружается доступное время')
  resolveAvailability(success({ days }))
  await vi.waitFor(() => expect(button('2026-12-14')).toBeDefined())
  expect(skeletons()).toHaveLength(0)
  expect(document.querySelector('main [aria-busy=true]')).toBeNull()
})

test('после ошибки доступности повтор показывает скелетон блока выбора даты и времени', async () => {
  availability.mockRejectedValueOnce(new Error('offline'))
  let resolveAvailability!: (value: unknown) => void
  availability.mockReturnValueOnce(new Promise(done => { resolveAvailability = done }))
  await selectSecondType()
  await vi.waitFor(() => expect(text()).toContain('Не удалось загрузить доступное время'))
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
  button('Попробовать снова').click()
  await vi.waitFor(() => expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(1))
  expect(document.querySelector('main [aria-busy=true] [role=status]')?.textContent).toContain('Загружается доступное время')
  expect(text()).not.toContain('Загружаем доступное время…')
  resolveAvailability(success({ days }))
  await vi.waitFor(() => expect(button('2026-12-14')).toBeDefined())
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
})

test('после ошибки каталога повтор снова показывает пять скелетонов', async () => {
  list.mockRejectedValueOnce(new Error('Сервис недоступен'))
  let resolve!: (value: unknown) => void
  list.mockReturnValueOnce(new Promise(done => { resolve = done }))
  openCatalog()
  await vi.waitFor(() => expect(text()).toContain('Не удалось загрузить форматы встреч'))
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
  button('Попробовать снова').click()
  await vi.waitFor(() => expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(5))
  expect(document.querySelector('main [aria-busy=true]')).not.toBeNull()
  expect(text()).not.toContain('Загружаем форматы встреч…')
  resolve(success([]))
  await vi.waitFor(() => expect(text()).toContain('Пока нет форматов встреч'))
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
})

test.each([
  ['ошибка сервера', new Error('Сервис недоступен')],
  ['неожиданный статус', { response: Response.json([], { status: 201 }), data: [] }],
  ['HTML', { response: new Response('[]', { headers: { 'Content-Type': 'text/html' } }), data: [] }],
  ['нет массива', success({})],
  ['неполные данные', success([{ id: '', title: 'Встреча' }])],
  ['недопустимая длительность', success([{ id: 'one', title: 'Встреча', description: 'Вводная', durationMinutes: 45 }])],
])('%s: гость видит ошибку и повторяет только чтение', async (_, result) => {
  if (result instanceof Error) list.mockRejectedValueOnce(result)
  else list.mockResolvedValueOnce(result)
  list.mockResolvedValueOnce(success([
    { id: 'private-id', title: 'Консультация', description: 'Разбор резюме', durationMinutes: 30 },
  ]))
  openCatalog()
  await vi.waitFor(() => expect(text()).toContain('Не удалось загрузить форматы встреч'))
  expect(text()).not.toContain('Пока нет форматов встреч')
  const button = document.querySelector<HTMLButtonElement>('main button')!
  expect(button.textContent.trim()).toBe('Попробовать снова')
  button.click()
  await vi.waitFor(() => expect(text()).toContain('Разбор резюме'))
  expect(list).toHaveBeenCalledTimes(2)
  expect(text()).not.toContain('private-id')
  expect(text()).not.toContain('Попробовать снова')
})
