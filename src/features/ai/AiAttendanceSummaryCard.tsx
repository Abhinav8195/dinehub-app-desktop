import { cn } from '@/lib/utils'

/**
 * Structured Attendance Summary Card
 * Renders when the AI backend returns structured attendance data.
 */
interface AiAttendanceSummaryCardProps {
  data: {
    presentCount: number
    absentCount: number
    onDutyCount: number
    totalStaff: number
    lastUpdated: string
  }
}

export function AiAttendanceSummaryCard({ data }: AiAttendanceSummaryCardProps) {
  const { presentCount, absentCount, onDutyCount, totalStaff, lastUpdated } = data

  const presentPercent = totalStaff > 0 ? Math.round((presentCount / totalStaff) * 100) : 0
  const absentPercent = totalStaff > 0 ? Math.round((absentCount / totalStaff) * 100) : 0

  return (
    <div className="space-y-3">
      {/* Attendance metrics */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Present</p>
          <p className="text-2xl font-bold">{presentCount}</p>
          <p className="text-sm">
            <span className="bg-primary/10 text-primary/80 rounded px-1.5 py-0.5">
              {presentPercent}%
            </span>
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Absent</p>
          <p className="text-2xl font-bold text-error">{absentCount}</p>
          <p className="text-sm">
            <span className="bg-error/10 text-error/80 rounded px-1.5 py-0.5">
              {absentPercent}%
            </span>
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">On Duty</p>
          <p className="text-2xl font-bold">{onDutyCount}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Total Staff</p>
          <p className="text-2xl font-bold">{totalStaff}</p>
        </div>
      </div>

      {/* Timestamp */}
      <div className="text-xs text-muted-foreground">
        <span>Last updated:</span> {lastUpdated}
      </div>
    </div>
  )
}