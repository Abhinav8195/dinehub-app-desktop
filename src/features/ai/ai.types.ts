import type { AiSuggestedQuestion } from './ai.api'

/** Theme colors for the AI Assistant */
export const AI_THEME = {
  /** Primary background color */
  bg: 'rgba(22, 27, 34, 0.8)',
  /** Card background color */
  card: 'rgba(30, 37, 46, 0.9)',
  /** Input background */
  input: 'rgba(30, 37, 46, 0.7)',
  /** Primary accent */
  primary: 'rgb(96, 165, 250)',
  /** Primary foreground */
  primaryFg: 'rgb(241, 245, 249)',
  /** Muted text */
  muted: 'rgba(156, 163, 175, 1)',
  /** Success green */
  success: 'rgb(34, 197, 94)',
  /** Warning amber */
  warning: 'rgb(251, 191, 36)',
  /** Error red */
  error: 'rgb(239, 68, 68)',
} as const

/** Breakpoints for the AI sidebar */
export const AI_BREAKPOINTS = {
  sidebarCollapsed: 56,
  sidebarExpanded: 232,
  chatInputMinHeight: 40,
} as const

/** Default suggested questions localized for Hinglish/Hindi support */
export const DEFAULT_SUGGESTED_QUESTIONS: AiSuggestedQuestion[] = [
  { label: 'Today\'s Sales', description: 'Total sales and order count for today', tool: 'sales_today' },
  { label: 'Weekly Sales', description: 'Sales comparison for the last 7 days', tool: 'sales_weekly' },
  { label: 'Employee Attendance', description: 'Today\'s present and absent staff', tool: 'attendance_today' },
  { label: 'Low Stock Items', description: 'Items below minimum stock level', tool: 'inventory_lowstock' },
  { label: 'Pending KOT', description: 'Kitchen orders currently pending', tool: 'kot_pending' },
  { label: 'Top Selling Dishes', description: 'Most popular items by revenue', tool: 'sales_top-selling' },
  { label: 'Support Tickets', description: 'Status of open support tickets', tool: 'support_tickets' },
  { label: 'Order Summary', description: 'Total orders and average order value', tool: 'sales_summary' },
]

/** Response status types for structured AI data */
export type AiResponseStatus = 'success' | 'error' | 'loading' | 'offline' | 'unsupported'

/** Structured sales report card data */
export interface AiSalesSummary {
  totalSales: number
  totalOrders: number
  averageOrderValue: number
  /** Optional: payment method breakdown */
  paymentBreakdown?: Record<string, number>
  /** Optional: top 3 contributing factors */
  topContributors?: Array<{ name: string; revenue: number }>
  lastUpdated: string
  /** Timestamp distinguish cached from live data */
  dataTimestamp: string
}

/** Structured attendance summary */
export interface AiAttendanceSummary {
  presentCount: number
  absentCount: number
  onDutyCount: number
  totalStaff: number
  lastUpdated: string
}

/** Structured low-stock alert */
export interface AiLowStockItem {
  sku: string
  name: string
  category: string
  currentQuantity: number
  minimumStock: number
  urgency: 'critical' | 'low' | 'ok'
  lastUpdated: string
}

/** KOT status card data */
export interface AiKotStatus {
  pendingCount: number
  preparingCount: number
  completedCount: number
  averagePrepTime: number | null
  lastUpdated: string
}

/** Support ticket preview */
export interface AiSupportTicket {
  id: string
  subject: string
  status: 'open' | 'in-progress' | 'resolved' | 'closed'
  createdAt: string
  category: string
}

/** Message rendering mode */
export type AiMessageMode = 'text' | 'structured'