import { BrowserWindow, app } from 'electron'
import { writeFile, unlink } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { randomUUID } from 'crypto'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { getPreferredPrinterForRole, type PrinterRole } from './store/secureStore'

const execFileAsync = promisify(execFile)

export type PrintDocumentKind = 'kitchen' | 'receipt'

export type PrintHtmlOptions = {
  deviceName?: string | null
  silent?: boolean
}

type SystemPrinter = {
  name: string
  displayName?: string
  isDefault?: boolean
  status?: number | string
}

const VIRTUAL_PRINTER = /pdf|xps|onenote|fax|document\s*writer|print\s*to|microsoft\s*print|preview/i
const THERMAL_HINT = /thermal|receipt|pos\b|pos[-_\s]?\d|epson|tm[-_\s]?[a-z0-9]|star\s|tvs|rongta|xprinter|xp[-_\s]?\d|gprinter|gp[-_\s]?\d|bixolon|citizen|tsp\d*|rp[-_\s]?\d|zj[-_\s]?\d|mtp[-_\s]?|hoin|everycom|rugtek|seiko|munbyn|rollo|printer\s*80|printer\s*58|80mm|58mm/i
const OFFLINE_HINT = /looking for printer|unable to locate|not responding|offline|unreachable|timed out|connection refused|destination unreachable/i

function isPhysicalPrinter(printer: SystemPrinter) {
  const label = `${printer.name ?? ''} ${printer.displayName ?? ''}`.trim()
  if (!label) return false
  return !VIRTUAL_PRINTER.test(label)
}

function normalizeName(value: string) {
  return value.trim().toLowerCase().replace(/[_\s-]+/g, ' ')
}

function pickPrinter(printers: SystemPrinter[], preferred?: string | null): SystemPrinter | null {
  const physical = printers.filter(isPhysicalPrinter)
  if (!physical.length) return null

  if (preferred) {
    const want = normalizeName(preferred)
    const match = physical.find((p) => {
      const name = normalizeName(p.name || '')
      const display = normalizeName(p.displayName || '')
      return name === want
        || display === want
        || name.includes(want)
        || want.includes(name)
        || display.includes(want)
        || want.includes(display)
    })
    if (match) return match
  }

  const thermal = physical.find((p) => THERMAL_HINT.test(`${p.name} ${p.displayName ?? ''}`))
  if (thermal) return thermal

  return physical.find((p) => p.isDefault) ?? physical[0]
}

async function listCupsQueues(): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync('lpstat', ['-a'], { timeout: 5_000 })
    return stdout
      .split('\n')
      .map((line) => line.trim().split(/\s+/)[0])
      .filter(Boolean)
  } catch {
    return []
  }
}

/** Electron may use spaces; CUPS usually uses underscores — resolve the real queue. */
async function resolveCupsQueue(printer: SystemPrinter): Promise<string> {
  const candidates = [
    printer.name,
    printer.displayName,
    (printer.name || '').replace(/\s+/g, '_'),
    (printer.displayName || '').replace(/\s+/g, '_'),
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean)

  const queues = await listCupsQueues()
  if (!queues.length) return candidates[0]

  for (const candidate of candidates) {
    const exact = queues.find((q) => q === candidate)
    if (exact) return exact
  }

  for (const candidate of candidates) {
    const want = normalizeName(candidate)
    const soft = queues.find((q) => normalizeName(q) === want)
    if (soft) return soft
  }

  for (const candidate of candidates) {
    const want = normalizeName(candidate)
    const partial = queues.find((q) => {
      const n = normalizeName(q)
      return n.includes(want) || want.includes(n)
    })
    if (partial) return partial
  }

  return candidates[0]
}

async function cupsPrinterStatus(queue: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync('lpstat', ['-p', queue, '-l'], { timeout: 5_000 })
    return stdout
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return message
  }
}

