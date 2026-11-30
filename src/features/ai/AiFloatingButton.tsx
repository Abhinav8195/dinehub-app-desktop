import { useEffect } from 'react'

export function AiFloatingButton() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        window.dispatchEvent(new CustomEvent('ai:toggle'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <button
      type="button"
      className="fixed bottom-4 right-4 z-50 rounded-full bg-primary px-4 py-3 text-sm text-primary-foreground shadow-lg"
      aria-label="Open AI Assistant"
      onClick={() => window.dispatchEvent(new CustomEvent('ai:toggle'))}
    >
      AI
    </button>
  )
}
