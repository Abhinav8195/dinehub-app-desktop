import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSelector } from 'react-redux'
import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Loader2, RefreshCw, Clock, CheckCircle, XCircle, AlertTriangle, RotateCcw,
  WifiOff, Wifi, Printer, Phone,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { connectSocket, onSocketEvent, onSocketConnectionState, getSocketConnectionState } from '@/lib/socket'
import { ordersApi } from '@/api/orders.api'
import { branchesApi } from '@/api/phase1.api'
import { useAuth } from '@/hooks/useAuth'
import type { RootState } from '@/store'
import type { PosOrder } from '@/api/types/pos.types'

const KITCHEN_STATUSES = ['pending', 'confirmed', 'preparing', 'ready']

const STATUS_LABEL: Record<string, string> = {
  pending: 'New',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  ready: 'Ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

const STATUS_VARIANT: Record<string, string> = {
  pending: 'secondary',
  confirmed: 'warning',
  preparing: 'warning',
  ready: 'success',
  completed: 'secondary',
  cancelled: 'destructive',
}

/** Backend-validated transitions (uppercase keys). */
const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['COMPLETED', 'CANCELLED'],
}

function normalizeStatus(status: string | undefined | null): string {
  return String(status ?? '').toUpperCase()
}

function statusColorClass(status: string) {
  const s = normalizeStatus(status)
  if (s === 'READY') return 'border-emerald-500/60 bg-emerald-500/10'
  if (s === 'PREPARING' || s === 'CONFIRMED') return 'border-amber-500/60 bg-amber-500/[0.08]'
  if (s === 'PENDING') return 'border-blue-500/60 bg-blue-500/10'
  if (s === 'COMPLETED') return 'border-emerald-900/20 bg-emerald-900/5'
  return 'border-white/10'
}

function getOrderLabel(order: PosOrder) {
  if (order.table?.label) return order.table.label
  if (order.table?.number != null) return `T-${order.table.number}`
  if (order.type === 'takeaway') return 'Takeaway'
  if (order.type === 'delivery') return 'Delivery'
  if (order.type === 'online') return 'Online'
  return 'Dine In'
}

function getElapsedMinutes(createdAt: string) {
  return Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000))
}

function formatElapsed(minutes: number) {
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h < 24) return m ? `${h}h ${m}m` : `${h}h`
  const d = Math.floor(h / 24)
  return `${d}d ${h % 24}h`
}

function shortOrderNote(instructions?: string | null) {
  if (!instructions?.trim()) return null
  const cleaned = instructions
    .split('·')
    .map((part) => part.trim())
    .filter((part) => part && !/^KOT/i.test(part) && !/^Guests?:/i.test(part) && !/^Waiter:/i.test(part))
    .join(' · ')
  return cleaned || null
}

