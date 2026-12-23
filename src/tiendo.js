// Cập nhật tiến độ bằng bộ mẫu chuẩn TD-1.0 (src/tiendo-mau.js):
//   xuất bảng tiến độ của một hợp đồng hoặc cả dự án theo đối tượng cần cập nhật, người dùng sửa, nhập lại.
// Khớp dòng theo mã hệ thống, rồi mã WBS, rồi (hạng mục + tên) với dữ liệu cũ chưa có mã.
import ExcelJS from 'exceljs';
import { open as openDlg } from '@tauri-apps/plugin-dialog';
import { S, $, api, esc, today, uid, daById, gtById, can, followed, flush } from './core.js';
import { modal, closeModal, toast } from './ui.js';
import { saveBytes } from './bienban.js';
import { parseDate, parseNum } from './excelin.js';
import { buildTienDo, FIELDS, GROUPS, LOAI, NHOM, TRANG_THAI, RANG_BUOC, MAU_VER } from './tiendo-mau.js';
import { A } from './actions.js';

const norm = s => String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const pad2 = n => String(n).padStart(2, '0');
const MS = 86400000;
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / MS);
const ntCode = n => 'NT' + pad2(n.dot || 0);

// Đối tượng cần cập nhật: cột hiện và trang kèm theo. Cột khác vẫn trong file, chỉ ẩn.
const BASE = ['goi', 'ma', 'loai', 'ten'];
export const NOI_DUNG = {
  thucte: ['Tiến độ thực tế', 'Thực tế bắt đầu, hoàn thành, % hoàn thành, trạng thái, nguyên nhân chậm', [...BASE, 'bd', 'sn', 'kt', 'ttBd', 'ttKt', 'pct', 'chenh', 'tt', 'ngNhan', 'ghiChu'], []],
  khoiluong: ['Khối lượng, giá trị', 'Khối lượng hợp đồng, đơn giá, thành tiền, khối lượng thực hiện lũy kế, đợt nghiệm thu, thanh toán', [...BASE, 'dv', 'kl', 'dg', 'tien', 'tyTrong', 'klTh', 'pct', 'dotNT', 'dotTT', 'ghiChu'], ['moc']],
  kehoach: ['Kế hoạch, điều chỉnh tiến độ', 'Bắt đầu, số ngày, kết thúc, công việc trước, ràng buộc; so với bản gốc', [...BASE, 'nhom', 'gocBd', 'gocKt', 'bd', 'sn', 'kt', 'chenh', 'truoc', 'rbLoai', 'rbNgay', 'ngNhan', 'ghiChu'], ['dieuchinh']],
  nhanluc: ['Nhân lực, máy, phụ trách', 'Người phụ trách, giám sát, nhân lực, máy thiết bị', [...BASE, 'bd', 'kt', 'phuTrach', 'giamSat', 'nhanLuc', 'may', 'ghiChu'], ['nguonluc']],
  day: ['Toàn bộ', 'Mọi cột, mọi trang', null, ['moc', 'nguonluc', 'dieuchinh']],
};

