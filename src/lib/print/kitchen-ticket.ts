/**
 * Shared kitchen ticket renderer.
 *
 * The same function builds the preview HTML and the HTML sent to the physical
 * printer, so preview always matches actual print output. No separate templates
 * are maintained for preview vs. print.
 *
 * Output is a self-contained HTML document sized to 58mm / 80mm thermal paper,
 * intended to be printed via Electron's native print IPC (fallback: window.print).
 */

export type KitchenPaperSize = '58mm' | '80mm' | 'custom'

export interface KitchenTicketItem {
  quantity: number
  name: string
  price?: number
  variantName?: string | null
  modifiers: Array<{ name: string; price: number }>
  notes?: string | null
}

export interface KitchenTicketData {
  orderNumber: string
  orderType: string
  tableNumber?: string | null
  captainName?: string | null
  customerName?: string | null
  customerPhone?: string | null
  timestamp: string
  items: KitchenTicketItem[]
  subtotal: number
  total: number
  isReprint: boolean
  restaurantName?: string | null
  branchName?: string | null
}

export interface KitchenTicketOptions {
  paperSize: KitchenPaperSize
  fontSize: number
  lineSpacing: number
  showRestaurantName: boolean
  showBranchName: boolean
  showTableNumber: boolean
  showCaptainName: boolean
  showTimestamps: boolean
  showItemNotes: boolean
  showModifiers: boolean
  isSample: boolean
}

