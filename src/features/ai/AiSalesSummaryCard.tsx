import { cn } from '@/lib/utils'

/**
 * Structured Sales Summary Card
 * Renders when the AI backend returns structured sales data.
 */
interface AiSalesSummaryCardProps {
  data: {
    totalSales: number
    totalOrders: number
    averageOrderValue: number
    paymentBreakdown?: Record<string, number>
    topContributors?: Array<{ name: string; revenue: number }>
    lastUpdated: string
    dataTimestamp: string
  }
}

export function AiSalesSummaryCard({ data }: AiSalesSummaryCardProps) {
  const { totalSales, totalOrders, averageOrderValue, paymentBreakdown, topContributors, lastUpdated, dataTimestamp } = data

  return (
    <div className="space-y-3">
      {/* Summary metrics row */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Total Sales</p>
          <p className="text-xl font-semibold">{totalSales}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Total Orders</p>
          <p className="text-xl font-semibold">{totalOrders}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Avg Order Value</p>
          <p className="text-xl font-semibold">{averageOrderValue}</p>
        </div>
      </div>

      {/* Payment breakdown if available */}
      {paymentBreakdown && Object.keys(paymentBreakdown).length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(paymentBreakdown).map(([method, amount]) => (
            <div key={method} className="flex items-center justify-between text-sm">
              <span>{method}</span>
              <span>{amount}</span>
            </div>
          ))}
        </div>
      )}

      {/* Top contributors */}
      {topContributors && topContributors.length > 0 && (
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Top Contributors</p>
          <div className="grid grid-cols-2 gap-2">
            {topContributors.slice(0, 3).map((item) => (
              <div key={item.name} className="flex items-center justify-between text-xs">
                <span>{item.name}</span>
                <span>{item.revenue}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Data timestamp */}
      <div className="text-xs text-muted-foreground">
        <span>Last updated:</span> {lastUpdated}
        {dataTimestamp !== lastUpdated && (
          <span className="ml-2 text-[0.65em] opacity-60">(cached)</span>
        )}
      </div>
    </div>
  )
}