/* ---------- dữ liệu phần mềm -> dòng mẫu ---------- */
function cvRows(gts) {
  const rows = [];
  for (const g of gts) {
    const cvs = S.congViec.filter(c => c.gt === g.id).sort((a, b) => ((+a.stt || 1e9) - (+b.stt || 1e9)) || (a.goc || '').localeCompare(b.goc || ''));
    const hasMa = cvs.length && cvs.every(c => c.ma);
    // Chưa có mã WBS: tự đánh theo hạng mục (dòng Hạng mục) và thứ tự việc.
    const groups = []; const byG = new Map();
    cvs.forEach(c => { const k = norm(c.nhom); if (!byG.has(k)) { byG.set(k, []); groups.push(k); } byG.get(k).push(c); });
    let gi = 0;
    const seen = new Set();
    for (const k of groups) {
      const list = byG.get(k); const hm = list[0].nhom;
      let prefix = '';
      if (hm) {
        gi++; prefix = hasMa ? (list[0].ma.includes('.') ? list[0].ma.slice(0, list[0].ma.lastIndexOf('.')) : '') : String(gi);
        if (prefix && !seen.has(prefix)) {
          seen.add(prefix);
          const bds = list.map(c => c.bd || c.goc).filter(Boolean).sort(); const kts = list.map(c => c.hh).filter(Boolean).sort();
          rows.push({ goi: g.ma, ma: prefix, loai: 'Hạng mục', ten: hm, bd: bds[0] || '', kt: kts[kts.length - 1] || '', sn: bds[0] && kts.length ? diffDays(bds[0], kts[kts.length - 1]) + 1 : '' });
        }
      } else if (!hasMa) gi += 0;
      list.forEach((c, j) => {
        const ma = c.ma || (prefix ? `${prefix}.${j + 1}` : String(++gi));
        const bd = c.bd || c.goc || ''; const kt = c.hh || '';
        rows.push({ goi: g.ma, ma, loai: c.loai || 'Công việc', nhom: c.nhomCV || '', ten: c.ten, viTri: c.viTri || '', dv: c.dv || '', kl: c.kl ?? '', dg: c.dg ?? '', tien: c.tien ?? '',
          bd, sn: c.loai === 'Mốc' ? 0 : (bd && kt ? diffDays(bd, kt) + 1 : ''), kt, truoc: c.truoc || '', rbLoai: c.rbLoai || '', rbNgay: c.rbNgay || '',
          dotNT: c.dotNT || '', dotTT: c.dotTT || '', phuTrach: c.nguoi || '', giamSat: c.giamSat || '', nhanLuc: c.nhanLuc ?? '', may: c.may || '',
          gocBd: c.gocBd || c.bd || c.goc || '', gocKt: c.goc || '', ttBd: c.ttBd || '', ttKt: c.xong || '', klTh: c.klTh ?? '', pct: c.pct ?? (c.tt === 'Hoàn thành' ? 1 : ''),
          tt: c.tt || '', ngNhan: c.ngNhan || '', ghiChu: c.ghiChu || '', id: c.id });
      });
    }
  }
  return rows;
}
function infoOf(a, g, gts, kind) {
  const nt = id => S.nhaThau.find(n => n.id === id)?.ten || '';
  const cd = S.caiDat?.[0] || {};
  const one = g || (gts.length === 1 ? gts[0] : null);
  const bds = gts.map(x => x.khoiCong || x.ngayKy).filter(Boolean).sort();
  return { loaiBang: kind === 'capnhat' ? 'Cập nhật định kỳ' : kind === 'phuluc' ? 'Bản gốc kèm hợp đồng' : 'Bản gốc kèm hợp đồng', lanDC: 0, kyBC: kind === 'capnhat' ? today() : '',
    duAn: a.ten, maDA: a.ma || a.id, diaDiem: a.diaDiem || '', cdt: a.cdt || '', qlda: cd.ten || '', tvgs: a.tvgs || '', tvtk: a.tvtk || '',
    maGoi: one ? one.ma : 'Nhiều gói', goi: one ? one.ten : gts.map(x => x.ma).join(', '), loaiHD: one?.loaiHD || '', soHD: one?.hd || '', ngayHD: one?.ngayKy || '',
    nhaThau: one ? nt(one.nt) : [...new Set(gts.map(x => nt(x.nt)).filter(Boolean))].join('; '), giaTri: one ? (one.gt || '') : gts.reduce((s, x) => s + (+x.gt || 0), 0) || '',
    khoiCong: one?.khoiCong || bds[0] || a.bd || '', thoiGian: one?.thoiGian || '', hoanThanh: one?.hoanThanh || a.kt || '', donVi: 'Tuần', ngayLap: today() };
}
function mocOf(gts) {
  const out = [];
  gts.forEach(g => S.nghiemThu.filter(n => n.gt === g.id).sort((x, y) => (x.dot || 0) - (y.dot || 0)).forEach(n => out.push({ ma: ntCode(n), loai: 'Nghiệm thu', ten: `Đợt nghiệm thu ${n.dot}${gts.length > 1 ? ' (' + g.ma + ')' : ''}`, ngay: n.ngay || '', tien: n.gtri || '' })));
  return out;
}
function dieuChinhOf(gts) {
  const ids = new Set(gts.map(g => g.id));
  return S.deXuat.filter(d => ids.has(d.gt)).sort((a, b) => (a.ngay || '').localeCompare(b.ngay || '')).map((d, i) => ({ lan: i + 1, ngay: d.ngay, canCu: d.vb || '', lyDo: d.lyDo || '', doAi: '',
    cv: (d.dong || []).map(x => S.congViec.find(c => c.id === x.cv)?.ma || S.congViec.find(c => c.id === x.cv)?.ten || '').filter(Boolean).join('; '),
    soNgay: Math.max(0, ...(d.dong || []).map(x => x.cu && x.moi ? diffDays(x.cu, x.moi) : 0)), hoanThanhMoi: (d.dong || []).map(x => x.moi).filter(Boolean).sort().pop() || '', pheDuyet: d.nguoi || '' }));
}

