import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'

/** Check the visible shell, then actually scroll the pane when it overflows. */
export async function checkScrollLayout(page: Page, requireOverflow = false) {
  await page.evaluate(() => document.fonts.ready)
  const content = page.locator('[data-slot=page-content]')
  const fixed = page.locator('header, main h1, .page-heading, .home-heading, .management-toolbar, footer')
  const bounds = () => fixed.evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().toJSON()))
  const before = await bounds()
  const box = (await content.boundingBox())!
  const viewport = page.viewportSize()!
  for (const rect of before) {
    assert.ok(rect.left >= 0 && rect.right <= viewport.width)
    assert.ok(rect.top >= 0 && rect.bottom <= viewport.height)
  }
  assert.equal(before[0].top, 0)
  assert.equal(before.at(-1).bottom, viewport.height)
  assert.ok(box.height > 0 && box.y + box.height <= before.at(-1).top + 1)
  const distance = await content.evaluate(el => {
    if (el.scrollWidth > el.clientWidth) throw Error('Горизонтальная прокрутка области контента')
    return el.scrollHeight - el.clientHeight
  })
  if (requireOverflow) assert.ok(distance > 0)
  if (distance > 0) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, distance + 1)
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-slot=page-content]')!
      return el.scrollHeight - el.clientHeight - el.scrollTop <= 1
    })
    assert.deepEqual(await bounds(), before)
    await content.evaluate(el => { el.scrollTop = 0 })
  }
  assert.ok(await page.evaluate(() => scrollY === 0 &&
    document.documentElement.scrollHeight === innerHeight && document.documentElement.scrollWidth === innerWidth))
}
