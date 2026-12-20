import Papa from 'papaparse'
import readXlsxFile from 'read-excel-file/universal'
import type { Cell } from '../core/types'

export interface SheetRows {
  name: string
  rows: Cell[][]
}

export class UnsupportedFileError extends Error {}

/** Decode CSV bytes: UTF-8 (with/without BOM) or UTF-16 LE/BE with BOM. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  const text = new TextDecoder('utf-8').decode(bytes)
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

export function parseCsv(text: string): Cell[][] {
  const res = Papa.parse<string[]>(text, { skipEmptyLines: false, delimiter: '' })
  return res.data.map((r) => r.map((c) => (c === '' ? null : c)))
}

export async function readSpreadsheet(name: string, data: ArrayBuffer): Promise<SheetRows[]> {
  const lower = name.toLowerCase()
  const bytes = new Uint8Array(data)
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    return [{ name, rows: parseCsv(decodeText(bytes)) }]
  }
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b // xlsx is a zip container
  if (lower.endsWith('.xls') && !isZip) {
    throw new UnsupportedFileError('File .xls (Excel 97-2003) chưa được hỗ trợ. Hãy mở file và lưu lại dạng .xlsx hoặc .csv.')
  }
  if (!isZip) throw new UnsupportedFileError('Không đọc được file. Chỉ hỗ trợ .xlsx và .csv.')
  const sheets = await readXlsxFile(data)
  return sheets.map((s) => ({ name: s.sheet, rows: s.data as Cell[][] }))
}
