import { parseDate } from './date'
import { parseVnd } from './money'
import { fold } from './text'
import type { Cell, Channel, Mapping, Order, OrderStatus, SkippedRow } from './types'

/** Rows of an "Order" type; other types (adjustments, payouts) are listed as skipped. */
export function isOrderRowType(value: unknown): boolean {
  const s = fold(value)
  return s === '' || /^(order|orders|don hang|don)$/.test(s)
}

export function classifyStatus(value: unknown): OrderStatus {
  const s = fold(value)
  if (!s) return 'completed'
  if (/(^| )(huy|da huy|cancel|cancelled|canceled)( |$)/.test(s)) return 'cancelled'
  if (/tra hang|hoan hang|hoan tien|return|refund/.test(s)) return 'returned'
  return 'completed'
}

export interface NormalizeInput {
  rows: Cell[][]
  headerIndex: number
  mapping: Mapping
  channel: Channel
  source: string
  taxYear: number
}

export interface NormalizeResult {
  orders: Order[]
  skipped: SkippedRow[]
  /** True when the tax columns were mostly negative (deduction style) and were flipped. */
  flippedTaxSign: boolean
}

function cell(row: Cell[], col: number): Cell {
  return col >= 0 ? (row[col] ?? null) : null
}

function num(row: Cell[], col: number): number {
  return col >= 0 ? (parseVnd(row[col]) ?? 0) : 0
}

export function normalizeRows(input: NormalizeInput): NormalizeResult {
  const { rows, headerIndex, mapping: m, channel, source, taxYear } = input
  const skipped: SkippedRow[] = []
  const draft: Order[] = []
  const draftRowNo: number[] = []

  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = rows[i] ?? []
    const rowNo = i + 1
    if (row.every((c) => c === null || c === '')) continue
    const firstText = fold(row.slice(0, 3).filter((c) => typeof c === 'string').join(' '))
    if (/^(tong|tong cong|total|grand total)( |$)/.test(firstText)) {
      skipped.push({ source, row: rowNo, reason: 'Dòng tổng cộng' })
      continue
    }
    if (m.rowType >= 0 && !isOrderRowType(cell(row, m.rowType))) {
      skipped.push({ source, row: rowNo, reason: `Loại dòng "${String(cell(row, m.rowType))}" không phải đơn hàng` })
      continue
    }
    const revenueRaw = parseVnd(cell(row, m.revenue))
    const discount = m.discounts.reduce((a, c) => a + Math.abs(num(row, c)), 0)
    const revenueCell = revenueRaw === null ? null : revenueRaw - discount
    const vat = num(row, m.vat)
    const pit = num(row, m.pit)
    const taxUnsplit = m.vat === -1 && m.pit === -1 ? num(row, m.taxTotal) : 0
    if (revenueCell === null && vat === 0 && pit === 0 && taxUnsplit === 0) {
      skipped.push({ source, row: rowNo, reason: 'Không có số tiền doanh thu hoặc thuế' })
      continue
    }
    const date = m.date >= 0 ? (parseDate(cell(row, m.date)) ?? '') : ''
    if (date && Number(date.slice(0, 4)) !== taxYear) {
      skipped.push({ source, row: rowNo, reason: `Ngoài năm ${taxYear} (${date})` })
      continue
    }
    const orderIdRaw = cell(row, m.orderId)
    draft.push({
      channel,
      orderId: orderIdRaw === null ? '' : String(orderIdRaw).trim(),
      date,
      revenue: revenueCell ?? 0,
      vatWithheld: vat,
      pitWithheld: pit,
      taxUnsplit,
      status: classifyStatus(cell(row, m.status)),
      refund: Math.abs(num(row, m.refund)),
      source,
    })
    draftRowNo.push(rowNo)
  }

  // Income reports often show withheld tax as negative deductions. If most non-zero tax values are
  // negative, flip the sign so "withheld" is positive (reversal lines then become negative).
  const taxValues = draft.flatMap((o) => [o.vatWithheld, o.pitWithheld, o.taxUnsplit]).filter((v) => v !== 0)
  const negatives = taxValues.filter((v) => v < 0).length
  const flippedTaxSign = taxValues.length > 0 && negatives > taxValues.length / 2
  if (flippedTaxSign) {
    for (const o of draft) {
      o.vatWithheld = 0 - o.vatWithheld
      o.pitWithheld = 0 - o.pitWithheld
      o.taxUnsplit = 0 - o.taxUnsplit
    }
  }
  return { orders: draft, skipped, flippedTaxSign }
}
