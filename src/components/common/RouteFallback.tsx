import { Loader2 } from 'lucide-react'
import { BRAND } from '@/constants/brand'

/** Lightweight route placeholder — avoids full splash on every navigation. */
export function RouteFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
      <span>Loading {BRAND.name}…</span>
    </div>
  )
}
