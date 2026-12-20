import writeXlsxFile from 'write-excel-file/universal'
import { CHANNEL_LABEL, FIELD_LABEL } from '../core/types'
import type { Summary } from '../core/aggregate'
import type { TaxConfig } from '../core/config'
import type { LedgerCell } from '../core/ledger'

type XCell = { value: string | number; type?: StringConstructor | NumberConstructor; fontWeight?: 'bold'; format?: string } | null

function toCells(rows: LedgerCell[][], boldRows: (r: LedgerCell[], i: number) => boolean = () => false): XCell[][] {
  return rows.map((r, i) =>
    r.map((v) => {
      if (v === null) return null
      const bold = boldRows(r, i) ? { fontWeight: 'bold' as const } : {}
      return typeof v === 'number' ? { value: v, type: Number, format: '#,##0', ...bold } : { value: v, type: String, ...bold }
    }),
  )
}

export function summaryRows(s: Summary, cfg: TaxConfig): LedgerCell[][] {
  const rows: LedgerCell[][] = [
    [`TÓM TẮT DOANH THU VÀ THUẾ SÀN ĐÃ KHẤU TRỪ - NĂM ${cfg.taxYear}`, null],
    ['Số liệu ước tính từ file bạn cung cấp. Không phải tư vấn thuế.', null],
    [null, null],
    ['Kênh', 'Doanh thu tính thuế (đ)'],
  ]
  for (const c of s.channels) rows.push([CHANNEL_LABEL[c.channel], c.netRevenue])
  if (s.manualRevenue > 0) rows.push(['Kênh tự nhập (Facebook/Zalo/cửa hàng...)', s.manualRevenue])
  rows.push(['TỔNG DOANH THU CẢ NĂM', s.totalRevenue])
  rows.push([null, null])
  rows.push(['Doanh thu bán qua sàn TMĐT (đã bị sàn khấu trừ thuế)', s.marketplaceNetRevenue])
  rows.push([FIELD_LABEL.vat, s.vatWithheld])
  rows.push([FIELD_LABEL.pit, s.pitWithheld])
  if (s.taxUnsplit !== 0) rows.push(['Thuế đã khấu trừ (không tách GTGT/TNCN)', s.taxUnsplit])
  rows.push(['TỔNG THUẾ SÀN ĐÃ KHẤU TRỪ', s.totalWithheld])
  rows.push([null, null])
  rows.push([`Ngưỡng không phải nộp thuế GTGT, TNCN`, cfg.exemptionThresholdVnd])
  rows.push(['Thuộc diện không phải nộp thuế?', s.underThreshold ? 'Có (tổng doanh thu ≤ ngưỡng)' : 'Không (tổng doanh thu > ngưỡng)'])
  rows.push(['Số thuế có thể đề nghị hoàn/bù trừ (ước tính)', s.estimatedRefund])
  rows.push([null, null])
  rows.push(['Tháng', 'Doanh thu (đ)', 'Thuế đã khấu trừ (đ)'])
  for (const m of s.monthly) rows.push([m.month ? `${m.month.slice(5)}/${m.month.slice(0, 4)}` : 'Không rõ ngày', m.revenue, m.withheld])
  if (s.warnings.length) {
    rows.push([null, null])
    rows.push(['Lưu ý', null])
    for (const w of s.warnings) rows.push([w, null])
  }
  return rows
}

export async function buildWorkbook(summary: LedgerCell[][], s1a: LedgerCell[][]): Promise<Blob> {
  const isBold = (r: LedgerCell[], i: number) =>
    i === 0 || r.some((v) => typeof v === 'string' && /^(TỔNG|SỔ CHI TIẾT|Kênh|Tháng|Ngày tháng|Cộng tháng)/.test(v))
  return writeXlsxFile([
    { sheet: 'Tom tat', data: toCells(summary, isBold), columns: [{ width: 58 }, { width: 22 }, { width: 22 }] },
    { sheet: 'So S1a-HKD', data: toCells(s1a, isBold), columns: [{ width: 14 }, { width: 60 }, { width: 18 }] },
  ] as never).toBlob()
}
