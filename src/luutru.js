// Quyết toán và đóng dự án + Kho lưu trữ (giao diện Dũng duyệt 25/12/2026).
// Đóng dự án: chỉ Giám đốc; dự án vào kho lưu trữ (chỉ xem), gói thầu chốt quyết toán tự vào thẻ riêng.
import ExcelJS from 'exceljs';
import { save as saveDlg, open as openDlg } from '@tauri-apps/plugin-dialog';
import { S, $, api, esc, vnd, d, today, daById, gtById, tc, ntRows, flush, kvSet, can } from './core.js';
import { V, T } from './views.js';
import { A } from './actions.js';
import { modal, closeModal, confirmBox, toast, pill } from './ui.js';

const rerender = () => window.dispatchEvent(new Event('sda-render'));
const isGD = () => S.share?.joined ? !!S.share.isGD : S.lic?.role === 'GD';
const gtsOf = da => S.goiThau.filter(g => g.da === da);
const qtChot = g => g.qt?.chot;
const bhDen = g => g.bh && g.bh.ht !== 'Không có' ? (g.bh.den || '') : '';

/* ================= Trang Quyết toán & đóng dự án (một dự án) ================= */
V.dongda = () => {
  const a = daById(S.dongDaId); if (!a) return '<div class="empty">Không thấy dự án.</div>';
  if (!isGD()) return '<div class="empty">Chỉ máy Giám đốc.</div>';
  const gts = gtsOf(a.id);
  const chot = gts.filter(qtChot);
  const ts = gts.map(g => tc(g.id));
  const congNo = ts.reduce((x, t) => x + Math.max(0, t.congNo), 0);
  const phieuCho = S.phieu.filter(p => p.status === 'cho' && (p.items || []).some(it => {
    if (it.coll === 'duAnList') return it.id === a.id;
    const gt = it.coll === 'goiThau' ? it.id : (S[it.coll] || []).find(r => r.id === it.id)?.gt;
    return gt && gtById(gt)?.da === a.id;
  })).length;
  const bhs = gts.map(g => bhDen(g)).filter(Boolean).sort().reverse();
  const row = (ok, txt, warn) => `<div class="row" style="gap:10px;align-items:flex-start;padding:4px 0"><span style="flex:none;width:20px;height:20px;border-radius:50%;background:${ok ? 'var(--good)' : warn ? 'var(--warn)' : 'var(--bad)'};color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700">${ok ? '✓' : '!'}</span><span>${txt}</span></div>`;
  const okAll = chot.length === gts.length && gts.length > 0 && congNo <= 0 && !phieuCho;
  return `<div class="head"><div><h1>${esc(a.ten)} · Quyết toán và đóng dự án</h1>
  <p class="sub">Chỉ máy Giám đốc thấy trang này. Đóng dự án khi mọi việc quản lý đã xong; dự án chuyển sang kho Lưu trữ, chỉ xem, không sửa được nữa.</p></div>
  <button class="btn" data-da="${a.id}">← Về dự án</button></div>

  <section class="panel"><div class="panel-h"><h2>Bước 1 · Kiểm tra trước khi đóng</h2></div>
  <div class="panel-b muted" style="padding-top:0">Phần mềm tự rà và báo từng điều kiện. Mục chưa đạt thì xử lý xong hãy đóng.</div>
  <div class="panel-b" style="padding-top:0">
    ${row(gts.length && chot.length === gts.length, `${chot.length}/${gts.length || 0} gói thầu đã chốt quyết toán${chot.length ? ' (' + chot.map(g => `${esc(g.ma)}: ${vnd(g.qt.gt)}`).join(' · ') + ')' : ''}`)}
    ${row(congNo <= 0, congNo <= 0 ? 'Đã thanh toán đủ theo các đợt, không còn công nợ' : `Còn công nợ ${vnd(congNo)} theo các đợt nghiệm thu`)}
    ${row(!phieuCho, phieuCho ? `Còn ${phieuCho} phiếu thay đổi chờ duyệt thuộc dự án này` : 'Không còn phiếu thay đổi chờ duyệt thuộc dự án này')}
    ${bhs.length ? row(false, `<b>Còn bảo hành đến ${d(bhs[0])}</b> — vẫn đóng được, phần mềm sẽ nhắc khi hết hạn bảo hành.`, true) : ''}
  </div></section>

  <section class="panel"><div class="panel-h"><h2>Bước 2 · Kết xuất hồ sơ lưu trữ</h2></div>
  <div class="panel-b muted" style="padding-top:0">Chọn những gì cần xuất ra để cất giữ ngoài phần mềm. Có thể xuất lại bất kỳ lúc nào, kể cả sau khi đóng.</div>
  <div class="tbl-wrap"><table><tbody>
    <tr><td style="width:36px"><input type="checkbox" class="check" id="lt-xl" checked></td><td><b>Bộ báo cáo Excel tổng hợp</b><div class="muted">Thông tin dự án, gói thầu và quyết toán, các đợt nghiệm thu – thanh toán, công việc và tiến độ, điều chỉnh hạn.</div></td></tr>
    <tr><td><input type="checkbox" class="check" id="lt-sd" checked></td><td><b>File dữ liệu định dạng phần mềm (.sodaan)</b><div class="muted">Chứa toàn bộ tiến trình quản lý của dự án. Sau này mở lại bằng "Nhận dữ liệu" để xem đầy đủ như lúc đang chạy, trên bất kỳ máy nào có phần mềm.</div></td></tr>
    <tr><td><input type="checkbox" class="check" id="lt-tl" ${S.share?.joined ? 'checked' : 'disabled'}></td><td><b>Thư mục tài liệu đính kèm</b><div class="muted">${S.share?.joined ? 'Biên bản, công văn, hợp đồng, phụ lục, ảnh… sao chép nguyên cây thư mục như trong phần đồng bộ.' : 'Chỉ có khi máy kết nối thư mục dùng chung.'}</div></td></tr>
  </tbody></table></div>
  <div class="panel-b row" style="justify-content:flex-end"><button class="btn" data-act="lt-xuat" data-id="${a.id}">Xuất hồ sơ đã chọn</button></div></section>

  <section class="panel"><div class="panel-h"><h2>Bước 3 · Đóng dự án</h2></div>
  <div class="panel-b row" style="flex-wrap:wrap;gap:12px;align-items:center">
    <div class="grow" style="min-width:260px"><div class="muted">Dự án chuyển vào "Kho lưu trữ", mọi máy chỉ còn xem (khóa sổ tự thêm cho dự án). Ủy quyền và toàn quyền theo dự án tự hết hiệu lực. Chỉ Giám đốc mở lại được khi cần.</div>
    ${okAll ? '' : '<div class="muted" style="color:var(--warn);margin-top:4px">Có mục kiểm tra chưa đạt ở Bước 1: vẫn đóng được nếu bạn chấp nhận.</div>'}</div>
    <button class="btn ghost-bad" data-act="lt-dong" data-id="${a.id}" style="background:var(--bad);color:#fff;border-color:var(--bad)">Đóng dự án ${esc(a.ten)}</button>
  </div></section>`;
};