async function cupsJobDetails(jobId: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync('lpstat', ['-l', '-o', jobId], { timeout: 5_000 })
    return stdout
  } catch {
    try {
      const { stdout } = await execFileAsync('lpstat', ['-l', '-o'], { timeout: 5_000 })
      return stdout
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * `lp` only means "accepted into queue". For AirPrint/Wi‑Fi printers that are off
 * the network, CUPS sits on "Looking for printer" forever — treat that as failure.
 */
async function waitForCupsJobProgress(queue: string, jobId: string, timeoutMs = 12_000): Promise<void> {
  const started = Date.now()
  let lastStatus = ''

  while (Date.now() - started < timeoutMs) {
    const printerStatus = await cupsPrinterStatus(queue)
    const jobStatus = await cupsJobDetails(jobId)
    lastStatus = `${printerStatus}\n${jobStatus}`

    if (OFFLINE_HINT.test(lastStatus)) {
      throw new Error(
        `Printer "${queue}" is offline or unreachable (Looking for printer). `
        + 'Turn the printer ON, join the same Wi‑Fi as this Mac, then retry Test print. '
        + 'Epson drivers are not needed for HP AirPrint.',
      )
    }

    // Job left the queue → CUPS handed it off / finished.
    if (!jobStatus.includes(jobId) && !printerStatus.includes(jobId)) {
      return
    }

    // Actively printing without offline hints — good enough.
    if (/printing|sending|processing/i.test(lastStatus) && !OFFLINE_HINT.test(lastStatus)) {
      // Give it a moment; if it stays "printing" without offline, accept.
      await sleep(1_500)
      const again = `${await cupsPrinterStatus(queue)}\n${await cupsJobDetails(jobId)}`
      if (OFFLINE_HINT.test(again)) {
        throw new Error(
          `Printer "${queue}" went offline while printing. Check power and Wi‑Fi, then retry.`,
        )
      }
      if (!again.includes(jobId) || /printing|sending|processing/i.test(again)) {
        return
      }
    }

    await sleep(800)
  }

  if (OFFLINE_HINT.test(lastStatus) || /looking for printer/i.test(lastStatus)) {
    throw new Error(
      `Printer "${queue}" is offline or unreachable. Power it on and keep it on the same Wi‑Fi as this Mac.`,
    )
  }

  // Timed out still queued — likely unreachable.
  throw new Error(
    `Print job to "${queue}" did not start in time. `
    + 'Open System Settings → Printers & Scanners, confirm the printer is Online, then Save + Test print again.',
  )
}

async function printPdfViaCups(pdfPath: string, queue: string, isThermal = false): Promise<void> {
  const lpArgs = isThermal
    ? ['-d', queue, '-n', '1', '-t', `DiningHub-${Date.now()}`, pdfPath]
    : ['-d', queue, '-n', '1', '-o', 'fit-to-page', '-o', 'media=A4', '-t', `DiningHub-${Date.now()}`, pdfPath]
  const { stdout, stderr } = await execFileAsync('lp', lpArgs, { timeout: 20_000 })

  const combined = `${stdout}\n${stderr}`
  const match = combined.match(/request id is\s+(\S+)/i)
  const jobId = match?.[1]
  if (!jobId) {
    // Some CUPS builds print little; still verify printer isn't offline.
    const status = await cupsPrinterStatus(queue)
    if (OFFLINE_HINT.test(status)) {
      throw new Error(
        `Printer "${queue}" is offline. Turn it ON and connect to the same Wi‑Fi as this Mac.`,
      )
    }
    return
  }

  await waitForCupsJobProgress(queue, jobId)
}

async function printPdfViaWindows(pdfPath: string, printerName: string): Promise<void> {
  const ps = `
$ErrorActionPreference = 'Stop'
$printer = '${printerName.replace(/'/g, "''")}'
$path = '${pdfPath.replace(/'/g, "''")}'
Start-Process -FilePath $path -Verb PrintTo -ArgumentList $printer -WindowStyle Hidden -Wait
`
  await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 30_000 })
}

