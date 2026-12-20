import type { Locator } from 'playwright-core'

export async function boxShape(locator: Locator) {
  return locator.evaluate(el => {
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return { width: rect.width, height: rect.height, radius: style.borderRadius, animation: style.animationName }
  })
}