/* ---------- xuất ---------- */
export async function exportTienDo({ da, gt, kind = 'capnhat', noiDung = 'thucte', cols = null, sheets = null, donVi = 'Tuần' }) {
  const g = gt ? gtById(gt) : null; const a = daById(g ? g.da : da);
  const gts = g ? [g] : S.goiThau.filter(x => x.da === a.id);
  if (!gts.length) throw new Error('Dự án chưa có gói thầu');
  const nd = NOI_DUNG[noiDung] || NOI_DUNG.day;
  const info = infoOf(a, g, gts, kind); info.donVi = donVi;
  const opts = { mode: kind === 'capnhat' ? 'capnhat' : kind, rows: cvRows(gts), info, moc: mocOf(gts), dieuChinh: dieuChinhOf(gts),
    meta: { duAnId: a.id, goiId: g ? g.id : '', scope: g ? 'gt' : 'da', noiDung, kind }, hide: g ? ['goi'] : [] };
  if (kind === 'capnhat') {
    const pick = cols || nd[2]; // người dùng tích chọn cột; không có thì theo đối tượng
    if (pick) opts.cols = [...new Set([...BASE, ...pick])].filter(k => !(g && k === 'goi'));
    opts.sheets = sheets || nd[3]; opts.tieuDePhu = cols ? 'theo nội dung đã chọn' : (noiDung === 'day' ? '' : nd[0]);
  }
  const wb = await buildTienDo(opts);
  const safe = (g ? g.ma : a.ten).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').replace(/[^A-Za-z0-9-]+/g, '_').slice(0, 30);
  const pre = kind === 'phuluc' ? 'PhuLuc_TienDo' : kind === 'lap' ? 'Mau_TienDo' : `CapNhat_${noiDung}`;
  return saveBytes(new Uint8Array(await wb.xlsx.writeBuffer()), `${pre}_${safe}_${today()}.xlsx`, 'xlsx', 'Excel');
}