const escapeHtml = (value: unknown) => String(value ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#039;')

const money = (value: number) => `₹${Number(value || 0).toFixed(2)}`

const paperWidthMm = (size: KitchenPaperSize): number => (size === '58mm' ? 55 : size === '80mm' ? 77 : 70)

const fontPx = (fontSize: number): number => Math.min(24, Math.max(8, fontSize))

function buildStyles(options: KitchenTicketOptions): string {
  const width = paperWidthMm(options.paperSize)
  const fs = fontPx(options.fontSize)
  const ls = Math.max(1, Math.min(3, options.lineSpacing))
  return `
    @page { size: ${width}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    body {
      width: ${width}mm;
      max-width: 100%;
      font-family: "Courier New", "Lucida Console", monospace;
      font-size: ${fs}px;
      line-height: ${ls};
    }
    .ticket { padding: 1mm 1.5mm; }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .right { text-align: right; }
    .sample-badge {
      display: inline-block; border: 1px dashed #000; padding: 0.4mm 1mm; font-size: ${Math.max(9, fs - 1)}px;
      margin-bottom: 1.5mm; letter-spacing: 1px;
    }
    .reprint-header { text-transform: uppercase; letter-spacing: 1px; margin-bottom: 1mm; }
    hr { border: none; border-top: 1px solid #000; margin: 1.2mm 0; }
    .hr-double { border-top: 2px solid #000; margin: 1.5mm 0; }
    .meta { margin-bottom: 1mm; }
    .meta-row { display: flex; justify-content: space-between; margin: 0.3mm 0; font-size: ${Math.max(9, fs - 1)}px; }
    .meta-row .label { color: #333; }
    table.items { width: 100%; border-collapse: collapse; table-layout: fixed; margin-bottom: 1mm; }
    table.items th, table.items td { padding: 0.5mm 0.3mm; vertical-align: top; text-align: left; border-bottom: 1px solid #999; font-size: ${Math.max(9, fs - 1)}px; }
    table.items th { border-bottom: 1.5px solid #000; }
    table.items th.qty, table.items td.qty { width: 12%; text-align: center; }
    table.items td.name { width: 56%; overflow-wrap: anywhere; }
    table.items td.total { width: 20%; text-align: right; }
    .item-mod { font-size: ${Math.max(8, fs - 2)}px; color: #444; margin-top: 0.2mm; }
    .item-note { font-style: italic; color: #8a6d1b; margin-top: 0.2mm; font-size: ${Math.max(8, fs - 2)}px; }
    .totals { width: 100%; border-collapse: collapse; margin-top: 0.5mm; }
    .totals td { padding: 0.6mm 0.3mm; text-align: left; font-size: ${Math.max(9, fs - 1)}px; }
    .totals td.amount { text-align: right; }
    .totals .grand td { border-top: 1px solid #000; border-bottom: 1px solid #000; font-weight: 700; font-size: ${Math.max(11, fs + 1)}px; }
    .footer { margin-top: 1.5mm; font-size: ${Math.max(8, fs - 2)}px; color: #333; }
    @media print { body { -webkit-print-color-adjust: exact; } }
  `
}

function restaurantHeader(options: KitchenTicketOptions, data: KitchenTicketData): string {
  const lines: string[] = []
  if (options.showRestaurantName && data.restaurantName) {
    lines.push(`<div class="center bold" style="font-size:${Math.max(13, fsPx(options.fontSize) + 2)}px">${escapeHtml(data.restaurantName)}</div>`)
  }
  if (options.showBranchName && data.branchName) {
    lines.push(`<div class="center">${escapeHtml(data.branchName)}</div>`)
  }
  if (lines.length) lines.push('<hr class="hr-double">')
  return lines.join('')
}

function fsPx(fontSize: number): number {
  return Math.min(24, Math.max(8, fontSize))
}

function metaRows(options: KitchenTicketOptions, data: KitchenTicketData): string {
  const rows: Array<[string, string]> = []
  rows.push(['Order', data.orderNumber])
  if (options.showTimestamps) rows.push(['Time', data.timestamp])
  rows.push(['Type', data.orderType])
  if (options.showTableNumber && data.tableNumber) rows.push(['Table', data.tableNumber])
  if (options.showCaptainName && data.captainName) rows.push(['Captain', data.captainName])
  if (data.customerName) rows.push(['Customer', data.customerName])
  return rows.map(([label, value]) => `
    <div class="meta-row"><span class="label"><b>${escapeHtml(label)}:</b></span><span>${escapeHtml(value)}</span></div>
  `).join('')
}

function itemRows(options: KitchenTicketOptions, items: KitchenTicketItem[]): string {
  if (!items.length) return '<tr><td colspan="3">No items</td></tr>'
  return items.map((item) => {
    const mods = options.showModifiers && item.modifiers?.length
      ? item.modifiers.map((m) => `+ ${escapeHtml(m.name)}`).join(', ')
      : ''
    const note = options.showItemNotes && item.notes?.trim() ? escapeHtml(item.notes.trim()) : null
    return `
      <tr>
        <td class="qty">${item.quantity}×</td>
        <td class="name">
          ${escapeHtml(item.name)}${item.variantName ? ` <span style="color:#555">(${escapeHtml(item.variantName)})</span>` : ''}
          ${mods ? `<div class="item-mod">${mods}</div>` : ''}
          ${note ? `<div class="item-note">${note}</div>` : ''}
        </td>
        <td class="total">${item.price === undefined ? '—' : money(item.quantity * item.price)}</td>
      </tr>
    `
  }).join('')
}

/** Build a printer-ready HTML document for a kitchen ticket. */
export function buildKitchenTicketHtml(data: KitchenTicketData, options: KitchenTicketOptions): string {
  const date = new Date(data.timestamp).toLocaleString('en-IN', {
    day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit'
  })
  const totalQty = data.items.reduce((sum, item) => sum + item.quantity, 0)
  const header = data.isReprint
    ? '<div class="center reprint-header bold">*** REPRINT ***</div><hr class="hr-double">'
    : ''
  const badge = options.isSample
    ? '<div class="center sample-badge">SAMPLE DATA</div>'
    : ''
  return `<!doctype html><html><head><meta charset="utf-8"><title>Kitchen Ticket ${escapeHtml(data.orderNumber)}</title>
  <style>${buildStyles(options)}</style></head><body><div class="ticket">
    ${restaurantHeader(options, data)}
    ${header}
    ${badge}
    <div class="meta">${metaRows(options, { ...data, timestamp: date })}</div>
    <hr>
    <table class="items">
      <thead><tr><th class="qty">Qty</th><th class="name">Item</th><th class="total">Total</th></tr></thead>
      <tbody>${itemRows(options, data.items)}</tbody>
    </table>
    <hr class="hr-double">
    <table class="totals">
      <tr><td>Total Qty</td><td class="amount">${totalQty}</td></tr>
      <tr><td>Subtotal</td><td class="amount">${money(data.subtotal)}</td></tr>
      <tr class="grand"><td>TOTAL</td><td class="amount">${money(data.total)}</td></tr>
    </table>
    <div class="footer">Kitchen Copy · ${escapeHtml(data.orderType)}</div>
  </div></body></html>`
}

/**
 * Build the same ticket content as plain ESC/POS-compatible text. This mirrors
 * buildKitchenTicketHtml so raw ESC/POS printing (escpos-usb) can share the
 * exact line layout when a thermal printer library is wired up.
 */
export function buildKitchenTicketText(data: KitchenTicketData, options: KitchenTicketOptions): string {
  const width = paperWidthMm(options.paperSize)
  const pad = (text: string, len: number) => text.length >= len ? text.slice(0, len) : text + ' '.repeat(len - text.length)
  const right = (text: string, len: number) => text.length >= len ? text.slice(0, len) : ' '.repeat(len - text.length) + text
  const center = (text: string, len: number) => {
    if (text.length >= len) return text.slice(0, len)
    const spaces = len - text.length
    const left = Math.floor(spaces / 2)
    return ' '.repeat(left) + text + ' '.repeat(spaces - left)
  }

  const lines: string[] = []
  const repeat = (ch: string, n: number) => ch.repeat(n)
  const hr = () => repeat('-', width)
  const dhr = () => repeat('=', width)

  if (options.showRestaurantName && data.restaurantName) lines.push(center(data.restaurantName, width).trimEnd())
  if (options.showBranchName && data.branchName) lines.push(center(data.branchName, width).trimEnd())
  if (lines.length) lines.push(dhr())
  if (data.isReprint) lines.push(center('*** REPRINT ***', width).trimEnd())
  if (options.isSample) lines.push(center('SAMPLE DATA', width).trimEnd())
  if (lines.length) lines.push(hr())

  lines.push(pad(`Order: ${data.orderNumber}`, Math.floor(width / 2)) + right(`Time: ${new Date(data.timestamp).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}`, Math.ceil(width / 2)))
  lines.push(pad(`Type: ${data.orderType}`, Math.floor(width / 2)))
  if (options.showTableNumber && data.tableNumber) lines.push(pad(`Table: ${data.tableNumber}`, Math.floor(width / 2)))
  if (options.showCaptainName && data.captainName) lines.push(pad(`Captain: ${data.captainName}`, Math.floor(width / 2)))
  if (data.customerName) lines.push(pad(`Customer: ${data.customerName}`, Math.floor(width / 2)))
  lines.push(hr())
  lines.push(pad('QTY', 5) + pad('ITEM', Math.floor(width * 0.45)) + right('TOTAL', Math.ceil(width * 0.3) - 5))
  lines.push(hr())
  for (const item of data.items) {
    const name = `${item.quantity}x ${escapePlain(item.name)}${item.variantName ? ` (${escapePlain(item.variantName)})` : ''}`
    const total = item.price === undefined ? '—' : money(item.quantity * item.price)
    lines.push(pad(name.slice(0, Math.floor(width * 0.55)), Math.floor(width * 0.55)) + right(total, Math.ceil(width * 0.3) - 5))
    if (options.showModifiers && item.modifiers.length) {
      lines.push('    ' + item.modifiers.map((m) => `+${escapePlain(m.name)}`).join(', ').slice(0, width - 4))
    }
    if (options.showItemNotes && item.notes?.trim()) {
      lines.push('    ! ' + escapePlain(item.notes.trim()).slice(0, width - 6))
    }
  }
  lines.push(hr())
  lines.push(pad('Subtotal', width - money(data.subtotal).length - 1) + ' ' + money(data.subtotal))
  lines.push(pad('TOTAL', width - money(data.total).length - 1) + ' ' + money(data.total))
  lines.push('')
  lines.push(center('Kitchen Copy · ' + data.orderType, width).trimEnd())
  lines.push('')
  return lines.join('\n')
}

function escapePlain(value: unknown): string {
  return String(value ?? '')
}
