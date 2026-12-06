/** Reliable print from the POS screen (Electron + browser). */

export type PrintJobOptions = {
  deviceName?: string | null
  silent?: boolean
  role?: 'receipt' | 'kitchen'
  /** Client-side hard timeout (ms). Default 25s. */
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

async function resolveDeviceName(role: 'receipt' | 'kitchen', explicit?: string | null): Promise<string | undefined> {
  if (explicit?.trim()) return explicit.trim()
  try {
    const preferred = await window.electronAPI?.print?.getPreferredPrinter?.(role)
    if (preferred?.trim()) return preferred.trim()
  } catch {
    // ignore
  }
  return undefined
}

function printViaFrame(html: string, title: string): Promise<void> {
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

    const cleanup = () => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe)
    }

    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      cleanup()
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
      window.setTimeout(() => finish(new Error('Print timed out — check the selected printer')), 8_000)
    }, 300)
  })
}

async function printWithElectronIpc(html: string, options?: PrintJobOptions): Promise<boolean> {
  const role = options?.role ?? 'receipt'
  const deviceName = await resolveDeviceName(role, options?.deviceName)
  const opts = {
    ...(deviceName ? { deviceName } : {}),
    ...(options?.silent !== undefined ? { silent: options.silent } : {}),
  }

  if (window.electronAPI?.print?.receipt) {
    await window.electronAPI.print.receipt(html, opts)
    return true
  }
  if (window.electronAPI?.printReceipt) {
    await window.electronAPI.printReceipt(html, opts)
    return true
  }
  return false
}

/** POS / bill receipt print. */
export async function printReceiptHtml(html: string, options?: PrintJobOptions): Promise<void> {
  if (!html.trim()) throw new Error('Nothing to print')
  const merged = { ...options, role: options?.role ?? 'receipt' as const }
  const timeoutMs = options?.timeoutMs ?? 25_000

  const run = async () => {
    try {
      if (await printWithElectronIpc(html, merged)) return
    } catch (ipcError) {
      console.warn('[print] Electron IPC failed', ipcError)
      if (window.electronAPI?.print?.receipt || window.electronAPI?.printReceipt) {
        throw ipcError instanceof Error ? ipcError : new Error('Thermal print failed')
      }
    }
    await printViaFrame(html, 'DiningHub Print')
  }

  await withTimeout(
    run(),
    timeoutMs,
    'Print timed out. Close any print dialog, check the printer, then try again.',
  )
}

/** Kitchen / KOT print. */
export async function printKotReceiptHtml(html: string, options?: PrintJobOptions): Promise<void> {
  if (!html.includes('class="receipt"')) {
    throw new Error('Invalid kitchen print document')
  }
  const role = 'kitchen' as const
  const deviceName = await resolveDeviceName(role, options?.deviceName)
  const opts = {
    ...(deviceName ? { deviceName } : {}),
    ...(options?.silent !== undefined ? { silent: options.silent } : {}),
  }
  const timeoutMs = options?.timeoutMs ?? 25_000

  const run = async () => {
    try {
      if (window.electronAPI?.print?.kitchen) {
        await window.electronAPI.print.kitchen(html, opts)
        return
      }
    } catch (error) {
      console.warn('[print] kitchen IPC failed', error)
      throw error instanceof Error ? error : new Error('Kitchen print failed')
    }
    await printReceiptHtml(html, { ...options, role, deviceName, timeoutMs })
  }

  await withTimeout(
    run(),
    timeoutMs,
    'Kitchen print timed out. Close any print dialog, check the printer, then try again.',
  )
}
