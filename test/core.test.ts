import { describe, expect, it } from 'vitest'
import {
  TAX_CONFIG,
  buildS1aSheet,
  classifyStatus,
  countedRevenue,
  detectChannel,
  findHeaderRow,
  ledgerLines,
  mapHeaders,
  mappingProblems,
  normalizeRows,
  parseDate,
  parseVnd,
  safeText,
  summarize,
  type Cell,
  type Order,
} from '../src/core'
import { fold } from '../src/core/text'

// NOTE: all fixtures below are SYNTHETIC test data, not real seller exports.

describe('parseVnd', () => {
  it.each([
    [1234567, 1234567],
    ['1.234.567', 1234567],
    ['1,234,567', 1234567],
    ['1.234.567 ₫', 1234567],
    ['1.234.567đ', 1234567],
    ['-15.000', -15000],
    ['(15.000)', -15000],
    ['15000', 15000],
    ['1.500', 1500],
    ['1234.5', 1235],
    ['1.234.567,5', 1234568],
    ['1,234,567.5', 1234568],
    ['', null],
    ['abc', null],
    ['-', null],
    [null, null],
  ])('%s -> %s', (input, expected) => {
    expect(parseVnd(input)).toBe(expected)
  })
})

describe('parseDate', () => {
  it.each([
    ['15/03/2026', '2026-03-15'],
    ['15/03/2026 14:22', '2026-03-15'],
    ['2026-03-15 08:00:00', '2026-03-15'],
    ['5-1-2026', '2026-01-05'],
    [46096, '2026-03-15'],
    [new Date(Date.UTC(2026, 2, 15)), '2026-03-15'],
    ['31/02/2026', null],
    ['hôm qua', null],
  ])('%s -> %s', (input, expected) => {
    expect(parseDate(input)).toBe(expected)
  })
})

describe('fold', () => {
  it('strips Vietnamese diacritics and đ', () => {
    expect(fold('Mã Đơn Hàng')).toBe('ma don hang')
    expect(fold('Thuế GTGT (đ)')).toBe('thue gtgt d')
  })
})

describe('header detection', () => {
  const header: Cell[] = ['Mã đơn hàng', 'Ngày đặt hàng', 'Ngày hoàn thành thanh toán', 'Trạng Thái Đơn Hàng', 'Doanh thu', 'Thuế GTGT', 'Thuế TNCN', 'Số tiền hoàn']

  it('maps Vietnamese headers, preferring the payment-completion date', () => {
    const m = mapHeaders(header)
    expect(m).toEqual({ orderId: 0, date: 2, status: 3, revenue: 4, vat: 5, pit: 6, taxTotal: -1, refund: 7 })
    expect(mappingProblems(m)).toEqual([])
  })

  it('does not treat a tax column mentioning revenue as revenue', () => {
    const m = mapHeaders(['Order ID', 'Thuế trên doanh thu', 'Tổng tiền hàng'])
    expect(m.revenue).toBe(2)
    expect(m.taxTotal).toBe(-1)
  })

  it('maps a single combined withheld-tax column', () => {
    const m = mapHeaders(['Mã đơn', 'Ngày', 'Doanh thu', 'Thuế đã khấu trừ'])
    expect(m.taxTotal).toBe(3)
    expect(m.vat).toBe(-1)
  })

  it('finds the header row below title rows', () => {
    const rows: Cell[][] = [['Báo cáo doanh thu Shopee'], ['Từ 01/01/2026 đến 31/12/2026'], [], header, ['A1', '01/01/2026', '02/01/2026', 'Hoàn thành', 100000, 1000, 500, 0]]
    const found = findHeaderRow(rows)
    expect(found?.index).toBe(3)
  })

  it('returns null when nothing looks like a header', () => {
    expect(findHeaderRow([['foo', 'bar'], [1, 2]])).toBeNull()
  })

  it('reports missing columns', () => {
    const m = mapHeaders(['Mã đơn hàng', 'Doanh thu'])
    expect(mappingProblems(m).length).toBe(2)
  })

  it('detects channel from file name or title rows', () => {
    expect(detectChannel('Order.all.shopee.xlsx', [])).toBe('shopee')
    expect(detectChannel('income.xlsx', [['TikTok Shop Seller Center']])).toBe('tiktok')
    expect(detectChannel('x.csv', [])).toBe('other')
  })
})

describe('classifyStatus', () => {
  it.each([
    ['Hoàn thành', 'completed'],
    ['Đã hủy', 'cancelled'],
    ['Cancelled', 'cancelled'],
    ['Trả hàng/Hoàn tiền', 'returned'],
    ['', 'completed'],
  ])('%s -> %s', (s, expected) => {
    expect(classifyStatus(s)).toBe(expected)
  })
})

function shopeeLikeRows(): Cell[][] {
  return [
    ['Báo cáo doanh thu'],
    ['Mã đơn hàng', 'Ngày hoàn thành thanh toán', 'Trạng thái', 'Doanh thu', 'Thuế GTGT', 'Thuế TNCN', 'Số tiền hoàn'],
    ['A1', '10/01/2026', 'Hoàn thành', '200.000', '-2.000', '-1.000', 0],
    ['A2', '20/01/2026', 'Đã hủy', '100.000', 0, 0, 0],
    ['A3', '05/02/2026', 'Trả hàng/Hoàn tiền', '300.000', '-3.000', '-1.500', '100.000'],
    ['A4', '28/12/2025', 'Hoàn thành', '50.000', '-500', '-250', 0],
    ['', '', '', '', '', '', ''],
    ['Tổng cộng', '', '', '600.000', '-5.500', '-2.750', '100.000'],
  ]
}