A['td-xuat'] = el => {
  const sc = el.dataset.scope || ''; const gt = sc.startsWith('gt:') ? sc.slice(3) : ''; const da = sc.startsWith('da:') ? sc.slice(3) : (gt ? gtById(gt).da : '');
  const g = gt ? gtById(gt) : null;
  modal('Xuất bảng tiến độ', `
    <div class="field"><label>Phạm vi</label><div class="row" style="gap:14px;flex-wrap:wrap">
      ${g ? `<label class="row" style="gap:6px"><input type="radio" name="td-sc" value="gt" checked>Hợp đồng ${esc(g.ma)}</label>` : ''}
      <label class="row" style="gap:6px"><input type="radio" name="td-sc" value="da" ${g ? '' : 'checked'}>Cả dự án (mọi gói thầu)</label></div></div>
    <div class="field"><label>Loại file</label><div class="row" style="gap:14px;flex-wrap:wrap">
      <label class="row" style="gap:6px"><input type="radio" name="td-kind" value="capnhat" checked>Cập nhật tiến độ</label>
      <label class="row" style="gap:6px"><input type="radio" name="td-kind" value="lap">Mẫu cho nhà thầu lập</label>
      <label class="row" style="gap:6px"><input type="radio" name="td-kind" value="phuluc">Phụ lục hợp đồng (để in)</label></div></div>
    <div class="field" id="td-nd-box"><label>Nội dung cần cập nhật: chọn nhanh, rồi tích thêm hoặc bỏ bớt cột tùy ý</label>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">${Object.entries(NOI_DUNG).map(([k, v]) => `<button class="btn sm" data-act="td-preset" data-k="${k}" title="${esc(v[1])}">${v[0]}</button>`).join('')}</div>
      <div class="tpgrid">${Object.entries(GROUPS).filter(([gk]) => gk !== 'ht' && gk !== 'gc').map(([gk, gl]) => `<div class="tpg"><b>${gl}</b>${FIELDS.filter(f => f[3] === gk && f[0] !== 'goi').map(f => `<label class="rp-l"><input type="checkbox" class="check" data-tdc="${f[0]}" ${BASE.includes(f[0]) ? 'checked disabled' : NOI_DUNG.thucte[2].includes(f[0]) ? 'checked' : ''}>${f[1]}</label>`).join('')}</div>`).join('')}
      <div class="tpg"><b>TRANG KÈM THEO</b>${[['moc', 'Mốc & thanh toán'], ['nguonluc', 'Nguồn lực'], ['dieuchinh', 'Điều chỉnh']].map(([k, l]) => `<label class="rp-l"><input type="checkbox" class="check" data-tds="${k}">${l}</label>`).join('')}</div></div></div>
    <div class="field"><label>Biểu đồ ngang theo</label><select id="td-dv"><option>Tuần</option><option>Tháng</option></select></div>
    <p class="muted">File mở bằng Excel, sửa rồi bấm "Nhập tiến độ từ file" để cập nhật vào phần mềm. In phụ lục: mở file, File › Lưu dưới dạng PDF (khổ A3 ngang đã đặt sẵn).</p>`,
    `<button class="btn" data-close="1">Đóng</button><button class="btn pri" data-act="td-xuat-ok" data-da="${esc(da)}" data-gt="${esc(gt)}">Xuất file</button>`);
  document.querySelectorAll('input[name="td-kind"]').forEach(r => r.addEventListener('change', () => { $('#td-nd-box').style.display = r.value === 'capnhat' ? '' : 'none'; }));
};
A['td-preset'] = el => { const nd = NOI_DUNG[el.dataset.k]; document.querySelectorAll('input[data-tdc]').forEach(x => { if (!x.disabled) x.checked = !nd[2] || nd[2].includes(x.dataset.tdc); });
  document.querySelectorAll('input[data-tds]').forEach(x => { x.checked = nd[3].includes(x.dataset.tds); }); };
A['td-xuat-ok'] = async el => {
  const sc = document.querySelector('input[name="td-sc"]:checked')?.value; const kind = document.querySelector('input[name="td-kind"]:checked')?.value || 'capnhat';
  const donVi = $('#td-dv')?.value || 'Tuần';
  const cols = [...document.querySelectorAll('input[data-tdc]:checked')].map(x => x.dataset.tdc).concat(['ghiChu']);
  const sheets = [...document.querySelectorAll('input[data-tds]:checked')].map(x => x.dataset.tds);
  try { const p = await exportTienDo({ da: el.dataset.da, gt: sc === 'gt' ? el.dataset.gt : '', kind, noiDung: 'tuychon', cols, sheets, donVi }); if (p) { closeModal(); toast('Đã lưu ' + String(p).split(/[\\/]/).pop()); } }
  catch (e) { toast('Lỗi xuất file: ' + e, 5000); }
};

/* ---------- đọc file ---------- */
const cell = v => { if (v && typeof v === 'object') { if (v instanceof Date) return v; if ('result' in v) return v.result; if ('richText' in v) return v.richText.map(t => t.text).join(''); if ('text' in v) return v.text; } return v; };
const FBY = Object.fromEntries(FIELDS.map(f => [f[0], f]));
const LISTS = { LOAI, NHOM, TRANG_THAI, RANG_BUOC };

