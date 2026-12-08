import { useEffect, useState } from 'react'
import { Columns3, LayoutGrid, List, Search, Star } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { resolveMenuImageUrl } from '@/api/menu.api'
import { formatCurrency, cn } from '@/lib/utils'
import { effectiveVariantPrice } from '@/features/menu/variants'
import type { MenuItemDto } from '@/api/types/pos.types'
import type { Category } from '@/api/types/menu.types'
import { itemShortCode } from '../lib/menuSearch'

export type PosCatalogLayout = 'grid' | 'list'
export type PosGridColumns = 2 | 3 | 4 | 5 | 6

const LAYOUT_KEY = 'dinehub:pos-catalog-layout'
const COLUMNS_KEY = 'dinehub:pos-catalog-columns'

interface ComboRow {
  id: string
  name: string
  price: number
  imageUrl?: string | null
  items: Array<{ quantity: number; menuItem?: { name?: string } | null }>
}

interface PosProductAreaProps {
  catalogView: 'items' | 'combos' | 'favorites'
  categories: Category[]
  items: MenuItemDto[]
  combos: ComboRow[]
  search: string
  shortCode: string
  onSearchChange: (value: string) => void
  onShortCodeChange: (value: string) => void
  onShortCodeSubmit: () => void
  searchInputRef: React.RefObject<HTMLInputElement | null>
  shortCodeRef: React.RefObject<HTMLInputElement | null>
  disabledAdd?: boolean
  /** Cart quantity for simple menu lines / combos (lineKey → qty). */
  qtyByLineKey: Record<string, number>
  onAddItem: (item: MenuItemDto) => void
  onAddCombo: (combo: ComboRow) => void
  onDecreaseLine: (lineKey: string) => void
}

function readLayout(): PosCatalogLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

function readColumns(): PosGridColumns {
  try {
    const n = Number(localStorage.getItem(COLUMNS_KEY))
    if (n === 2 || n === 3 || n === 4 || n === 5 || n === 6) return n
  } catch { /* ignore */ }
  return 4
}

function QtyControls({
  qty,
  disabled,
  onMinus,
  onPlus,
  compact,
}: {
  qty: number
  disabled?: boolean
  onMinus: () => void
  onPlus: () => void
  compact?: boolean
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-center gap-0.5 rounded-md border bg-background',
        compact ? 'h-7' : 'h-8',
      )}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label="Decrease quantity"
        disabled={disabled || qty <= 0}
        onClick={onMinus}
        className={cn(
          'font-bold text-foreground disabled:opacity-30',
          compact ? 'h-7 w-7 text-sm' : 'h-8 w-8 text-base',
        )}
      >
        −
      </button>
      <span className={cn('min-w-[1.5rem] text-center font-bold tabular-nums', compact ? 'text-xs' : 'text-sm')}>
        {qty}
      </span>
      <button
        type="button"
        aria-label="Increase quantity"
        disabled={disabled}
        onClick={onPlus}
        className={cn(
          'font-bold text-primary disabled:opacity-30',
          compact ? 'h-7 w-7 text-sm' : 'h-8 w-8 text-base',
        )}
      >
        +
      </button>
    </div>
  )
}

const GRID_COLS: Record<PosGridColumns, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
  5: 'grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5',
  6: 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6',
}

