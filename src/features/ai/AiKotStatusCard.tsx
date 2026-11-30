import { cn } from '@/lib/utils'

/**
 * Structured KOT Status Card
 * Renders when the AI backend returns structured KOT data.
 */
interface AiKotStatusCardProps {
  data: {
    pendingCount: number
    preparingCount: number
    completedCount: number
    averagePrepTime: number | null
    lastUpdated: string
  }
}

export function AiKotStatusCard({ data }: AiKotStatusCardProps) {
  const { pendingCount, preparingCount, completedCount, averagePrepTime, lastUpdated } = data

  const total = pendingCount + preparingCount + completedCount

  return (
    <div className="space-y-3">
      {/* KOT counts */}
      <div className="grid grid-cols-3 gap-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Pending</p>
          <p className="text-2xl font-bold text-warning">{pendingCount}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Preparing</p>
          <p className="text-2xl font-bold"> {preparingCount}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Completed</p>
          <p className="text-2xl font-bold text-success">{completedCount}</p>
        </div>
      </div>

      {/* Average prep time if available */}
      {averagePrepTime !== null && (
        <div className="text-sm text-muted-foreground">
          <span>Avg prep time:</span> {averagePrepTime.toFixed(1)} min
        </div>
      )}

      {/* Total */}
      <div>
        <p className="text-xs uppercase tracking-wider text-muted-foreground">Total KOTs</p>
        <p className="text-lg font-medium">{total}</p>
      </div>

      {/* Timestamp */}
      <div className="text-xs text-muted-foreground">
        <span>Last updated:</span> {lastUpdated}
      </div>
    </div>
  )
}