A['lt-dong'] = el => {
  const a = daById(el.dataset.id); if (!a) return;
  confirmBox('Đóng dự án?', `Dự án <b>${esc(a.ten)}</b> sẽ chuyển vào Kho lưu trữ, mọi máy chỉ còn xem. Giám đốc mở lại được ở trang Kho lưu trữ.`, 'Đóng dự án', async () => {
    a.luuTru = true; a.dong = { ngay: today(), boi: S.lic.name };
    await flush();
    // Khóa sổ dự án để mọi máy (kể cả toàn quyền) không sửa được nữa.
    if (S.share?.joined && S.share.isGD) {
      try {
        const r = S.share.team?.rights || { rules: {}, grants: [], locks: [] };
        if (!(r.locks || []).some(l => l.scope === a.id)) {
          r.locks = [...(r.locks || []), { scope: a.id, ten: 'Đã quyết toán, đóng ' + d(today()), at: Date.now() }];
          await api('team_save', { edits: [], rights: r, leaseDays: null });
        }
      } catch (e) { console.error(e); }
    }
    S.view = 'luutru'; rerender(); toast('Đã đóng dự án và chuyển vào Kho lưu trữ');
  });
};

/* ================= Kho lưu trữ ================= */
V.luutru = () => {
  const tab = S.ltTab || 'da';
  const das = S.duAnList.filter(a => a.luuTru);
  const gts = S.goiThau.filter(g => qtChot(g) && !daById(g.da)?.luuTru);
  const daRows = das.map(a => { const fin = can('xemTC', a.id); const qt = gtsOf(a.id).reduce((x, g) => x + (qtChot(g) ? g.qt.gt || 0 : 0), 0); const bhs = gtsOf(a.id).map(bhDen).filter(Boolean).sort().reverse();
    return `<tr><td><b>${esc(a.ten)}</b>${a.dong ? `<div class="muted">${esc(a.dong.boi || '')}</div>` : ''}</td><td class="date">${a.dong ? d(a.dong.ngay) : ''}</td><td class="r num">${fin && qt ? vnd(qt) : ''}</td><td class="date">${bhs[0] ? d(bhs[0]) : ''}</td>
    <td><div class="row" style="gap:10px"><button class="linkbtn" data-da="${a.id}">Mở xem</button>${fin ? `<button class="linkbtn" data-act="lt-xuat" data-id="${a.id}">Xuất hồ sơ</button>` : ''}${isGD() ? `<button class="linkbtn" data-act="lt-molai" data-id="${a.id}" style="color:var(--warn)">Mở lại (GĐ)</button>` : ''}</div></td></tr>`; }).join('');
  const gtRows = gts.map(g => { const a = daById(g.da) || {}; const fin = can('xemTC', g.da, g.id);
    return `<tr><td><b>${esc(g.ma)}</b> ${esc(g.ten)}<div class="muted">${esc(a.ten || '')}</div></td><td class="r num">${fin ? vnd(g.qt.gt) : ''}</td><td>${esc(g.qt.nguoiChot || g.qt.nguoi || '')}</td><td class="date">${bhDen(g) ? d(bhDen(g)) : ''}</td><td><button class="linkbtn" data-gt="${g.id}">Mở xem</button></td></tr>`; }).join('');
  return `<div class="head"><div><h1>Kho lưu trữ</h1><p class="sub">Dự án đã đóng và gói thầu đã chốt quyết toán tự chuyển vào đây, tách khỏi phần đang chạy cho dễ theo dõi. Không gì bị xóa: khi cần thì mở xem lại.</p></div></div>
  <div class="chips">${[['da', 'Dự án đã đóng', das.length], ['gt', 'Gói thầu đã quyết toán', gts.length]].map(([k, l, n]) => `<button class="chip ${tab === k ? 'on' : ''}" data-act="lt-tab" data-v="${k}">${l} <b>${n}</b></button>`).join('')}</div>
  ${tab === 'da'
    ? `<section class="panel"><div class="tbl-wrap"><table><thead><tr><th>Dự án</th><th>Đóng ngày</th><th class="r">Quyết toán</th><th>Bảo hành đến</th><th></th></tr></thead><tbody>${daRows || '<tr><td colspan="5" class="empty">Chưa có dự án nào đóng.</td></tr>'}</tbody></table></div></section>`
    : `<section class="panel"><div class="tbl-wrap"><table><thead><tr><th>Gói thầu</th><th class="r">Giá trị quyết toán</th><th>Người chốt</th><th>Bảo hành đến</th><th></th></tr></thead><tbody>${gtRows || '<tr><td colspan="5" class="empty">Chưa có gói thầu nào chốt quyết toán (ngoài các dự án đã đóng).</td></tr>'}</tbody></table></div>
    <div class="panel-b muted">Gói thầu chốt quyết toán xong tự hiện ở đây, kể cả khi dự án vẫn đang chạy. Khi đóng cả dự án, gói chuyển theo dự án sang thẻ "Dự án đã đóng".</div></section>`}`;
};
A['lt-tab'] = el => { S.ltTab = el.dataset.v; rerender(); };
A['lt-molai'] = el => { const a = daById(el.dataset.id); if (!a) return;
  confirmBox('Mở lại dự án?', `<b>${esc(a.ten)}</b> quay về danh sách dự án đang chạy và sửa được như cũ (khóa sổ của dự án được gỡ).`, 'Mở lại', async () => {
    a.luuTru = false; delete a.dong; await flush();
    if (S.share?.joined && S.share.isGD) {
      try { const r = S.share.team?.rights; if (r && (r.locks || []).some(l => l.scope === a.id)) { r.locks = r.locks.filter(l => l.scope !== a.id); await api('team_save', { edits: [], rights: r, leaseDays: null }); } } catch (e) { console.error(e); }
    }
    rerender(); toast('Đã mở lại dự án');
  }, false); };

