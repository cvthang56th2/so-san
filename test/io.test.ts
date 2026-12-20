import { describe, expect, it } from 'vitest'
import writeXlsxFile from 'write-excel-file/universal'
import { decodeText, parseCsv, readSpreadsheet, UnsupportedFileError } from '../src/io/read'
import { buildWorkbook, summaryRows } from '../src/io/export'
import { TAX_CONFIG, buildS1aSheet, findHeaderRow, ledgerLines, normalizeRows, summarize } from '../src/core'

// SYNTHETIC fixtures only.

describe('CSV decoding', () => {
  it('handles UTF-8 BOM and Vietnamese text', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Mã đơn hàng;Doanh thu\nA1;"1.000"')])
    const rows = parseCsv(decodeText(bytes))
    expect(rows[0]).toEqual(['Mã đơn hàng', 'Doanh thu'])
    expect(rows[1]).toEqual(['A1', '1.000'])
  })
  it('handles UTF-16 LE with BOM', () => {
    const s = 'Mã đơn,Doanh thu'
    const buf = new Uint8Array(2 + s.length * 2)
    buf[0] = 0xff
    buf[1] = 0xfe
    for (let i = 0; i < s.length; i++) {
      buf[2 + i * 2] = s.charCodeAt(i) & 0xff
      buf[3 + i * 2] = s.charCodeAt(i) >> 8
    }
    expect(decodeText(buf)).toBe(s)
  })
})

describe('readSpreadsheet', () => {
  it('rejects legacy .xls with a helpful message', async () => {
    await expect(readSpreadsheet('a.xls', new Uint8Array([0xd0, 0xcf, 0x11]).buffer)).rejects.toBeInstanceOf(UnsupportedFileError)
  })

  it('reads an xlsx end to end and the pipeline produces a refund estimate', async () => {
    const data = [
      [{ value: 'Báo cáo doanh thu Shopee', type: String }],
      ['Mã đơn hàng', 'Ngày hoàn thành thanh toán', 'Doanh thu', 'Thuế GTGT', 'Thuế TNCN'].map((v) => ({ value: v, type: String })),
      [{ value: 'A1', type: String }, { value: '10/01/2026', type: String }, { value: 1_000_000, type: Number }, { value: -10_000, type: Number }, { value: -5_000, type: Number }],
      [{ value: 'A2', type: String }, { value: '11/02/2026', type: String }, { value: 2_000_000, type: Number }, { value: -20_000, type: Number }, { value: -10_000, type: Number }],
    ]
    const buf = await writeXlsxFile(data as never).toArrayBuffer()
    const sheets = await readSpreadsheet('shopee.xlsx', buf)
    const rows = sheets[0]!.rows
    const found = findHeaderRow(rows)!
    expect(found.index).toBe(1)
    const { orders } = normalizeRows({ rows, headerIndex: found.index, mapping: found.mapping, channel: 'shopee', source: 'shopee.xlsx', taxYear: 2026 })
    const s = summarize(orders, [], TAX_CONFIG)
    expect(s.marketplaceNetRevenue).toBe(3_000_000)
    expect(s.estimatedRefund).toBe(45_000)

    const blob = await buildWorkbook(summaryRows(s, TAX_CONFIG), buildS1aSheet(ledgerLines(orders, [], TAX_CONFIG), { name: 'Shop', taxCode: '', address: '' }, TAX_CONFIG))
    const back = await readSpreadsheet('out.xlsx', await blob.arrayBuffer())
    expect(back.map((b) => b.name)).toEqual(['Tom tat', 'So S1a-HKD'])
    const s1aText = back[1]!.rows.map((r) => r.join('|')).join('\n')
    expect(s1aText).toContain('TỔNG CỘNG CẢ NĂM|3000000')
  })
})
