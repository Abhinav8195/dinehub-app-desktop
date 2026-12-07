import { useState } from 'react'
import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { usePrinterStatus } from '@/hooks/usePrinterStatus'
import { useFeatureAccess } from '@/hooks/useFeatureAccess'
import { ConnectPrinterDialog } from './ConnectPrinterDialog'

/** Compact header control — opens printer popup instead of inline selects. */
export function HeaderPrinterSelects() {
  const [open, setOpen] = useState(false)
  const { hasFeature } = useFeatureAccess()
  const showKitchen = hasFeature('KOT_KITCHEN')
  const {
    status,
    connected,
    receiptPrinterName,
    kitchenPrinterName,
    printerName,
    lastError,
  } = usePrinterStatus(20_000)

  const label = connected
    ? showKitchen
      ? `Bill: ${receiptPrinterName || printerName || 'set'}${kitchenPrinterName ? ` · Kitchen: ${kitchenPrinterName}` : ''}`
      : `POS bill · ${receiptPrinterName || printerName}`
    : 'Connect printer'

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={`h-8 gap-1.5 px-2 text-xs ${
              connected
                ? 'text-success hover:text-success'
                : status === 'checking'
                  ? 'text-warning hover:text-warning'
                  : 'text-muted-foreground'
            }`}
            aria-label={label}
            onClick={() => setOpen(true)}
          >
            <Printer className="h-3.5 w-3.5" />
            <span className="hidden max-w-[10rem] truncate sm:inline">
              {status === 'checking'
                ? 'Checking…'
                : connected
                  ? (receiptPrinterName || printerName || 'Printer')
                  : 'No printer'}
            </span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {status === 'checking'
            ? 'Checking printer…'
            : lastError && !connected
              ? lastError
              : connected
                ? `${label} · Printer queue detected. Use Test print to check paper output.`
                : 'No printer saved — click to connect'}
        </TooltipContent>
      </Tooltip>
      <ConnectPrinterDialog open={open} onOpenChange={setOpen} />
    </>
  )
}
