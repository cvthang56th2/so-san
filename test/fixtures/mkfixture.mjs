// SYNTHETIC test file for manual UI testing only.
import writeXlsxFile from 'write-excel-file/node'
const S = (v) => ({ value: v, type: String }), N = (v) => ({ value: v, type: Number })
const rows = [[S('Báo cáo doanh thu (DỮ LIỆU GIẢ ĐỂ THỬ)')], [S('Shopee')], [],
  ['Mã đơn hàng','Ngày đặt hàng','Ngày hoàn thành thanh toán','Trạng thái đơn hàng','Doanh thu','Số tiền hoàn','Thuế GTGT','Thuế TNCN'].map(S)]
let id = 1
for (let m = 1; m <= 12; m++) for (let d = 3; d <= 27; d += 6) {
  const rev = 150000 + ((m * 37 + d * 11) % 9) * 50000
  const st = (m + d) % 17 === 0 ? 'Đã hủy' : (m + d) % 13 === 0 ? 'Trả hàng/Hoàn tiền' : 'Hoàn thành'
  rows.push([S('SYN' + id++), S(`${String(d-1).padStart(2,'0')}/${String(m).padStart(2,'0')}/2026`), S(`${String(d).padStart(2,'0')}/${String(m).padStart(2,'0')}/2026`), S(st), N(rev), N(st.startsWith('Trả') ? rev/2 : 0), N(st==='Đã hủy'?0:-rev*0.01), N(st==='Đã hủy'?0:-rev*0.005)])
}
const out = writeXlsxFile(rows); await (out.toFile ? out.toFile(process.argv[2]) : out)
console.log('rows', rows.length)
