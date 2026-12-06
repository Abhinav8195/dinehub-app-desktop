import { useCallback, useEffect, useState } from 'react'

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
  return physical.find((p) => p.name === name || p.displayName === name)
}

/** Polls OS printers via Electron; tracks POS bill + kitchen/KDS preferences separately. */
export function usePrinterStatus(pollMs = 15_000) {
  const [status, setStatus] = useState<PrinterStatus>('checking')
  const [printerName, setPrinterName] = useState<string | null>(null)
  const [printers, setPrinters] = useState<SystemPrinter[]>([])
  const [receiptPrinterName, setReceiptPrinterName] = useState<string | null>(null)
  const [kitchenPrinterName, setKitchenPrinterName] = useState<string | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      if (!window.electronAPI?.print?.getPrinters) {
        setPrinters([])
        setReceiptPrinterName(null)
        setKitchenPrinterName(null)
        setStatus('offline')
        setPrinterName(null)
        setLastError('Printer detection needs the DiningHub desktop app')
        return
      }

      const [list, preferred] = await Promise.all([detectPrinters(), readPreferredPair()])
      setPrinters(list)
      setReceiptPrinterName(preferred.receipt)
      setKitchenPrinterName(preferred.kitchen)
      setLastError(null)

      const physical = list.filter(isPhysicalPrinter)
      const receiptPrinter = findNamed(physical, preferred.receipt)
      const kitchenPrinter = findNamed(physical, preferred.kitchen)
      const fallback = physical.find((p) => p.isDefault) ?? physical[0]
      const active = receiptPrinter ?? kitchenPrinter ?? fallback

      if (preferred.receipt && !receiptPrinter) {
        setLastError(`POS bill printer "${preferred.receipt}" was not found. Select it again in the header.`)
      } else if (preferred.kitchen && !kitchenPrinter) {
        setLastError(`Kitchen/KDS printer "${preferred.kitchen}" was not found. Select it again in the header.`)
      }

      if (active) {
        setStatus('connected')
        setPrinterName(printerLabel(receiptPrinter ?? kitchenPrinter ?? active))
      } else {
        setStatus('offline')
        setPrinterName(null)
        if (!list.length) {
          setLastError('No printers found on this PC. Install the thermal printer driver first.')
        } else if (!physical.length) {
          setLastError('Only PDF / virtual printers found. Connect a real thermal printer.')
        }
      }
    } catch (error) {
      setStatus('offline')
      setPrinterName(null)
      setLastError(error instanceof Error ? error.message : 'Could not detect printers')
      throw error
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    const run = async () => {
      try {
        await refresh()
      } catch {
        // lastError already set
      }
      if (cancelled) return
    }

    void run()
    const timer = window.setInterval(() => void run(), pollMs)
    const onFocus = () => void run()
    window.addEventListener('focus', onFocus)

    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [pollMs, refresh])

  const setPreferredPrinter = useCallback(async (name: string | null, role: PrinterRole = 'receipt') => {
    try {
      if (!window.electronAPI?.print?.setPreferredPrinter) {
        throw new Error('Printer connect is only available in the DiningHub desktop app')
      }
      const saved = await window.electronAPI.print.setPreferredPrinter(name, role)
      if (role === 'kitchen') setKitchenPrinterName(saved)
      else setReceiptPrinterName(saved)
      setLastError(null)
      await refresh()
      return saved
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not save printer'
      setLastError(message)
      throw error instanceof Error ? error : new Error(message)
    }
  }, [refresh])

  return {
    status,
    printerName,
    preferredName: receiptPrinterName,
    receiptPrinterName,
    kitchenPrinterName,
    printers,
    physicalPrinters: printers.filter(isPhysicalPrinter),
    connected: status === 'connected',
    offline: status === 'offline',
    lastError,
    refresh,
    setPreferredPrinter,
  }
}
