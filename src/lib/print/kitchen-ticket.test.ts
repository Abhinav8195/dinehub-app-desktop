import { describe, expect, it } from 'vitest'
import { buildKitchenTicketHtml, buildKitchenTicketText } from './kitchen-ticket'

const baseData = {
  orderNumber: '#1001',
  orderType: 'Dine In',
  tableNumber: 'T-05',
  captainName: 'R. Kapoor',
  customerName: 'Walk-in Guest',
  timestamp: '2026-01-15T19:30:00Z',
  items: [
    { quantity: 2, name: 'Paneer Butter Masala', variantName: 'Medium', modifiers: [{ name: 'Extra Paneer', price: 40 }, { name: 'Less Spicy', price: 0 }], notes: 'No onions' },
    { quantity: 1, name: 'Garlic Naan', variantName: null, modifiers: [{ name: 'Butter', price: 20 }], notes: null },
  ],
  subtotal: 300,
  total: 340,
  isReprint: false,
  restaurantName: 'DiningHub Downtown',
  branchName: 'Main Branch',
}

const baseOptions = {
  paperSize: '80mm' as const,
  fontSize: 12,
  lineSpacing: 1,
  showRestaurantName: true,
  showBranchName: true,
  showTableNumber: true,
  showCaptainName: true,
  showTimestamps: true,
  showItemNotes: true,
  showModifiers: true,
  isSample: false,
}

describe('buildKitchenTicketHtml', () => {
  it('renders restaurant, branch, order and item content', () => {
    const html = buildKitchenTicketHtml(baseData, baseOptions)
    expect(html).toContain('DiningHub Downtown')
    expect(html).toContain('Main Branch')
    expect(html).toContain('#1001')
    expect(html).toContain('T-05')
    expect(html).toContain('Paneer Butter Masala')
    expect(html).toContain('Extra Paneer')
    expect(html).toContain('No onions')
    expect(html).toContain('₹340.00')
  })

  it('shows SAMPLE DATA badge when isSample', () => {
    const html = buildKitchenTicketHtml(baseData, { ...baseOptions, isSample: true })
    expect(html).toContain('SAMPLE DATA')
  })

  it('shows REPRINT header when isReprint', () => {
    const html = buildKitchenTicketHtml({ ...baseData, isReprint: true }, baseOptions)
    expect(html).toContain('REPRINT')
  })

  it('sizes the page to the configured paper width', () => {
    const html58 = buildKitchenTicketHtml(baseData, { ...baseOptions, paperSize: '58mm' })
    const html80 = buildKitchenTicketHtml(baseData, { ...baseOptions, paperSize: '80mm' })
    expect(html58).toContain('@page { size: 55mm auto')
    expect(html80).toContain('@page { size: 77mm auto')
  })

  it('hides fields when visibility flags are off', () => {
    const html = buildKitchenTicketHtml(baseData, { ...baseOptions, showRestaurantName: false, showModifiers: false })
    expect(html).not.toContain('DiningHub Downtown')
    expect(html).not.toContain('Extra Paneer')
  })
})

describe('buildKitchenTicketText', () => {
  it('produces the same ticket content as plain ESC/POS text', () => {
    const text = buildKitchenTicketText(baseData, baseOptions)
    expect(text).toContain('DiningHub Downtown')
    expect(text).toContain('#1001')
    expect(text).toContain('Paneer Butter Masala')
    expect(text).toContain('₹340.00')
  })

  it('marks reprints', () => {
    const text = buildKitchenTicketText({ ...baseData, isReprint: true }, baseOptions)
    expect(text).toContain('REPRINT')
  })
})
