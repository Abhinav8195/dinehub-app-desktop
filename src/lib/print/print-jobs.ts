import type { PrintHtmlOptions } from './options'

export type PrintJobOptions = PrintHtmlOptions & {
  /** Safety timeout for background jobs. The native dialog stays open until dismissed. */
  timeoutMs?: number
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        window.clearTimeout(timer)
        reject(error)
      },
    )
  })
}

export function printViaFrame(html: string, title: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe')
    iframe.title = title
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none'
    document.body.appendChild(iframe)

    const win = iframe.contentWindow
    const doc = win?.document
    if (!win || !doc) {
      iframe.remove()
      reject(new Error('Print frame could not be created'))
      return
    }

    let settled = false
    let timer: number | undefined
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      iframe.remove()
      if (error) reject(error)
      else resolve()
    }

    doc.open()
    doc.write(html)
    doc.close()

    win.addEventListener('afterprint', () => finish(), { once: true })

    window.setTimeout(() => {
      try {
        win.focus()
        win.print()
      } catch (error) {
        finish(error instanceof Error ? error : new Error('Print failed'))
        return
      }
      if (!settled) timer = window.setTimeout(() => finish(new Error('Print dialog did not close in time.')), 60_000)
    }, 300)
  })
}

async function printHtml(html: string, kind: 'receipt' | 'kitchen' | 'report', options: PrintJobOptions = {}): Promise<void> {
  if (!html.trim()) throw new Error('Nothing to print')
  const { timeoutMs = 27_000, ...printOptions } = options
  const api = window.electronAPI
  const send = api?.print?.[kind] ?? (kind === 'receipt' ? api?.printReceipt : undefined)
  if (!send) return printViaFrame(html, 'DiningHub Print')
  const job = send(html, printOptions)
  if (kind === 'report' || options.silent === false) return job
  return withTimeout(job, timeoutMs, 'Print status is unknown. Check the system printer queue before retrying.')
}

export function printReceiptHtml(html: string, options?: PrintJobOptions): Promise<void> {
  return printHtml(html, 'receipt', options)
}

export function printKotReceiptHtml(html: string, options?: PrintJobOptions): Promise<void> {
  return printHtml(html, 'kitchen', options)
}

export function printReportHtml(html: string): Promise<void> {
  return printHtml(html, 'report')
}
