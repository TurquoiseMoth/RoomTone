import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

let pageErrors: Error[] = []

test.beforeEach(({ page }) => {
  pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error))
})

test.afterEach(() => {
  expect(pageErrors).toEqual([])
})

async function openApp(page: Page) {
  await page.goto('/')
  await expect(page.getByText('ROOMTONE', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'START CAPTURE' })).toBeVisible()
}

async function startCapture(page: Page) {
  await page.getByRole('button', { name: 'START CAPTURE' }).click()
  await expect(
    page.getByRole('status', { name: 'Audio engine status: ACTIVE' })
  ).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.sample-rate-tag')).toContainText(/\d+ Hz/)
}

test('starts, pauses, resumes and changes FFT size while capture is active', async ({ page }) => {
  await openApp(page)
  await startCapture(page)

  await page.getByRole('button', { name: 'Pause audio capture' }).click()
  await expect(page.getByRole('status', { name: 'Audio engine status: PAUSED' })).toBeVisible()

  await page.getByRole('button', { name: 'Resume audio capture' }).click()
  await expect(page.getByRole('status', { name: 'Audio engine status: ACTIVE' })).toBeVisible()

  await page.getByTitle('Analysis settings & display options').click()
  await page.locator('#fft-resolution').selectOption('4096')
  await expect(page.getByRole('dialog', { name: /ANALYSIS CONTROLS & SETTINGS/ })).toBeVisible()
  await page.getByRole('button', { name: 'Close analysis settings' }).click()

  await expect(page.getByRole('status', { name: 'Audio engine status: ACTIVE' })).toBeVisible()
  await expect(page.locator('.sample-rate-tag')).toContainText(/\d+ Hz/)
})

test('records, saves, reloads and exports a session', async ({ page }) => {
  await openApp(page)
  await startCapture(page)

  await page.getByRole('button', { name: 'SESSIONS', exact: true }).click()
  await page.getByRole('button', { name: 'START RECORDING SESSION' }).click()
  await expect(page.getByRole('button', { name: /STOP RECORDING/ })).toBeVisible()

  await page.getByRole('button', { name: 'MULTI-VIEW', exact: true }).click()
  const recordingBadge = page.getByRole('button', {
    name: 'Session recording in progress. Open sessions view.',
  })
  await expect(recordingBadge).toContainText(/REC \d+\.\ds/)
  await recordingBadge.click()
  await expect(page.getByText(/SAVED SESSIONS & DATA EXPORT/)).toBeVisible()

  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: /STOP RECORDING/ }).click()
  await expect(page.getByText(/SAVED SESSIONS \(1\)/)).toBeVisible()
  await expect(page.locator('.session-card-item')).toHaveCount(1)
  await expect(page.locator('.session-card-item')).toContainText('Room Tone Session')

  const downloadPromise = page.waitForEvent('download')
  await page.locator('.session-card-item').getByRole('button', { name: 'JSON' }).click()
  const download = await downloadPromise
  const downloadPath = await download.path()
  expect(downloadPath).not.toBeNull()
  if (downloadPath) {
    const payload = JSON.parse(readFileSync(downloadPath, 'utf8')) as {
      name: string
      timeline: unknown[]
      events: unknown[]
    }
    expect(payload.name).toBe('Room Tone Session')
    expect(Array.isArray(payload.timeline)).toBe(true)
    expect(Array.isArray(payload.events)).toBe(true)
  }

  await page.reload()
  await page.getByRole('button', { name: 'SESSIONS', exact: true }).click()
  await expect(page.locator('.session-card-item')).toHaveCount(1)
  await expect(page.getByText(/SAVED SESSIONS \(1\)/)).toBeVisible()

  await page.locator('.session-card-item').getByRole('button', { name: 'RENAME' }).click()
  await expect(page.getByRole('dialog', { name: 'RENAME SESSION' })).toBeVisible()
  await page.locator('#session-rename-input').fill('Renamed Room')
  await page.getByRole('button', { name: 'SAVE NAME' }).click()
  await expect(page.locator('.session-card-item')).toContainText('Renamed Room')

  await page.locator('.session-card-item').getByRole('button', { name: 'DEL' }).click()
  await expect(page.getByRole('dialog', { name: 'DELETE SESSION' })).toBeVisible()
  await page.getByRole('button', { name: 'CANCEL' }).click()
  await expect(page.locator('.session-card-item')).toHaveCount(1)

  await page.locator('.session-card-item').getByRole('button', { name: 'DEL' }).click()
  await page.getByRole('button', { name: 'DELETE SESSION' }).click()
  await expect(page.locator('.session-card-item')).toHaveCount(0)
  await expect(page.getByText(/SAVED SESSIONS \(0\)/)).toBeVisible()
})

test('records and exports opt-in raw audio without embedding it in JSON', async ({ page }) => {
  await openApp(page)
  await startCapture(page)
  await page.getByRole('button', { name: 'SESSIONS', exact: true }).click()
  await page.getByRole('checkbox', { name: /Raw Audio/ }).check()
  await page.getByRole('button', { name: 'START RECORDING SESSION' }).click()
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: /STOP RECORDING/ }).click()

  const audioButton = page.locator('.session-card-item').getByRole('button', { name: 'AUDIO' })
  await expect(audioButton).toBeVisible()
  const audioDownloadPromise = page.waitForEvent('download')
  await audioButton.click()
  const audioDownload = await audioDownloadPromise
  const audioPath = await audioDownload.path()
  expect(audioPath).not.toBeNull()
  if (audioPath) {
    expect(readFileSync(audioPath).byteLength).toBeGreaterThan(0)
  }

  const jsonDownloadPromise = page.waitForEvent('download')
  await page.locator('.session-card-item').getByRole('button', { name: 'JSON' }).click()
  const jsonDownload = await jsonDownloadPromise
  const jsonPath = await jsonDownload.path()
  expect(jsonPath).not.toBeNull()
  if (jsonPath) {
    const payload = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      audioBlob?: unknown
      audioIncluded: boolean
      audioMimeType?: string
    }
    expect(payload.audioBlob).toBeUndefined()
    expect(payload.audioIncluded).toBe(false)
    expect(payload.audioMimeType).toMatch(/^audio\//)
  }
})