function readTienDo(wb) {
  const meta = {}; const ms = wb.getWorksheet('_SoDuAn');
  if (ms) ms.eachRow(r => { meta[String(cell(r.getCell(1).value))] = String(cell(r.getCell(2).value) ?? ''); });
  if (!ms || !meta.mau) throw new Error('Không phải file mẫu tiến độ của Sổ Dự Án (thiếu trang nhận dạng). Hãy xuất file từ phần mềm rồi sửa trên file đó.');
  const ws = wb.worksheets.find(w => norm(w.name) === 'tiến độ'); if (!ws) throw new Error('File thiếu trang "Tiến độ"');
  const map = {}; ws.getRow(8).eachCell((c, i) => { const k = String(cell(c.value) ?? '').trim(); if (FBY[k]) map[i] = k; });
  if (!map[1] || !Object.values(map).includes('ma')) throw new Error('Dòng khóa cột (dòng 8) đã bị sửa hoặc xóa, phần mềm không nhận ra các cột');
  const rows = [];
  ws.eachRow((row, r) => {
    if (r < 10) return;
    const o = { _r: r }, errs = []; let any = false;
    for (const [i, k] of Object.entries(map)) {
      const f = FBY[k]; const raw = cell(row.getCell(+i).value);
      if (raw === null || raw === undefined || String(raw).trim() === '') continue;
      if (['ma', 'ten', 'loai'].includes(k) || !['cap', 'tyTrong', 'chenh'].includes(k)) any = any || ['ma', 'ten'].includes(k);
      let v;
      const t = f[4];
      if (t === 'date' || k === 'kt') { v = parseDate(raw); if (v === null) errs.push(`${f[1]} "${raw}" không phải ngày`); }
      else if (['num', 'money', 'int'].includes(t) || k === 'tien') { v = parseNum(raw); if (v === null) errs.push(`${f[1]} "${raw}" không phải số`); }
      else if (t === 'pct') { v = parseNum(raw); if (v === null) errs.push(`${f[1]} "${raw}" không phải số`); else v = v > 1 ? v / 100 : v; }
      else if (t.startsWith('list:')) { const L = LISTS[t.slice(5)]; v = L.find(x => norm(x) === norm(raw)); if (!v) errs.push(`${f[1]} "${raw}" phải là: ${L.join(', ')}`); }
      else if (t === 'formula') continue;
      else v = String(raw).trim();
      if (v !== null && v !== undefined) o[k] = v;
    }
    if (!any) return;
    o._err = errs; rows.push(o);
  });
  // Mốc & thanh toán (nếu có) để kiểm tra mã đợt.
  const moc = new Set(); const mw = wb.worksheets.find(w => norm(w.name).startsWith('mốc'));
  if (mw) mw.eachRow((row, r) => { if (r >= 5) { const v = cell(row.getCell(1).value); if (v) moc.add(norm(v)); } });
  const dc = []; const dw = wb.worksheets.find(w => norm(w.name) === 'điều chỉnh');
  if (dw) dw.eachRow((row, r) => { if (r >= 5) { const o = {}; ['lan', 'ngay', 'canCu', 'lyDo', 'doAi', 'cv', 'soNgay', 'hoanThanhMoi', 'pheDuyet'].forEach((k, j) => { const v = cell(row.getCell(j + 1).value); if (v !== null && v !== undefined && v !== '') o[k] = /ngay|hoanThanhMoi/.test(k) ? parseDate(v) : v; }); if (o.lyDo || o.canCu) dc.push(o); } });
  return { meta, rows, moc, dc };
}

