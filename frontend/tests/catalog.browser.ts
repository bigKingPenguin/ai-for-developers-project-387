import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { seedCatalog } from './catalogFixture.ts'
import { startServer } from './testServer.ts'
import { checkScrollLayout } from './scrollLayout.ts'

test('перенаправление на пустой JSON-каталог показывает ошибку чтения', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const page = await browser.newPage({ baseURL: server.address })
  page.setDefaultTimeout(5000)
  await page.route('/api/meeting-types', route => route.fulfill({
    status: 302,
    headers: { location: '/api/meeting-types?redirected' },
  }))
  await page.goto('/book')
  const result = page.getByText('Пока нет форматов встреч').or(page.getByRole('alert'))
  assert.equal(await result.innerText(), 'Не удалось загрузить форматы встреч')
})

test('гость видит оба типа встречи по прямой ссылке и свежие данные после обновления', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const { dbPath } = server
  seedCatalog(dbPath)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const page = await browser.newPage({ baseURL: server.address })
  page.setDefaultTimeout(5000)
  await page.goto('/book')
  await page.getByText('Подготовка к собеседованию', { exact: true }).waitFor()
  const cards = page.getByRole('listitem')
  for (const [description, minutes] of [['Подготовка к собеседованию', 60], ['Разбор резюме', 30]]) {
    await page.getByRole('link', { name: `Консультация, ${description}, ${minutes} минут`, exact: true }).waitFor()
  }
  assert.deepEqual((await cards.allInnerTexts()).map(text => text.split(/\n+/)), [
    ['Консультация', '60 минут', 'Подготовка к собеседованию'],
    ['Консультация', '30 минут', 'Разбор резюме'],
  ])
  const db = new DatabaseSync(dbPath)
  try {
    db.prepare(`UPDATE meeting_types SET title = 'Новая  встреча', title_key = 'новая  встреча',
      description = ?, description_key = ? WHERE id = ?`)
      .run('Новое описание', 'новое описание', 'z')
  } finally {
    db.close()
  }
  await page.reload()
  await cards.nth(1).getByText('Новое описание', { exact: true }).waitFor()
  assert.equal(await cards.nth(1).getByRole('heading').innerText(), 'Новая  встреча')
  assert.equal(await page.getByText('Разбор резюме', { exact: true }).count(), 0)
})

for (const viewport of [{ width: 1440, height: 900 }, { width: 360, height: 800 }]) {
  test(`длинные списки прокручиваются отдельно от навигации — ${viewport.width}×${viewport.height}`, async context => {
    const server = await startServer()
    context.after(server.close)
    const browser = await chromium.launch()
    context.after(() => browser.close())
    const page = await browser.newPage({ baseURL: server.address, viewport })
    const formats = Array.from({ length: 16 }, (_, i) => ({
      id: String(i), title: `Консультация ${i + 1}`, description: 'Обсуждение проекта', durationMinutes: 30,
    }))
    await page.route('/api/meeting-types', route => route.fulfill({ json: formats }))
    await page.route('/api/appointments/upcoming', route => route.fulfill({ json: formats.map(meetingType => ({
      id: meetingType.id, meetingType, date: '2026-12-10', start: '10:00', end: '10:30',
      topic: 'Обсуждение проекта',
      guestName: 'Тестовый Гость', guestEmail: 'guest@example.org', isCurrent: false,
    })) }))
    for (const path of ['/book', '/manage']) {
      await page.goto(path)
      await page.getByRole('listitem').last().waitFor()
      await checkScrollLayout(page, true)
    }
    const tabs = page.getByRole('navigation', { name: 'Раздел управления' }).getByRole('link')
    const lastTab = (await tabs.last().boundingBox())!
    const create = (await page.getByRole('button', { name: 'Создать формат' }).boundingBox())!
    assert.ok(lastTab.x + lastTab.width <= create.x || lastTab.y + lastTab.height <= create.y)
    await tabs.last().click()
    await page.getByText('guest@example.org').first().waitFor()
    await checkScrollLayout(page, true)
    await page.waitForURL('**/manage/upcoming')
    await page.reload()
    await page.getByText('guest@example.org').first().waitFor()
    await page.goBack()
    await page.waitForURL('**/manage/formats')
    await page.getByRole('button', { name: 'Создать формат' }).waitFor()
    await page.goForward()
    await page.waitForURL('**/manage/upcoming')
    assert.equal(await tabs.last().getAttribute('aria-current'), 'page')
  })
}