/* ================= Kết xuất hồ sơ ================= */
A['lt-xuat'] = async el => {
  const a = daById(el.dataset.id); if (!a) return;
  const sel = { xl: $('#lt-xl') ? $('#lt-xl').checked : true, sd: $('#lt-sd') ? $('#lt-sd').checked : true, tl: $('#lt-tl') ? $('#lt-tl').checked : !!S.share?.joined };
  if (!sel.xl && !sel.sd && !sel.tl) { toast('Chưa chọn mục nào'); return; }
  const slug = a.ten.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, m => m === 'đ' ? 'd' : 'D').replace(/[^A-Za-z0-9]+/g, '');
  const done = [];
  try {
    if (sel.xl) { const p = await xuatExcel(a, slug); if (!p) return; done.push('báo cáo Excel'); }
    if (sel.sd) {
      const dest = await saveDlg({ defaultPath: `${slug}_LuuTru.sodaan`, filters: [{ name: 'Dữ liệu Sổ Dự Án', extensions: ['sodaan'] }] }); if (!dest) return;
      const n = await api('sync_export', { dest, projects: [a.id] }); done.push(`file .sodaan (${n} bản ghi)`);
    }
    if (sel.tl && S.share?.joined) {
      const dir = await openDlg({ directory: true, title: 'Chọn nơi chép thư mục tài liệu' });
      if (dir) { const n = await api('luu_tru_docs', { daTen: a.ten, dest: String(dir) + '/' + slug + '_TaiLieu' }); done.push(`${n} tệp tài liệu`); }
    }
    if (done.length) { await kvSet('lastLuuTru', { da: a.id, luc: today() }); toast('Đã xuất: ' + done.join(', '), 6000); }
  } catch (e) { toast('Lỗi xuất hồ sơ: ' + e, 6000); }
};

