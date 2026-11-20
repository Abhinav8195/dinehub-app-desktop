import apiClient, { unwrap } from './client'
import type { ApiResponse } from './types/common'
import type {
  KitchenOutputConfig,
  KitchenOutputPreviewRequest,
  KitchenOutputPreviewResponse,
  KitchenPrinter,
  PrinterTestRequest,
  PrinterTestResponse,
} from './types/kitchen-output.types'
import { DEFAULT_KITCHEN_OUTPUT_CONFIG } from './types/kitchen-output.types'

/** Normalize a printer record from the `/pos/settings/printers` endpoint into KitchenPrinter. */
function normalizePrinter(raw: unknown): KitchenPrinter {
  const p = raw as Record<string, unknown>
  return {
    id: String(p.id ?? ''),
    name: String(p.name ?? p.printerName ?? 'Kitchen Printer'),
    type: (p.type ?? 'KITCHEN') as KitchenPrinter['type'],
    connection: (p.connection ?? 'USB') as KitchenPrinter['connection'],
    address: String(p.address ?? p.host ?? p.ip ?? ''),
    isDefault: Boolean(p.isDefault),
    isActive: p.isActive !== false,
    config: typeof p.config === 'object' && p.config !== null ? (p.config as Record<string, unknown>) : undefined,
  }
}

export const kitchenOutputApi = {
  /** GET /pos/settings/kitchen-output — read current kitchen output config for the tenant. */
  get: async (): Promise<KitchenOutputConfig> => {
    const data = await unwrap(apiClient.get<ApiResponse<KitchenOutputConfig>>('/pos/settings/kitchen-output'))
    return {
      ...DEFAULT_KITCHEN_OUTPUT_CONFIG,
      ...data,
    }
  },

  /** PATCH /pos/settings/kitchen-output — persist kitchen output config. */
  update: async (body: Partial<KitchenOutputConfig>): Promise<KitchenOutputConfig> => {
    const data = await unwrap(apiClient.patch<ApiResponse<KitchenOutputConfig>>('/pos/settings/kitchen-output', body))
    return {
      ...DEFAULT_KITCHEN_OUTPUT_CONFIG,
      ...data,
    }
  },

  /** GET /pos/settings/printers — list active printers for the tenant. */
  listPrinters: async (): Promise<KitchenPrinter[]> => {
    const data = await unwrap(apiClient.get<ApiResponse<KitchenPrinter[] | { printers?: KitchenPrinter[] }>>('/pos/settings/printers'))
    const printers = Array.isArray(data) ? data : (data?.printers ?? data ?? [])
    return Array.isArray(printers) ? printers.map(normalizePrinter) : []
  },

  /** POST /pos/settings/printers/test — send a test print to validate printer config. */
  testPrinter: async (request: PrinterTestRequest): Promise<PrinterTestResponse> => {
    return unwrap(
      apiClient.post<ApiResponse<PrinterTestResponse>>('/pos/settings/printers/test', {
        printerId: request.printerId,
        copies: request.copies ?? 1,
      }),
    )
  },

  /** POST /pos/settings/kitchen-output/preview — render a kitchen ticket preview (sample or real order). */
  preview: async (request: KitchenOutputPreviewRequest): Promise<KitchenOutputPreviewResponse> => {
    return unwrap(
      apiClient.post<ApiResponse<KitchenOutputPreviewResponse>>('/pos/settings/kitchen-output/preview', request),
    )
  },
}
