import { useCallback, useEffect, useRef, useState } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

interface ServiceWorkerRegistrationWithInstalling extends ServiceWorkerRegistration {
  installing: ServiceWorker | null
}

export interface PwaStatus {
  isSupported: boolean
  isOnline: boolean
  isOfflineReady: boolean
  isInstalled: boolean
  canInstall: boolean
  updateAvailable: boolean
  install: () => Promise<void>
  applyUpdate: () => void
}

function swSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}

export function usePwaStatus(): PwaStatus {
  const [isOnline, setIsOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  )
  const [isOfflineReady, setIsOfflineReady] = useState(false)
  const [isInstalled, setIsInstalled] = useState(
    typeof window !== 'undefined' &&
      window.matchMedia('(display-mode: standalone)').matches
  )
  const [canInstall, setCanInstall] = useState(false)
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null)
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null)
  const reloadOnControllerChangeRef = useRef(false)
  const isSupported = swSupported()

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  useEffect(() => {
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault()
      installPromptRef.current = event as BeforeInstallPromptEvent
      setCanInstall(true)
    }
    const handleInstalled = () => {
      installPromptRef.current = null
      setCanInstall(false)
      setIsInstalled(true)
    }
    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  useEffect(() => {
    if (!isSupported || !import.meta.env.PROD) return

    let disposed = false
    let updateInterval = 0

    const markWaiting = (registration: ServiceWorkerRegistration) => {
      if (registration.waiting && navigator.serviceWorker.controller) {
        setUpdateAvailable(true)
      }
    }

    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js')
        if (disposed) return
        registrationRef.current = registration
        markWaiting(registration)

        registration.addEventListener('updatefound', () => {
          const installing = (registration as ServiceWorkerRegistrationWithInstalling).installing
          if (!installing) return
          installing.addEventListener('statechange', () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              setUpdateAvailable(true)
            }
          })
        })

        updateInterval = window.setInterval(() => {
          void registration.update().catch(() => {})
        }, 60 * 60 * 1000)
      } catch {
        setIsOfflineReady(false)
      }
    }

    const handleControllerChange = () => {
      setIsOfflineReady(true)
      setUpdateAvailable(false)
      if (reloadOnControllerChangeRef.current) {
        reloadOnControllerChangeRef.current = false
        window.location.reload()
      }
    }

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
    navigator.serviceWorker
      .getRegistration()
      .then((existing) => {
        if (existing) {
          registrationRef.current = existing
          markWaiting(existing)
          if (existing.active) setIsOfflineReady(true)
        }
      })
      .catch(() => {})
    void register()

    return () => {
      disposed = true
      window.clearInterval(updateInterval)
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange)
    }
  }, [isSupported])

  const install = useCallback(async () => {
    const prompt = installPromptRef.current
    if (!prompt) return
    await prompt.prompt()
    const choice = await prompt.userChoice
    if (choice.outcome === 'accepted') {
      setCanInstall(false)
    }
    installPromptRef.current = null
  }, [])

  const applyUpdate = useCallback(() => {
    const waiting = registrationRef.current?.waiting
    if (waiting) {
      reloadOnControllerChangeRef.current = true
      waiting.postMessage({ type: 'SKIP_WAITING' })
      return
    }
    window.location.reload()
  }, [])

  return {
    isSupported,
    isOnline,
    isOfflineReady,
    isInstalled,
    canInstall,
    updateAvailable,
    install,
    applyUpdate,
  }
}