async function xuatExcel(a, slug) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Sổ Dự Án';
  const head = (ws, cols) => { ws.getRow(1).font = { bold: true }; ws.columns = cols; ws.views = [{ state: 'frozen', ySplit: 1 }]; };
  const gts = gtsOf(a.id);
  const w1 = wb.addWorksheet('Dự án');
  w1.columns = [{ width: 28 }, { width: 60 }];
  [['Dự án', a.ten], ['Chủ đầu tư', a.cdt || ''], ['Địa điểm', a.diaDiem || ''], ['Trưởng nhóm phụ trách', a.tn || ''], ['Bắt đầu', a.bd || ''], ['Kết thúc', a.kt || ''], ['Trạng thái', a.luuTru ? 'Đã đóng, lưu trữ' + (a.dong ? ` (${a.dong.ngay} bởi ${a.dong.boi})` : '') : (a.tt || '')], ['Ngày xuất hồ sơ', today()]].forEach(r => { const row = w1.addRow(r); row.getCell(1).font = { bold: true }; });
  const w2 = wb.addWorksheet('Gói thầu & quyết toán');
  head(w2, [{ header: 'Mã gói', width: 12 }, { header: 'Tên gói / hợp đồng', width: 40 }, { header: 'Nhà thầu', width: 28 }, { header: 'Giá hợp đồng', width: 16, style: { numFmt: '#,##0' } }, { header: 'Đã nghiệm thu', width: 16, style: { numFmt: '#,##0' } }, { header: 'Đã thanh toán', width: 16, style: { numFmt: '#,##0' } }, { header: 'Giá trị quyết toán', width: 18, style: { numFmt: '#,##0' } }, { header: 'Đã chốt', width: 10 }, { header: 'Bảo hành đến', width: 14 }]);
  gts.forEach(g => { const t = tc(g.id); w2.addRow([g.ma, g.ten, (S.nhaThau.find(n => n.id === g.nt) || {}).ten || '', g.gt || 0, t.daNT, t.daTT, g.qt?.gt || '', qtChot(g) ? 'Đã chốt' : '', bhDen(g)]); });
  const w3 = wb.addWorksheet('Nghiệm thu – thanh toán');
  head(w3, [{ header: 'Gói', width: 12 }, { header: 'Đợt', width: 8 }, { header: 'Nội dung', width: 36 }, { header: 'Ngày', width: 12 }, { header: 'Giá trị', width: 15, style: { numFmt: '#,##0' } }, { header: 'Khấu trừ tạm ứng', width: 16, style: { numFmt: '#,##0' } }, { header: 'Giữ bảo hành', width: 14, style: { numFmt: '#,##0' } }, { header: 'Đề nghị trả', width: 15, style: { numFmt: '#,##0' } }, { header: 'Đã trả', width: 15, style: { numFmt: '#,##0' } }, { header: 'Còn lại', width: 14, style: { numFmt: '#,##0' } }, { header: 'Tình trạng', width: 14 }]);
  gts.forEach(g => ntRows(g.id).forEach(r => w3.addRow([g.ma, r.dot, r.nd || '', r.ngay || '', r.gtri, r.khauTru, r.giu, r.deNghi, r.daTra, r.con, r.tt])));
  const w4 = wb.addWorksheet('Công việc & tiến độ');
  head(w4, [{ header: 'Gói', width: 12 }, { header: 'Hạng mục', width: 20 }, { header: 'Công việc', width: 40 }, { header: 'Trạng thái', width: 14 }, { header: 'Hạn hoàn thành', width: 14 }, { header: 'Hoàn thành', width: 12 }, { header: 'Ghi chú', width: 30 }]);
  gts.forEach(g => S.congViec.filter(c => c.gt === g.id).forEach(c => w4.addRow([g.ma, c.nhom || '', c.ten, c.tt || '', c.hh || '', c.xong || '', c.ghiChu || ''])));
  const w5 = wb.addWorksheet('Điều chỉnh hạn');
  head(w5, [{ header: 'Gói', width: 12 }, { header: 'Công việc', width: 40 }, { header: 'Hạn cũ', width: 12 }, { header: 'Hạn mới', width: 12 }, { header: 'Lý do', width: 36 }, { header: 'Người đề xuất', width: 18 }, { header: 'Tình trạng', width: 14 }]);
  gts.forEach(g => S.deXuat.filter(x => x.gt === g.id).forEach(x => w5.addRow([g.ma, (S.congViec.find(c => c.id === x.cv) || {}).ten || x.cv, x.cu || '', x.moi || '', x.lyDo || '', x.nguoi || '', x.tt || ''])));
  const buf = await wb.xlsx.writeBuffer();
  const dest = await saveDlg({ defaultPath: `${slug}_BaoCao.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] }); if (!dest) return null;
  await api('save_file', { path: dest, bytes: Array.from(new Uint8Array(buf)) });
  return dest;
}

A['lt-mo'] = el => { S.dongDaId = el.dataset.id; S.view = 'dongda'; rerender(); };
