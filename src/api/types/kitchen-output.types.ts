export type KitchenOutputMode = 'KDS' | 'KPS' | 'HYBRID' | 'DISABLED'
export type KitchenPaperSize = '58mm' | '80mm' | 'custom'

export interface KitchenPrinter {
  id: string
  name: string
  type: 'KITCHEN' | 'RECEIPT' | 'BILL' | 'LABEL' | string
  connection: 'USB' | 'BLUETOOTH' | 'ETHERNET' | 'NETWORK' | string
  address: string
  isDefault?: boolean
  config?: Record<string, unknown>
  isActive?: boolean
}

export interface KitchenOutputConfig {
  kitchenOutputMode: KitchenOutputMode
  kitchenPrinterId?: string | null
  kitchenTicketCopies: number
  kitchenPaperSize: KitchenPaperSize
  kitchenFontSize: number
  kitchenLineSpacing: number
  kitchenShowRestaurantName: boolean
  kitchenShowBranchName: boolean
  kitchenShowTableNumber: boolean
  kitchenShowCaptainName: boolean
  kitchenShowTimestamps: boolean
  kitchenShowItemNotes: boolean
  kitchenShowModifiers: boolean
}

export interface KitchenOutputPreviewRequest {
  mode?: KitchenOutputMode
  printerId?: string | null
  copies?: number
  paperSize?: KitchenPaperSize
  fontSize?: number
  lineSpacing?: number
  showRestaurantName?: boolean
  showBranchName?: boolean
  showTableNumber?: boolean
  showCaptainName?: boolean
  showTimestamps?: boolean
  showItemNotes?: boolean
  showModifiers?: boolean
  orderId?: string | null
  isReprint?: boolean
}

export interface KitchenOutputPreviewResponse {
  ticketContent: string
  isSample: boolean
  orderId?: string | null
}

export interface PrinterTestRequest {
  printerId: string
  copies?: number
}

export interface PrinterTestResponse {
  ok: boolean
  message?: string
  printerId?: string
}

/** Default configuration matching the requirements (defaults called out in spec). */
export const DEFAULT_KITCHEN_OUTPUT_CONFIG: KitchenOutputConfig = {
  kitchenOutputMode: 'KDS',
  kitchenPrinterId: null,
  kitchenTicketCopies: 1,
  kitchenPaperSize: '80mm',
  kitchenFontSize: 12,
  kitchenLineSpacing: 1,
  kitchenShowRestaurantName: true,
  kitchenShowBranchName: true,
  kitchenShowTableNumber: true,
  kitchenShowCaptainName: true,
  kitchenShowTimestamps: true,
  kitchenShowItemNotes: true,
  kitchenShowModifiers: true,
}

export function isKpsMode(mode: KitchenOutputMode): boolean {
  return mode === 'KPS' || mode === 'HYBRID'
}

export function isPrintingMode(mode: KitchenOutputMode): boolean {
  return mode === 'KPS' || mode === 'HYBRID'
}