export default function KDScreen() {
  const { user } = useAuth()
  const selectedBranchId = useSelector((state: RootState) => state.app.selectedBranchId)
  const tenantId = user?.tenant?.id ?? user?.tenantId ?? null

  const [viewBranchId, setViewBranchId] = useState<string | null>(selectedBranchId || null)
  const [socketConnected, setSocketConnected] = useState(getSocketConnectionState() === 'connected')
  const { data: branches = [] } = useQuery({
    queryKey: ['branches'],
    queryFn: branchesApi.list,
    enabled: Boolean(tenantId),
  })

  useEffect(() => {
    setViewBranchId(selectedBranchId || null)
  }, [selectedBranchId])

  const { data: initialOrders = [], isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['kds', 'orders', viewBranchId],
    queryFn: () =>
      ordersApi.list({
        branchId: viewBranchId || undefined,
        limit: 100,
      }).then((result) => result.orders),
    staleTime: 10_000,
    // Socket events are the fast path. Polling makes the KDS self-heal after a
    // missed event, reconnect, app sleep, or an older backend event name.
    refetchInterval: 15_000,
    refetchIntervalInBackground: true,
    enabled: Boolean(tenantId),
  })

  // Local queue mutated by socket events and status transitions.
  const [queue, setQueue] = useState<PosOrder[]>(initialOrders)

  useEffect(() => {
    setQueue(initialOrders.filter((o) => KITCHEN_STATUSES.includes(String(o.status).toLowerCase())))
  }, [initialOrders])

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      return ordersApi.updateStatus(id, status)
    },
    onSuccess: (order) => {
      setQueue((prev) => prev.map((o) => (o.id === order.id ? order : o)))
      toast.success(`Order ${order.orderNumber} → ${String(order.status).toLowerCase()}`)
      if (String(order.status).toUpperCase() === 'COMPLETED') {
        setQueue((prev) => prev.filter((o) => o.id !== order.id))
      }
    },
    onError: (err: Error) => toast.error(err.message || 'Failed to update order status'),
  })

  // --- Socket.io real-time -------------------------------------------------
  useEffect(() => {
    if (!tenantId) return

    let active = true
    const connect = async () => {
      try {
        await connectSocket(tenantId, viewBranchId || undefined)
      } catch (error) {
        console.warn('[KDS] socket connect failed', error)
      }
    }
    connect()

    const unsubState = onSocketConnectionState((state) => {
      if (!active) return
      setSocketConnected(state === 'connected')
      if (state === 'connected' && tenantId) {
        // Re-joins happen inside connectRealtime on connect.
      }
    })

    const addOrUpdateOrder = (payload: unknown, announce = false) => {
      if (!active) return
      const order = extractOrder(payload)
      if (!order) return
      if (!branchMatches(order, viewBranchId)) return
      setQueue((prev) => {
        if (!KITCHEN_STATUSES.includes(String(order.status).toLowerCase())) return prev
        if (prev.some((o) => o.id === order.id)) {
          return prev.map((existing) => existing.id === order.id ? order : existing)
        }
        return [order, ...prev]
      })
      if (announce) toast.success(`New order ${order.orderNumber}`)
    }

    const unsubNewOrder = onSocketEvent('new_order', (payload) => addOrUpdateOrder(payload, true))
    const unsubNewKitchenOrder = onSocketEvent('new_kitchen_order', (payload) => addOrUpdateOrder(payload, true))
    const unsubOrderUpdated = onSocketEvent('order_updated', (payload) => addOrUpdateOrder(payload))

    const unsubStatusUpdated = onSocketEvent('order_status_updated', (payload: unknown) => {
      if (!active) return
      const order = extractOrder(payload)
      if (!order) return
      if (!branchMatches(order, viewBranchId)) return
      setQueue((prev) =>
        prev.map((o) => (o.id === order.id ? order : o)).filter((o) => o.id !== order.id || KITCHEN_STATUSES.includes(String(o.status).toLowerCase())),
      )
    })

    const unsubKotUpdated = onSocketEvent('kitchen_order_updated', (payload: unknown) => {
      if (!active) return
      const order = extractOrder(payload)
      if (!order) return
      if (!branchMatches(order, viewBranchId)) return
      setQueue((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, items: order.items ?? o.items, updatedAt: order.updatedAt } : o)),
      )
    })

    return () => {
      active = false
      unsubState()
      unsubNewOrder()
      unsubNewKitchenOrder()
      unsubOrderUpdated()
      unsubStatusUpdated()
      unsubKotUpdated()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, viewBranchId])

  useEffect(() => {
    return () => {
      // Keep socket alive across route navigation within the app; disconnected
      // explicitly when the KDS window closes via the main process.
    }
  }, [])

  const filteredQueue = useMemo(() => {
    return queue.filter((o) => KITCHEN_STATUSES.includes(String(o.status).toLowerCase()))
  }, [queue])

  const counts = useMemo(() => ({
    all: filteredQueue.length,
    preparing: filteredQueue.filter((o) => ['pending', 'confirmed', 'preparing'].includes(String(o.status).toLowerCase())).length,
    ready: filteredQueue.filter((o) => String(o.status).toLowerCase() === 'ready').length,
  }), [filteredQueue])

  const handleTransition = (order: PosOrder, target: string) => {
    const current = normalizeStatus(order.status)
    const allowed = ALLOWED_TRANSITIONS[current] ?? []
    if (!allowed.includes(target)) {
      toast.error(`Cannot transition ${order.orderNumber} from ${order.status} to ${target}`)
      return
    }
    statusMutation.mutate({ id: order.id, status: target })
  }

  const handleRefresh = () => void refetch()

  const branchOptions = useMemo(() => {
    const list = branches.length ? branches : [{ id: 'all', name: 'All Branches' }]
    return list
  }, [branches])

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0f1218] text-white">
      {!socketConnected && (
        <div className="shrink-0 flex items-center justify-center gap-2 border-b border-white/10 px-4 py-2 bg-red-900/20 text-red-300 text-xs font-medium">
          <WifiOff className="h-4 w-4" /> KDS offline — reconnecting to kitchen events…
        </div>
      )}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-primary/20 flex items-center justify-center text-primary">
              <Printer className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-tight">Kitchen Display</h1>
              <p className="text-[10px] text-white/45">KDS · {tenantId ? `tenant: ${tenantId}` : 'no tenant'} · live queue</p>
            </div>
          </div>
          {branchOptions.length > 1 && (
            <Select value={viewBranchId ?? 'all'} onValueChange={(id) => setViewBranchId(id === 'all' ? null : id)} disabled={statusMutation.isPending}>
              <SelectTrigger className="w-[150px] text-[10px] border-white/20 bg-transparent text-white">
                <SelectValue>{branchOptions.find((b) => b.id === viewBranchId)?.name || 'All Branches'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Branches</SelectItem>
                {branchOptions.map((b) => (
                  <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
            socketConnected ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-500/30' : 'bg-rose-900/30 text-rose-300 border border-rose-500/30'
          }`}>
            {socketConnected ? <Wifi className="h-3 w-3" /> : <RotateCcw className="h-3 w-3 animate-spin" />}
            {socketConnected ? 'Live' : 'Reconnecting'}
          </span>
          <Button type="button" variant="outline" size="sm" disabled={isFetching} onClick={handleRefresh} className="border-white/15 bg-transparent text-[10px] text-white hover:bg-white/10">
            <RefreshCw className={cn('mr-1 h-3 w-3', isFetching && 'animate-spin')} />
            Refresh
          </Button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3 text-xs font-semibold text-white/60">
            <div className="flex items-center gap-1"><span className="w-6 text-center">{counts.all}</span> <span className="text-white/40">active</span></div>
            <div className="flex items-center gap-1"><span className="w-6 text-center text-amber-400">{counts.preparing}</span> <span className="text-white/40">prep</span></div>
            <div className="flex items-center gap-1"><span className="w-6 text-center text-emerald-400">{counts.ready}</span> <span className="text-white/40">ready</span></div>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-white/50">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading kitchen queue…
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20 text-center text-white/55">
            <AlertTriangle className="h-8 w-8 text-amber-400" />
            <p className="text-sm font-medium text-white/80">Could not load the kitchen queue</p>
            <p className="max-w-md text-xs">{error instanceof Error ? error.message : 'Please check the connection and try again.'}</p>
            <Button type="button" size="sm" variant="outline" onClick={handleRefresh} className="border-white/15 bg-transparent text-white hover:bg-white/10">
              <RefreshCw className="mr-1 h-3.5 w-3.5" /> Try again
            </Button>
          </div>
        ) : filteredQueue.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20 text-white/45">
            <div className="h-16 w-16 rounded-full border border-white/10 flex items-center justify-center">
              <Phone className="h-8 w-8" />
            </div>
            <p className="text-sm font-medium">No active orders</p>
            <p className="text-xs">New KOT tickets appear here in real time</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {filteredQueue.map((order) => {
              const elapsed = getElapsedMinutes(order.createdAt)
              const isHighPriority = elapsed >= 10
              const isReady = order.status === 'ready'
              const isPending = order.status === 'pending' || order.status === 'confirmed'
              const isUpdating = statusMutation.isPending && statusMutation.variables?.id === order.id
              const note = shortOrderNote(order.instructions)
              const current = normalizeStatus(order.status)

              return (
                <div
                  key={order.id}
                  className={cn(
                    'flex flex-col overflow-hidden rounded-xl border bg-white/[0.04] shadow-sm',
                    statusColorClass(order.status),
                  )}
                >
                  <div className="flex items-start justify-between gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold leading-none tracking-tight">{order.orderNumber}</p>
                      <p className="mt-1 truncate text-[10px] text-white/55">
                        {getOrderLabel(order)}
                        {order.customer?.name ? ` · ${order.customer.name}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {isHighPriority && !isReady && <AlertTriangle className="h-3 w-3 text-rose-300" />}
                      <span
                        className={cn(
                          'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                          isReady ? 'bg-emerald-500/20 text-emerald-200' : isHighPriority ? 'bg-rose-500/20 text-rose-200' : 'bg-blue-500/15 text-blue-200',
                        )}
                      >
                        <Clock className="h-2.5 w-2.5" />
                        {formatElapsed(elapsed)}
                      </span>
                    </div>
                  </div>

                  <ul className="flex-1 space-y-1 px-3 py-2">
                    {order.items.map((item) => {
                      const mods = (item.modifiers || []).map((mod) => mod.name).join(', ')
                      return (
                        <li key={item.id} className="rounded-md bg-black/25 px-2 py-1">
                          <p className="text-[12px] font-semibold leading-snug">
                            <span className="mr-1 tabular-nums text-primary">{item.quantity}×</span>
                            {item.name}
                            {item.variantName ? (
                              <span className="font-medium text-white/50"> · {item.variantName}</span>
                            ) : null}
                          </p>
                          {mods ? <p className="mt-0.5 text-[10px] leading-tight text-white/45">{mods}</p> : null}
                          {item.notes?.trim() ? (
                            <p className="mt-0.5 text-[10px] font-medium leading-tight text-amber-300">
                              {item.notes.trim()}
                            </p>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>

                  {note && (
                    <p className="mx-3 mb-2 rounded border border-amber-400/20 bg-amber-400/10 px-2 py-1 text-[10px] leading-snug text-amber-100">
                      {note}
                    </p>
                  )}

                  <div className="mt-auto flex items-center justify-between gap-1 border-t border-white/5 px-3 py-2.5">
                    <Badge variant={isReady ? 'success' : isPending ? 'secondary' : 'warning'} className="h-4 px-1.5 text-[9px] capitalize">
                      {STATUS_LABEL[current] || order.status}
                    </Badge>
                    <div className="flex gap-1">
                      {isReady ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            className="h-6 bg-emerald-500 px-2 text-[10px] hover:bg-emerald-400"
                            disabled={isUpdating}
                            onClick={() => handleTransition(order, 'COMPLETED')}
                          >
                            {isUpdating ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Done'}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-1.5 text-[10px] text-white/60 hover:bg-white/10 hover:text-white"
                            disabled={isUpdating}
                            onClick={() => handleTransition(order, 'CANCELLED')}
                            title="Cancel"
                          >
                            <XCircle className="h-3 w-3" />
                          </Button>
                        </>
                      ) : (
                        <>
                          {current === 'PENDING' ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-6 px-1.5 text-[10px] text-white/60 hover:bg-white/10 hover:text-white"
                                disabled={isUpdating}
                                onClick={() => handleTransition(order, 'CANCELLED')}
                                title="Cancel"
                              >
                                <XCircle className="h-3 w-3" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-6 bg-blue-500 px-2 text-[10px] font-semibold text-white hover:bg-blue-400"
                                disabled={isUpdating}
                                onClick={() => handleTransition(order, 'CONFIRMED')}
                              >
                                Confirm
                              </Button>
                            </>
                          ) : current === 'CONFIRMED' ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-6 px-1.5 text-[10px] text-white/60 hover:bg-white/10 hover:text-white"
                                disabled={isUpdating}
                                onClick={() => handleTransition(order, 'CANCELLED')}
                                title="Cancel"
                              >
                                <XCircle className="h-3 w-3" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-6 bg-amber-400 px-2 text-[10px] font-semibold text-black hover:bg-amber-300"
                                disabled={isUpdating}
                                onClick={() => handleTransition(order, 'PREPARING')}
                              >
                                Start Prep
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-6 px-1.5 text-[10px] text-white/60 hover:bg-white/10 hover:text-white"
                                disabled={isUpdating}
                                onClick={() => handleTransition(order, 'CANCELLED')}
                                title="Cancel"
                              >
                                <XCircle className="h-3 w-3" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-6 bg-emerald-500 px-2 text-[10px] hover:bg-emerald-400"
                                disabled={isUpdating}
                                onClick={() => handleTransition(order, 'READY')}
                              >
                                <CheckCircle className="mr-0.5 h-3 w-3" /> Ready
                              </Button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

function extractOrder(payload: unknown): PosOrder | null {
  if (!payload || typeof payload !== 'object') return null
  const p = payload as Record<string, unknown>
  // Different DiningHub deployments use direct, order, data, or
  // kitchenOrder envelopes for the same realtime event.
  const data = p.data && typeof p.data === 'object' ? p.data as Record<string, unknown> : null
  const order = (p.order ?? p.kitchenOrder ?? data?.order ?? data ?? p) as Record<string, unknown>
  if (!order || typeof order !== 'object' || !order.id || !order.orderNumber) return null
  return order as PosOrder
}

function branchMatches(order: PosOrder, branchId: string | null): boolean {
  if (!branchId) return true
  return String(order.branchId ?? '') === String(branchId) || String(order.branch?.id ?? '') === String(branchId)
}
