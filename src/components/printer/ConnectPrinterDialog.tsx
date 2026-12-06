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
    lastError,
  } = usePrinterStatus(30_000)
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
    setReceiptSelected(receiptPrinterName || physicalPrinters[0]?.name || '')
    if (showKitchenPrinter) {
      setKitchenSelected(kitchenPrinterName || receiptPrinterName || physicalPrinters[0]?.name || '')
    }
  }, [open, receiptPrinterName, kitchenPrinterName, physicalPrinters, showKitchenPrinter])

  useEffect(() => {
    if (lastError) setError(lastError)
  }, [lastError])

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
      toast.success('Printer list refreshed')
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
      await setPreferredPrinter(receiptSelected, 'receipt')
      if (showKitchenPrinter && kitchenSelected) {
        await setPreferredPrinter(kitchenSelected, 'kitchen')
      }
      toast.success(
        showKitchenPrinter && kitchenSelected
          ? `Printers connected · Bill: ${receiptSelected} · Kitchen: ${kitchenSelected}`
          : `POS bill printer connected · ${receiptSelected}`,
      )
      onOpenChange(false)
    } catch (err) {
      const message = errorMessage(err, 'Could not connect printer')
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
      await printReceiptHtml(buildTestHtml(), { deviceName: receiptSelected, silent: true, role: 'receipt' })
      toast.success('Test print sent — check the POS bill thermal printer')
    } catch (err) {
      const message = errorMessage(err, 'Test print failed — check cable, power, and printer driver')
      setError(message)
      toast.error(message)
    } finally {
      setTesting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Printer className="h-5 w-5" />
            Connect printer
          </DialogTitle>
          <DialogDescription>
            {showKitchenPrinter
              ? 'Choose POS bill printer and kitchen/KDS printer for this PC.'
              : 'Choose the thermal printer used for POS bill / receipt prints.'}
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
            <Select value={receiptSelected} onValueChange={(value) => { setReceiptSelected(value); setError(null) }} disabled={!options.length}>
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
              <Select value={kitchenSelected} onValueChange={(value) => { setKitchenSelected(value); setError(null) }} disabled={!options.length}>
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
              <p className="text-xs text-muted-foreground">
                Shown because Kitchen / KDS is enabled for this restaurant.
              </p>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            {options.length
              ? `${options.length} physical printer${options.length === 1 ? '' : 's'} found on this PC`
              : 'No physical printer found. Install the thermal printer in Windows/macOS Printers settings, then click Refresh.'}
          </p>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={refreshing}>
            {refreshing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
            Refresh
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => void handleTest()} disabled={!receiptSelected || testing}>
              {testing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Printer className="mr-1.5 h-3.5 w-3.5" />}
              Test print
            </Button>
            <Button type="button" onClick={() => void handleConnect()} disabled={!receiptSelected || saving}>
              {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <PlugZap className="mr-1.5 h-3.5 w-3.5" />}
              Connect
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
