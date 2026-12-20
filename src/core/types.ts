export type Channel = 'shopee' | 'tiktok' | 'lazada' | 'other'
export const CHANNEL_LABEL: Record<Channel, string> = {
  shopee: 'Shopee',
  tiktok: 'TikTok Shop',
  lazada: 'Lazada',
  other: 'Kênh khác',
}

export type Field = 'orderId' | 'date' | 'revenue' | 'vat' | 'pit' | 'taxTotal' | 'status' | 'refund' | 'rowType'
export const FIELD_LABEL: Record<Field, string> = {
  orderId: 'Mã đơn hàng',
  date: 'Ngày',
  revenue: 'Doanh thu',
  vat: 'Thuế GTGT đã khấu trừ',
  pit: 'Thuế TNCN đã khấu trừ',
  taxTotal: 'Tổng thuế đã khấu trừ',
  status: 'Trạng thái đơn',
  refund: 'Tiền hoàn / trả hàng',
  rowType: 'Loại dòng (Order / điều chỉnh)',
}

/**
 * Column index per field; -1 = not mapped. `discounts` lists seller-borne discount columns
 * (e.g. Shopee "... do Người Bán chịu") subtracted from revenue.
 */
export type Mapping = Record<Field, number> & { discounts: number[] }

export type Cell = string | number | boolean | Date | null

export type OrderStatus = 'completed' | 'cancelled' | 'returned'

export interface Order {
  channel: Channel
  orderId: string
  date: string // ISO yyyy-mm-dd, '' if unknown
  revenue: number // integer VND, gross for the line
  vatWithheld: number
  pitWithheld: number
  /** Withheld tax reported as one total (no VAT/PIT split). */
  taxUnsplit: number
  status: OrderStatus
  refund: number
  source: string // file name
}

export interface SkippedRow {
  source: string
  row: number // 1-based spreadsheet row
  reason: string
}
