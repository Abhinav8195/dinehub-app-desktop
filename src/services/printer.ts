/**
 * Kitchen / receipt printing service.
 *
 * The backend returns ticket content as plain ESC/POS-compatible text and does
 * not have direct hardware access. This desktop app is responsible for sending
 * tickets to a physical thermal printer.
 *
 * Preferred path: ESC/POS over USB/Bluetooth (escpos / escpos-usb). A helper
 * `buildKitchenTicketText` in @/lib/print/kitchen-ticket produces the same
 * line layout as the HTML preview so raw ESC/POS output stays in sync with the
 * preview when a USB/Bluetooth library is wired up.
 *
 * Fallback path: Electron native background print via `print:kitchen` /
 * `print:receipt` IPC, using a print CSS stylesheet sized to 58mm / 80mm.
 * This is the currently wired path and works with any printer the OS can
 * address (default or selected deviceName).
 */

import { buildKitchenTicketHtml, type KitchenTicketData, type KitchenTicketOptions } from '@/lib/print/kitchen-ticket'
import { buildKitchenTicketText } from '@/lib/print/kitchen-ticket'

export type PrintKind = 'kitchen' | 'receipt'

export interface PrintTicketOptions {
  /** Target OS printer name. Omit = use the system default printer. */
  deviceName?: string
  copies?: number
  kind: PrintKind
}

function getElectronAPI() {
  return typeof window !== 'undefined' ? (window as any).electronAPI : undefined
}

/** Send already-rendered ticket HTML to the physical printer via Electron IPC. */
export async function printTicketHtml(html: string, options: PrintTicketOptions): Promise<void> {
  if (!html.trim()) throw new Error('Nothing to print')
  const electronAPI = getElectronAPI()
  const channel = options.kind === 'receipt' ? 'printReceipt' : `print.${options.kind}`

  try {
    const printOpts = {
      ...(options.deviceName ? { deviceName: options.deviceName } : {}),
    }
    if (electronAPI?.print?.[options.kind]) {
      await electronAPI.print[options.kind](html, printOpts)
      return
    }
    if (electronAPI?.printReceipt) {
      await electronAPI.printReceipt(html, printOpts)
      return
    }
  } catch (error) {
    console.warn('[printer] Electron IPC failed', error)
    throw error instanceof Error ? error : new Error('Thermal print failed')
  }
  throw new Error('Desktop printing is unavailable in this environment')
}

/** Render a kitchen ticket using the same logic as the print preview (shared template). */
export function renderKitchenTicket(data: KitchenTicketData, options: KitchenTicketOptions): string {
  return buildKitchenTicketHtml(data, options)
}

/** Render the same ticket as plain ESC/POS-compatible text for USB/Bluetooth printers. */
export function renderKitchenTicketEscPos(data: KitchenTicketData, options: KitchenTicketOptions): string {
  return buildKitchenTicketText(data, options)
}