/* ---------- lập kế hoạch nhập ---------- */
const CV_KEYS = ['ma', 'loai', 'nhomCV', 'ten', 'viTri', 'dv', 'kl', 'dg', 'tien', 'bd', 'truoc', 'rbLoai', 'rbNgay', 'dotNT', 'dotTT', 'nguoi', 'giamSat', 'nhanLuc', 'may', 'ttBd', 'klTh', 'pct', 'ngNhan', 'ghiChu', 'xong', 'tt', 'nhom'];
function planTienDo(file) {
  const { meta, rows, moc, dc } = file;
  const P = { err: [], warn: [], cv: [], dx: {}, skip: 0, hm: 0, gts: new Set() };
  const a = daById(meta.duAnId); if (!a) { P.err.push('Dự án trong file không có trên máy này'); return P; }
  if (followed(a.id)) { P.err.push('Dự án đang ở chế độ Chỉ theo dõi'); return P; }
  if (!can('themCV', a.id)) { P.err.push('Vai trò của bạn không sửa công việc'); return P; }
  const gFixed = meta.goiId ? gtById(meta.goiId) : null;
  if (meta.goiId && !gFixed) { P.err.push('Gói thầu trong file không có trên máy này'); return P; }
  const gByMa = new Map(S.goiThau.filter(g => g.da === a.id).map(g => [norm(g.ma), g]));
  const ntCodes = new Set(S.nghiemThu.map(ntCode).map(norm));
  const err = (r, m) => P.err.push(`Dòng ${r._r} (${r.ma || r.ten || ''}): ${m}`);
  const seenMa = new Map(); let hm = null; const hmByPrefix = new Map();
  const info = {};
  for (const r of rows) {
    if (r._err.length) { err(r, r._err.join('; ')); continue; }
    if (!r.ma) { err(r, 'thiếu mã công việc'); continue; }
    if (!r.ten) { err(r, 'thiếu tên công việc'); continue; }
    const g = gFixed || (r.goi ? gByMa.get(norm(r.goi)) : null);
    if (!g) { err(r, r.goi ? `dự án không có gói "${r.goi}"` : 'thiếu mã gói thầu (file xuất cho cả dự án)'); continue; }
    const key = g.id + '|' + norm(r.ma);
    if (seenMa.has(key)) { err(r, `mã ${r.ma} bị trùng với dòng ${seenMa.get(key)}`); continue; } seenMa.set(key, r._r);
    r.loai = r.loai || (r.sn === 0 ? 'Mốc' : 'Công việc');
    if (r.loai === 'Hạng mục') { hm = r; hmByPrefix.set(key, r); P.hm++; continue; }
    const parent = r.ma.includes('.') ? hmByPrefix.get(g.id + '|' + norm(r.ma.slice(0, r.ma.lastIndexOf('.')))) : null;
    const hmTen = parent ? parent.ten : (hm && r.ma.startsWith(hm.ma + '.') ? hm.ten : '');
    // Ngày.
    if (r.loai === 'Mốc') { r.sn = 0; if (!r.kt && r.bd) r.kt = r.bd; if (!r.bd && r.kt) r.bd = r.kt; }
    if (!r.kt && r.bd && r.sn) r.kt = addDays(r.bd, Math.max(1, r.sn) - 1);
    if (r.bd && r.kt && r.bd > r.kt) { err(r, `bắt đầu ${r.bd} sau kết thúc ${r.kt}`); continue; }
    if (r.ttBd && r.ttKt && r.ttBd > r.ttKt) { err(r, 'thực tế bắt đầu sau thực tế hoàn thành'); continue; }
    if (r.ttKt && r.ttKt > today()) { err(r, 'ngày hoàn thành thực tế ở tương lai'); continue; }
    if (r.dotNT && !moc.has(norm(r.dotNT)) && !ntCodes.has(norm(r.dotNT))) P.warn.push(`Dòng ${r._r}: đợt ${r.dotNT} chưa khai ở trang Mốc & thanh toán, vẫn ghi nhận`);
    if (r.truoc) { for (const p of String(r.truoc).split(/[;,]/)) { const m = p.trim().match(/^([\d.]+)/); if (m && !seenMa.has(g.id + '|' + norm(m[1])) && !rows.some(x => norm(x.ma) === norm(m[1]))) P.warn.push(`Dòng ${r._r}: công việc trước "${p.trim()}" không có trong bảng`); } }
    // Khớp bản ghi.
    let cur = r.id ? S.congViec.find(c => c.id === r.id && c.gt === g.id) : null;
    if (!cur) cur = S.congViec.find(c => c.gt === g.id && c.ma && norm(c.ma) === norm(r.ma));
    if (!cur) { const cands = S.congViec.filter(c => c.gt === g.id && !c.ma && norm(c.ten) === norm(r.ten) && (!hmTen || norm(c.nhom) === norm(hmTen))); if (cands.length === 1) cur = cands[0]; }
    const tt = r.tt || (r.ttKt ? 'Hoàn thành' : (r.pct >= 1 ? 'Hoàn thành' : (r.ttBd ? 'Đang làm' : undefined)));
    if (tt === 'Hoàn thành' && !can('done', a.id)) { err(r, 'vai trò của bạn không đổi trạng thái hoàn thành'); continue; }
    const want = { ma: r.ma, loai: r.loai, nhomCV: r.nhom, ten: r.ten, viTri: r.viTri, dv: r.dv, kl: r.kl, dg: r.dg, tien: r.tien, bd: r.bd, truoc: r.truoc, rbLoai: r.rbLoai, rbNgay: r.rbNgay,
      dotNT: r.dotNT, dotTT: r.dotTT, nguoi: r.phuTrach, giamSat: r.giamSat, nhanLuc: r.nhanLuc, may: r.may, ttBd: r.ttBd, klTh: r.klTh, pct: r.pct, ngNhan: r.ngNhan, ghiChu: r.ghiChu,
      xong: tt === 'Hoàn thành' ? (r.ttKt || cur?.xong || today()) : (tt ? '' : undefined), tt, nhom: hmTen || undefined };
    P.gts.add(g.id);
    if (cur) {
      const ch = {};
      CV_KEYS.forEach(k => { const v = want[k]; if (v === undefined || v === '' || v === null) return; if (JSON.stringify(v) !== JSON.stringify(cur[k])) ch[k] = v; });
      if (r.kt && r.kt !== cur.hh) {
        if (!can('dcHan', a.id)) { err(r, 'vai trò của bạn không điều chỉnh hạn'); continue; }
        if (cur.tt !== 'Hoàn thành') { ch.hh = r.kt; (P.dx[g.id] = P.dx[g.id] || []).push({ cv: cur.id, cu: cur.hh, moi: r.kt }); }
      }
      if (!cur.goc && r.kt) ch.goc = r.kt;
      if (!cur.gocBd && (r.gocBd || r.bd)) ch.gocBd = r.gocBd || r.bd;
      if (Object.keys(ch).length) P.cv.push({ cur, ch, g }); else P.skip++;
    } else {
      if (!r.kt) { err(r, 'công việc mới cần ngày kết thúc (hoặc bắt đầu + số ngày)'); continue; }
      const x = { id: uid('CV'), gt: g.id, mau: '', stt: '', pb: 0, notes: [], goc: r.kt, hh: r.kt, gocBd: r.gocBd || r.bd || '' };
      CV_KEYS.forEach(k => { if (want[k] !== undefined && want[k] !== '') x[k] = want[k]; });
      x.tt = x.tt || 'Chưa làm'; x.nhom = x.nhom || ''; x.nguoi = x.nguoi || ''; x.bd = x.bd || ''; x.xong = x.xong || '';
      P.cv.push({ nu: x, g });
    }
  }
  // Lý do điều chỉnh: dòng cuối trang Điều chỉnh nếu có.
  const last = dc[dc.length - 1]; P.lyDo = last ? [last.lyDo, last.canCu ? 'Căn cứ: ' + last.canCu : ''].filter(Boolean).join('. ') : '';
  P.info = info; P.da = a; P.meta = meta;
  return P;
}

