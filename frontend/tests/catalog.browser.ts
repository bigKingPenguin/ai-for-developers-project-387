import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { seedCatalog } from './catalogFixture.ts'
import { startServer } from './testServer.ts'
import { checkScrollLayout } from './scrollLayout.ts'
import { boxShape } from './skeletonGeometry.ts'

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

test('каталог показывает пять скелетонов карточек с формой, доступностью и reduced motion', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const formats = [{ id: 'short', title: 'Встреча', description: 'Коротко', durationMinutes: 30 }]
  for (const viewport of [{ width: 1440, height: 900 }, { width: 640, height: 800 }, { width: 639, height: 800 }, { width: 360, height: 800 }]) {
    const page = await browser.newPage({ baseURL: server.address, viewport })
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/meeting-types', async route => {
      await gate
      await route.fulfill({ json: formats })
    })
    await page.goto('/book')
    const skeleton = page.locator('[data-slot=skeleton]')
    await skeleton.first().waitFor()
    assert.equal(await skeleton.count(), 5)
    assert.equal(await page.locator('main [aria-busy=true]').count(), 1)
    assert.equal(await page.locator('[aria-busy=true] [role=status]').evaluate(el => el.classList.contains('sr-only')), true)
    assert.equal(await page.getByText('Загружаем форматы встреч…').count(), 0)
    assert.equal(await skeleton.evaluateAll(nodes => nodes.every(el => el.getAttribute('aria-hidden') === 'true')), true)
    const background = await skeleton.first().evaluate(el => getComputedStyle(el).backgroundColor)
    const geometry = await boxShape(skeleton.first())
    assert.notEqual(geometry.animation, 'none')
    await checkScrollLayout(page)
    assert.notEqual(background, 'rgba(0, 0, 0, 0)')
    const spacing = await skeleton.evaluateAll(nodes => nodes[1].getBoundingClientRect().top - nodes[0].getBoundingClientRect().bottom)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await skeleton.first().evaluate(el => getComputedStyle(el).animationName), 'none')
    assert.deepEqual(await skeleton.first().evaluate(el => {
      const rect = el.getBoundingClientRect()
      return [rect.width, rect.height, getComputedStyle(el).borderRadius]
    }), [geometry.width, geometry.height, geometry.radius])
    release()
    const card = page.locator('main li [data-slot=card]')
    await card.waitFor()
    const loaded = await boxShape(card)
    assert.equal(loaded.width, geometry.width)
    assert.equal(loaded.height, geometry.height)
    assert.equal(loaded.radius, geometry.radius)
    assert.ok(spacing > 0)
    assert.equal(await page.locator('[data-slot=skeleton]').count(), 0)
    assert.equal(await page.locator('main [aria-busy=true]').count(), 0)
    await page.close()
  }
})

test('скелетоны предстоящих встреч совпадают с карточками на промежуточных ширинах', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const meetingType = { id: 'm', title: 'Консультация', description: 'Подготовка', durationMinutes: 30 }
  const appointments = ['a', 'b'].map(id => ({
    id, meetingType, topic: 'Тема встречи', purpose: 'Цель встречи',
    date: '2026-12-22', start: '10:00', end: '10:30',
    guestName: 'Анна', guestEmail: 'anna@example.org', isCurrent: false,
  }))
  const widths = [320, 359, 360, 480, 481, 500, 600, 639, 640, 768, 799, 800, 1440]
  const loaded = await browser.newPage({ baseURL: server.address, viewport: { width: 1440, height: 900 } })
  await loaded.route('**/api/appointments/upcoming', route => route.fulfill({ json: appointments }))
  await loaded.goto('/manage/upcoming')
  const cards = loaded.locator('main li [data-slot=card]')
  await cards.first().waitFor()
  const loadedShapes = new Map<number, Awaited<ReturnType<typeof boxShape>>>()
  for (const width of widths) {
    await loaded.setViewportSize({ width, height: 900 })
    loadedShapes.set(width, await boxShape(cards.first()))
  }
  await loaded.close()

  const loading = await browser.newPage({ baseURL: server.address, viewport: { width: 1440, height: 900 } })
  await loading.route('**/api/appointments/upcoming', () => new Promise(() => {}))
  await loading.goto('/manage/upcoming')
  const skeleton = loading.locator('[data-slot=skeleton]')
  await skeleton.first().waitFor()
  for (const width of widths) {
    await loading.setViewportSize({ width, height: 900 })
    const shape = await boxShape(skeleton.first())
    const loadedShape = loadedShapes.get(width)!
    assert.equal(shape.width, loadedShape.width)
    assert.ok(Math.abs(shape.height - loadedShape.height) < 1, `${width}px: ${shape.height} vs ${loadedShape.height}`)
    assert.equal(shape.radius, loadedShape.radius)
  }
})

test('предстоящие встречи показывают пять скелетонов карточек с формой и доступностью', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const meetingType = { id: 'm', title: 'Консультация', description: 'Подготовка', durationMinutes: 30 }
  const appointments = ['a', 'b'].map(id => ({
    id, meetingType, topic: 'Тема встречи', purpose: 'Цель встречи',
    date: '2026-12-22', start: '10:00', end: '10:30',
    guestName: 'Анна', guestEmail: 'anna@example.org', isCurrent: false,
  }))
  for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 900 }, { width: 640, height: 800 }, { width: 639, height: 800 }, { width: 360, height: 800 }]) {
    const page = await browser.newPage({ baseURL: server.address, viewport })
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/appointments/upcoming', async route => {
      await gate
      await route.fulfill({ json: appointments })
    })
    await page.goto('/manage/upcoming')
    const skeleton = page.locator('[data-slot=skeleton]')
    await skeleton.first().waitFor()
    assert.equal(await skeleton.count(), 5)
    assert.equal(await skeleton.evaluateAll(nodes => nodes.every(el => el.getAttribute('aria-hidden') === 'true' && el.childElementCount === 0)), true)
    assert.equal(await page.locator('main [aria-busy=true]').count(), 1)
    assert.equal(await page.locator('[aria-busy=true] [role=status]').evaluate(el => el.classList.contains('sr-only')), true)
    assert.equal(await page.getByText('Загружаем предстоящие встречи…').count(), 0)
    const geometry = await boxShape(skeleton.first())
    assert.notEqual(geometry.animation, 'none')
    await checkScrollLayout(page, true)
    const spacing = await skeleton.evaluateAll(nodes => nodes[1].getBoundingClientRect().top - nodes[0].getBoundingClientRect().bottom)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await skeleton.first().evaluate(el => getComputedStyle(el).animationName), 'none')
    assert.equal(await skeleton.first().evaluate(el => el.getBoundingClientRect().height), geometry.height)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    release()
    const cards = page.locator('main li [data-slot=card]')
    await cards.first().waitFor()
    const loaded = await boxShape(cards.first())
    assert.equal(loaded.width, geometry.width)
    assert.ok(Math.abs(loaded.height - geometry.height) < 1, `${loaded.height} vs ${geometry.height}`)
    assert.equal(loaded.radius, geometry.radius)
    const cardSpacing = await page.locator('main li').evaluateAll(nodes => nodes[1].getBoundingClientRect().top - nodes[0].getBoundingClientRect().bottom)
    assert.equal(cardSpacing, spacing)
    assert.equal(await page.locator('[data-slot=skeleton]').count(), 0)
    assert.equal(await page.locator('main [aria-busy=true]').count(), 0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.close()
  }
})
