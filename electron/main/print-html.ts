import { BrowserWindow } from 'electron'
import { mkdtemp, writeFile, unlink, rmdir } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { getPreferredPrinterForRole, getPrinterMedia, type PrinterRole } from './store/secureStore'
import type { PrintHtmlOptions, PrinterMedia } from '../../src/lib/print/options'

export type { PrintHtmlOptions } from '../../src/lib/print/options'

const execFileAsync = promisify(execFile)

export type PrintDocumentKind = 'kitchen' | 'receipt' | 'report'

type SystemPrinter = {
  name: string
  displayName?: string
  isDefault?: boolean
  status?: number | string
}

const VIRTUAL_PRINTER = /pdf|xps|onenote|fax|document\s*writer|print\s*to|microsoft\s*print|preview/i
const usesCups = () => process.platform === 'darwin' || process.platform === 'linux'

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
    return physical.find((p) => p.name === preferred)
      ?? physical.find((p) => normalizeName(p.name) === want || normalizeName(p.displayName || '') === want)
      ?? null
  }

  return physical.find((p) => p.isDefault) ?? (physical.length === 1 ? physical[0] : null)
}

async function listCupsQueues(): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync('lpstat', ['-a'], { timeout: 2_000 })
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

  return candidates[0]
}

async function withDeadline<T>(operation: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function namedRollWidth(label: string): 58 | 80 | undefined {
  if (/(?:^|\D)(?:57|58)(?:\s*mm|[xX]\d)/i.test(label)) return 58
  if (/(?:^|\D)(?:79|80)(?:\s*mm|[xX]\d)/i.test(label)) return 80
}

function rollWidthFor(media: PrinterMedia, label: string, paperSize?: PrintHtmlOptions['paperSize']): 58 | 80 | undefined {
  if (media === 'sheet') return undefined
  if (media === '58mm') return 58
  if (media === '80mm') return 80
  return namedRollWidth(label) ?? (/thermal|receipt/i.test(label) ? (paperSize === '58mm' ? 58 : 80) : undefined)
}

async function printViaCups(
  win: BrowserWindow, target: SystemPrinter, path: string, copies: number, media: PrinterMedia,
  paperSize?: PrintHtmlOptions['paperSize'],
): Promise<void> {
  const queue = await resolveCupsQueue(target)
  const driverPaper = media === 'auto'
    ? await execFileAsync('lpoptions', ['-p', queue, '-l'], { timeout: 2_000 }).then(({ stdout }) =>
      stdout.match(/^PageSize(?:\/[^:]*)?:.*?\*(\S+)/m)?.[1] ?? '',
    ).catch(() => '')
    : ''
  const label = `${target.name} ${target.displayName ?? ''}`
  const driverRoll = namedRollWidth(driverPaper)
  const rollWidth = driverRoll ?? rollWidthFor(media, driverPaper ? '' : label, paperSize)
  const pdf = await withDeadline(win.webContents.printToPDF({
    printBackground: true,
    pageSize: rollWidth ? { width: rollWidth / 25.4, height: 200 / 25.4 } : /^Letter(?:\.|$)/i.test(driverPaper) ? 'Letter' : 'A4',
    margins: rollWidth ? { top: 0, right: 0, bottom: 0, left: 0 } : undefined,
  }), 5_000, 'Preparing the print document took too long.')
  await writeFile(path, pdf)
  try {
    const { stdout } = await execFileAsync('lp', [
      '-d', queue, '-n', String(copies),
      ...(rollWidth ? [] : ['-o', 'fit-to-page']),
      '-t', 'DiningHub', '--', path,
    ], { timeout: 5_000 })
    // CUPS owns delivery after submission. A sleeping printer can wake up later.
    console.info('[print] CUPS accepted job', stdout.trim() || queue)
  } catch (error) {
    const failure = error as { killed?: boolean; stderr?: string }
    if (failure.killed) throw new Error(`Print submission timed out. Check the queue for "${queue}" before retrying.`)
    throw new Error(`Could not send print to "${queue}". ${failure.stderr?.trim() || 'Check the printer queue in system settings.'}`)
  }
}

function printWithDriver(win: BrowserWindow, opts: Electron.WebContentsPrintOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    win.once('closed', () => reject(new Error('Print cancelled')))
    win.webContents.print(opts, (success, failureReason) => {
      if (success) resolve()
      else if (/cancel/i.test(failureReason || '')) reject(new Error('Print cancelled'))
      else reject(new Error(failureReason?.trim() || 'The system print driver rejected the job.'))
    })
  })
}

