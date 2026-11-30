/**
 * Customer phone autocomplete for the POS checkout screen.
 *
 * - Normalizes phone (digits + leading +)
 * - Debounces search 300ms, only when ≥ 3 digits
 * - GET /api/v1/pos/customers/search?phone=&limit=10
 * - Keyboard nav: ↑/↓ highlight, Enter select, Escape close
 * - Click outside closes
 * - Selection auto-fills name/phone and exposes customerId for order creation
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Search, X, ChevronUp, ChevronDown, UserPlus, AlertCircle } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { customersApi } from '@/api/customers.api'
import type { PosCustomer } from '@/api/types/pos.types'
import { cn } from '@/lib/utils'
import { debounce } from '@/lib/utils'

export interface CustomerAutocompleteProps {
  value?: string
  onChange?: (phone: string) => void
  /** Fired when a customer is selected (or cleared with null). */
  onSelect?: (customer: PosCustomer | null) => void
  placeholder?: string
  disabled?: boolean
  label?: string
  required?: boolean
}

const NORMALIZE = (raw: string): string => raw.replace(/[^0-9+]/g, '').replace(/^\+{2,}/, '+')

export { NORMALIZE as normalizePhone }

const digitCount = (phone: string): number => phone.replace(/\D/g, '').length

export function CustomerAutocomplete({
  value: valueProp = '',
  onChange,
  onSelect,
  placeholder = '+91 98765 43210',
  disabled = false,
  label = 'Customer Phone',
  required,
}: CustomerAutocompleteProps) {
  const [phone, setPhoneState] = useState(valueProp)
  const [normalized, setNormalized] = useState('')
  const [suggestions, setSuggestions] = useState<PosCustomer[]>([])
  const [highlighted, setHighlighted] = useState(-1)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [selectedCustomer, setSelectedCustomer] = useState<PosCustomer | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  // Sync controlled value
  useEffect(() => {
    setPhoneState(valueProp ?? '')
  }, [valueProp])

  const setPhone = useCallback((next: string) => {
    setPhoneState(next)
    setNormalized(NORMALIZE(next))
    onChange?.(next)
    // Editing the phone after a selection clears the customer selection.
    if (selectedCustomer && next.trim() && NORMALIZE(next) !== selectedCustomer.phone) {
      setSelectedCustomer(null)
      setHighlighted(-1)
      onSelect?.(null)
    }
  }, [onChange, selectedCustomer])

  const runSearch = useCallback(async (phoneValue: string) => {
    const norm = NORMALIZE(phoneValue)
    if (digitCount(norm) < 3) {
      setSuggestions([])
      setOpen(false)
      setHighlighted(-1)
      setError(false)
      return
    }
    setLoading(true)
    setError(false)
    try {
      const results = await customersApi.search({ phone: norm, limit: 10 })
      setSuggestions(results || [])
      setOpen(Boolean(results?.length))
      setHighlighted(-1)
    } catch {
      setSuggestions([])
      setOpen(false)
      setHighlighted(-1)
      setError(true)
      // Search failure must not block checkout.
    } finally {
      setLoading(false)
    }
  }, [])

  const debouncedSearch = useCallback(
    debounce((phoneValue: string) => {
      void runSearch(phoneValue)
    }, 300),
    [runSearch]
  )

  const selectCustomer = useCallback((customer: PosCustomer) => {
    setSelectedCustomer(customer)
    setPhoneState(customer.phone)
    setNormalized(customer.phone)
    setSuggestions([])
    setOpen(false)
    setHighlighted(-1)
    onChange?.(customer.phone)
    onSelect?.(customer)
    toast.success(`Customer matched: ${customer.name}`)
  }, [onChange, onSelect])

  const clearSelection = useCallback(() => {
    setSelectedCustomer(null)
    setHighlighted(-1)
    onSelect?.(null)
  }, [onSelect])

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setPhone(e.target.value)
    if (e.target.value.trim()) {
      debouncedSearch(e.target.value)
    } else {
      setSuggestions([])
      setOpen(false)
      setHighlighted(-1)
    }
  }, [setPhone, debouncedSearch])

  useEffect(() => {
    return () => {
      // no-op cleanup placeholder retained for future timer teardown
    }
  }, [])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape') {
        setOpen(false)
        setHighlighted(-1)
        return
      }
      if (!open) return
      if (e.key === 'Enter') {
        e.preventDefault()
        const customer = suggestions[highlighted]
        if (customer) selectCustomer(customer)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setHighlighted((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1))
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setHighlighted((prev) => (prev >= suggestions.length - 1 ? 0 : prev + 1))
      }
    },
    [open, suggestions, highlighted, selectCustomer]
  )

  // Click outside to close
  useEffect(() => {
    const handleMousedown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setHighlighted(-1)
      }
    }
    document.addEventListener('mousedown', handleMousedown)
    return () => document.removeEventListener('mousedown', handleMousedown)
  }, [])

  const displayName = (c: PosCustomer) => c.name || c.firstName || c.phone

  return (
    <div ref={containerRef} className="space-y-1">
      <div className="space-y-1">
        <Label>{label}{required && <span className="text-danger">*</span>}</Label>
        <div className="relative">
          <Input
            ref={inputRef}
            value={phone}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              if (digitCount(NORMALIZE(phone)) >= 3 || suggestions.length) setOpen(true)
            }}
            onBlur={() => {
              // Slight delay so click on a suggestion can register before closing.
              setTimeout(() => setOpen(false), 120)
            }}
            placeholder={placeholder}
            disabled={disabled}
            className={cn(
              'pr-10',
              error && 'border-danger',
              loading && 'animate-pulse',
            )}
          />
          <div className="absolute inset-y-0 right-2 flex items-center pointer-events-none">
            {loading ? (
              <AlertCircle className="h-4 w-4 text-muted-foreground animate-spin" />
            ) : digitCount(NORMALIZE(phone)) >= 3 ? (
              <Search className="h-4 w-4 text-muted-foreground" />
            ) : (
              <UserPlus className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
          {selectedCustomer && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                clearSelection()
                setPhone('')
                inputRef.current?.focus()
              }}
              className="absolute right-2 inset-y-0 flex items-center -mr-1 text-xs text-muted-foreground hover:text-danger"
              title="Clear selection"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        {error && (
          <p className="text-xs text-danger">Unable to search customers — you can still enter details manually.</p>
        )}
      </div>

      {open && suggestions.length > 0 && (
        <div className="z-50 mt-1 w-full rounded-xl border border-input bg-white shadow-lg">
          {selectedCustomer ? (
            <div className="px-3 py-2 text-xs font-semibold text-success border-b">
              Selected: {displayName(selectedCustomer)} · {selectedCustomer.phone}
            </div>
          ) : null}
          <div className="p-1">
            {suggestions.map((customer, idx) => {
              const active = idx === highlighted
              return (
                <button
                  key={customer.id}
                  type="button"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    selectCustomer(customer)
                  }}
                  onMouseMove={() => setHighlighted(idx)}
                  className={cn(
                    'w-full flex items-center gap-3 px-3 py-2 text-sm text-left transition-colors',
                    active ? 'bg-accent text-accent-foreground' : 'text-foreground hover:bg-accent/50',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium">{displayName(customer)}</span>
                      {customer.phone ? (
                        <span className="text-xs text-muted-foreground truncate">{customer.phone}</span>
                      ) : null}
                    </div>
                    {customer.email && (
                      <p className="text-[10px] text-muted-foreground truncate">{customer.email}</p>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
          {!selectedCustomer && suggestions.length === 0 && (
            <div className="px-3 py-2 text-xs text-muted-foreground">No matching customers found</div>
          )}
        </div>
      )}
    </div>
  )
}