let PLAN = null, FNAME = '';
A['td-nhap'] = async () => {
  const p = await openDlg({ multiple: false, filters: [{ name: 'Excel', extensions: ['xlsx'] }] }); if (!p) return;
  FNAME = String(p).split(/[\\/]/).pop();
  let file;
  try { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(new Uint8Array(await api('read_file', { path: String(p) })).buffer); file = readTienDo(wb); }
  catch (e) { toast('Không đọc được file: ' + e.message || e, 6000); return; }
  PLAN = planTienDo(file);
  const nN = PLAN.cv.filter(x => x.nu).length, nU = PLAN.cv.filter(x => x.cur).length, ndx = Object.values(PLAN.dx).reduce((s, x) => s + x.length, 0);
  const nd = NOI_DUNG[PLAN.meta?.noiDung]?.[0] || (PLAN.meta?.noiDung === 'tuychon' ? 'Nội dung tự chọn' : '');
  modal('Nhập tiến độ · ' + esc(FNAME), `
    <div class="kv"><div><span>Dự án</span><b>${esc(PLAN.da?.ten || '')}</b></div><div><span>Gói thầu</span><b>${PLAN.meta?.goiId ? esc(gtById(PLAN.meta.goiId)?.ma || '') : 'Cả dự án'}</b></div><div><span>Nội dung file</span><b>${esc(nd || 'Toàn bộ')}</b></div><div><span>Mẫu</span><b>${esc(PLAN.meta?.mau || '')}</b></div></div>
    <div class="tbl-wrap"><table><tbody>
      <tr><td>Công việc mới</td><td class="r num">${nN}</td></tr><tr><td>Công việc cập nhật</td><td class="r num">${nU}</td></tr>
      <tr><td>Không đổi</td><td class="r num">${PLAN.skip}</td></tr><tr><td>Dòng hạng mục (chỉ để nhóm)</td><td class="r num">${PLAN.hm}</td></tr></tbody></table></div>
    ${ndx ? `<div class="note">${ndx} công việc đổi ngày kết thúc so với hạn hiện hành. Phần mềm ghi thành một lần điều chỉnh tiến độ; hạn gốc giữ nguyên để so sánh.</div>
      <div class="field"><label for="td-lydo">Lý do điều chỉnh</label><input id="td-lydo" value="${esc(PLAN.lyDo || 'Cập nhật tiến độ theo file ' + FNAME)}"></div>` : ''}
    ${PLAN.warn.length ? `<div class="note" style="max-height:20vh;overflow:auto"><b>${PLAN.warn.length} lưu ý:</b><br>${PLAN.warn.slice(0, 50).map(esc).join('<br>')}</div>` : ''}
    ${PLAN.err.length ? `<div class="err" style="max-height:30vh;overflow:auto"><b>${PLAN.err.length} dòng bị bỏ qua:</b><br>${PLAN.err.slice(0, 200).map(esc).join('<br>')}</div>` : ''}
    ${!PLAN.cv.length && !PLAN.err.length ? '<p class="muted">Dữ liệu trong file giống hệt phần mềm.</p>' : ''}
    ${S.share?.joined && !S.share?.isGD && PLAN.cv.length ? '<p class="muted">Máy này không phải máy Giám đốc: các thay đổi sẽ gửi Giám đốc duyệt, chưa vào sổ ngay.</p>' : ''}`,
    `<button class="btn" data-close="1">Hủy</button>${PLAN.cv.length ? `<button class="btn pri" data-act="td-nhap-ok">Nhập ${PLAN.cv.length} công việc</button>` : ''}`, 'wide');
};
A['td-nhap-ok'] = async () => {
  const P = PLAN; if (!P) return;
  const lyDo = document.getElementById('td-lydo')?.value.trim() || 'Cập nhật tiến độ từ file';
  P.cv.forEach(x => { if (x.nu) S.congViec.push(x.nu); else { if (x.ch.hh) x.cur.pb = (x.cur.pb || 0) + 1; Object.assign(x.cur, x.ch); } });
  Object.entries(P.dx).forEach(([gid, dong]) => S.deXuat.push({ id: uid('DX'), gt: gid, nguoi: S.lic.name, ngay: today(), vb: '', lyDo, tt: 'Đã áp dụng', dong }));
  PLAN = null; closeModal();
  const n = await flush(); window.dispatchEvent(new Event('sda-render'));
  toast(n ? `Đã nhập tiến độ từ ${FNAME}: ${P.cv.length} công việc` : 'Đã gửi duyệt hoặc không có thay đổi');
};

export { MAU_VER };
