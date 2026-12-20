import { fold } from './text'
import type { Cell, Channel, Field, Mapping } from './types'

/**
 * Header synonyms per field, most specific first (earlier = higher priority).
 * Folded form: lowercase, no diacritics. Matching is "header contains synonym".
 */
export const SYNONYMS: Record<Field, string[]> = {
  orderId: ['ma don hang', 'ma don', 'so don hang', 'order adjustment id', 'order id', 'order no', 'order number', 'order sn', 'ma dh'],
  date: [
    'ngay hoan thanh thanh toan',
    'ngay thanh toan',
    'ngay hoan thanh',
    'thoi gian hoan thanh',
    'ngay giao hang thanh cong',
    'ngay giao dich',
    'order settled time',
    'settled time',
    'thoi gian quyet toan',
    'paid time',
    'ngay dat hang',
    'thoi gian dat hang',
    'thoi gian tao don',
    'created time',
    'order date',
    'ngay',
  ],
  revenue: [
    'doanh thu tinh thue',
    'doanh thu chiu thue',
    'total revenue',
    'tong doanh thu',
    'gia san pham',
    'gia tri mon hang',
    'doanh thu',
    'tong tien hang',
    'gia tri don hang',
    'tong gia tri hang',
    'tong gia tri',
    'order amount',
    'subtotal',
    'gross',
    'revenue',
  ],
  vat: ['thue gtgt', 'vat', 'value added tax'],
  pit: ['thue tncn', 'personal income tax', 'pit'],
  taxTotal: ['tong thue khau tru', 'thue khau tru', 'thue da khau tru', 'thue nop thay', 'tax withheld', 'withholding tax'],
  status: ['trang thai don hang', 'trang thai', 'order status', 'status'],
  refund: ['so tien hoan lai', 'so tien hoan', 'tien hoan', 'hoan tien', 'refund amount', 'refund', 'tra hang'],
  rowType: ['loai giao dich', 'loai dong', 'loai', 'type'],
}

const FIELDS = Object.keys(SYNONYMS) as Field[]

const ID_HEADER = /(^| )(id|ma don hang|ma don|ma yeu cau|ma thanh toan|ma giao dich|ma van don|statement id|order sn)( |$)/
const NET_PAYOUT = /tong tien da thanh toan|settlement amount|so tien thuc nhan|thuc nhan|payout/
/** Seller-borne discounts (Shopee: "Mã ưu đãi do Người Bán chịu", "Mã hoàn xu do Người Bán chịu"...). */
const SELLER_DISCOUNT = /(do )?nguoi ban chiu|seller (funded|borne) (discount|voucher)/

export function emptyMapping(): Mapping {
  return { orderId: -1, date: -1, revenue: -1, vat: -1, pit: -1, taxTotal: -1, status: -1, refund: -1, rowType: -1, discounts: [] }
}

/** Score how well a header cell matches a field: higher is better, 0 = no match. */
function matchScore(header: string, field: Field): number {
  const list = SYNONYMS[field]
  for (let i = 0; i < list.length; i++) {
    const syn = list[i]!
    const re = new RegExp(`(^| )${syn.replace(/ /g, ' ')}( |$)`)
    if (re.test(header)) return list.length - i
  }
  return 0
}

export function mapHeaders(headerRow: Cell[]): Mapping {
  const folded = headerRow.map((c) => fold(c))
  const mapping = emptyMapping()
  // Greedy: assign best (field, column) pairs first so a column is used once.
  const pairs: { field: Field; col: number; score: number }[] = []
  folded.forEach((h, col) => {
    if (!h) return
    for (const field of FIELDS) {
      let score = matchScore(h, field)
      // "thue gtgt"/"thue tncn" columns also contain "thue": keep taxTotal off them.
      if (field === 'taxTotal' && (matchScore(h, 'vat') || matchScore(h, 'pit'))) score = 0
      // A tax column is not revenue even if it says "doanh thu" (e.g. "thue tren doanh thu").
      if (field === 'revenue' && /(^| )thue( |$)/.test(h)) score = 0
      if (field === 'date' && /(^| )(gio|time)( |$)/.test(h) && !/ngay|date/.test(h) && score < 3) score = 0
      // Identifier columns (order id, refund-request id, payout id) are never amounts or dates.
      if (field !== 'orderId' && field !== 'status' && field !== 'rowType' && ID_HEADER.test(h)) score = 0
      // Net payout after fees is not taxable revenue.
      if (field === 'revenue' && NET_PAYOUT.test(h)) score = 0
      // Seller-borne discount columns are deductions, never revenue.
      if (field === 'revenue' && SELLER_DISCOUNT.test(h)) score = 0
      // "Type" must be a whole header, not part of e.g. "payment type".
      if (field === 'rowType' && !/^(loai giao dich|loai dong|loai|type)$/.test(h)) score = 0
      if (score > 0) pairs.push({ field, col, score })
    }
  })
  pairs.sort((a, b) => b.score - a.score || a.col - b.col)
  const usedCols = new Set<number>()
  for (const p of pairs) {
    if (mapping[p.field] !== -1 || usedCols.has(p.col)) continue
    mapping[p.field] = p.col
    usedCols.add(p.col)
  }
  folded.forEach((h, col) => {
    if (SELLER_DISCOUNT.test(h) && !usedCols.has(col)) mapping.discounts.push(col)
  })
  // TikTok Shop "Total revenue" is already net of seller discounts and refunds: do not subtract again.
  if (mapping.revenue !== -1 && /^(total revenue|tong doanh thu)$/.test(folded[mapping.revenue] ?? '')) {
    mapping.refund = -1
    mapping.discounts = []
  }
  return mapping
}

function mappedCount(m: Mapping): number {
  return FIELDS.filter((f) => f !== 'rowType' && m[f] !== -1).length
}

/** Find the header row within the first rows (exports often have title rows above it). */
export function findHeaderRow(rows: Cell[][], scanLimit = 30): { index: number; mapping: Mapping } | null {
  let best: { index: number; mapping: Mapping; score: number } | null = null
  const limit = Math.min(rows.length, scanLimit)
  for (let i = 0; i < limit; i++) {
    const mapping = mapHeaders(rows[i] ?? [])
    const hasKey = mapping.revenue !== -1 || mapping.orderId !== -1
    if (!hasKey) continue
    const score = mappedCount(mapping)
    if (score >= 2 && (!best || score > best.score)) best = { index: i, mapping, score }
  }
  return best ? { index: best.index, mapping: best.mapping } : null
}

export function detectChannel(fileName: string, rows: Cell[][]): Channel {
  const probe = fold(fileName + ' ' + rows.slice(0, 5).flat().join(' '))
  if (/shopee/.test(probe)) return 'shopee'
  if (/tiktok|tik tok/.test(probe)) return 'tiktok'
  if (/lazada/.test(probe)) return 'lazada'
  return 'other'
}

/** Mapping is usable for computation when we at least know revenue or withheld tax. */
export function mappingProblems(m: Mapping): string[] {
  const problems: string[] = []
  if (m.revenue === -1) problems.push('Chưa xác định được cột Doanh thu.')
  if (m.vat === -1 && m.pit === -1 && m.taxTotal === -1)
    problems.push('Chưa xác định được cột thuế đã khấu trừ (GTGT/TNCN). Số thuế được hoàn sẽ không tính được.')
  if (m.date === -1) problems.push('Chưa xác định được cột Ngày. Sổ S1a sẽ không chia theo ngày/tháng.')
  return problems
}
