import { useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import type { RootState } from '@/store'
import { aiApi, type AiConversationSummary, type AiSuggestedQuestion, type AiUsageLimits } from './ai.api'
import { answerFromRestaurantData, questionKind } from './restaurant-answer'
import { useAuth } from '@/hooks/useAuth'

type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string; data?: Record<string, unknown> | null }

function textValue(value: unknown) {
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  return ''
}

function VerifiedReport({ data }: { data?: Record<string, unknown> | null }) {
  if (!data) return null
  const items = Array.isArray(data.items)
    ? data.items.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    : []
  const preview = data.preview && typeof data.preview === 'object' ? data.preview as Record<string, unknown> : null
  return (
    <div className="mt-2 space-y-1 border-t pt-2 text-xs">
      {typeof data.totalRevenue === 'number' && <p>Revenue {data.totalRevenue}</p>}
      {typeof data.orderCount === 'number' && <p>Orders {data.orderCount}</p>}
      {typeof data.averageOrderValue === 'number' && <p>Average order {data.averageOrderValue}</p>}
      {typeof data.ticketNumber === 'string' && <p>Ticket {data.ticketNumber}</p>}
      {preview && <p>Draft: {textValue(preview.subject)}. Confirm it in your next message before a ticket is created.</p>}
      {items.length > 0 && (
        <table className="w-full text-left">
          <tbody>
            {items.slice(0, 8).map((item, index) => (
              <tr key={`${textValue(item.name)}-${index}`}>
                <td>{textValue(item.name)}</td>
                <td>{textValue(item.quantity ?? item.currentQuantity ?? item.status)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export function AiChatPanel({ full = false }: { full?: boolean }) {
  const { user } = useAuth()
  const branchId = useSelector((state: RootState) => state.app.selectedBranchId)
  const seenUser = useRef<string | null>(null)
  const [open, setOpen] = useState(full)
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  const [usage, setUsage] = useState<AiUsageLimits | null>(null)
  const [suggestions, setSuggestions] = useState<AiSuggestedQuestion[]>([])
  const [conversations, setConversations] = useState<AiConversationSummary[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState(() => sessionStorage.getItem('dinehub-ai-draft') ?? '')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const [lastMessage, setLastMessage] = useState('')

  useEffect(() => {
    const onToggle = () => setOpen((value) => !value)
    const onOnline = () => setOnline(true)
    const onOffline = () => setOnline(false)
    window.addEventListener('ai:toggle', onToggle)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('ai:toggle', onToggle)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  useEffect(() => {
    sessionStorage.setItem('dinehub-ai-draft', draft)
  }, [draft])

  useEffect(() => {
    const next = user?.id ?? null
    if (seenUser.current && seenUser.current !== next) {
      setMessages([])
      setConversationId(null)
      setDraft('')
      sessionStorage.removeItem('dinehub-ai-draft')
    }
    seenUser.current = next
  }, [user?.id])

  useEffect(() => {
    if (!open || !online) return
    aiApi.usage().then(setUsage).catch(() => setUsage({ enabled: false, quota: null, remaining: null, resetAt: null, message: 'AI availability could not be verified' }))
    aiApi.suggestions().then((result) => setSuggestions(result.questions)).catch(() => setSuggestions([]))
    aiApi.conversations().then(setConversations).catch(() => setConversations([]))
  }, [open, online, user?.id])

  async function send(text: string) {
    const message = text.trim()
    if (!message || pending) return
    setLastMessage(message)
    if (!online) {
      setError('AI is unavailable while offline. Your draft is kept on this screen only.')
      return
    }
    setError('')
    setPending(true)
    setShowHistory(false)
    setMessages((current) => [...current, { id: crypto.randomUUID(), role: 'user', content: message }])
    setDraft('')
    try {
      if (questionKind(message)) {
        const grounded = await answerFromRestaurantData(message, branchId || undefined)
        if (grounded) {
          setMessages((current) => [...current, { id: crypto.randomUUID(), role: 'assistant', content: grounded.answer, data: grounded.data }])
          return
        }
      }
      const result = await aiApi.chat({ message, conversationId: conversationId ?? undefined })
      const unavailable = /temporarily unavailable|not configured|invalid response|empty response/i.test(result.answer)
      if (!unavailable) {
        setConversationId(result.conversationId)
        setMessages((current) => [...current, { id: crypto.randomUUID(), role: 'assistant', content: result.answer, data: result.data }])
        return
      }
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: 'assistant', content: 'I can answer sales, attendance, stock, and kitchen orders from your restaurant records. Ask one of those.' }])
    } catch (err) {
      const text = err instanceof Error ? err.message : 'The assistant request failed.'
      if (questionKind(message)) {
        setError(text)
      }
      setMessages((current) => [...current, {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: questionKind(message) ? text : 'I can answer sales, attendance, stock, and kitchen orders from your restaurant records. Ask one of those.',
      }])
    } finally {
      setPending(false)
    }
  }

  if (!full && !open) return null

  return (
    <aside className={full ? 'flex h-full min-h-0 flex-1 flex-col bg-white' : 'fixed bottom-24 right-4 top-20 z-40 flex w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl'} aria-label="AI assistant">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <div>
          <strong className="text-sm">AI Assistant</strong>
          <p className="text-xs text-neutral-500">{online ? usage?.message ?? 'Checking availability' : 'Offline — live answers are paused'}</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="rounded-full border px-2 py-1 text-xs" onClick={() => setShowHistory((value) => !value)}>History</button>
          <button type="button" className="rounded-full border px-2 py-1 text-xs" onClick={() => { setConversationId(null); setMessages([]); setError('') }}>New</button>
          {!full && <button type="button" className="text-sm" onClick={() => setOpen(false)}>Close</button>}
        </div>
      </header>
      {showHistory && (
        <div className="max-h-36 overflow-auto border-b bg-neutral-50 p-2">
          {conversations.length === 0 && <p className="px-2 text-xs text-neutral-500">No earlier chats</p>}
          {conversations.map((item) => (
            <button key={item.id} type="button" className="mb-1 block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-white" onClick={() => {
              setConversationId(item.id)
              setShowHistory(false)
              aiApi.conversation(item.id).then((row) => setMessages(row.messages.filter((entry) => entry.content && (entry.role === 'user' || entry.role === 'assistant')).map((entry) => ({ id: entry.id, role: entry.role as 'user' | 'assistant', content: entry.content ?? '', data: entry.structuredData ?? null })))).catch(() => setError('That conversation could not be loaded'))
            }}>{item.title || 'Untitled'}</button>
          ))}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto bg-neutral-50 p-3">
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {suggestions.map((item) => (
              <button key={item.label} type="button" className="rounded-full border bg-white px-3 py-1 text-left text-xs" onClick={() => send(item.label)}>{item.label}</button>
            ))}
          </div>
        )}
        {messages.map((item) => (
          <div key={item.id} className={item.role === 'user' ? 'ml-10 rounded-2xl rounded-br-md bg-amber-100 px-3 py-2 text-sm' : 'mr-6 rounded-2xl rounded-bl-md bg-white px-3 py-2 text-sm whitespace-pre-wrap shadow-sm'}>
            {item.content}
            <VerifiedReport data={item.data} />
            {item.role === 'assistant' && <button type="button" className="mt-1 block text-xs text-neutral-500 underline" onClick={() => navigator.clipboard?.writeText(item.content)}>Copy</button>}
          </div>
        ))}
        {pending && <p className="text-sm text-neutral-500">Checking today’s verified sales…</p>}
      </div>
      {error && (
        <div className="flex items-center justify-between gap-2 border-t bg-red-50 px-3 py-2 text-xs text-red-700">
          <span>{error}</span>
          <button type="button" className="rounded-full bg-white px-2 py-1" onClick={() => lastMessage && send(lastMessage)}>Retry</button>
        </div>
      )}
      <form className="flex gap-2 border-t bg-white p-3" onSubmit={(event) => { event.preventDefault(); void send(draft) }}>
        <input className="min-w-0 flex-1 rounded-full border px-3 py-2 text-sm outline-none focus:border-amber-400" value={draft} maxLength={1200} aria-label="Message" placeholder="Ask about sales, stock, or KOT" disabled={!online || pending || usage?.enabled === false} onChange={(event) => setDraft(event.target.value)} />
        <button className="rounded-full bg-amber-400 px-4 text-sm font-semibold text-neutral-900 disabled:opacity-50" type="submit" disabled={!online || pending || usage?.enabled === false}>Send</button>
      </form>
    </aside>
  )
}