/** Most reliable path on macOS: HTML → PDF → CUPS `lp`. */
async function printViaPdfPipeline(
  win: BrowserWindow,
  target: SystemPrinter,
  isThermal = false,
): Promise<void> {
  const pdf = await win.webContents.printToPDF(
    isThermal
      ? {
          printBackground: true,
          landscape: false,
          // printToPDF expects inches (80mm x 297mm)
          pageSize: { width: 80 / 25.4, height: 297 / 25.4 },
          margins: { marginType: 'none' },
        }
      : {
          printBackground: true,
          landscape: false,
          pageSize: 'A4',
          margins: { marginType: 'printableArea' },
        },
  )

  const pdfPath = join(tmpdir(), `dininghub-print-${randomUUID()}.pdf`)
  await writeFile(pdfPath, pdf)

  try {
    if (process.platform === 'darwin' || process.platform === 'linux') {
      const queue = await resolveCupsQueue(target)
      console.log('[print] CUPS queue resolved', { electron: target.name, queue, isThermal })
      await printPdfViaCups(pdfPath, queue, isThermal)
      return
    }
    if (process.platform === 'win32') {
      try {
        await printPdfViaWindows(pdfPath, target.displayName || target.name)
        return
      } catch (winError) {
        console.warn('[print] Windows PrintTo failed, falling back to Electron silent', winError)
      }
    }
    throw new Error('PDF print pipeline unavailable on this OS')
  } finally {
    await unlink(pdfPath).catch(() => undefined)
  }
}

export function isThermalPrinter(target: SystemPrinter): boolean {
  return THERMAL_HINT.test(`${target.name} ${target.displayName ?? ''}`)
}

export function buildSilentOpts(
  target: SystemPrinter,
  options: { usePrinterDefault?: boolean } = {},
): Electron.WebContentsPrintOptions {
  const thermal = isThermalPrinter(target)
  const opts: Electron.WebContentsPrintOptions = {
    silent: true,
    printBackground: true,
    deviceName: target.name,
    copies: 1,
    color: !thermal,
    margins: thermal ? { marginType: 'none' } : { marginType: 'printableArea' },
    scaleFactor: 100,
  }
  if (thermal && !options.usePrinterDefault) {
    opts.pageSize = { width: 80_000, height: 297_000 }
  } else {
    ;(opts as Electron.WebContentsPrintOptions & { usePrinterDefaultPageSize?: boolean })
      .usePrinterDefaultPageSize = true
  }
  return opts
}

const THERMAL_PRINT_CSS = `<style id="dininghub-thermal-print-css">
@media print {
  @page { margin: 0; size: 80mm 297mm; }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background-color: #ffffff !important;
    color: #000000 !important;
    width: 80mm !important;
    max-width: 80mm !important;
    -webkit-print-color-adjust: exact;
  }
}
</style>`

export function normalizeThermalHtml(html: string): string {
  // Preserve explicit 58mm kitchen tickets; normalize 80mm/receipt HTML for Chromium print.
  if (/\b(55|58)mm\b/i.test(html)) return html
  const normalized = html.replace(/@page\s*\{[^}]*80mm\s+auto[^}]*\}/gi, '@page { margin: 0; size: 80mm 297mm; }')
  if (normalized.includes('dininghub-thermal-print-css')) return normalized
  if (/<\/head>/i.test(normalized)) {
    return normalized.replace(/<\/head>/i, `${THERMAL_PRINT_CSS}</head>`)
  }
  return `${THERMAL_PRINT_CSS}${normalized}`
}

function runElectronSilent(win: BrowserWindow, opts: Electron.WebContentsPrintOptions, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve()
    }
    const timer = setTimeout(() => {
      finish(new Error(`Electron silent print timed out on "${opts.deviceName || 'printer'}"`))
    }, timeoutMs)
    try {
      win.webContents.print(opts, (success, failureReason) => {
        if (success) finish()
        else if (failureReason === 'cancelled') finish(new Error('Print cancelled'))
        else finish(new Error(failureReason?.trim() || 'Silent print failed'))
      })
    } catch (error) {
      finish(error instanceof Error ? error : new Error('Print failed to start'))
    }
  })
}

