import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Copy, LayoutList, Printer, RefreshCw, RotateCcw, Sun, Monitor, PanelLeft, X, Circle, Check, AlertCircle,
  CheckCircle, Save, Command, Keyboard, Maximize, Minimize,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/hooks/useAuth'
import { kitchenOutputApi } from '@/api/kitchen-output.api'
import { ordersApi } from '@/api/orders.api'
import { buildKitchenTicketHtml, type KitchenTicketItem } from '@/lib/print/kitchen-ticket'
import { printTicketHtml } from '@/services/printer'
import type { KitchenOutputConfig, KitchenOutputMode, KitchenPaperSize, KitchenPrinter } from '@/api/types/kitchen-output.types'
import type { PosOrder } from '@/api/types/pos.types'

const ALLOWED_ROLES = ['OWNER', 'ADMIN', 'BRANCH_MANAGER', 'RESTAURANT_MANAGER']

const MODES: Array<{ value: KitchenOutputMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: 'KDS', label: 'KDS', icon: Monitor },
  { value: 'KPS', label: 'KPS', icon: Printer },
  { value: 'HYBRID', label: 'Hybrid', icon: LayoutList },
  { value: 'DISABLED', label: 'Disabled', icon: X },
]

const PAPER_SIZES: Array<{ value: KitchenPaperSize; label: string }> = [
  { value: '58mm', label: '58 mm' },
  { value: '80mm', label: '80 mm' },
  { value: 'custom', label: 'Custom' },
]

function hasAllowedRole(user: { roles?: string[]; userType?: string } | null | undefined): boolean {
  const names = [...(user?.roles ?? []), user?.userType]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.trim().toUpperCase().replace(/[-\s]+/g, '_'))
  return ALLOWED_ROLES.some((role) => names.includes(role))
}

function getTenantId(user: { tenant?: { id?: string } | null; tenantId?: string } | null | undefined): string | null {
  if (!user) return null
  return user.tenant?.id ?? user.tenantId ?? null
}

function posOrderToTicketData(order: PosOrder): { data: NonNullable<Parameters<typeof buildKitchenTicketHtml>[0]>; isSample: boolean } {
  const items: KitchenTicketItem[] = (order.items || []).map((item) => ({
    quantity: item.quantity,
    name: item.name,
    price: item.price,
    variantName: item.variantName ?? undefined,
    modifiers: (item.modifiers || []).map((m) => ({ name: m.name, price: m.price })),
    notes: item.notes ?? undefined,
  }))
  const subtotal = Number(order.subtotal || 0)
  const total = Number(order.total || subtotal)
  return {
    data: {
      orderNumber: order.orderNumber,
      orderType: String(order.type || 'Dine In'),
      tableNumber: order.table?.number != null ? `T-${order.table.number}` : undefined,
      captainName: undefined,
      customerName: order.customer?.name ?? undefined,
      customerPhone: order.customer?.phone ?? undefined,
      timestamp: order.createdAt,
      items,
      subtotal,
      total,
      isReprint: false,
      restaurantName: undefined,
      branchName: order.branch?.name ?? undefined,
    },
    isSample: false,
  }
}

function sampleTicketData(): NonNullable<Parameters<typeof buildKitchenTicketHtml>[0]> {
  return {
    orderNumber: '#SAMPLE-001',
    orderType: 'Dine In',
    tableNumber: 'T-05',
    captainName: 'R. Kapoor',
    customerName: 'Walk-in Guest',
    customerPhone: undefined,
    timestamp: new Date().toISOString(),
    items: [
      { quantity: 2, name: 'Paneer Butter Masala', price: 140, variantName: 'Medium', modifiers: [{ name: 'Extra Paneer', price: 40 }, { name: 'Less Spicy', price: 0 }], notes: 'No onions' },
      { quantity: 1, name: 'Garlic Naan', price: 30, variantName: null, modifiers: [{ name: 'Butter', price: 20 }], notes: null },
      { quantity: 3, name: 'Cold Brew Coffee', price: 50, variantName: 'Regular', modifiers: [], notes: 'Extra shot' },
    ],
    subtotal: 460,
    total: 520,
    isReprint: false,
    restaurantName: undefined,
    branchName: 'Main Branch',
  }
}

interface KitchenSettingsProps {
  /** When true, renders a compact view suitable for embedding inside Settings tabs. */
  compact?: boolean
}

