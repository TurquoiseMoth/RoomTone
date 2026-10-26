import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'

const STATIC_PRECACHE = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
]

function productionCsp(): Plugin {
  return {
    name: 'roomtone-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const csp =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; " +
        "font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; " +
        "base-uri 'self'; form-action 'self'"
      return html.replace(
        '</head>',
        `    <meta http-equiv="Content-Security-Policy" content="${csp}" />
  </head>`
      )
    },
  }
}

function serviceWorkerManifest(): Plugin {
  return {
    name: 'roomtone-service-worker-manifest',
    apply: 'build',
    async closeBundle() {
      const distDir = resolve(import.meta.dirname, 'dist')
      const indexPath = resolve(distDir, 'index.html')
      const swPath = resolve(distDir, 'sw.js')
      const indexHtml = await readFile(indexPath, 'utf8')
      const swTemplate = await readFile(swPath, 'utf8')
      const buildAssets = [
        ...new Set(
          [...indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(
            (match) => match[1]
          )
        ),
      ]
      if (buildAssets.length === 0) {
        throw new Error('Service worker manifest generation found no build assets.')
      }
      const staticAssets = await Promise.all(
        STATIC_PRECACHE.filter((path) => path !== '/' && path !== '/index.html').map(
          async (path) => ({
            path,
            content: await readFile(resolve(distDir, path.slice(1))),
          })
        )
      )
      const hash = createHash('sha256').update(indexHtml).update(swTemplate)
      hash.update(buildAssets.join('\n'))
      for (const asset of staticAssets) {
        hash.update(asset.path).update('\0').update(asset.content)
      }
      const buildHash = hash.digest('hex').slice(0, 12)
      const precache = JSON.stringify([...STATIC_PRECACHE, ...buildAssets], null, 2)
      const serviceWorker = swTemplate
        .replace('__BUILD_HASH__', buildHash)
        .replace('__PRECACHE_ASSETS__', precache)
      await writeFile(swPath, serviceWorker)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), productionCsp(), serviceWorkerManifest()],
  test: {
    include: ['src/**/*.test.ts'],
  },
})
