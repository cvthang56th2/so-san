/**
 * Parse a VND amount from a spreadsheet cell. Returns an integer number of dong, or null if the
 * cell does not contain a number. VND has no minor unit, so results are rounded.
 */
export function parseVnd(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : null
  if (typeof value === 'boolean' || value instanceof Date) return null
  let s = String(value).trim()
  if (s === '' || s === '-') return null
  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1)
  }
  s = s.replace(/(vnd|vnđ|đ|₫|dong)/gi, '').replace(/\s+/g, '')
  if (s.startsWith('-')) {
    negative = !negative
    s = s.slice(1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null
  let n: number
  if (/^\d{1,3}(\.\d{3})+$/.test(s) || /^\d{1,3}(,\d{3})+$/.test(s)) {
    // Thousands separators only. A 3-digit group after one separator is read as thousands,
    // because VND amounts do not carry 3 decimal places.
    n = Number(s.replace(/[.,]/g, ''))
  } else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) {
    n = Number(s.replace(/\./g, '').replace(',', '.')) // 1.234.567,5
  } else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) {
    n = Number(s.replace(/,/g, '')) // 1,234,567.5
  } else if (/^\d+[.,]\d{1,2}$/.test(s) || /^\d+\.\d+$/.test(s)) {
    n = Number(s.replace(',', '.'))
  } else if (/^\d+$/.test(s)) {
    n = Number(s)
  } else {
    return null
  }
  if (!Number.isFinite(n)) return null
  const r = Math.round(n)
  return negative ? -r : r
}

const vnd = new Intl.NumberFormat('vi-VN')
export function formatVnd(n: number): string {
  return `${vnd.format(n)} đ`
}
