// @vitest-environment happy-dom
import { createApp, nextTick } from 'vue'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../src/App.vue'
import examples from '../../contract/examples/meeting-type-text.json'

const { list, create, upcoming } = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), upcoming: vi.fn() }))
vi.mock('../src/api/generated', () => ({ listMeetingTypes: list, createMeetingType: create, listUpcomingAppointments: upcoming }))
let app: ReturnType<typeof createApp>
const text = () => document.body.textContent
const button = (label: string) => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label)!
const input = (field: string) => document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[role="dialog"] [name="${field}"]`)!
const duration = () => document.querySelector<HTMLButtonElement>('[role="combobox"]')!
const success = (data: unknown, status = 200) => ({ response: Response.json(data, { status }), data })
const item = { id: 'opaque', title: 'Встреча', description: 'Первый разговор', durationMinutes: 30 }
const topic = 'Разговор о проекте'
const appointment = {
  id: 'first', meetingType: item, topic, date: '2026-12-15', start: '10:30', end: '11:00',
  guestName: 'Анна', guestEmail: 'anna@example.org', isCurrent: true,
}

function openManage() {
  history.replaceState(null, '', '/manage')
  document.body.innerHTML = '<div id="app"></div>'
  app = createApp(App)
  app.mount('#app')
}

async function openForm() {
  button('Создать формат').click()
  await nextTick()
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull())
}

function enter(field: string, value: string) {
  const control = input(field)
  control.value = value
  control.dispatchEvent(new Event('input', { bubbles: true }))
}

function submit() {
  document.querySelector('[role="dialog"] form')!.dispatchEvent(new Event('submit', { cancelable: true }))
}

afterEach(() => {
  app.unmount()
  vi.resetAllMocks()
})

async function openUpcoming() {
  list.mockResolvedValue(success([]))
  openManage()
  await vi.waitFor(() => expect(text()).toContain('Вы ещё не создали ни одного формата встречи'))
  expect(upcoming).not.toHaveBeenCalled()
  document.querySelector<HTMLAnchorElement>('a[href="/manage/upcoming"]')!.click()
  await nextTick()
}

test('при открытии предстоящих встреч загрузка сменяется пустым списком', async () => {
  let resolve!: (value: unknown) => void
  upcoming.mockReturnValue(new Promise(done => { resolve = done }))
  await openUpcoming()
  await vi.waitFor(() => expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(5))
  expect(text()).not.toContain('Загружаем предстоящие встречи…')
  expect(text()).not.toContain('Предстоящих встреч нет')
  const status = document.querySelector('main [aria-busy=true] [role=status]')!
  expect(status.textContent).toContain('Загружаются предстоящие встречи')
  expect(status.classList.contains('sr-only')).toBe(true)
  expect([...document.querySelectorAll('main [data-slot=skeleton]')].every(el => el.getAttribute('aria-hidden') === 'true')).toBe(true)
  expect(document.querySelector('main .list-state')).toBeNull()
  resolve(success([]))
  await vi.waitFor(() => expect(text()).toContain('Предстоящих встреч нет'))
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
  expect(document.querySelector('main [aria-busy=true]')).toBeNull()
  expect(list).toHaveBeenCalledTimes(1)
  expect(upcoming).toHaveBeenCalledTimes(1)
})

test('после ошибки предстоящих встреч повтор показывает пять скелетонов', async () => {
  upcoming.mockRejectedValueOnce(new Error('offline'))
  let resolve!: (value: unknown) => void
  upcoming.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await openUpcoming()
  await vi.waitFor(() => expect(text()).toContain('Не удалось загрузить предстоящие встречи'))
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
  button('Попробовать снова').click()
  await vi.waitFor(() => expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(5))
  expect(text()).not.toContain('Загружаем предстоящие встречи…')
  resolve(success([]))
  await vi.waitFor(() => expect(text()).toContain('Предстоящих встреч нет'))
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
})

test.each([
  ['сбой сети', new Error()],
  ['HTML', { data: [], response: new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }) }],
  ['неожиданный статус', success([], 201)],
  ['нет массива', success({})],
  ['неполный тип', success([{ ...appointment, meetingType: { id: 'opaque' } }])],
  ['нет контакта', success([{ ...appointment, guestEmail: null }])],
  ['неверная дата', success([{ ...appointment, date: '2026-02-31' }])],
  ['неверный интервал', success([{ ...appointment, end: '09:00' }])],
  ['суббота', success([{ ...appointment, date: '2026-12-19' }])],
  ['начало вне сетки', success([{ ...appointment, start: '10:07', end: '10:37' }])],
  ['через обед', success([{ ...appointment, start: '13:45', end: '14:15' }])],
  ['нет статуса встречи', success([{ ...appointment, isCurrent: undefined }])],
  ['нет темы', success([{ ...appointment, topic: undefined }])],
  ['пустая тема', success([{ ...appointment, topic: '' }])],
  ['тема с краевыми пробелами', success([{ ...appointment, topic: ` ${topic} ` }])],
  ['многострочная тема', success([{ ...appointment, topic: 'А\nБ' }])],
  ['слишком длинная тема', success([{ ...appointment, topic: 'я'.repeat(101) }])],
  ['пустая цель', success([{ ...appointment, purpose: '' }])],
  ['цель с краевыми пробелами', success([{ ...appointment, purpose: ` ${topic} ` }])],
  ['цель null', success([{ ...appointment, purpose: null }])],
  ['цель числом', success([{ ...appointment, purpose: 17 }])],
])('%s: ошибка предстоящих встреч, повтор только чтения, видны контакты и «Сейчас»', async (_, result) => {
  if (result instanceof Error) upcoming.mockRejectedValueOnce(result)
  else upcoming.mockResolvedValueOnce(result)
  upcoming.mockResolvedValueOnce(success([
    appointment, { ...appointment, id: 'second', start: '11:00', end: '11:30', isCurrent: false },
  ]))
  await openUpcoming()
  await vi.waitFor(() => expect(text()).toContain('Не удалось загрузить предстоящие встречи'))
  expect(text()).not.toContain('Предстоящих встреч нет')
  button('Попробовать снова').click()
  await vi.waitFor(() => expect(document.querySelectorAll('main li')).toHaveLength(2))
  const [current, future] = document.querySelectorAll('main li')
  for (const value of ['Сейчас', '15 декабря, вторник', '10:30–11:00', 'МСК (UTC+3)', '30 минут', appointment.topic, appointment.guestName, appointment.guestEmail]) {
    expect(current.textContent).toContain(value)
  }
  expect(current.textContent).not.toContain(item.title)
  expect(current.textContent).not.toContain(item.description)
  expect(future.textContent).not.toContain('Сейчас')
  expect(list).toHaveBeenCalledTimes(1)
  expect(upcoming).toHaveBeenCalledTimes(2)
  expect(create).not.toHaveBeenCalled()
})

test('предстоящие встречи показывают тему и необязательную цель вместо формата', async () => {
  const longPurpose = 'я'.repeat(300)
  upcoming.mockResolvedValueOnce(success([
    { ...appointment, id: 'with-purpose', purpose: 'Подробная цель' },
    appointment,
    { ...appointment, id: 'long-purpose', start: '11:00', end: '11:30', purpose: longPurpose },
  ]))
  await openUpcoming()
  await vi.waitFor(() => expect(document.querySelectorAll('main li')).toHaveLength(3))
  const [withPurpose, withoutPurpose, long] = [...document.querySelectorAll('main li')]
  for (const card of [withPurpose, withoutPurpose, long]) {
    for (const value of ['15 декабря, вторник', 'МСК (UTC+3)', '30 минут', topic, appointment.guestName, appointment.guestEmail]) {
      expect(card.textContent).toContain(value)
    }
    expect(card.textContent).not.toContain(item.title)
    expect(card.textContent).not.toContain(item.description)
  }
  expect(withPurpose.textContent).toContain('Подробная цель')
  expect(withPurpose.querySelectorAll('p')).toHaveLength(3)
  expect(withoutPurpose.querySelectorAll('p')).toHaveLength(2)
  expect(withoutPurpose.textContent).not.toContain('Подробная цель')
  expect(long.textContent).toContain(longPurpose)
  expect(long.querySelectorAll('p')).toHaveLength(3)
})

test('после создания владелец видит успех; при ошибке списка повторяет лишь GET', async () => {
  list.mockResolvedValueOnce(success([])).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(success([item]))
  let resolve!: (value: unknown) => void
  create.mockReturnValueOnce(new Promise(done => { resolve = done }))
  openManage()
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(5)
  expect(text()).not.toContain('Загружаем форматы встреч…')
  await vi.waitFor(() => expect(text()).toContain('Вы ещё не создали ни одного формата встречи'))
  await openForm()
  expect(input('title').value).toBe('')
  expect(input('description').value).toBe('')
  expect(duration().textContent.trim()).toBe('30 минут')
  enter('title', item.title)
  enter('description', item.description)
  submit()
  submit()
  await nextTick()
  expect(button('Сохраняем…').disabled).toBe(true)
  expect(create).toHaveBeenCalledTimes(1)
  resolve(success(item, 201))
  await vi.waitFor(() => expect(text()).toContain('Не удалось загрузить форматы встреч'))
  expect(text()).toContain('Формат встречи создан')
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  button('Попробовать снова').click()
  await vi.waitFor(() => expect(text()).toContain(item.description))
  expect(text()).toContain('30 минут')
  expect(document.querySelector('main li a')).toBeNull()
  expect(create).toHaveBeenCalledTimes(1)
  expect(list).toHaveBeenCalledTimes(3)
  await openForm()
  expect([input('title').value, input('description').value, duration().textContent.trim()]).toEqual(['', '', '30 минут'])
})

test('после создания формата повторная загрузка списка показывает пять скелетонов', async () => {
  let resolveList!: (value: unknown) => void
  list.mockResolvedValueOnce(success([])).mockReturnValueOnce(new Promise(done => { resolveList = done }))
  create.mockResolvedValueOnce(success(item, 201))
  openManage()
  await vi.waitFor(() => expect(text()).toContain('Вы ещё не создали ни одного формата встречи'))
  await openForm()
  enter('title', item.title)
  enter('description', item.description)
  submit()
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(5)
  expect(text()).not.toContain('Загружаем форматы встреч…')
  resolveList(success([item]))
  await vi.waitFor(() => expect(text()).toContain(item.description))
  expect(document.querySelectorAll('main [data-slot=skeleton]')).toHaveLength(0)
})

test.each(examples)('$name: форма и API используют общие примеры текста', async e => {
  list.mockResolvedValue(success([]))
  create.mockImplementation(({ body }) => success({ ...body, id: item.id }, 201))
  openManage()
  await openForm()
  enter('title', item.title)
  enter('description', item.description)
  const normalized = e.text.repeat(e.repeat ?? 1)
  const raw = (e.prefix ?? '') + normalized + (e.suffix ?? '')
  const multilinePaste = e.field === 'title' && raw.includes('\n')
  if (multilinePaste) {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', raw)
    const paste = new ClipboardEvent('paste', { clipboardData, cancelable: true })
    input(e.field).dispatchEvent(paste)
    expect(paste.defaultPrevented).toBe(true)
  } else {
    enter(e.field, raw)
    submit()
  }
  await nextTick()
  if (e.error) {
    expect(create).not.toHaveBeenCalled()
    expect(input(e.field).value).toBe(multilinePaste ? item.title : raw)
    expect(input(e.field).getAttribute('aria-invalid')).toBe('true')
    const hint = document.getElementById(input(e.field).getAttribute('aria-describedby')!)!.textContent
    if (e.error === 'too_long') expect(hint).toContain(e.field === 'title' ? '100' : '500')
    if (e.error === 'must_be_single_line') expect(hint).toContain('одну строку')
    if (e.error === 'required') expect(hint).toContain('Заполните')
    enter(e.field, 'Исправлено')
    submit()
  } else {
    expect(create.mock.calls[0][0].body[e.field]).toBe(normalized)
  }
  await vi.waitFor(() => expect(text()).toContain('Формат встречи создан'))
  expect(create).toHaveBeenCalledTimes(1)
})

const refused = (status: number, error: unknown) => ({ response: Response.json(error, { status }), error })
const duplicate = 'Формат встречи с таким названием, описанием и длительностью уже существует'
const unavailable = 'Не удалось создать формат встречи. Попробуйте ещё раз'

test.each([
  ['полный дубликат', refused(409, { code: 'duplicate_meeting_type' }), duplicate],
  ['сбой сети', new Error(), unavailable],
  ['неожиданная пара', refused(500, { code: 'duplicate_meeting_type' }), unavailable],
  ['409 с запрещённым fields', refused(409, { code: 'duplicate_meeting_type', fields: null }), unavailable],
  ['пустой успех', success({}, 201), unavailable],
  ['ответ с другим названием', success({ ...item, title: 'Другой тип' }, 201), unavailable],
  ['ответ с другим описанием', success({ ...item, description: 'Другие сведения' }, 201), unavailable],
  ['ответ с другой длительностью', success({ ...item, durationMinutes: 60 }, 201), unavailable],
  ['неизвестное поле', refused(422, { code: 'validation_failed', fields: [{ field: 'end', code: 'required' }] }), unavailable],
  ['массив вместо поля', refused(422, { code: 'validation_failed', fields: [{ field: ['title'], code: 'too_long' }] }), unavailable],
  ['массив вместо причины', refused(422, { code: 'validation_failed', fields: [{ field: 'title', code: ['too_long'] }] }), unavailable],
  ['причина другого поля', refused(422, { code: 'validation_failed', fields: [{ field: 'description', code: 'unsupported_duration' }] }), unavailable],
])('%s: остаются ввод и сообщение формы, POST не повторяется', async (_, result, expected) => {
  list.mockResolvedValue(success([]))
  if (result instanceof Error) create.mockRejectedValue(result)
  else create.mockResolvedValue(result)
  openManage()
  await openForm()
  enter('title', item.title)
  enter('description', item.description)
  submit()
  await vi.waitFor(() => expect(text()).toContain(expected))
  expect(input('title').value).toBe(item.title)
  expect(input('description').value).toBe(item.description)
  expect(document.querySelector('[role="dialog"] [aria-invalid=true]')).toBeNull()
  expect(create).toHaveBeenCalledTimes(1)
  expect(list).toHaveBeenCalledTimes(1)
})

test('422 от SDK показывает ошибку только у нужного поля и позволяет исправить ввод', async () => {
  list.mockResolvedValue(success([]))
  create.mockResolvedValueOnce(refused(422, { code: 'validation_failed', fields: [{ field: 'durationMinutes', code: 'unsupported_duration' }] }))
    .mockResolvedValueOnce(success({ ...item, durationMinutes: 60 }, 201))
  openManage()
  await openForm()
  enter('title', item.title)
  enter('description', item.description)
  submit()
  await vi.waitFor(() => expect(duration().getAttribute('aria-invalid')).toBe('true'))
  expect(document.querySelectorAll('[role="dialog"] [aria-invalid=true]')).toHaveLength(1)
  expect(input('title').value).toBe(item.title)
  duration().dispatchEvent(new KeyboardEvent('keydown', { key: '6', bubbles: true }))
  await vi.waitFor(() => expect(duration().textContent.trim()).toBe('60 минут'))
  submit()
  await vi.waitFor(() => expect(text()).toContain('Формат встречи создан'))
  expect(create.mock.calls[1][0].body.durationMinutes).toBe(60)
})
