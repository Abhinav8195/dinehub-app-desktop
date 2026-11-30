import { attendanceApi } from '@/api/attendance.api'
import { inventoryApi } from '@/api/inventory.api'
import { ordersApi } from '@/api/orders.api'
import { aggregateSales } from '@/features/orders/sales-utils'

type Kind = 'absent' | 'present' | 'duty' | 'attendance' | 'today' | 'yesterday' | 'week' | 'month' | 'low' | 'out' | 'kitchen'

export function questionKind(message: string): Kind | null {
  const text = message.toLowerCase()
  if (/pending kot|kot/.test(text)) return 'kitchen'
  if (/kitchen/.test(text) && /order|kitn|pending|workload/.test(text)) return 'kitchen'
  if (/out of stock|stock out|khatam/.test(text)) return 'out'
  if (/low stock|stock kam|kam stock/.test(text)) return 'low'
  if (/absent/.test(text)) return 'absent'
  if (/on duty|duty/.test(text)) return 'duty'
  if (/present/.test(text) && /employee|staff|kaun/.test(text)) return 'present'
  if (/attendance/.test(text)) return 'attendance'
  if (/week|weekly|hafte|hafta/.test(text)) return 'week'
  if (/month|monthly|mahina|mahine/.test(text)) return 'month'
  if (/yesterday|\bkal\b/.test(text)) return 'yesterday'
  if (/sale|sales|revenue|order|aaj|today|kitni|kitna/.test(text)) return 'today'
  return null
}

function hindi(message: string) {
  return /[\u0900-\u097F]|kitni|kitna|batao|aaj|kal|hafte|mahine|hain|kaun/i.test(message)
}

function today() {
  const date = new Date()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function money(value: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value)
}

function names(people: Array<{ employee?: { firstName?: string; lastName?: string } }>) {
  return people
    .slice(0, 8)
    .map((row) => `${row.employee?.firstName ?? ''} ${row.employee?.lastName ?? ''}`.trim())
    .filter(Boolean)
}

export async function answerFromRestaurantData(message: string, branchId?: string) {
  const kind = questionKind(message)
  if (!kind) return null
  const hi = hindi(message)
  const date = today()

  if (kind === 'absent' || kind === 'present' || kind === 'attendance' || kind === 'duty') {
    const status = kind === 'absent' ? 'ABSENT' : kind === 'present' || kind === 'duty' ? 'PRESENT' : undefined
    const records = await attendanceApi.list({ from: date, to: date, status, page: 1, limit: 200 })
    const rows = kind === 'duty' ? records.filter((row) => row.checkedInAt && !row.checkedOutAt) : records
    const listed = names(rows)
    const count = rows.length
    const answer = hi
      ? (listed.length ? `${count} employees: ${listed.join(', ')}.` : `${count} employees mile.`)
      : (listed.length ? `${count} employees: ${listed.join(', ')}.` : `${count} employees match.`)
    return {
      answer,
      data: { count, employees: rows.slice(0, 8).map((row) => ({ name: `${row.employee?.firstName ?? ''} ${row.employee?.lastName ?? ''}`.trim(), status: row.status })) },
    }
  }

  if (kind === 'today' || kind === 'week' || kind === 'yesterday' || kind === 'month') {
    const period = kind === 'today' ? 'today' : kind === 'week' ? 'last7' : kind === 'yesterday' ? 'yesterday' : 'month'
    const result = await ordersApi.list({ period, branchId, limit: 100 })
    const metrics = aggregateSales(result.orders)
    const label = kind === 'today'
      ? (hi ? 'Aaj ki' : 'Today’s')
      : kind === 'week'
        ? (hi ? 'Pichhle 7 din ki' : 'Last 7 days’')
        : kind === 'yesterday'
          ? (hi ? 'Kal ki' : 'Yesterday’s')
          : (hi ? 'Is mahine ki' : 'This month’s')
    const answer = hi
      ? `${label} net sale ${money(metrics.netSales)} hai. Gross sale ${money(metrics.grossSales)} hai. Orders ${metrics.totalOrders} hain.`
      : `${label} net sales are ${money(metrics.netSales)}. Gross sales are ${money(metrics.grossSales)} across ${metrics.totalOrders} orders.`
    return {
      answer,
      data: { totalRevenue: metrics.netSales, grossSales: metrics.grossSales, orderCount: metrics.totalOrders, averageOrderValue: metrics.averageOrderValue },
    }
  }

  if (kind === 'low' || kind === 'out') {
    const dashboard = await inventoryApi.dashboard()
    const items = (dashboard.lowStockItems ?? []).filter((item) => kind === 'out' ? Number(item.quantity) <= 0 : true)
    const listed = items.slice(0, 8).map((item) => item.name).filter(Boolean)
    const count = kind === 'out' ? dashboard.outOfStockCount : dashboard.lowStockCount
    const answer = listed.length
      ? `${count} items: ${listed.join(', ')}.`
      : (hi ? 'Is list mein koi item nahi hai.' : 'No matching inventory items were found.')
    return { answer, data: { count, items: items.slice(0, 8).map((item) => ({ name: item.name, quantity: item.quantity })) } }
  }

  const preparing = await ordersApi.list({ status: 'PREPARING', period: 'today', branchId, limit: 100 })
  const pending = await ordersApi.list({ status: 'PENDING', period: 'today', branchId, limit: 100 })
  const count = (preparing.meta?.total ?? preparing.orders.length) + (pending.meta?.total ?? pending.orders.length)
  const answer = hi ? `Kitchen mein ${count} orders hain.` : `${count} kitchen orders are pending or preparing.`
  return { answer, data: { count } }
}
