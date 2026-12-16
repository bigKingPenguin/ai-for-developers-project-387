import { startServer } from './testServer'
import { expect, test } from 'vitest'

test('собранный сервер открывает публичные страницы и возвращает 404 для неизвестных адресов', async () => {
  const { address, close } = await startServer()
  const signal = AbortSignal.timeout(4000)
  try {
    const redirect = await fetch(`${address}/manage`, { signal, redirect: 'manual' })
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get('location')).toBe('/manage/formats')
    for (const path of ['/', '/book', '/manage/formats', '/manage/upcoming', '/b%6Fok', '/book/m', '/b%6Fok/a%2Fb/confirm']) {
      const response = await fetch(`${address}${path}`, { signal, redirect: 'error' })
      expect(response.status, path).toBe(200)
      expect(response.headers.get('content-type')).toContain('text/html')
      expect(await response.text()).toContain('<title>By Appointment Only</title>')
    }

    const index = await fetch(address, { signal })
    const asset = /<script\b[^>]*\bsrc="(\/assets\/[^"]+\.js)"/.exec(await index.text())?.[1]
    if (!asset) throw new Error('В HTML не найден скрипт сборки')
    const script = await fetch(`${address}${asset}`, { signal, redirect: 'error' })
    expect(script.status).toBe(200)
    expect(script.headers.get('content-type')).toContain('javascript')

    for (const path of ['/unknown', '/book/m/other', '/book/m/confirm/x', '/manage/unknown', '/missing.svg', '/assets', '/assets/', '/index']) {
      const response = await fetch(`${address}${path}`, { signal, redirect: 'error' })
      expect(response.status, path).toBe(404)
    }
  } finally {
    await close()
  }
})
