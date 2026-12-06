import { describe, expect, it, vi, beforeEach } from 'vitest'

const mockPrint = vi.fn()
const mockPrintToPDF = vi.fn()
const mockGetPrintersAsync = vi.fn()
const mockLoadFile = vi.fn()
const mockClose = vi.fn()

vi.mock('electron', () => {
  class MockBrowserWindow {
    webContents = {
      loadFile: mockLoadFile,
      isLoading: () => false,
      once: vi.fn(),
      getPrintersAsync: mockGetPrintersAsync,
      print: mockPrint,
      printToPDF: mockPrintToPDF,
    }
    loadFile = mockLoadFile
    isDestroyed = () => false
    close = mockClose
  }
  return {
    BrowserWindow: MockBrowserWindow,
    app: { getVersion: () => '1.0.33' },
  }
})

vi.mock('./store/secureStore', () => ({
  getPreferredPrinterForRole: () => 'POS-80',
}))

import {
  buildSilentOpts,
  isThermalPrinter,
  normalizeThermalHtml,
  printHtmlDocument,
} from './print-html'
import { buildReceiptHtml } from '../../src/lib/print/receipt'

describe('thermal printer pipeline (print-html.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockLoadFile.mockResolvedValue(undefined)
    mockPrintToPDF.mockResolvedValue(Buffer.from('%PDF-1.4'))
  })

  it('detects common thermal printers without false-matching A4 inkjets', () => {
    expect(isThermalPrinter({ name: 'POS-80' })).toBe(true)
    expect(isThermalPrinter({ name: 'XP-80C' })).toBe(true)
    expect(isThermalPrinter({ name: 'EPSON TM-T82 Receipt' })).toBe(true)
    expect(isThermalPrinter({ name: 'Rongta RP80' })).toBe(true)
    expect(isThermalPrinter({ name: 'TVS RP-3200' })).toBe(true)
    expect(isThermalPrinter({ name: 'HP Smart Tank 580' })).toBe(false)
  })

  it('builds 80mm silent opts first and supports printer-default fallback', () => {
    const printer = { name: 'POS-80', displayName: 'POS-80' }
    const primary = buildSilentOpts(printer)
    expect(primary.pageSize).toEqual({ width: 80_000, height: 297_000 })
    expect(primary.margins).toEqual({ marginType: 'none' })
    expect((primary as { usePrinterDefaultPageSize?: boolean }).usePrinterDefaultPageSize).toBeUndefined()

    const fallback = buildSilentOpts(printer, { usePrinterDefault: true })
    expect(fallback.pageSize).toBeUndefined()
    expect(fallback.margins).toEqual({ marginType: 'none' })
    expect((fallback as { usePrinterDefaultPageSize?: boolean }).usePrinterDefaultPageSize).toBe(true)
  })

  it('normalizes 80mm receipt HTML with @page 80mm 297mm and preserves 58mm tickets', () => {
    const receiptHtml = buildReceiptHtml({
      orderNumber: 'ORD-101',
      items: [{ name: 'Paneer Tikka', qty: 1, price: 240 }],
      subtotal: 240,
      total: 240,
    })
    const normalized = normalizeThermalHtml(receiptHtml)
    expect(normalized).toContain('size: 80mm 297mm;')
    expect(normalized).toContain('width: 80mm !important;')
    expect(normalized).toContain('margin: 0 !important;')

    const ticket58 = '<html><head><style>@page { size: 55mm auto; }</style></head><body>58mm</body></html>'
    expect(normalizeThermalHtml(ticket58)).toBe(ticket58)
  })

  it('retries with printer-default page size when thermal driver rejects explicit 80x297mm pageSize', async () => {
    mockGetPrintersAsync.mockResolvedValue([
      { name: 'POS-80', displayName: 'POS-80', isDefault: true },
    ])
    mockPrint
      .mockImplementationOnce((_opts, cb) => cb(false, 'Invalid page size'))
      .mockImplementationOnce((_opts, cb) => cb(true, ''))

    const html = buildReceiptHtml({
      orderNumber: 'ORD-102',
      items: [{ name: 'Masala Chai', qty: 2, price: 30 }],
      subtotal: 60,
      total: 60,
    })

    await expect(printHtmlDocument(html, 'receipt', { deviceName: 'POS-80' })).resolves.toBeUndefined()
    expect(mockPrint).toHaveBeenCalledTimes(2)
    expect(mockPrint.mock.calls[0][0].pageSize).toEqual({ width: 80_000, height: 297_000 })
    expect(mockPrint.mock.calls[1][0].pageSize).toBeUndefined()
    expect(mockPrint.mock.calls[1][0].usePrinterDefaultPageSize).toBe(true)
  })
})
