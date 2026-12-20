import type { TaxConfig } from './config'
import type { Channel, Order } from './types'

export interface ManualRevenue {
  label: string // e.g. "Facebook / Zalo", "Bán tại cửa hàng"
  amount: number // integer VND for the tax year
}

export interface ChannelTotals {
  channel: Channel
  orders: number
  grossRevenue: number
  cancelledRevenue: number
  returnedRevenue: number
  netRevenue: number
  vatWithheld: number
  pitWithheld: number
  taxUnsplit: number
  totalWithheld: number
}

export interface Summary {
  channels: ChannelTotals[]
  marketplaceNetRevenue: number
  manualRevenue: number
  totalRevenue: number
  totalWithheld: number
  vatWithheld: number
  pitWithheld: number
  taxUnsplit: number
  underThreshold: boolean
  /** Estimated refundable/offsettable amount; only meaningful when underThreshold. */
  estimatedRefund: number
  monthly: { month: string; revenue: number; withheld: number }[] // month = 'yyyy-mm' or '' unknown
  duplicatesRemoved: number
  warnings: string[]
}

function key(o: Order): string {
  return [o.channel, o.orderId, o.date, o.revenue, o.vatWithheld, o.pitWithheld, o.taxUnsplit, o.status, o.refund].join('|')
}

/** Remove exact duplicate lines (same order exported in two overlapping files). */
export function dedupe(orders: Order[]): { orders: Order[]; removed: number } {
  const seen = new Set<string>()
  const out: Order[] = []
  for (const o of orders) {
    const k = key(o)
    if (o.orderId && seen.has(k)) continue
    seen.add(k)
    out.push(o)
  }
  return { orders: out, removed: orders.length - out.length }
}

/** Revenue that counts toward the tax year for one line. */
export function countedRevenue(o: Order): number {
  if (o.status === 'cancelled') return 0
  if (o.status === 'returned') return o.refund > 0 ? Math.max(0, o.revenue - o.refund) : 0
  return o.revenue - o.refund
}

export function summarize(allOrders: Order[], manual: ManualRevenue[], cfg: TaxConfig): Summary {
  const { orders, removed } = dedupe(allOrders)
  const warnings: string[] = []
  const byChannel = new Map<Channel, ChannelTotals>()
  const byMonth = new Map<string, { revenue: number; withheld: number }>()
  let returnedNoRefund = 0
  let unknownDate = 0

  for (const o of orders) {
    let t = byChannel.get(o.channel)
    if (!t) {
      t = {
        channel: o.channel,
        orders: 0,
        grossRevenue: 0,
        cancelledRevenue: 0,
        returnedRevenue: 0,
        netRevenue: 0,
        vatWithheld: 0,
        pitWithheld: 0,
        taxUnsplit: 0,
        totalWithheld: 0,
      }
      byChannel.set(o.channel, t)
    }
    const counted = countedRevenue(o)
    t.orders++
    t.grossRevenue += o.revenue
    if (o.status === 'cancelled') t.cancelledRevenue += o.revenue
    if (o.status === 'returned') {
      t.returnedRevenue += o.revenue - counted
      if (o.refund === 0) returnedNoRefund++
    }
    t.netRevenue += counted
    t.vatWithheld += o.vatWithheld
    t.pitWithheld += o.pitWithheld
    t.taxUnsplit += o.taxUnsplit
    const withheld = o.vatWithheld + o.pitWithheld + o.taxUnsplit
    t.totalWithheld += withheld
    const month = o.date ? o.date.slice(0, 7) : ''
    if (!o.date) unknownDate++
    const mm = byMonth.get(month) ?? { revenue: 0, withheld: 0 }
    mm.revenue += counted
    mm.withheld += withheld
    byMonth.set(month, mm)
  }

  const channels = [...byChannel.values()]
  const sum = (f: (c: ChannelTotals) => number) => channels.reduce((a, c) => a + f(c), 0)
  const marketplaceNetRevenue = sum((c) => c.netRevenue)
  const manualRevenue = manual.reduce((a, r) => a + Math.max(0, r.amount), 0)
  const totalRevenue = marketplaceNetRevenue + manualRevenue
  const totalWithheld = sum((c) => c.totalWithheld)
  const underThreshold = totalRevenue <= cfg.exemptionThresholdVnd

  if (removed > 0) warnings.push(`Đã bỏ ${removed} dòng trùng lặp (cùng đơn xuất hiện trong nhiều file).`)
  if (returnedNoRefund > 0)
    warnings.push(`${returnedNoRefund} đơn trả hàng không có số tiền hoàn: đã coi là hoàn toàn bộ (không tính doanh thu).`)
  if (unknownDate > 0) warnings.push(`${unknownDate} dòng không đọc được ngày: vẫn tính vào tổng năm nhưng không chia theo tháng.`)
  if (totalWithheld < 0) warnings.push('Tổng thuế khấu trừ âm: kiểm tra lại cột thuế đã chọn.')
  const monthsWithData = [...byMonth.keys()].filter(Boolean)
  if (orders.length > 0 && monthsWithData.length > 0 && monthsWithData.length < 12) {
    const missing: string[] = []
    for (let mo = 1; mo <= 12; mo++) {
      const k = `${cfg.taxYear}-${String(mo).padStart(2, '0')}`
      if (!byMonth.has(k)) missing.push(String(mo))
    }
    warnings.push(`Không có dữ liệu sàn cho tháng: ${missing.join(', ')}. Nếu có bán trong các tháng này, hãy thêm file.`)
  }

  const monthly = [...byMonth.entries()]
    .map(([month, v]) => ({ month, ...v }))
    .sort((a, b) => (a.month === '' ? 1 : b.month === '' ? -1 : a.month.localeCompare(b.month)))

  return {
    channels,
    marketplaceNetRevenue,
    manualRevenue,
    totalRevenue,
    totalWithheld,
    vatWithheld: sum((c) => c.vatWithheld),
    pitWithheld: sum((c) => c.pitWithheld),
    taxUnsplit: sum((c) => c.taxUnsplit),
    underThreshold,
    estimatedRefund: underThreshold ? Math.max(0, totalWithheld) : 0,
    monthly,
    duplicatesRemoved: removed,
    warnings,
  }
}

/** What withholding at the configured rates would be on a revenue figure (sanity check). */
export function expectedWithholding(revenue: number, cfg: TaxConfig): number {
  return Math.round(revenue * (cfg.withholdingVatRate + cfg.withholdingPitRate))
}