test('saves the active session when master stop ends capture', async ({ page }) => {
  await openApp(page)
  await startCapture(page)
  await page.getByRole('button', { name: 'SESSIONS', exact: true }).click()
  await page.getByRole('button', { name: 'START RECORDING SESSION' }).click()
  await page.waitForTimeout(800)

  await page.getByRole('button', { name: 'STOP CAPTURE' }).click()
  await expect(page.getByRole('status', { name: 'Audio engine status: STANDBY' })).toBeVisible()
  await expect(page.locator('.session-card-item')).toHaveCount(1)
  await expect(page.getByText(/SAVED SESSIONS \(1\)/)).toBeVisible()
})

test('reports a disconnected input track and leaves the active state', async ({ page }) => {
  await page.addInitScript(() => {
    const mediaDevices = navigator.mediaDevices
    const original = mediaDevices.getUserMedia.bind(mediaDevices)
    Object.defineProperty(mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async (constraints: MediaStreamConstraints) => {
        const stream = await original(constraints)
        ;(window as unknown as { __roomtoneTestStream?: MediaStream }).__roomtoneTestStream =
          stream
        return stream
      },
    })
  })

  await openApp(page)
  await startCapture(page)
  await page.evaluate(() => {
    const stream = (window as unknown as { __roomtoneTestStream?: MediaStream })
      .__roomtoneTestStream
    stream?.getAudioTracks()[0]?.dispatchEvent(new Event('ended'))
  })

  await expect(page.getByRole('status', { name: 'Audio engine status: ERROR' })).toBeVisible()
  await expect(page.locator('.error-message-text')).toContainText(
    'Audio device was disconnected.'
  )
})

test('reports microphone denial without entering the active state', async ({ page }) => {
  await page.addInitScript(() => {
    if (!navigator.mediaDevices) return
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
    })
  })

  await openApp(page)
  await page.getByRole('button', { name: 'START CAPTURE' }).click()
  await expect(page.locator('.error-message-text')).toContainText(
    'Microphone permission was denied. Allow microphone access'
  )
  await expect(page.getByRole('status', { name: 'Audio engine status: ERROR' })).toBeVisible()
})

test('loads its cached build assets and the shell while offline', async ({ page, context }) => {
  await openApp(page)

  const cachedPaths = await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true })
      })
    }

    const paths: string[] = []
    for (const cacheName of await caches.keys()) {
      const cache = await caches.open(cacheName)
      for (const request of await cache.keys()) {
        paths.push(new URL(request.url).pathname)
      }
    }
    return paths
  })

  expect(cachedPaths).toContain('/index.html')
  expect(cachedPaths.some((path) => /^\/assets\/.*\.js$/.test(path))).toBe(true)
  expect(cachedPaths.some((path) => /^\/assets\/.*\.css$/.test(path))).toBe(true)

  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('ROOMTONE', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'START CAPTURE' })).toBeVisible()
})

test('keeps active controls reachable without horizontal overflow at four widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  await startCapture(page)

  for (const width of [390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(
      page.getByRole('status', { name: 'Audio engine status: ACTIVE' })
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'STOP CAPTURE' })).toBeVisible()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(1)
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'SESSIONS', exact: true }).click()
  await expect(page.getByRole('button', { name: 'START RECORDING SESSION' })).toBeVisible()
  const sessionsOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(sessionsOverflow).toBeLessThanOrEqual(1)
})

test('persists view mode and analysis settings across page reload', async ({ page }) => {
  await openApp(page)

  // Switch to Spectrum view
  await page.getByRole('button', { name: 'SPECTRUM', exact: true }).click()
  await expect(page.locator('.spectrum-panel')).toBeVisible()

  // Open settings and change FFT resolution to 1024
  await page.getByTitle('Analysis settings & display options').click()
  await page.locator('#fft-resolution').selectOption('1024')
  await page.getByRole('button', { name: 'Close analysis settings' }).click()

  // Reload the page
  await page.reload()

  // View mode SPECTRUM should still be active
  await expect(page.locator('.spectrum-panel')).toBeVisible()

  // Settings should still have FFT resolution 1024
  await page.getByTitle('Analysis settings & display options').click()
  await expect(page.locator('#fft-resolution')).toHaveValue('1024')
  await page.getByRole('button', { name: 'Close analysis settings' }).click()
})

test('runs a guided scan and supports cancellation', async ({ page }) => {
  await openApp(page)
  await startCapture(page)

  await page.getByRole('button', { name: 'SESSIONS', exact: true }).click()
  await page.locator('.guided-duration-select').selectOption('30')
  await page.getByRole('button', { name: 'GUIDED SCAN' }).click()

  // Guided scan banner should be visible
  await expect(page.locator('.guided-scan-banner')).toBeVisible()
  await expect(page.locator('.guided-scan-banner')).toContainText('GUIDED SCAN')

  // Cancel the scan
  await page.getByRole('button', { name: 'CANCEL SCAN' }).click()
  await expect(page.locator('.guided-scan-banner')).not.toBeVisible()
})

