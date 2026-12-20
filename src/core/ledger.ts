import { countedRevenue, dedupe, type ManualRevenue } from './aggregate'
import type { TaxConfig } from './config'
import { CHANNEL_LABEL, type Order } from './types'

export interface BusinessInfo {
  name: string
  taxCode: string
  address: string
}

export type LedgerCell = string | number | null
export interface LedgerLine {
  date: string // ISO or ''
  description: string
  amount: number
}

/** One ledger line per day per channel (daily totals), plus manual-channel lines at year end. */
export function ledgerLines(allOrders: Order[], manual: ManualRevenue[], cfg: TaxConfig): LedgerLine[] {
  const { orders } = dedupe(allOrders)
  const groups = new Map<string, { date: string; channel: Order['channel']; amount: number; count: number }>()
  for (const o of orders) {
    const amount = countedRevenue(o)
    if (amount === 0) continue
    const k = `${o.date}|${o.channel}`
    const g = groups.get(k) ?? { date: o.date, channel: o.channel, amount: 0, count: 0 }
    g.amount += amount
    g.count++
    groups.set(k, g)
  }
  const lines: LedgerLine[] = [...groups.values()]
    .sort((a, b) => (a.date === b.date ? a.channel.localeCompare(b.channel) : a.date === '' ? 1 : b.date === '' ? -1 : a.date.localeCompare(b.date)))
    .map((g) => ({
      date: g.date,
      description: `Doanh thu bán hàng qua ${CHANNEL_LABEL[g.channel]} (${g.count} đơn)${g.date ? '' : ' - không rõ ngày'}`,
      amount: g.amount,
    }))
  for (const m of manual) {
    if (m.amount > 0)
      lines.push({ date: `${cfg.taxYear}-12-31`, description: `Doanh thu ${m.label} cả năm (tự nhập)`, amount: m.amount })
  }
  return lines
}

function vnDate(iso: string): string {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

/** Prevent spreadsheet formula injection from user-controlled text. */
export function safeText(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
}

/**
 * Build the S1a-HKD sheet as a 2D array. Layout follows the revenue-ledger form for household
 * businesses (Mẫu S1a-HKD). Users should compare with the current official form.
 */
export function buildS1aSheet(lines: LedgerLine[], info: BusinessInfo, cfg: TaxConfig): LedgerCell[][] {
  const rows: LedgerCell[][] = [
    [safeText(`HỘ, CÁ NHÂN KINH DOANH: ${info.name || '..........................'}`), null, 'Mẫu số S1a-HKD'],
    [safeText(`Địa chỉ: ${info.address || '..........................'}`), null, null],
    [safeText(`Mã số thuế: ${info.taxCode || '..........................'}`), null, null],
    [null, null, null],
    ['SỔ CHI TIẾT DOANH THU BÁN HÀNG HÓA, DỊCH VỤ', null, null],
    [`Năm: ${cfg.taxYear}`, null, null],
    [null, null, null],
    ['Ngày tháng', 'Giao dịch (diễn giải)', 'Số tiền (đồng)'],
    ['A', 'B', '1'],
  ]
  let currentMonth = ''
  let monthTotal = 0
  let yearTotal = 0
  const flushMonth = () => {
    if (currentMonth) rows.push([null, `Cộng tháng ${Number(currentMonth.slice(5, 7))}/${currentMonth.slice(0, 4)}`, monthTotal])
  }
  for (const l of lines) {
    const month = l.date.slice(0, 7)
    if (month !== currentMonth) {
      flushMonth()
      currentMonth = month
      monthTotal = 0
    }
    rows.push([vnDate(l.date), safeText(l.description), l.amount])
    monthTotal += l.amount
    yearTotal += l.amount
  }
  flushMonth()
  rows.push([null, 'TỔNG CỘNG CẢ NĂM', yearTotal])
  rows.push([null, null, null])
  rows.push(['Ghi chú: Sổ được lập tự động từ báo cáo của sàn TMĐT và số liệu tự nhập. Vui lòng đối chiếu với mẫu sổ hiện hành và chứng từ gốc.', null, null])
  return rows
}
