import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Loader2, PlugZap, Printer, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { buildReceiptHtml } from '@/lib/print/receipt'
import { printReceiptHtml } from '@/lib/print/print-jobs'
import { printerLabel, usePrinterStatus, type SystemPrinter } from '@/hooks/usePrinterStatus'
import { useFeatureAccess } from '@/hooks/useFeatureAccess'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

function buildTestHtml() {
  return buildReceiptHtml({
    orderNumber: 'TEST-PRINT',
    restaurant: { name: 'DiningHub', address: 'Printer connection test', phone: '' },
    items: [{ name: 'Test item', qty: 1, price: 1, amount: 1 }],
    subtotal: 1,
    total: 1,
    paymentMethod: 'TEST',
    footerText: 'If you can read this, the thermal printer is connected.',
    date: new Date(),
  })
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) return error.message
  if (typeof error === 'string' && error.trim()) return error
  return fallback
}

export function ConnectPrinterDialog({ open, onOpenChange }: Props) {
  const { hasFeature } = useFeatureAccess()
  const showKitchenPrinter = hasFeature('KOT_KITCHEN')
  const {
    physicalPrinters,
    receiptPrinterName,
    kitchenPrinterName,
    refresh,
    setPreferredPrinter,
    status,
  } = usePrinterStatus()
  const [receiptSelected, setReceiptSelected] = useState('')
  const [kitchenSelected, setKitchenSelected] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    void refresh().catch((err) => {
      setError(errorMessage(err, 'Could not load printers from this PC'))
    })
  }, [open, refresh])

  useEffect(() => {
    if (!open) return
    // Prefill from saved preference only — do not auto-pick OS default as "connected".
    setReceiptSelected(receiptPrinterName || '')
    setKitchenSelected(showKitchenPrinter ? (kitchenPrinterName || '') : '')
  }, [open, receiptPrinterName, kitchenPrinterName, showKitchenPrinter])

  const options = useMemo(() => {
    const byName = new Map<string, SystemPrinter>()
    for (const printer of physicalPrinters) {
      if (printer.name) byName.set(printer.name, printer)
    }
    return Array.from(byName.values())
  }, [physicalPrinters])

  const handleRefresh = async () => {
    setRefreshing(true)
    setError(null)
    try {
      await refresh()
    } catch (err) {
      const message = errorMessage(err, 'Could not refresh printers')
      setError(message)
      toast.error(message)
    } finally {
      setRefreshing(false)
    }
  }

  const handleConnect = async () => {
    if (!receiptSelected) {
      const message = 'Select a POS bill printer first'
      setError(message)
      toast.error(message)
      return
    }
    setSaving(true)
    setError(null)
    try {
      if (!window.electronAPI?.print?.setPreferredPrinter) {
        throw new Error('Printer connect is only available in the DiningHub desktop app')
      }
      const receiptChanged = receiptSelected !== (receiptPrinterName || '')
      const kitchenChanged = showKitchenPrinter
        && Boolean(kitchenSelected)
        && kitchenSelected !== (kitchenPrinterName || '')

      await setPreferredPrinter(receiptSelected, 'receipt')
      if (showKitchenPrinter && kitchenSelected) {
        await setPreferredPrinter(kitchenSelected, 'kitchen')
      }

      if (receiptChanged || kitchenChanged) {
        toast.success(
          showKitchenPrinter && kitchenSelected
            ? `Printer saved · Bill: ${receiptSelected}${kitchenSelected ? ` · Kitchen: ${kitchenSelected}` : ''}`
            : `POS bill printer saved · ${receiptSelected}`,
        )
      }
      onOpenChange(false)
    } catch (err) {
      const message = errorMessage(err, 'Could not connect printer')
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const handleDisconnect = async () => {
    setSaving(true)
    setError(null)
    try {
      await setPreferredPrinter(null, 'receipt')
      await setPreferredPrinter(null, 'kitchen')
      setReceiptSelected('')
      setKitchenSelected('')
      toast.success('Printer disconnected')
      onOpenChange(false)
    } catch (err) {
      const message = errorMessage(err, 'Could not disconnect printer')
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    if (!receiptSelected) {
      const message = 'Select a POS bill printer first'
      setError(message)
      toast.error(message)
      return
    }
    if (testing) return
    setTesting(true)
    setError(null)
    try {
      if (!window.electronAPI?.print?.receipt && !window.electronAPI?.printReceipt) {
        throw new Error('Printing is unavailable in this environment — open the desktop app')
      }
      await setPreferredPrinter(receiptSelected, 'receipt')
      if (showKitchenPrinter && kitchenSelected) {
        await setPreferredPrinter(kitchenSelected, 'kitchen')
      }
      // macOS uses CUPS/PDF under the hood — keep a hard cap so UI never sticks.
      await printReceiptHtml(buildTestHtml(), {
        deviceName: receiptSelected,
        silent: true,
        role: 'receipt',
        timeoutMs: 30_000,
      })
      toast.success('Test print sent — check the printer for paper output')
    } catch (err) {
      const message = errorMessage(
        err,
        'Test print failed. Printer may be offline — turn it ON, same Wi‑Fi as this Mac, then retry. (Epson driver not needed for HP AirPrint.)',
      )
      setError(message)
      toast.error(message)
    } finally {
      setTesting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setTesting(false)
          setSaving(false)
          setRefreshing(false)
        }
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Printer className="h-5 w-5" />
            Connect printer
          </DialogTitle>
          <DialogDescription>
            {showKitchenPrinter
              ? 'Save POS bill and kitchen printers. Printer must be ON and on the same Wi‑Fi — detected ≠ online.'
              : 'Save the POS bill printer. Printer must be ON and on the same Wi‑Fi — detected ≠ online.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {error && (
            <div className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          <div className="space-y-2">
            <Label>POS bill printer</Label>
            <Select value={receiptSelected || undefined} onValueChange={(value) => { setReceiptSelected(value); setError(null) }} disabled={!options.length}>
              <SelectTrigger aria-label="POS bill printer">
                <SelectValue placeholder={status === 'checking' ? 'Detecting printers…' : 'Select POS bill printer'} />
              </SelectTrigger>
              <SelectContent>
                {options.map((printer) => (
                  <SelectItem key={`receipt-${printer.name}`} value={printer.name!}>
                    {printerLabel(printer)}
                    {printer.isDefault ? ' (system default)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {showKitchenPrinter && (
            <div className="space-y-2">
              <Label>Kitchen / KDS printer</Label>
              <Select value={kitchenSelected || undefined} onValueChange={(value) => { setKitchenSelected(value); setError(null) }} disabled={!options.length}>
                <SelectTrigger aria-label="Kitchen KDS printer">
                  <SelectValue placeholder={status === 'checking' ? 'Detecting printers…' : 'Select kitchen printer'} />
                </SelectTrigger>
                <SelectContent>
                  {options.map((printer) => (
                    <SelectItem key={`kitchen-${printer.name}`} value={printer.name!}>
                      {printerLabel(printer)}
                      {printer.isDefault ? ' (system default)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            {options.length
              ? `${options.length} printer${options.length === 1 ? '' : 's'} available on this PC — select and Save to connect`
              : 'No physical printer found. Install the printer in Windows/macOS settings, then click Refresh.'}
          </p>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={refreshing}>
              {refreshing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
              Refresh
            </Button>
            {(receiptPrinterName || kitchenPrinterName) && (
              <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => void handleDisconnect()} disabled={saving}>
                Disconnect
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => void handleTest()} disabled={!receiptSelected || testing}>
              {testing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Printer className="mr-1.5 h-3.5 w-3.5" />}
              Test print
            </Button>
            <Button type="button" onClick={() => void handleConnect()} disabled={!receiptSelected || saving}>
              {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <PlugZap className="mr-1.5 h-3.5 w-3.5" />}
              Save
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
