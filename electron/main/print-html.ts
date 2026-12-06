import { BrowserWindow } from 'electron'
import { writeFile, unlink } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { randomUUID } from 'crypto'
import { getPreferredPrinterForRole, type PrinterRole } from './store/secureStore'

export type PrintDocumentKind = 'kitchen' | 'receipt'

export type PrintHtmlOptions = {
  /** Exact OS printer name from getPrintersAsync(). */
  deviceName?: string | null
  /** Prefer silent print when a device is known (default true). */
  silent?: boolean
}

type SystemPrinter = {
  name: string
  displayName?: string
  isDefault?: boolean
  status?: number | string
}

const VIRTUAL_PRINTER = /pdf|xps|onenote|fax|document\s*writer|print\s*to|microsoft\s*print|preview/i
const THERMAL_HINT = /thermal|receipt|pos|epson|tm-|star\s|tvs|rongta|xprinter|gprinter|bixolon|citizen|tsp|rp-|printer\s*80|printer\s*58|80mm|58mm/i

function isPhysicalPrinter(printer: SystemPrinter) {
  const label = `${printer.name ?? ''} ${printer.displayName ?? ''}`.trim()
  if (!label) return false
  return !VIRTUAL_PRINTER.test(label)
}

function pickPrinter(printers: SystemPrinter[], preferred?: string | null): SystemPrinter | null {
  const physical = printers.filter(isPhysicalPrinter)
  if (!physical.length) return null

  if (preferred) {
    const match = physical.find(
      (p) => p.name === preferred || p.displayName === preferred
        || p.name?.toLowerCase() === preferred.toLowerCase()
        || p.displayName?.toLowerCase() === preferred.toLowerCase(),
    )
    if (match) return match
  }

  const thermal = physical.find((p) => THERMAL_HINT.test(`${p.name} ${p.displayName ?? ''}`))
  if (thermal) return thermal

  return physical.find((p) => p.isDefault) ?? physical[0]
}

function isThermalLike(printer: SystemPrinter) {
  return THERMAL_HINT.test(`${printer.name} ${printer.displayName ?? ''}`)
}

/** Load HTML in a hidden window and print silently to the preferred printer. */
export async function printHtmlDocument(
  html: string,
  kind: PrintDocumentKind,
  options: PrintHtmlOptions = {},
): Promise<void> {
  const file = join(tmpdir(), `dininghub-${kind}-${randomUUID()}.html`)
  await writeFile(file, html, 'utf8')

  const win = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    width: 420,
    height: 800,
    autoHideMenuBar: true,
    webPreferences: { sandbox: false },
  })

  // Keep short — stuck printer drivers must not freeze the Orders "Printing…" UI.
  const PRINT_TIMEOUT_MS = 10_000

  try {
    await Promise.race([
      win.loadFile(file),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Print preview failed to load')), 8_000)
      }),
    ])

    await new Promise<void>((resolve) => {
      if (win.webContents.isLoading()) {
        win.webContents.once('did-finish-load', () => resolve())
      } else {
        resolve()
      }
    })
    await new Promise((resolve) => setTimeout(resolve, 200))

    const printers = (await win.webContents.getPrintersAsync().catch(() => [])) as SystemPrinter[]
    const role: PrinterRole = kind === 'kitchen' ? 'kitchen' : 'receipt'
    const preferred = options.deviceName?.trim() || getPreferredPrinterForRole(role)
    const target = pickPrinter(printers, preferred)
    if (!target?.name) {
      throw new Error(
        role === 'kitchen'
          ? 'No kitchen/KDS printer connected — open Connect printer and select one'
          : 'No POS bill printer connected — open Connect printer and select one',
      )
    }

    const baseOpts: Electron.WebContentsPrintOptions = {
      silent: true,
      printBackground: true,
      deviceName: target.name,
      copies: 1,
      margins: { marginType: 'none' },
      scaleFactor: 100,
    }

    // Custom micron page size only for thermal-like devices — inkjet (HP etc.) can hang on it.
    if (isThermalLike(target)) {
      baseOpts.pageSize = { width: 80_000, height: 297_000 }
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false
      const finish = (error?: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (error) reject(error)
        else resolve()
      }

      const timer = setTimeout(
        () => finish(new Error(
          `Print timed out on "${target.name}". Check printer power/paper, or pick another printer.`,
        )),
        PRINT_TIMEOUT_MS,
      )

      try {
        win.webContents.print(baseOpts, (success, failureReason) => {
          if (success) {
            finish()
            return
          }
          if (failureReason === 'cancelled') {
            finish(new Error('Print cancelled'))
            return
          }
          finish(new Error(
            failureReason?.trim()
              || `Print failed on "${target.name}". Reconnect the printer and try again.`,
          ))
        })
      } catch (error) {
        finish(error instanceof Error ? error : new Error('Print failed to start'))
      }
    })

    await new Promise((resolve) => setTimeout(resolve, 300))
  } finally {
    if (!win.isDestroyed()) win.close()
    await unlink(file).catch(() => undefined)
  }
}

export async function listSystemPrinters(): Promise<Array<SystemPrinter & {
  preferred?: boolean
  preferredReceipt?: boolean
  preferredKitchen?: boolean
}>> {
  const receipt = getPreferredPrinterForRole('receipt')
  const kitchen = getPreferredPrinterForRole('kitchen')
  const probe = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    width: 100,
    height: 100,
    webPreferences: { sandbox: false },
  })
  try {
    const printers = (await probe.webContents.getPrintersAsync().catch(() => [])) as SystemPrinter[]
    return printers.map((p) => {
      const preferredReceipt = Boolean(receipt && (p.name === receipt || p.displayName === receipt))
      const preferredKitchen = Boolean(kitchen && (p.name === kitchen || p.displayName === kitchen))
      return {
        ...p,
        preferred: preferredReceipt || preferredKitchen,
        preferredReceipt,
        preferredKitchen,
      }
    })
  } finally {
    if (!probe.isDestroyed()) probe.close()
  }
}
