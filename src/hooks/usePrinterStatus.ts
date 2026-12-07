import { useCallback, useSyncExternalStore } from 'react'
import type { PrinterMedia } from '@/lib/print/options'

export type PrinterStatus = 'checking' | 'connected' | 'offline'
export type PrinterRole = 'receipt' | 'kitchen'

export type SystemPrinter = {
  name?: string
  displayName?: string
  isDefault?: boolean
  status?: number | string
  preferred?: boolean
  preferredReceipt?: boolean
  preferredKitchen?: boolean
  media?: PrinterMedia
}

type PrinterSnapshot = {
  status: PrinterStatus
  printerName: string | null
  printers: SystemPrinter[]
  receiptPrinterName: string | null
  kitchenPrinterName: string | null
  lastError: string | null
  updatedAt: number
}

const VIRTUAL_PRINTER = /pdf|xps|onenote|fax|document\s*writer|print\s*to|microsoft\s*print|preview/i

export function isPhysicalPrinter(printer: SystemPrinter) {
  const name = `${printer.name ?? ''} ${printer.displayName ?? ''}`.trim()
  if (!name) return false
  return !VIRTUAL_PRINTER.test(name)
}

export function printerLabel(printer: SystemPrinter) {
  return printer.displayName || printer.name || 'Printer'
}

async function detectPrinters(): Promise<SystemPrinter[]> {
  const api = window.electronAPI
  if (!api?.print?.getPrinters) return []
  try {
    const list = await api.print.getPrinters()
    return Array.isArray(list) ? (list as SystemPrinter[]) : []
  } catch {
    return []
  }
}

async function readPreferredPair(): Promise<{ receipt: string | null; kitchen: string | null }> {
  try {
    if (window.electronAPI?.print?.getPreferredPrinters) {
      const pair = await window.electronAPI.print.getPreferredPrinters()
      return {
        receipt: pair?.receipt?.trim() || null,
        kitchen: pair?.kitchen?.trim() || null,
      }
    }
    const [receipt, kitchen] = await Promise.all([
      window.electronAPI?.print?.getPreferredPrinter?.('receipt'),
      window.electronAPI?.print?.getPreferredPrinter?.('kitchen'),
    ])
    return {
      receipt: receipt?.trim() || null,
      kitchen: kitchen?.trim() || null,
    }
  } catch {
    return { receipt: null, kitchen: null }
  }
}

function findNamed(physical: SystemPrinter[], name: string | null) {
  if (!name) return undefined
  const want = name.trim().toLowerCase()
  return physical.find((p) => {
    const n = (p.name || '').trim().toLowerCase()
    const d = (p.displayName || '').trim().toLowerCase()
    return n === want || d === want
  })
}

const listeners = new Set<() => void>()
let snapshot: PrinterSnapshot = {
  status: 'checking',
  printerName: null,
  printers: [],
  receiptPrinterName: null,
  kitchenPrinterName: null,
  lastError: null,
  updatedAt: 0,
}
let refreshInFlight: Promise<void> | null = null
let pollTimer: number | null = null
let subscriberCount = 0
const POLL_MS = 60_000

function emit() {
  for (const listener of listeners) listener()
}

function setSnapshot(next: Partial<PrinterSnapshot>) {
  snapshot = { ...snapshot, ...next, updatedAt: Date.now() }
  emit()
}

async function refreshPrinterStore(force = false): Promise<void> {
  if (refreshInFlight) return refreshInFlight
  if (!force && Date.now() - snapshot.updatedAt < 2_000) return

  refreshInFlight = (async () => {
    try {
      if (!window.electronAPI?.print?.getPrinters) {
        setSnapshot({
          printers: [],
          receiptPrinterName: null,
          kitchenPrinterName: null,
          status: 'offline',
          printerName: null,
          lastError: 'Printer detection needs the DiningHub desktop app',
        })
        return
      }

      const [list, preferred] = await Promise.all([detectPrinters(), readPreferredPair()])
      const physical = list.filter(isPhysicalPrinter)
      const receiptPrinter = findNamed(physical, preferred.receipt)
      const kitchenPrinter = findNamed(physical, preferred.kitchen)

      let lastError: string | null = null
      if (preferred.receipt && !receiptPrinter) {
        lastError = `Saved POS bill printer "${preferred.receipt}" was not found. Reconnect it.`
      } else if (preferred.kitchen && !kitchenPrinter) {
        lastError = `Saved kitchen printer "${preferred.kitchen}" was not found. Reconnect it.`
      }

      // Connected ONLY when user has explicitly saved a preferred printer that is still present.
      // Do NOT auto-claim the OS default printer as "connected".
      const explicitlyConnected = Boolean(receiptPrinter || kitchenPrinter)
      const labelPrinter = receiptPrinter ?? kitchenPrinter ?? null

      setSnapshot({
        printers: list,
        receiptPrinterName: preferred.receipt,
        kitchenPrinterName: preferred.kitchen,
        lastError,
        status: explicitlyConnected ? 'connected' : 'offline',
        printerName: labelPrinter ? printerLabel(labelPrinter) : null,
      })
    } catch (error) {
      setSnapshot({
        status: 'offline',
        printerName: null,
        lastError: error instanceof Error ? error.message : 'Could not detect printers',
      })
      throw error
    } finally {
      refreshInFlight = null
    }
  })()

  return refreshInFlight
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  subscriberCount += 1
  if (subscriberCount === 1) {
    void refreshPrinterStore(true)
    pollTimer = window.setInterval(() => {
      void refreshPrinterStore(true)
    }, POLL_MS)
    window.addEventListener('focus', onWindowFocus)
  }
  return () => {
    listeners.delete(listener)
    subscriberCount = Math.max(0, subscriberCount - 1)
    if (subscriberCount === 0) {
      if (pollTimer != null) window.clearInterval(pollTimer)
      pollTimer = null
      window.removeEventListener('focus', onWindowFocus)
    }
  }
}

function onWindowFocus() {
  void refreshPrinterStore(true)
}

function getSnapshot() {
  return snapshot
}

/** Shared printer status — one OS poll for the whole app, no fake auto-connect. */
export function usePrinterStatus(_pollMs = 60_000) {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  const refresh = useCallback(async () => {
    await refreshPrinterStore(true)
  }, [])

  const setPreferredPrinter = useCallback(async (name: string | null, role: PrinterRole = 'receipt', media?: PrinterMedia) => {
    if (!window.electronAPI?.print?.setPreferredPrinter) {
      throw new Error('Printer connect is only available in the DiningHub desktop app')
    }
    const current = role === 'kitchen' ? snapshot.kitchenPrinterName : snapshot.receiptPrinterName
    const next = name?.trim() || null
    // Avoid redundant writes/toasts when the same printer is already saved.
    if ((current || null) === next && media === undefined) {
      await refreshPrinterStore(true)
      return next
    }
    const saved = await window.electronAPI.print.setPreferredPrinter(name, role, media)
    await refreshPrinterStore(true)
    return saved
  }, [])

  return {
    status: state.status,
    printerName: state.printerName,
    preferredName: state.receiptPrinterName,
    receiptPrinterName: state.receiptPrinterName,
    kitchenPrinterName: state.kitchenPrinterName,
    printers: state.printers,
    physicalPrinters: state.printers.filter(isPhysicalPrinter),
    connected: state.status === 'connected',
    offline: state.status === 'offline',
    lastError: state.lastError,
    refresh,
    setPreferredPrinter,
  }
}