/** Load HTML and print — prefer CUPS/PDF on macOS (fixes HP timeout), else Electron silent. */
export async function printHtmlDocument(
  html: string,
  kind: PrintDocumentKind,
  options: PrintHtmlOptions = {},
): Promise<void> {
  const file = join(tmpdir(), `dininghub-${kind}-${randomUUID()}.html`)
  await writeFile(file, normalizeThermalHtml(html), 'utf8')

  const win = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    width: 320,
    height: 800,
    autoHideMenuBar: true,
    webPreferences: { sandbox: false },
  })

  const errors: string[] = []

  try {
    await Promise.race([
      win.loadFile(file),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Print preview failed to load')), 6_000)
      }),
    ])

    await new Promise<void>((resolve) => {
      if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => resolve())
      else resolve()
    })
    await new Promise((resolve) => setTimeout(resolve, 300))

    const printers = (await win.webContents.getPrintersAsync().catch(() => [])) as SystemPrinter[]
    const role: PrinterRole = kind === 'kitchen' ? 'kitchen' : 'receipt'
    const preferred = options.deviceName?.trim() || getPreferredPrinterForRole(role)
    const target = pickPrinter(printers, preferred)

    console.log('[print]', {
      kind,
      preferred,
      target: target?.name,
      platform: process.platform,
      appVersion: app.getVersion(),
      printers: printers.map((p) => p.name),
    })

    if (!target?.name) {
      throw new Error(
        role === 'kitchen'
          ? 'No kitchen/KDS printer selected — open Connect printer and Save one'
          : 'No POS bill printer selected — open Connect printer and Save one',
      )
    }

    const thermal = isThermalPrinter(target)

    // 1) macOS/Linux: PDF → CUPS `lp` (works with HP Smart Tank when Electron silent hangs).
    if (process.platform === 'darwin' || process.platform === 'linux') {
      try {
        await printViaPdfPipeline(win, target, thermal)
        console.log('[print] CUPS/PDF print confirmed for', target.name)
        return
      } catch (cupsError) {
        const message = cupsError instanceof Error ? cupsError.message : String(cupsError)
        console.warn('[print] CUPS/PDF failed', message)
        errors.push(message)
        // Offline / unreachable: don't fall through to silent (it will hang).
        if (OFFLINE_HINT.test(message) || /offline|unreachable|same Wi/i.test(message)) {
          throw cupsError instanceof Error ? cupsError : new Error(message)
        }
      }
    }

    // 2) Electron silent print (Windows primary / Unix fallback).
    // Some thermal drivers reject explicit 80x297mm pageSize; retry with driver default page size.
    try {
      await runElectronSilent(win, buildSilentOpts(target), 10_000)
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      return
    } catch (silentError) {
      const message = silentError instanceof Error ? silentError.message : String(silentError)
      console.warn('[print] silent failed', message)
      errors.push(`Silent: ${message}`)

      if (thermal && message !== 'Print cancelled') {
        try {
          await runElectronSilent(win, buildSilentOpts(target, { usePrinterDefault: true }), 10_000)
          await new Promise((resolve) => setTimeout(resolve, 1_000))
          return
        } catch (retryError) {
          const retryMessage = retryError instanceof Error ? retryError.message : String(retryError)
          console.warn('[print] silent default-pageSize retry failed', retryMessage)
          errors.push(`Silent (default): ${retryMessage}`)
        }
      }
    }

    // 3) Windows PDF PrintTo fallback.
    if (process.platform === 'win32') {
      try {
        await printViaPdfPipeline(win, target, thermal)
        return
      } catch (winError) {
        const message = winError instanceof Error ? winError.message : String(winError)
        errors.push(`Windows: ${message}`)
      }
    }

    throw new Error(
      `Print failed for "${target.displayName || target.name}". ${errors.join(' | ') || 'Unknown error'}`,
    )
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
      const preferredReceipt = Boolean(receipt && (
        normalizeName(p.name || '') === normalizeName(receipt)
        || normalizeName(p.displayName || '') === normalizeName(receipt)
      ))
      const preferredKitchen = Boolean(kitchen && (
        normalizeName(p.name || '') === normalizeName(kitchen)
        || normalizeName(p.displayName || '') === normalizeName(kitchen)
      ))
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
