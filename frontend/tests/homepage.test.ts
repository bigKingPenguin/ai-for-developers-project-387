// @vitest-environment happy-dom
import { createApp } from 'vue'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../src/App.vue'

vi.mock('../src/api/generated', () => ({ listMeetingTypes: () => new Promise(() => {}) }))

let app: ReturnType<typeof createApp>

function openPage(path: string) {
  history.replaceState(null, '', path)
  document.body.innerHTML = '<div id="app"></div>'
  app = createApp(App)
  app.mount('#app')
}

afterEach(() => app.unmount())

test('с главной можно перейти в каталог форматов встреч и в управление встречами', () => {
  openPage('/')
  expect(document.title).toBe('By Appointment Only')
  expect(document.querySelector('main h1')?.textContent).toBe('By Appointment Only')
  expect(document.querySelectorAll('main [data-slot=card]')).toHaveLength(0)
  expect(document.querySelector('main')?.textContent).toContain('У важных людей нет свободного времени. У них есть слоты.')
  const links = [...document.querySelectorAll('main a')]
  expect(links.map(link => [link.textContent.trim(), link.getAttribute('href')])).toEqual([
    ['Забронировать встречу', '/book'],
  ])
  expect(document.querySelector('header a[href="/manage"]')?.textContent.trim()).toBe('Управление')
})

test.each([
  ['/book', 'Забронировать встречу', 'Загружаются форматы встреч'],
  ['/b%6Fok', 'Забронировать встречу', 'Загружаются форматы встреч'],
  ['/manage', 'Управление встречами', 'Загружаются форматы встреч'],
])('по адресу %s доступны сообщение раздела, скелетоны загрузки и возврат на главную', (path, title, statusText) => {
  openPage(path)
  expect(document.title).toBe(`${title} — By Appointment Only`)
  expect(document.querySelector('h1')?.textContent).toBe(title)
  const main = document.querySelector('main')!
  expect(main.textContent).not.toContain('Загружаем форматы встреч…')
  expect(main.querySelectorAll('[data-slot=skeleton]')).toHaveLength(5)
  const busy = main.querySelector('[aria-busy=true]')!
  expect(busy).not.toBeNull()
  const status = busy.querySelector('[role=status]')!
  expect(status.textContent).toContain(statusText)
  expect(status.classList.contains('sr-only')).toBe(true)
  expect([...main.querySelectorAll('[data-slot=skeleton]')].every(el => el.getAttribute('aria-hidden') === 'true')).toBe(true)
  const back = document.querySelector('main a')
  expect(back?.textContent.trim()).toBe('На главную')
  expect(back?.getAttribute('href')).toBe('/')
})