export async function printHtmlDocument(
  html: string,
  kind: PrintDocumentKind,
  options: PrintHtmlOptions = {},
  parent?: BrowserWindow,
): Promise<void> {
  if (typeof html !== 'string' || !html.trim()) throw new Error('Nothing to print.')
  const interactive = kind === 'report' || options.silent === false
  const requestedCopies = options.copies ?? 1
  const copies = Number.isInteger(requestedCopies) && requestedCopies > 0 ? Math.min(requestedCopies, 20) : 1
  const dir = await mkdtemp(join(tmpdir(), 'dininghub-print-'))
  const file = join(dir, 'document.html')
  const pdf = join(dir, 'document.pdf')
  let win: BrowserWindow | undefined

  try {
    await writeFile(file, html, 'utf8')
    win = new BrowserWindow({
      parent: interactive ? parent : undefined,
      show: false,
      skipTaskbar: true,
      autoHideMenuBar: true,
      title: 'DiningHub Print',
      width: interactive ? 780 : 420,
      height: 720,
      webPreferences: { javascript: false, sandbox: true, partition: 'dininghub-print' },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    let domReady = false
    win.webContents.once('dom-ready', () => { domReady = true })
    try {
      await withDeadline(win.loadFile(file), 5_000, 'The print document could not load in time.')
    } catch (error) {
      if (!domReady) throw error
      // A slow remote logo should not block a receipt whose text is already loaded.
      win.webContents.stop()
    }

    if (interactive) {
      win.show()
      await printWithDriver(win, { silent: false, printBackground: true, copies })
      return
    }

    const role: PrinterRole = kind === 'kitchen' ? 'kitchen' : 'receipt'
    const preferred = options.deviceName?.trim() || getPreferredPrinterForRole(role)
    const target = pickPrinter(await discoverPrinters(win), preferred)
    if (!target?.name) {
      if (preferred) throw new Error(`Printer "${preferred}" was not found. Refresh and select it in Connect printer.`)
      throw new Error(
        role === 'kitchen'
          ? 'Select a kitchen printer in Connect printer.'
          : 'Select a POS bill printer in Connect printer.',
      )
    }

    const media = options.media ?? getPrinterMedia(target.name)
    if (usesCups()) {
      await printViaCups(win, target, pdf, copies, media, options.paperSize)
      return
    }

    const thermal = rollWidthFor(media, `${target.name} ${target.displayName ?? ''}`, options.paperSize)
    await withDeadline(
      printWithDriver(win, {
        silent: true,
        printBackground: true,
        deviceName: target.name,
        copies,
        color: !thermal,
        margins: { marginType: thermal ? 'none' : 'printableArea' },
      }),
      8_000,
      `Printer driver timed out. Check the queue for "${target.displayName || target.name}" before retrying.`,
    )
  } finally {
    if (win && !win.isDestroyed()) win.destroy()
    await Promise.all([unlink(file).catch(() => undefined), unlink(pdf).catch(() => undefined)])
    await rmdir(dir).catch(() => undefined)
  }
}

async function discoverPrinters(win: BrowserWindow): Promise<SystemPrinter[]> {
  const printers = await withDeadline(win.webContents.getPrintersAsync(), 2_000, 'Printer detection timed out.')
    .catch((error) => {
      if (!usesCups()) throw error
      return []
    })
  if (printers.some(isPhysicalPrinter) || !usesCups()) return printers
  const queues = (await listCupsQueues()).filter((name) => !printers.some((printer) => printer.name === name))
  return [...printers, ...queues.map((name) => ({ name }))]
}

export async function listSystemPrinters(): Promise<Array<SystemPrinter & {
  preferred?: boolean
  preferredReceipt?: boolean
  preferredKitchen?: boolean
  media: PrinterMedia
}>> {
  const receipt = getPreferredPrinterForRole('receipt')
  const kitchen = getPreferredPrinterForRole('kitchen')
  const probe = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    width: 100,
    height: 100,
    webPreferences: { sandbox: true },
  })
  try {
    const printers = await discoverPrinters(probe)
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
        media: getPrinterMedia(p.name),
        preferred: preferredReceipt || preferredKitchen,
        preferredReceipt,
        preferredKitchen,
      }
    })
  } finally {
    if (!probe.isDestroyed()) probe.destroy()
  }
}