describe('normalizeRows', () => {
  const rows = shopeeLikeRows()
  const found = findHeaderRow(rows)!
  const res = normalizeRows({ rows, headerIndex: found.index, mapping: found.mapping, channel: 'shopee', source: 's.xlsx', taxYear: 2026 })

  it('flips deduction-style negative tax to positive withheld amounts', () => {
    expect(res.flippedTaxSign).toBe(true)
    expect(res.orders.map((o) => o.vatWithheld)).toEqual([2000, 0, 3000])
  })

  it('skips total rows and other tax years with reasons', () => {
    expect(res.orders.map((o) => o.orderId)).toEqual(['A1', 'A2', 'A3'])
    expect(res.skipped.map((s) => s.reason)).toEqual(['Ngoài năm 2026 (2025-12-28)', 'Dòng tổng cộng'])
  })
})

function order(p: Partial<Order>): Order {
  return { channel: 'shopee', orderId: 'X', date: '2026-01-01', revenue: 0, vatWithheld: 0, pitWithheld: 0, taxUnsplit: 0, status: 'completed', refund: 0, source: 't', ...p }
}

describe('countedRevenue', () => {
  it('excludes cancelled, nets partial refunds, excludes full returns without refund amount', () => {
    expect(countedRevenue(order({ revenue: 100, status: 'cancelled' }))).toBe(0)
    expect(countedRevenue(order({ revenue: 300, status: 'returned', refund: 100 }))).toBe(200)
    expect(countedRevenue(order({ revenue: 300, status: 'returned' }))).toBe(0)
    expect(countedRevenue(order({ revenue: 300, refund: 50 }))).toBe(250)
  })
})

describe('summarize', () => {
  const orders: Order[] = [
    order({ orderId: 'A1', date: '2026-01-10', revenue: 200_000_000, vatWithheld: 2_000_000, pitWithheld: 1_000_000 }),
    order({ orderId: 'A1', date: '2026-01-10', revenue: 200_000_000, vatWithheld: 2_000_000, pitWithheld: 1_000_000 }), // duplicate
    order({ orderId: 'A2', date: '2026-02-01', revenue: 100_000_000, status: 'cancelled' }),
    order({ channel: 'tiktok', orderId: 'T1', date: '2026-03-03', revenue: 300_000_000, taxUnsplit: 4_500_000 }),
  ]

  it('totals per channel, removes duplicates, estimates refund under threshold', () => {
    const s = summarize(orders, [], TAX_CONFIG)
    expect(s.duplicatesRemoved).toBe(1)
    expect(s.marketplaceNetRevenue).toBe(500_000_000)
    expect(s.totalWithheld).toBe(7_500_000)
    expect(s.underThreshold).toBe(true)
    expect(s.estimatedRefund).toBe(7_500_000)
    expect(s.channels.find((c) => c.channel === 'shopee')?.cancelledRevenue).toBe(100_000_000)
    expect(s.monthly.map((m) => m.month)).toEqual(['2026-01', '2026-02', '2026-03'])
    expect(s.warnings.some((w) => w.includes('tháng: 4, 5'))).toBe(true)
  })

  it('counts manual channels toward the threshold (no refund estimate above it)', () => {
    const s = summarize(orders, [{ label: 'Facebook', amount: 600_000_000 }], TAX_CONFIG)
    expect(s.totalRevenue).toBe(1_100_000_000)
    expect(s.underThreshold).toBe(false)
    expect(s.estimatedRefund).toBe(0)
  })

  it('treats exactly the threshold as exempt', () => {
    const s = summarize([order({ revenue: 1_000_000_000, vatWithheld: 10 })], [], TAX_CONFIG)
    expect(s.underThreshold).toBe(true)
  })
})

describe('S1a ledger', () => {
  const orders: Order[] = [
    order({ orderId: 'A1', date: '2026-01-10', revenue: 200_000 }),
    order({ orderId: 'A2', date: '2026-01-10', revenue: 100_000 }),
    order({ orderId: 'A3', date: '2026-02-02', revenue: 50_000 }),
    order({ orderId: 'A4', date: '2026-02-03', revenue: 70_000, status: 'cancelled' }),
  ]

  it('groups daily per channel and adds monthly and yearly totals', () => {
    const lines = ledgerLines(orders, [{ label: 'Facebook / Zalo', amount: 1_000 }], TAX_CONFIG)
    expect(lines.map((l) => [l.date, l.amount])).toEqual([
      ['2026-01-10', 300_000],
      ['2026-02-02', 50_000],
      ['2026-12-31', 1_000],
    ])
    const sheet = buildS1aSheet(lines, { name: 'Shop A', taxCode: '', address: '' }, TAX_CONFIG)
    const flat = sheet.map((r) => r.join('|'))
    expect(flat).toContain('|Cộng tháng 1/2026|300000')
    expect(flat).toContain('|TỔNG CỘNG CẢ NĂM|351000')
    expect(flat.some((r) => r.startsWith('10/01/2026|Doanh thu bán hàng qua Shopee (2 đơn)'))).toBe(true)
  })

  it('neutralizes formula injection in user text', () => {
    expect(safeText('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`)
    expect(safeText('Shop A')).toBe('Shop A')
    const sheet = buildS1aSheet([], { name: '=cmd', taxCode: '', address: '' }, TAX_CONFIG)
    expect(String(sheet[0]![0])).toBe('HỘ, CÁ NHÂN KINH DOANH: =cmd')
  })
})
