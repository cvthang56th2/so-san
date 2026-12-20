import './ui/styles.css'
import {
  CHANNEL_LABEL,
  FIELD_LABEL,
  TAX_CONFIG,
  buildS1aSheet,
  detectChannel,
  emptyMapping,
  findHeaderRow,
  formatVnd,
  ledgerLines,
  mapHeaders,
  mappingProblems,
  normalizeRows,
  parseVnd,
  summarize,
  type Cell,
  type Channel,
  type Field,
  type ManualRevenue,
  type Mapping,
  type Order,
  type SkippedRow,
  type Summary,
} from './core'
import { buildWorkbook, summaryRows } from './io/export'
import { readSpreadsheet } from './io/read'
import { fold } from './core/text'
import { h } from './ui/dom'

interface Source {
  id: number
  fileName: string
  sheetName: string
  rows: Cell[][]
  headerIndex: number
  mapping: Mapping
  channel: Channel
  error?: string
}

const state: { sources: Source[]; nextId: number; lastRefund: number | null } = { sources: [], nextId: 1, lastRefund: null }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const fileInput = $<HTMLInputElement>('file')
const drop = $<HTMLLabelElement>('drop')
const filesEl = $<HTMLDivElement>('files')
const resultEl = $<HTMLDivElement>('result')
const manualSocial = $<HTMLInputElement>('m-social')
const manualOffline = $<HTMLInputElement>('m-offline')
const bizName = $<HTMLInputElement>('b-name')
const bizTax = $<HTMLInputElement>('b-tax')
const bizAddr = $<HTMLInputElement>('b-addr')

const FIELDS: Field[] = ['orderId', 'date', 'rowType', 'status', 'revenue', 'refund', 'vat', 'pit', 'taxTotal']

const LAZADA_STATEMENT = 'File sao kê dạng mỗi dòng một loại phí (Fee Name), như sao kê Lazada, chưa được hỗ trợ. Kiểm Thuế Shop sẽ không tính file này để tránh ra số sai.'

function isFeeLineStatement(header: Cell[]): boolean {
  return header.some((c) => /^(fee name|ten phi|loai phi)$/.test(fold(c)))
}

async function addFiles(list: FileList | File[]) {
  for (const file of Array.from(list)) {
    try {
      const sheets = await readSpreadsheet(file.name, await file.arrayBuffer())
      let added = 0
      for (const sheet of sheets) {
        const found = findHeaderRow(sheet.rows)
        if (!found) continue
        if (isFeeLineStatement(sheet.rows[found.index] ?? [])) {
          state.sources.push({ id: state.nextId++, fileName: file.name, sheetName: sheets.length > 1 ? sheet.name : '', rows: [], headerIndex: 0, mapping: emptyMapping(), channel: 'lazada', error: LAZADA_STATEMENT })
          added++
          continue
        }
        state.sources.push({
          id: state.nextId++,
          fileName: file.name,
          sheetName: sheets.length > 1 ? sheet.name : '',
          rows: sheet.rows,
          headerIndex: found.index,
          mapping: found.mapping,
          channel: detectChannel(file.name, sheet.rows),
        })
        added++
      }
      if (added === 0) {
        const first = sheets[0]
        state.sources.push({
          id: state.nextId++,
          fileName: file.name,
          sheetName: '',
          rows: first?.rows ?? [],
          headerIndex: 0,
          mapping: emptyMapping(),
          channel: detectChannel(file.name, first?.rows ?? []),
          error: 'Không tìm thấy dòng tiêu đề có cột Doanh thu hoặc Mã đơn hàng. Hãy chọn cột thủ công bên dưới, hoặc kiểm tra đây có phải báo cáo doanh thu của sàn không.',
        })
      }
    } catch (e) {
      state.sources.push({
        id: state.nextId++,
        fileName: file.name,
        sheetName: '',
        rows: [],
        headerIndex: 0,
        mapping: emptyMapping(),
        channel: 'other',
        error: e instanceof Error ? e.message : 'Không đọc được file.',
      })
    }
  }
  render()
}