export function PosProductArea({
  catalogView,
  categories,
  items,
  combos,
  search,
  shortCode,
  onSearchChange,
  onShortCodeChange,
  onShortCodeSubmit,
  searchInputRef,
  shortCodeRef,
  disabledAdd,
  qtyByLineKey,
  onAddItem,
  onAddCombo,
  onDecreaseLine,
}: PosProductAreaProps) {
  const title = catalogView === 'combos' ? 'Combos' : catalogView === 'favorites' ? 'Favorites' : 'Menu'
  const [layout, setLayout] = useState<PosCatalogLayout>(readLayout)
  const [columns, setColumns] = useState<PosGridColumns>(readColumns)

  useEffect(() => {
    try { localStorage.setItem(LAYOUT_KEY, layout) } catch { /* ignore */ }
  }, [layout])

  useEffect(() => {
    try { localStorage.setItem(COLUMNS_KEY, String(columns)) } catch { /* ignore */ }
  }, [columns])

  const menuLineKey = (itemId: string) => `menu:${itemId}:`
  const comboLineKey = (comboId: string) => `combo:${comboId}`

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b bg-white px-2 py-1.5">
        <h2 className="shrink-0 text-xs font-bold leading-none">{title}</h2>
        <div className="relative min-w-[120px] flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search name / SKU / code"
            className="h-7 pl-7 text-[11px]"
          />
        </div>
        <form
          className="flex w-[88px] shrink-0 gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            onShortCodeSubmit()
          }}
        >
          <Input
            ref={shortCodeRef}
            value={shortCode}
            onChange={(e) => onShortCodeChange(e.target.value.toUpperCase())}
            placeholder="Code"
            className="h-7 font-mono text-[11px] uppercase"
          />
        </form>

        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant={layout === 'grid' ? 'default' : 'outline'}
            className="h-7 gap-1 px-2 text-[10px]"
            onClick={() => setLayout('grid')}
            title="Grid view"
          >
            <LayoutGrid className="h-3 w-3" />
            Grid
          </Button>
          <Button
            type="button"
            size="sm"
            variant={layout === 'list' ? 'default' : 'outline'}
            className="h-7 gap-1 px-2 text-[10px]"
            onClick={() => setLayout('list')}
            title="List view"
          >
            <List className="h-3 w-3" />
            List
          </Button>
          {layout === 'grid' && (
            <label className="flex h-7 items-center gap-1 rounded-md border px-1.5 text-[10px] text-muted-foreground">
              <Columns3 className="h-3 w-3" />
              <select
                aria-label="Columns per row"
                className="h-6 bg-transparent text-[10px] font-semibold text-foreground outline-none"
                value={columns}
                onChange={(e) => setColumns(Number(e.target.value) as PosGridColumns)}
              >
                {[2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>{n} cols</option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-white p-1.5 xl:p-2">
        {catalogView === 'combos' ? (
          layout === 'list' ? (
            <div className="space-y-1">
              {combos.map((combo) => {
                const lineKey = comboLineKey(combo.id)
                const qty = qtyByLineKey[lineKey] ?? 0
                return (
                  <div
                    key={combo.id}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border bg-white px-2 py-1.5',
                      disabledAdd && 'opacity-50',
                    )}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-muted/40 text-lg">🍱</div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-semibold">{combo.name}</p>
                      <p className="truncate text-[9px] text-muted-foreground">
                        {combo.items.map((entry) => `${entry.quantity}× ${entry.menuItem?.name ?? 'item'}`).join(', ')}
                      </p>
                    </div>
                    <p className="shrink-0 text-xs font-bold text-primary">{formatCurrency(combo.price)}</p>
                    <QtyControls
                      qty={qty}
                      disabled={disabledAdd}
                      onMinus={() => onDecreaseLine(lineKey)}
                      onPlus={() => onAddCombo(combo)}
                      compact
                    />
                  </div>
                )
              })}
              {!combos.length && <p className="py-8 text-center text-xs text-muted-foreground">No combos</p>}
            </div>
          ) : (
            <div className={cn('grid gap-1.5', GRID_COLS[columns])}>
              {combos.map((combo) => {
                const lineKey = comboLineKey(combo.id)
                const qty = qtyByLineKey[lineKey] ?? 0
                return (
                  <div
                    key={combo.id}
                    className={cn(
                      'flex flex-col overflow-hidden rounded-lg border bg-white text-left',
                      disabledAdd && 'opacity-50',
                    )}
                  >
                    <button
                      type="button"
                      disabled={disabledAdd}
                      onClick={() => onAddCombo(combo)}
                      className="flex flex-col text-left disabled:pointer-events-none"
                    >
                      <div className="relative flex h-12 items-center justify-center bg-muted/40 text-xl">
                        <span>🍱</span>
                        {combo.imageUrl && (
                          <img
                            src={resolveMenuImageUrl(combo.imageUrl) ?? ''}
                            alt=""
                            className="absolute inset-0 h-full w-full object-cover"
                            onError={(e) => { e.currentTarget.style.display = 'none' }}
                          />
                        )}
                      </div>
                      <div className="flex flex-1 flex-col gap-0.5 p-1.5 pb-0">
                        <p className="line-clamp-2 text-[11px] font-semibold leading-tight">{combo.name}</p>
                        <p className="mt-auto text-xs font-bold text-primary">{formatCurrency(combo.price)}</p>
                      </div>
                    </button>
                    <div className="p-1.5 pt-1">
                      <QtyControls
                        qty={qty}
                        disabled={disabledAdd}
                        onMinus={() => onDecreaseLine(lineKey)}
                        onPlus={() => onAddCombo(combo)}
                        compact
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )
        ) : layout === 'list' ? (
          <div className="space-y-1">
            {items.map((item) => {
              const lineKey = menuLineKey(item.id)
              const qty = qtyByLineKey[lineKey] ?? 0
              const needsOptions = Boolean(item.hasVariants || item.modifierGroups?.some((g) => g.isActive))
              const veg = item.isVegetarian === true || item.dietary === 'veg'
              const nonVeg = item.isVegetarian === false || item.dietary === 'nonveg'
              const icon = categories.find((c) => c.id === item.categoryId)?.icon
                || categories.find((c) => c.name === item.category)?.icon
                || '🍽️'
              const starting = item.hasVariants && item.variants?.some((v) => v.isAvailable)
                ? Math.min(...item.variants.filter((v) => v.isAvailable).map(effectiveVariantPrice))
                : null
              const locked = disabledAdd || !item.available

              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex items-center gap-2 rounded-lg border bg-white px-2 py-1.5',
                    locked && 'opacity-50',
                  )}
                >
                  <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted/30 text-lg">
                    <span aria-hidden>{icon}</span>
                    {item.imageUrl && (
                      <img
                        src={resolveMenuImageUrl(item.imageUrl) ?? ''}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover"
                        loading="lazy"
                        onError={(e) => { e.currentTarget.style.display = 'none' }}
                      />
                    )}
                    <span
                      className={cn(
                        'absolute left-0.5 top-0.5 h-1.5 w-1.5 rounded-sm border',
                        veg && 'border-success bg-success',
                        nonVeg && 'border-danger bg-danger',
                      )}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-semibold">{item.name}</p>
                    <p className="font-mono text-[8px] text-muted-foreground">{itemShortCode(item)}</p>
                  </div>
                  <p className="shrink-0 text-xs font-bold text-primary">
                    {starting != null ? `from ${formatCurrency(starting)}` : formatCurrency(item.price)}
                  </p>
                  <QtyControls
                    qty={qty}
                    disabled={locked}
                    onMinus={() => {
                      if (needsOptions && qty <= 0) return
                      onDecreaseLine(lineKey)
                    }}
                    onPlus={() => onAddItem(item)}
                    compact
                  />
                </div>
              )
            })}
            {!items.length && <p className="py-8 text-center text-xs text-muted-foreground">No items match</p>}
          </div>
        ) : (
          <div className={cn('grid gap-1.5', GRID_COLS[columns])}>
            {items.map((item) => {
              const lineKey = menuLineKey(item.id)
              const qty = qtyByLineKey[lineKey] ?? 0
              const needsOptions = Boolean(item.hasVariants || item.modifierGroups?.some((g) => g.isActive))
              const veg = item.isVegetarian === true || item.dietary === 'veg'
              const nonVeg = item.isVegetarian === false || item.dietary === 'nonveg'
              const icon = categories.find((c) => c.id === item.categoryId)?.icon
                || categories.find((c) => c.name === item.category)?.icon
                || '🍽️'
              const starting = item.hasVariants && item.variants?.some((v) => v.isAvailable)
                ? Math.min(...item.variants.filter((v) => v.isAvailable).map(effectiveVariantPrice))
                : null
              const locked = disabledAdd || !item.available

              return (
                <div
                  key={item.id}
                  className={cn(
                    'relative flex flex-col overflow-hidden rounded-lg border bg-white',
                    locked && 'opacity-50',
                  )}
                >
                  {item.popular && (
                    <Badge className="absolute right-1 top-1 z-10 gap-0.5 px-1 py-0 text-[8px]" variant="warning">
                      <Star className="h-2 w-2" /> Hot
                    </Badge>
                  )}
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => onAddItem(item)}
                    className="flex flex-col text-left disabled:pointer-events-none"
                  >
                    <div className="relative flex h-12 items-center justify-center bg-muted/30 text-xl xl:h-14">
                      <span aria-hidden>{icon}</span>
                      {item.imageUrl && (
                        <img
                          src={resolveMenuImageUrl(item.imageUrl) ?? ''}
                          alt=""
                          className="absolute inset-0 h-full w-full object-cover"
                          loading="lazy"
                          onError={(e) => { e.currentTarget.style.display = 'none' }}
                        />
                      )}
                      <span
                        className={cn(
                          'absolute left-1 top-1 h-2 w-2 rounded-sm border',
                          veg && 'border-success bg-success',
                          nonVeg && 'border-danger bg-danger',
                          !veg && !nonVeg && 'border-muted-foreground/40 bg-transparent',
                        )}
                        title={veg ? 'Veg' : nonVeg ? 'Non-veg' : ''}
                      />
                    </div>
                    <div className="flex flex-1 flex-col gap-0.5 p-1.5 pb-0">
                      <p className="line-clamp-2 text-[11px] font-semibold leading-tight">{item.name}</p>
                      <p className="font-mono text-[8px] text-muted-foreground">{itemShortCode(item)}</p>
                      <p className="mt-auto text-xs font-bold text-primary">
                        {starting != null ? `from ${formatCurrency(starting)}` : formatCurrency(item.price)}
                      </p>
                    </div>
                  </button>
                  <div className="p-1.5 pt-1">
                    <QtyControls
                      qty={qty}
                      disabled={locked}
                      onMinus={() => {
                        if (needsOptions && qty <= 0) return
                        onDecreaseLine(lineKey)
                      }}
                      onPlus={() => onAddItem(item)}
                      compact
                    />
                  </div>
                </div>
              )
            })}
            {!items.length && (
              <p className="col-span-full py-8 text-center text-xs text-muted-foreground">No items match</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
