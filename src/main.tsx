import { useState, useEffect, StrictMode } from 'react'
import { SplashScreen } from '@/components/brand/SplashScreen'
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { useSelector } from 'react-redux'
import type { RootState } from '@/store'
import { store } from '@/store'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/providers/AuthProvider'
import { AppErrorBoundary } from '@/components/AppErrorBoundary'
import { UpdateNotifier } from '@/components/updates/UpdateNotifier'
import App from './App'
import { UnsupportedEnvironment } from '@/components/UnsupportedEnvironment'
import './index.css'
import { installBrowserBridge } from '@/platform/browserBridge'

function showBootFailure(error: unknown) {
  const message = error instanceof Error ? `${error.message}\n\n${error.stack || ''}` : String(error)
  console.error('[DiningHub] boot failure', error)
  const root = document.getElementById('root')
  if (!root) return
  root.innerHTML = `<main style="min-height:100vh;display:grid;place-items:center;padding:24px;font-family:system-ui,sans-serif;background:#fff;color:#111">
    <div style="max-width:560px">
      <h1 style="font-size:20px;margin:0 0 8px">DiningHub failed to start</h1>
      <p style="margin:0 0 12px;color:#555">The window stayed blank because the app crashed while booting. Restart with <code>npm run dev</code>.</p>
      <pre style="white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:8px;font-size:12px;line-height:1.4">${message.replace(/[<>&]/g, (c) => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c] as string))}</pre>
    </div>
  </main>`
}

try {
  installBrowserBridge()
  applyDocumentTheme()
} catch (error) {
  showBootFailure(error)
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Longer cache + no remount refetch = snappier screen switches (POS still sets its own staleTime).
      staleTime: 60_000,
      gcTime: 10 * 60 * 1000,
      retry: (failureCount, error) => {
        const status = (error as { statusCode?: number } | null)?.statusCode
        if (status === 429 || status === 401 || status === 403) return false
        return failureCount < 1
      },
      networkMode: 'always',
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
    mutations: {
      networkMode: 'always',
      retry: 0,
    },
  },
})

let appliedDark: boolean | null = null

function applyDocumentTheme() {
  const darkMode = store.getState().app.darkMode
  document.documentElement.classList.toggle('dark', darkMode)
  document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light'
  if (appliedDark === darkMode) return
  appliedDark = darkMode
  window.electronAPI?.theme?.set?.(darkMode).catch(() => undefined)
}

function ThemedToaster() {
  const darkMode = useSelector((state: RootState) => state.app.darkMode)
  return <Toaster theme={darkMode ? 'dark' : 'light'} position="top-right" richColors closeButton />
}

function ThemeInitializer({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    applyDocumentTheme()
    const unsubscribe = store.subscribe(() => applyDocumentTheme())
    return unsubscribe
  }, [])
  return <>{children}</>
}

function AppBootstrap({ children }: { children: React.ReactNode }) {
  const [showSplash, setShowSplash] = useState(true)

  useEffect(() => {
    // Short branded splash — do not block the UI for a full second+.
    const timer = window.setTimeout(() => setShowSplash(false), 350)
    return () => window.clearTimeout(timer)
  }, [])

  if (showSplash) return <SplashScreen />
  return <>{children}</>
}

try {
  const application = window.electronAPI ? (
    <StrictMode>
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <AuthProvider>
              <ThemeInitializer>
                <AppErrorBoundary>
                  <AppBootstrap>
                    <UpdateNotifier />
                    <App />
                    <ThemedToaster />
                  </AppBootstrap>
                </AppErrorBoundary>
              </ThemeInitializer>
            </AuthProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </Provider>
    </StrictMode>
  ) : <UnsupportedEnvironment />

  const rootEl = document.getElementById('root')
  if (!rootEl) throw new Error('Missing #root element')
  createRoot(rootEl).render(application)
} catch (error) {
  showBootFailure(error)
}