function columnLabel(src: Source, col: number): string {
  const header = src.rows[src.headerIndex]?.[col]
  const letter = colLetter(col)
  return header === null || header === undefined || header === '' ? `Cột ${letter}` : `${letter}: ${String(header).slice(0, 40)}`
}

function colLetter(n: number): string {
  let s = ''
  n++
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function renderSource(src: Source, parsed: { orders: Order[]; skipped: SkippedRow[] } | null): HTMLElement {
  const width = Math.max(0, ...src.rows.slice(src.headerIndex, src.headerIndex + 5).map((r) => r.length))
  const problems = src.rows.length ? mappingProblems(src.mapping) : []
  const channelSelect = h('select', {
    'aria-label': `Sàn của file ${src.fileName}`,
    onchange: (e: Event) => {
      src.channel = (e.target as HTMLSelectElement).value as Channel
      render()
    },
  })
  for (const c of Object.keys(CHANNEL_LABEL) as Channel[]) {
    channelSelect.append(h('option', { value: c, selected: c === src.channel }, CHANNEL_LABEL[c]))
  }

  const mapGrid = h('div', { class: 'map-grid' })
  if (src.rows.length) {
    const headerSelect = h('select', {
      onchange: (e: Event) => {
        src.headerIndex = Number((e.target as HTMLSelectElement).value)
        src.mapping = mapHeaders(src.rows[src.headerIndex] ?? [])
        src.error = undefined
        render()
      },
    })
    for (let i = 0; i < Math.min(src.rows.length, 30); i++) {
      const preview = (src.rows[i] ?? []).filter((c) => c !== null && c !== '').slice(0, 3).join(' | ').slice(0, 50)
      headerSelect.append(h('option', { value: i, selected: i === src.headerIndex }, `Dòng ${i + 1}: ${preview || '(trống)'}`))
    }
    mapGrid.append(h('label', { class: 'field wide' }, h('span', {}, 'Dòng tiêu đề'), headerSelect))
    for (const f of FIELDS) {
      const sel = h('select', {
        onchange: (e: Event) => {
          src.mapping[f] = Number((e.target as HTMLSelectElement).value)
          render()
        },
      })
      sel.append(h('option', { value: -1, selected: src.mapping[f] === -1 }, '(không có)'))
      for (let c = 0; c < width; c++) sel.append(h('option', { value: c, selected: src.mapping[f] === c }, columnLabel(src, c)))
      mapGrid.append(h('label', { class: 'field' }, h('span', {}, FIELD_LABEL[f]), sel))
    }
  }

  const meta = parsed
    ? `${parsed.orders.length} dòng được tính${parsed.skipped.length ? `, ${parsed.skipped.length} dòng bỏ qua` : ''}`
    : ''

  return h(
    'div',
    { class: 'file' },
    h(
      'div',
      { class: 'file-head' },
      h('div', {}, h('div', { class: 'file-name' }, src.fileName + (src.sheetName ? ` (trang ${src.sheetName})` : '')), meta ? h('div', { class: 'file-meta' }, meta) : null),
      h('div', { class: 'file-head' }, channelSelect, h('button', { class: 'link', type: 'button', onclick: () => removeSource(src.id) }, 'Bỏ file này')),
    ),
    src.error ? h('p', { class: 'file-err' }, src.error) : null,
    problems.length ? h('ul', { class: 'problems' }, ...problems.map((p) => h('li', {}, p))) : null,
    src.mapping.discounts.length
      ? h('p', { class: 'file-meta' }, `Doanh thu đã trừ giảm giá do người bán chịu: ${src.mapping.discounts.map((c) => columnLabel(src, c)).join('; ')}`)
      : null,
    src.rows.length
      ? h('details', { class: 'mapping', open: problems.length > 0 || !!src.error }, h('summary', {}, 'Kiểm tra cột đã nhận diện'), mapGrid)
      : null,
  )
}

function removeSource(id: number) {
  state.sources = state.sources.filter((s) => s.id !== id)
  render()
}

function manualRevenue(): ManualRevenue[] {
  return [
    { label: 'Facebook, Zalo, website', amount: parseVnd(manualSocial.value) ?? 0 },
    { label: 'bán tại cửa hàng, Lazada, kênh khác', amount: parseVnd(manualOffline.value) ?? 0 },
  ]
}

function render() {
  const parsedBySource = new Map<number, { orders: Order[]; skipped: SkippedRow[] }>()
  const allOrders: Order[] = []
  const allSkipped: SkippedRow[] = []
  for (const src of state.sources) {
    if (!src.rows.length) continue
    const res = normalizeRows({
      rows: src.rows,
      headerIndex: src.headerIndex,
      mapping: src.mapping,
      channel: src.channel,
      source: src.fileName,
      taxYear: TAX_CONFIG.taxYear,
    })
    parsedBySource.set(src.id, res)
    allOrders.push(...res.orders)
    allSkipped.push(...res.skipped)
  }
  filesEl.replaceChildren(...state.sources.map((s) => renderSource(s, parsedBySource.get(s.id) ?? null)))

  const manual = manualRevenue()
  const hasManual = manual.some((m) => m.amount > 0)
  if (allOrders.length === 0 && !hasManual) {
    state.lastRefund = null
    resultEl.replaceChildren(
      h('p', { class: 'empty' }, state.sources.length ? 'Chưa có dòng nào được tính. Kiểm tra cột Doanh thu ở bước 1.' : 'Chọn ít nhất một file ở bước 1 để xem tổng doanh thu và số thuế sàn đã khấu trừ.'),
    )
    return
  }
  const summary = summarize(allOrders, manual, TAX_CONFIG)
  resultEl.replaceChildren(...renderResult(summary, allOrders, allSkipped, manual))
}

function renderResult(s: Summary, orders: Order[], skipped: SkippedRow[], manual: ManualRevenue[]): Node[] {
  const fresh = state.lastRefund !== s.estimatedRefund
  state.lastRefund = s.estimatedRefund
  const slip = s.underThreshold
    ? h(
        'div',
        { class: 'slip' },
        h('p', { class: 'slip-label' }, `Số thuế sàn đã khấu trừ có thể đề nghị hoàn hoặc bù trừ (ước tính)`),
        h('div', { class: `stamp${fresh ? ' fresh' : ''}` }, formatVnd(s.estimatedRefund)),
        h('p', { class: 'slip-note' }, `Tổng doanh thu năm ${TAX_CONFIG.taxYear}: ${formatVnd(s.totalRevenue)}, không vượt ngưỡng ${formatVnd(TAX_CONFIG.exemptionThresholdVnd)}.`),
      )
    : h(
        'div',
        { class: 'slip' },
        h('p', { class: 'slip-label' }, `Tổng doanh thu năm ${TAX_CONFIG.taxYear}`),
        h('div', { class: 'stamp' }, formatVnd(s.totalRevenue)),
        h('p', { class: 'slip-note' }, `Vượt ngưỡng ${formatVnd(TAX_CONFIG.exemptionThresholdVnd)}: bạn thuộc diện phải nộp thuế. Số sàn đã khấu trừ (${formatVnd(s.totalWithheld)}) được trừ vào nghĩa vụ thuế; hãy hỏi cơ quan thuế hoặc kế toán về cách tính cụ thể.`),
      )

  const tbody = h('tbody', {})
  for (const c of s.channels) {
    tbody.append(h('tr', {}, h('td', {}, CHANNEL_LABEL[c.channel]), h('td', { class: 'num' }, String(c.orders)), h('td', { class: 'num' }, formatVnd(c.netRevenue)), h('td', { class: 'num' }, formatVnd(c.totalWithheld))))
  }
  for (const m of manual) {
    if (m.amount > 0) tbody.append(h('tr', {}, h('td', {}, `Tự nhập: ${m.label}`), h('td', { class: 'num' }, ''), h('td', { class: 'num' }, formatVnd(m.amount)), h('td', { class: 'num' }, formatVnd(0))))
  }
  const table = h(
    'table',
    {},
    h('caption', {}, 'Theo kênh bán'),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Kênh'), h('th', { scope: 'col', class: 'num' }, 'Số dòng'), h('th', { scope: 'col', class: 'num' }, 'Doanh thu tính thuế'), h('th', { scope: 'col', class: 'num' }, 'Thuế sàn đã khấu trừ'))),
    tbody,
    h('tfoot', {}, h('tr', {}, h('td', {}, 'Tổng'), h('td', {}, ''), h('td', { class: 'num' }, formatVnd(s.totalRevenue)), h('td', { class: 'num' }, formatVnd(s.totalWithheld)))),
  )

  const dl = h('dl', {})
  const pair = (k: string, v: number) => dl.append(h('dt', {}, k), h('dd', {}, formatVnd(v)))
  pair('Tổng doanh thu cả năm (mọi kênh)', s.totalRevenue)
  pair('Trong đó: doanh thu bán qua sàn TMĐT', s.marketplaceNetRevenue)
  pair('Thuế GTGT sàn đã khấu trừ', s.vatWithheld)
  pair('Thuế TNCN sàn đã khấu trừ', s.pitWithheld)
  if (s.taxUnsplit !== 0) pair('Thuế đã khấu trừ (file không tách GTGT/TNCN)', s.taxUnsplit)
  const formHelp = h(
    'div',
    { class: 'formhelp' },
    h('h3', {}, 'Số liệu dùng khi lập Mẫu 01/TKN-CNKD'),
    dl,
    h('p', {}, 'Đối chiếu tên từng chỉ tiêu trên tờ khai hiện hành và với chứng từ khấu trừ thuế do sàn cấp trước khi nộp.'),
  )

  const nodes: Node[] = [slip, table, formHelp]
  if (s.warnings.length) nodes.push(h('ul', { class: 'warnings' }, ...s.warnings.map((w) => h('li', {}, w))))
  if (skipped.length) {
    const list = h('ul', {}, ...skipped.slice(0, 200).map((r) => h('li', {}, `${r.source}, dòng ${r.row}: ${r.reason}`)))
    nodes.push(h('details', { class: 'skipped' }, h('summary', {}, `${skipped.length} dòng không được tính (xem lý do)`), list))
  }
  const btn = h('button', { class: 'btn', type: 'button' }, 'Tải sổ S1a-HKD và bảng tóm tắt (.xlsx)')
  btn.addEventListener('click', async () => {
    btn.disabled = true
    btn.textContent = 'Đang tạo file...'
    try {
      const info = { name: bizName.value.trim(), taxCode: bizTax.value.trim(), address: bizAddr.value.trim() }
      const blob = await buildWorkbook(summaryRows(s, TAX_CONFIG), buildS1aSheet(ledgerLines(orders, manual, TAX_CONFIG), info, TAX_CONFIG))
      const url = URL.createObjectURL(blob)
      const a = h('a', { href: url, download: `kiem-thue-shop-${TAX_CONFIG.taxYear}.xlsx` })
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      btn.textContent = 'Đã tải file. Tải lại'
    } catch {
      btn.textContent = 'Không tạo được file. Thử lại'
    } finally {
      btn.disabled = false
    }
  })
  nodes.push(h('div', { class: 'export' }, btn, h('p', { class: 'export-note' }, 'Gồm bảng tóm tắt theo kênh, theo tháng và sổ S1a-HKD theo ngày.')))
  return nodes
}

fileInput.addEventListener('change', () => {
  if (fileInput.files?.length) void addFiles(fileInput.files)
  fileInput.value = ''
})
for (const ev of ['dragenter', 'dragover'] as const) {
  drop.addEventListener(ev, (e) => {
    e.preventDefault()
    drop.classList.add('over')
  })
}
for (const ev of ['dragleave', 'drop'] as const) {
  drop.addEventListener(ev, () => drop.classList.remove('over'))
}
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  if (e.dataTransfer?.files.length) void addFiles(e.dataTransfer.files)
})
for (const input of [manualSocial, manualOffline]) {
  input.addEventListener('input', render)
  input.addEventListener('blur', () => {
    const v = parseVnd(input.value)
    input.value = v ? new Intl.NumberFormat('vi-VN').format(v) : ''
    render()
  })
}