export function KitchenSettings({ compact = false }: KitchenSettingsProps) {
  const { user } = useAuth()
  const tenantId = getTenantId(user)
  const allowed = hasAllowedRole(user)

  const [mode, setMode] = useState<KitchenOutputMode>('KDS')
  const [printerId, setPrinterId] = useState<string | null>(null)
  const [copies, setCopies] = useState(1)
  const [paperSize, setPaperSize] = useState<KitchenPaperSize>('80mm')
  const [fontSize, setFontSize] = useState(12)
  const [lineSpacing, setLineSpacing] = useState(1)
  const [showRestaurantName, setShowRestaurantName] = useState(true)
  const [showBranchName, setShowBranchName] = useState(true)
  const [showTableNumber, setShowTableNumber] = useState(true)
  const [showCaptainName, setShowCaptainName] = useState(true)
  const [showTimestamps, setShowTimestamps] = useState(true)
  const [showItemNotes, setShowItemNotes] = useState(true)
  const [showModifiers, setShowModifiers] = useState(true)

  const [previewOrderId, setPreviewOrderId] = useState<string | null>(null)
  const [previewHtml, setPreviewHtml] = useState<string | null>(null)
  const [previewIsSample, setPreviewIsSample] = useState(true)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [printStatus, setPrintStatus] = useState<'idle' | 'printing' | 'success' | 'error'>('idle')

  const printersRef = useRef<KitchenPrinter[]>([])

  const { data: config, isLoading: configLoading, refetch: refetchConfig } = useQuery({
    queryKey: ['kitchen-output', 'config'],
    queryFn: kitchenOutputApi.get,
    enabled: Boolean(tenantId),
  })

  const { data: printers = [], isLoading: printersLoading, refetch: refetchPrinters } = useQuery({
    queryKey: ['kitchen-output', 'printers'],
    queryFn: kitchenOutputApi.listPrinters,
    enabled: Boolean(tenantId),
  })

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!tenantId) throw new Error('No tenant context — unable to save kitchen settings.')
      const modeValue = mode
      if ((modeValue === 'KPS' || modeValue === 'HYBRID') && !printerId) {
        throw new Error('Select a kitchen printer before saving KPS or Hybrid mode.')
      }
      return kitchenOutputApi.update({
        kitchenOutputMode: modeValue,
        kitchenPrinterId: printerId,
        kitchenTicketCopies: copies,
        kitchenPaperSize: paperSize,
        kitchenFontSize: fontSize,
        kitchenLineSpacing: lineSpacing,
        kitchenShowRestaurantName: showRestaurantName,
        kitchenShowBranchName: showBranchName,
        kitchenShowTableNumber: showTableNumber,
        kitchenShowCaptainName: showCaptainName,
        kitchenShowTimestamps: showTimestamps,
        kitchenShowItemNotes: showItemNotes,
        kitchenShowModifiers: showModifiers,
      })
    },
    onSuccess: () => toast.success('Kitchen output settings saved'),
    onError: (err: Error) => toast.error(err.message || 'Failed to save kitchen settings'),
  })

  const testPrinterMutation = useMutation({
    mutationFn: () => kitchenOutputApi.testPrinter({ printerId: printerId || '', copies }),
    onSuccess: (res) => {
      setPrintStatus('success')
      toast.success(res.message ?? 'Test print sent to kitchen printer')
    },
    onError: (err: Error) => {
      setPrintStatus('error')
      toast.error(err.message || 'Test print failed')
    },
  })

  const previewMutation = useMutation({
    mutationFn: async () => {
      setPreviewLoading(true)
      const resolved = config ?? {
        kitchenOutputMode: mode,
        kitchenPrinterId: printerId,
        kitchenTicketCopies: copies,
        kitchenPaperSize: paperSize,
        kitchenFontSize: fontSize,
        kitchenLineSpacing: lineSpacing,
        kitchenShowRestaurantName: showRestaurantName,
        kitchenShowBranchName: showBranchName,
        kitchenShowTableNumber: showTableNumber,
        kitchenShowCaptainName: showCaptainName,
        kitchenShowTimestamps: showTimestamps,
        kitchenShowItemNotes: showItemNotes,
        kitchenShowModifiers: showModifiers,
      }

      if (previewOrderId) {
        const order = await ordersApi.get(previewOrderId)
        const { data, isSample } = posOrderToTicketData(order)
        // Ask the backend to render the official ticket content (isSample = false for real order).
        await kitchenOutputApi.preview({ ...resolved, orderId: previewOrderId, isReprint: false })
        setPreviewIsSample(false)
        setPreviewHtml(buildKitchenTicketHtml(data, ticketOptions(resolved, false)))
        return
      }

      const data = sampleTicketData()
      const previewResp = await kitchenOutputApi.preview({ ...resolved, isReprint: false })
      setPreviewIsSample(previewResp.isSample ?? true)
      setPreviewHtml(buildKitchenTicketHtml(data, ticketOptions(resolved, previewResp.isSample ?? true)))
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Preview failed')
      setPreviewHtml(null)
    },
    onSettled: () => setPreviewLoading(false),
  })

  const currentConfig: KitchenOutputConfig = useMemo((): KitchenOutputConfig => ({
    kitchenOutputMode: mode,
    kitchenPrinterId: printerId,
    kitchenTicketCopies: copies,
    kitchenPaperSize: paperSize,
    kitchenFontSize: fontSize,
    kitchenLineSpacing: lineSpacing,
    kitchenShowRestaurantName: showRestaurantName,
    kitchenShowBranchName: showBranchName,
    kitchenShowTableNumber: showTableNumber,
    kitchenShowCaptainName: showCaptainName,
    kitchenShowTimestamps: showTimestamps,
    kitchenShowItemNotes: showItemNotes,
    kitchenShowModifiers: showModifiers,
  }), [mode, printerId, copies, paperSize, fontSize, lineSpacing, showRestaurantName, showBranchName, showTableNumber, showCaptainName, showTimestamps, showItemNotes, showModifiers])

  const ticketOptions = useCallback((cfg: KitchenOutputConfig, isSample: boolean) => ({
    paperSize: cfg.kitchenPaperSize,
    fontSize: cfg.kitchenFontSize,
    lineSpacing: cfg.kitchenLineSpacing,
    showRestaurantName: cfg.kitchenShowRestaurantName,
    showBranchName: cfg.kitchenShowBranchName,
    showTableNumber: cfg.kitchenShowTableNumber,
    showCaptainName: cfg.kitchenShowCaptainName,
    showTimestamps: cfg.kitchenShowTimestamps,
    showItemNotes: cfg.kitchenShowItemNotes,
    showModifiers: cfg.kitchenShowModifiers,
    isSample,
  }), [])

  const kpsVisible = mode === 'KPS' || mode === 'HYBRID'
  const canSave = allowed && Boolean(tenantId)
  const saveDisabled = saveMutation.isPending || !canSave || ((mode === 'KPS' || mode === 'HYBRID') && !printerId)

  // Initialize form from the backend config when it first loads.
  useEffect(() => {
    if (!config || configLoading) return
    setMode(config.kitchenOutputMode)
    setPrinterId(config.kitchenPrinterId ?? null)
    setCopies(config.kitchenTicketCopies ?? 1)
    setPaperSize(config.kitchenPaperSize)
    setFontSize(config.kitchenFontSize)
    setLineSpacing(config.kitchenLineSpacing)
    setShowRestaurantName(config.kitchenShowRestaurantName)
    setShowBranchName(config.kitchenShowBranchName)
    setShowTableNumber(config.kitchenShowTableNumber)
    setShowCaptainName(config.kitchenShowCaptainName)
    setShowTimestamps(config.kitchenShowTimestamps)
    setShowItemNotes(config.kitchenShowItemNotes)
    setShowModifiers(config.kitchenShowModifiers)
  }, [config, configLoading])

  const handleSave = () => saveMutation.mutate()
  const handleCancel = () => {
    setMode('KDS')
    setPrinterId(null)
    setCopies(1)
    setPaperSize('80mm')
    setFontSize(12)
    setLineSpacing(1)
    setShowRestaurantName(true)
    setShowBranchName(true)
    setShowTableNumber(true)
    setShowCaptainName(true)
    setShowTimestamps(true)
    setShowItemNotes(true)
    setShowModifiers(true)
    setPreviewHtml(null)
    setPreviewIsSample(true)
  }

  const handleTestPrint = async () => {
    if (!printerId) {
      toast.error('Select a kitchen printer first')
      return
    }
    setPrintStatus('printing')
    testPrinterMutation.mutate()
  }

  const handleRealPrint = async (html: string, size: KitchenPaperSize) => {
    setPrintStatus('printing')
    try {
      await printTicketHtml(html, { kind: 'kitchen', copies, paperSize: size })
      setPrintStatus('success')
      toast.success('Kitchen ticket sent to printer')
    } catch (err: unknown) {
      setPrintStatus('error')
      toast.error(err instanceof Error ? err.message : 'Real print failed')
    }
  }

  const handleModeChange = (value: KitchenOutputMode) => {
    setMode(value)
    if (value === 'DISABLED') setPreviewHtml(null)
  }

  const copyTicket = (html: string) => {
    void navigator.clipboard?.writeText(html).then(() => toast.success('Ticket HTML copied'))
  }

  const renderModeButton = (m: typeof MODES[0]) => {
    const active = mode === m.value
    return (
      <button
        key={m.value}
        type="button"
        onClick={() => handleModeChange(m.value)}
        aria-pressed={active}
        className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${active
          ? 'border-primary bg-primary text-primary-foreground shadow-sm'
          : 'border-input bg-background hover:bg-accent text-foreground'}`}
      >
        <m.icon className="h-4 w-4" />
        <span>{m.label}</span>
      </button>
    )
  }

  const content = (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Kitchen Output Mode</CardTitle>
          <CardDescription>
            Choose how orders are sent to the kitchen. KDS = display only, KPS = print only,
            Hybrid = both, Disabled = no kitchen output.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 pt-2">
          {MODES.map(renderModeButton)}
        </CardContent>
      </Card>

      {kpsVisible && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Kitchen Printer (KPS)</CardTitle>
            <CardDescription>Select the thermal printer used for kitchen order tickets.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 max-w-xl">
            <div className="space-y-2">
              <Label>Kitchen printer</Label>
              <Select
                value={printerId || ''}
                onValueChange={(id) => setPrinterId(id || null)}
                disabled={printersLoading}
              >
                <SelectTrigger className="w-[260px]">
                  <SelectValue>{printers.find((p) => p.id === printerId)?.name || (printerId ? 'Select a printer...' : 'Select a printer...')}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {!printers.length ? <SelectItem value="no-printers" disabled>No printers found</SelectItem> : (
                    printers.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} <span className="text-xs text-muted-foreground">({p.type} · {p.connection})</span>
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Filtered to kitchen / receipt printers. {printersLoading ? 'Loading…' : `${printers.length} available`}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Ticket copies</Label>
                <Input type="number" min={1} max={10} value={copies} onChange={(e) => setCopies(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} />
              </div>
              <div className="space-y-2">
                <Label>Paper size</Label>
                <Select value={paperSize} onValueChange={(value: KitchenPaperSize) => setPaperSize(value)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAPER_SIZES.map((s) => (
                      <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Font size (8–24)</Label>
                <Input type="number" min={8} max={24} value={fontSize} onChange={(e) => setFontSize(Math.min(24, Math.max(8, Number(e.target.value) || 12)))} />
              </div>
              <div className="space-y-2">
                <Label>Line spacing (1–3)</Label>
                <Input type="number" min={1} max={3} value={lineSpacing} onChange={(e) => setLineSpacing(Math.min(3, Math.max(1, Number(e.target.value) || 1)))} />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ticket Field Visibility</CardTitle>
          <CardDescription>Toggle which fields appear on the kitchen ticket.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 max-w-xl">
          <div className="space-y-2">
            <div className="flex items-center justify-between p-2 rounded-xl border">
              <div className="flex items-center gap-3"><Switch checked={showRestaurantName} onCheckedChange={setShowRestaurantName} /><Label>Restaurant Name</Label></div>
            </div>
            <div className="flex items-center justify-between p-2 rounded-xl border">
              <div className="flex items-center gap-3"><Switch checked={showBranchName} onCheckedChange={setShowBranchName} /><Label>Branch Name</Label></div>
            </div>
            <div className="flex items-center justify-between p-2 rounded-xl border">
              <div className="flex items-center gap-3"><Switch checked={showTableNumber} onCheckedChange={setShowTableNumber} /><Label>Table Number</Label></div>
            </div>
            <div className="flex items-center justify-between p-2 rounded-xl border">
              <div className="flex items-center gap-3"><Switch checked={showCaptainName} onCheckedChange={setShowCaptainName} /><Label>Captain / Staff Name</Label></div>
            </div>
            <div className="flex items-center justify-between p-2 rounded-xl border">
              <div className="flex items-center gap-3"><Switch checked={showTimestamps} onCheckedChange={setShowTimestamps} /><Label>Timestamps</Label></div>
            </div>
            <div className="flex items-center justify-between p-2 rounded-xl border">
              <div className="flex items-center gap-3"><Switch checked={showItemNotes} onCheckedChange={setShowItemNotes} /><Label>Item Notes</Label></div>
            </div>
            <div className="flex items-center justify-between p-2 rounded-xl border">
              <div className="flex items-center gap-3"><Switch checked={showModifiers} onCheckedChange={setShowModifiers} /><Label>Modifiers</Label></div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <div className="flex items-center gap-4">
          <Button type="button" variant="outline" disabled={configLoading || !tenantId} onClick={() => void refetchConfig()} className="text-xs">
            <RefreshCw className="mr-1.5 h-3 w-3" /> Refresh
          </Button>
          <Button type="button" variant="outline" disabled={printersLoading} onClick={() => void refetchPrinters()} className="text-xs">
            <RefreshCw className="mr-1.5 h-3 w-3" /> Printers
          </Button>
          {!allowed && <span className="text-xs text-muted-foreground">Restricted to Owner / Admin / Managers</span>}
          {tenantId ? null : <span className="text-xs text-danger">No tenant context</span>}
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" disabled={saveDisabled || !printerId || printStatus === 'printing'} onClick={handleTestPrint}>
            {testPrinterMutation.isPending ? <RotateCcw className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
            Test Print
          </Button>
          <Button type="button" disabled={saveDisabled} onClick={handleSave}>
            <Save className="mr-2 h-4 w-4" />
            {saveMutation.isPending ? 'Saving…' : 'Save Settings'}
          </Button>
          <Button type="button" variant="outline" onClick={handleCancel}>Cancel</Button>
        </div>
      </div>
    </div>
  )

  if (!allowed) {
    return (
      <Card className="border-dashed">
        <CardContent className="p-8 text-center text-muted-foreground">
          <AlertCircle className="mx-auto h-8 w-8 mb-2 opacity-50" />
          <h3 className="font-medium">Kitchen Settings restricted</h3>
          <p className="text-sm">Only OWNER, ADMIN, BRANCH_MANAGER, or RESTAURANT_MANAGER roles can configure kitchen output.</p>
        </CardContent>
      </Card>
    )
  }

  if (!tenantId) {
    return (
      <Card className="border-dashed">
        <CardContent className="p-8 text-center text-muted-foreground">
          <AlertCircle className="mx-auto h-8 w-8 mb-2 opacity-50" />
          <h3 className="font-medium">No tenant context</h3>
          <p className="text-sm">Kitchen settings require a restaurant tenant from the signed-in session.</p>
        </CardContent>
      </Card>
    )
  }

  const headerTitle = compact ? 'Kitchen Output' : 'Kitchen Output Settings'

  return (
    <div className={compact ? '' : 'space-y-6'}>
      {!compact && (
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold">{headerTitle}</h2>
            <p className="text-sm text-muted-foreground">Configure KDS / KPS mode, printer, ticket layout, and field visibility.</p>
          </div>
        </div>
      )}
      {configLoading ? (
        <div className="flex h-48 items-center justify-center text-muted-foreground"><RotateCcw className="h-5 w-5 animate-spin" /> Loading kitchen settings…</div>
      ) : (
        <>
          {content}

          <PrintPreview
            config={currentConfig}
            orderId={previewOrderId}
            setOrderId={setPreviewOrderId}
            html={previewHtml}
            isSample={previewIsSample}
            loading={previewLoading || configLoading || printersLoading}
            onPrint={handleRealPrint}
            onTestPrint={handleTestPrint}
            onCopy={copyTicket}
            printStatus={printStatus}
            compact={compact}
          />
        </>
      )}
    </div>
  )
}

/**
 * Print Slip Preview panel (Feature 2).
 * Renders the kitchen ticket using buildKitchenTicketHtml — the same logic used
 * for actual printing — so preview always matches print output.
 */
function PrintPreview({
  config,
  orderId,
  setOrderId,
  html,
  isSample,
  loading,
  onPrint,
  onTestPrint,
  onCopy,
  printStatus,
  compact = false,
}: {
  config: KitchenOutputConfig
  orderId: string | null
  setOrderId: (id: string | null) => void
  html: string | null
  isSample: boolean
  loading: boolean
  onPrint: (html: string, paperSize: KitchenPaperSize) => void
  onTestPrint: () => void
  onCopy: (html: string) => void
  printStatus: 'idle' | 'printing' | 'success' | 'error'
  compact?: boolean
}) {
  const [previewWidth, setPreviewWidth] = useState<'58mm' | '80mm' | null>(null)
  const paperWidth = html ? config.kitchenPaperSize : previewWidth ?? config.kitchenPaperSize

  const iframeRef = useRef<HTMLIFrameElement>(null)

  const renderPreview = useCallback(() => {
    const options = {
      paperSize: paperWidth,
      fontSize: config.kitchenFontSize,
      lineSpacing: config.kitchenLineSpacing,
      showRestaurantName: config.kitchenShowRestaurantName,
      showBranchName: config.kitchenShowBranchName,
      showTableNumber: config.kitchenShowTableNumber,
      showCaptainName: config.kitchenShowCaptainName,
      showTimestamps: config.kitchenShowTimestamps,
      showItemNotes: config.kitchenShowItemNotes,
      showModifiers: config.kitchenShowModifiers,
      isSample,
    }
    const data = orderId ? null : sampleTicketData()
    if (!data) return
    return buildKitchenTicketHtml(data, options)
  }, [config, orderId, paperWidth, isSample])

  // If no explicit html from backend preview, render local sample using shared builder.
  const localHtml = useMemo(() => renderPreview(), [renderPreview])

  const showHtml = html ?? localHtml

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-sm font-medium">Print Slip Preview</CardTitle>
          <CardDescription className="text-xs">
            {isSample ? 'Preview uses sample data — matches actual print output' : 'Preview from live order'}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-[10px] font-medium">
            <input type="radio" name="preview-paper" checked={paperWidth === '58mm'} onChange={() => setPreviewWidth('58mm')} disabled={Boolean(html)} /> 58mm
          </label>
          <label className="flex items-center gap-1 text-[10px] font-medium">
            <input type="radio" name="preview-paper" checked={paperWidth === '80mm'} onChange={() => setPreviewWidth('80mm')} disabled={Boolean(html)} /> 80mm
          </label>
          {isSample && (
            <span className="inline-flex items-center gap-1 rounded border border-amber-400 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
              <Sun className="h-3 w-3" /> SAMPLE DATA
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="relative h-[340px] md:h-[420px] rounded-xl border overflow-hidden bg-white">
          {loading ? (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <RotateCcw className="h-5 w-5 animate-spin" /> Rendering preview…
            </div>
          ) : showHtml ? (
            <iframe
              ref={iframeRef}
              className="w-full h-full"
              srcDoc={showHtml}
              title="Kitchen ticket preview"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center text-muted-foreground">
              <PanelLeft className="h-8 w-8 mb-2 opacity-50" />
              <p className="text-sm">No ticket to preview</p>
              {orderId && <Button type="button" size="sm" variant="outline" onClick={() => setOrderId(null)}>Use sample data</Button>}
            </div>
          )}
        </div>
      </CardContent>

      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-t bg-muted/50">
        <div className="flex items-center gap-3 text-xs">
          <span className="text-muted-foreground">Paper:</span>
          <span className="font-mono font-semibold">{paperWidth}</span>
          {config.kitchenTicketCopies > 1 && (
            <span className="text-muted-foreground">· {config.kitchenTicketCopies}× copies</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={loading || !printerConfigured(config) || printStatus === 'printing'} onClick={onTestPrint} className="text-xs">
            {printStatus === 'printing' ? <RotateCcw className="mr-1 h-3 w-3 animate-spin" /> : <Printer className="mr-1 h-3 w-3" />}
            Test Print
          </Button>
          <Button type="button" size="sm" disabled={loading || !showHtml || printStatus === 'printing'} onClick={() => { if (showHtml) onPrint(showHtml, paperWidth) }} className="text-xs">
            {printStatus === 'printing' ? 'Printing…' : 'Real Print'}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={!showHtml} onClick={() => { if (showHtml) onCopy(showHtml) }} className="text-xs">
            <Copy className="mr-1 h-3 w-3" /> Copy HTML
          </Button>
        </div>
        {printStatus === 'success' && (
          <span className="flex items-center gap-1 text-xs text-success">
            <CheckCircle className="h-3 w-3" /> Print job sent
          </span>
        )}
        {printStatus === 'error' && (
          <span className="flex items-center gap-1 text-xs text-danger">
            <AlertCircle className="h-3 w-3" /> Print failed
          </span>
        )}
      </div>
    </Card>
  )
}

function printerConfigured(config: KitchenOutputConfig): boolean {
  return Boolean(config.kitchenPrinterId && (config.kitchenOutputMode === 'KPS' || config.kitchenOutputMode === 'HYBRID'))
}
