import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { printHtmlDocument } from './print-html'

const mocks = vi.hoisted(() => ({
  getPrinters: vi.fn(),
  print: vi.fn(),
  pdf: vi.fn(),
  command: vi.fn(),
  preferred: vi.fn(),
  media: vi.fn(),
}))

vi.mock('electron', () => ({
  BrowserWindow: class extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), {
      getPrintersAsync: mocks.getPrinters,
      printToPDF: mocks.pdf,
      print: mocks.print,
      setWindowOpenHandler: vi.fn(),
    })
    show() {}
    async loadFile() {}
    isDestroyed() { return false }
    destroy() { this.emit('closed') }
  },
}))

vi.mock('child_process', () => ({
  execFile: Object.assign(() => undefined, { [Symbol.for('nodejs.util.promisify.custom')]: mocks.command }),
}))
vi.mock('./store/secureStore', () => ({ getPreferredPrinterForRole: mocks.preferred, getPrinterMedia: mocks.media }))

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
const setPlatform = (value: NodeJS.Platform) => Object.defineProperty(process, 'platform', { ...platform, value })
const html = '<main>DiningHub test receipt</main>'

beforeEach(() => {
  mocks.preferred.mockReset()
  mocks.media.mockReturnValue('auto')
  mocks.getPrinters.mockResolvedValue([
    { name: 'HP_Smart_Tank_530_series', displayName: 'HP Smart Tank 530 series', isDefault: true },
    { name: 'Epson_TM_Queue', displayName: 'Epson TM Queue' },
  ])
  mocks.pdf.mockResolvedValue(Buffer.from('%PDF-1.7'))
  mocks.print.mockImplementation((_options, callback) => callback(true))
  mocks.command.mockImplementation(async (command, args) => {
    if (command === 'lpstat') {
      return { stdout: 'HP_Smart_Tank_530_series accepting requests\nEpson_TM_Queue accepting requests\n' }
    }
    if (command === 'lpoptions') {
      return { stdout: args[1] === 'Epson_TM_Queue' ? 'PageSize/Media Size: *58x200mm 80x200mm' : 'PageSize/Media Size: Letter *A4' }
    }
    if (command === 'lp') {
      expect(existsSync(args.at(-1))).toBe(true)
      return { stdout: 'request id is HP_Smart_Tank_530_series-1 (1 file(s))' }
    }
    throw new Error(`Unexpected print command: ${command}`)
  })
})

afterEach(() => {
  Object.defineProperty(process, 'platform', platform)
  vi.useRealTimers()
})

describe('desktop printing', () => {
  it('submits a Mac Wi-Fi receipt once and releases the UI after CUPS accepts it', async () => {
    setPlatform('darwin')
    await printHtmlDocument(html, 'receipt')
    expect(mocks.pdf).toHaveBeenCalledWith(expect.objectContaining({ pageSize: 'A4' }))
    expect(mocks.command.mock.calls.map(([command]) => command)).toEqual(['lpstat', 'lpoptions', 'lp'])
    const [, args] = mocks.command.mock.calls[2]
    expect(args.slice(0, 4)).toEqual(['-d', 'HP_Smart_Tank_530_series', '-n', '1'])
    expect(args).not.toContain('media=A4')
    expect(args).toContain('fit-to-page')
    expect(existsSync(args.at(-1))).toBe(false)
  })

  it('uses the Epson queue’s 58 mm driver default even though its name has no width', async () => {
    setPlatform('darwin')
    mocks.preferred.mockImplementation((role) => role === 'kitchen' ? 'Epson_TM_Queue' : null)
    await printHtmlDocument(html, 'kitchen', { copies: 2 })
    expect(mocks.pdf).toHaveBeenCalledWith(expect.objectContaining({
      pageSize: expect.objectContaining({ width: 58 / 25.4 }),
    }))
    const [, args] = mocks.command.mock.calls[2]
    expect(args.slice(0, 4)).toEqual(['-d', 'Epson_TM_Queue', '-n', '2'])
    expect(args).not.toContain('fit-to-page')
  })

  it('applies saved media to a queue with no useful model name', async () => {
    setPlatform('darwin')
    mocks.media.mockReturnValue('80mm')
    await printHtmlDocument(html, 'receipt', { deviceName: 'Epson_TM_Queue' })
    expect(mocks.pdf).toHaveBeenCalledWith(expect.objectContaining({
      pageSize: expect.objectContaining({ width: 80 / 25.4 }),
    }))
    expect(mocks.command.mock.calls.map(([command]) => command)).toEqual(['lpstat', 'lp'])
  })

  it('passes the exact Windows driver name and leaves paper selection to that driver', async () => {
    setPlatform('win32')
    mocks.preferred.mockReturnValue('Epson TM Queue')
    await printHtmlDocument(html, 'kitchen', { copies: 3 })
    const [options] = mocks.print.mock.calls[0]
    expect(options).toMatchObject({ deviceName: 'Epson_TM_Queue', copies: 3, silent: true })
    expect(options).not.toHaveProperty('pageSize')
    expect(mocks.command).not.toHaveBeenCalled()
  })

  it('reports a Windows driver timeout without submitting a second job', async () => {
    setPlatform('win32')
    vi.useFakeTimers()
    let started!: () => void
    const printingStarted = new Promise<void>((resolve) => { started = resolve })
    mocks.print.mockImplementation(() => { started() })
    const result = expect(printHtmlDocument(html, 'receipt')).rejects.toThrow('Check the queue')
    await printingStarted
    await vi.advanceTimersByTimeAsync(8_000)
    await result
    expect(mocks.print).toHaveBeenCalledTimes(1)
    expect(mocks.command).not.toHaveBeenCalled()
  })

  it('stops when a saved printer is missing', async () => {
    setPlatform('win32')
    mocks.preferred.mockReturnValue('Missing_Printer')
    await expect(printHtmlDocument(html, 'receipt')).rejects.toThrow('Missing_Printer')
    expect(mocks.print).not.toHaveBeenCalled()
  })

  it('uses the native print dialog for reports without forcing a thermal printer', async () => {
    setPlatform('darwin')
    await printHtmlDocument(html, 'report')
    expect(mocks.print).toHaveBeenCalledWith({ silent: false, printBackground: true, copies: 1 }, expect.any(Function))
    expect(mocks.getPrinters).not.toHaveBeenCalled()
    expect(mocks.command).not.toHaveBeenCalled()
  })
})
