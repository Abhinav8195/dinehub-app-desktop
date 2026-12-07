export type PrinterMedia = 'auto' | 'sheet' | '58mm' | '80mm'

export interface PrintHtmlOptions {
  deviceName?: string | null
  silent?: boolean
  copies?: number
  paperSize?: '58mm' | '80mm' | 'custom'
  media?: PrinterMedia
}
