import { createServer, preview } from 'vite'
import { expect, test } from 'vitest'

test.each(['dev', 'preview'])('Vite %s отдаёт публичные страницы и ресурсы, но не подбирает HTML для /index', async (mode) => {
  const server = mode === 'dev'
    ? await (await createServer({ cacheDir: 'node_modules/.cache/vite-route-test', server: { port: 0, hmr: false }, logLevel: 'error' })).listen()
    : await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })

  try {
    const base = server.resolvedUrls!.local[0]
    const redirect = await fetch(new URL('/manage', base), { redirect: 'manual' })
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get('location')).toBe('/manage/formats')
    for (const path of ['/', '/book', '/manage/formats', '/manage/upcoming', '/manage/other', '/b%6Fok', '/book/m', '/b%6Fok/a%2Fb/confirm', '/bao-dial.svg', '/index', '/assets/', '/book/m/other', '/book/m/confirm/x']) {
      const response = await fetch(new URL(path, base), { headers: { Accept: 'text/html' }, redirect: 'error' })
      if (path === '/index' || path === '/assets/' || path.endsWith('/other') || path.endsWith('/x')) {
        expect(response.status, path).toBe(404)
      } else {
        expect(response.status, path).toBe(200)
        expect(response.headers.get('content-type'), path).toContain(path.endsWith('.svg') ? 'image/svg+xml' : 'text/html')
      }
    }
  } finally {
    await server.close()
  }
})
