// Bộ mẫu tiến độ chuẩn của Sổ Dự Án (một file Excel dùng cho cả ba việc):
//   1. Phần mềm xuất mẫu (kèm sẵn thông tin hợp đồng) gửi nhà thầu lập tiến độ.
//   2. Nhà thầu in ngay file đó ra PDF làm phụ lục hợp đồng (vùng in, khổ A3 ngang, khung chữ ký có sẵn).
//   3. Nhập lại chính file đó vào phần mềm để quản lý tiến độ, cập nhật thực hiện, điều chỉnh.
// Mẫu luôn có ĐỦ mọi cột (danh mục FIELDS). Cột không dùng thì ẩn, không xóa, để phần mềm luôn nhận biết được.
// Module thuần (không phụ thuộc giao diện) để dùng được cả trong phần mềm lẫn khi thử nghiệm.
import ExcelJS from 'exceljs';

export const MAU_VER = 'TD-1.0';

export const LOAI = ['Hạng mục', 'Công việc', 'Mốc'];
export const NHOM = ['Chuẩn bị', 'Khảo sát', 'Thiết kế', 'Mua sắm, cung cấp', 'Thi công', 'Lắp đặt', 'Thí nghiệm, chạy thử', 'Nghiệm thu', 'Bàn giao', 'Hồ sơ, thủ tục', 'Khác'];
export const TRANG_THAI = ['Chưa làm', 'Đang làm', 'Tạm dừng', 'Hoàn thành'];
export const RANG_BUOC = ['Không', 'Bắt đầu không sớm hơn', 'Bắt đầu không muộn hơn', 'Hoàn thành không sớm hơn', 'Hoàn thành không muộn hơn', 'Bắt đầu đúng ngày', 'Hoàn thành đúng ngày'];
export const QUAN_HE = 'FS: xong mới bắt đầu, SS: cùng bắt đầu, FF: cùng xong, SF: bắt đầu mới xong. Ví dụ "1.2FS+2; 1.3SS" (+2 là trễ 2 ngày)';

// Danh mục cột trang "Tiến độ". [khóa, tiêu đề, độ rộng, nhóm cột, kiểu, bắt buộc, hiện ở phụ lục HĐ, ghi chú]
// nhóm: 'dinhdanh' định danh | 'pham' phạm vi, khối lượng, giá trị | 'kh' kế hoạch | 'lk' liên kết hợp đồng | 'nl' nguồn lực
//       'goc' bản gốc (phần mềm điền) | 'th' thực hiện (cập nhật định kỳ) | 'ht' hệ thống
export const FIELDS = [
  ['goi', 'Mã gói thầu', 10, 'dinhdanh', 'text', 0, 0, 'Khi xuất cả dự án: dòng thuộc gói thầu nào. Phần mềm điền.'],
  ['ma', 'Mã công việc (WBS)', 11, 'dinhdanh', 'text', 1, 1, 'Mã phân cấp: 1, 1.1, 1.1.2. Duy nhất trong bảng. Phần mềm khớp theo mã này, không theo tên.'],
  ['cap', 'Cấp', 5, 'dinhdanh', 'formula', 0, 0, 'Tự tính từ mã'],
  ['loai', 'Loại', 10, 'dinhdanh', 'list:LOAI', 1, 0, 'Hạng mục (dòng tổng), Công việc, Mốc (số ngày = 0)'],
  ['nhom', 'Nhóm công việc', 14, 'dinhdanh', 'list:NHOM', 0, 0, 'Thiết kế, mua sắm, thi công... (hợp đồng EPC, EP, EC phải tách theo nhóm)'],
  ['ten', 'Tên công việc', 42, 'dinhdanh', 'text', 1, 1, ''],
  ['viTri', 'Vị trí, khu vực', 14, 'dinhdanh', 'text', 0, 0, 'Tầng, trục, đoạn tuyến, khu'],
  ['dv', 'Đơn vị', 8, 'pham', 'text', 0, 1, ''],
  ['kl', 'Khối lượng hợp đồng', 12, 'pham', 'num', 0, 1, ''],
  ['dg', 'Đơn giá (đ)', 13, 'pham', 'money', 0, 0, ''],
  ['tien', 'Thành tiền (đ)', 15, 'pham', 'money', 0, 0, 'Để trống thì = Khối lượng x Đơn giá'],
  ['tyTrong', 'Tỷ trọng (%)', 9, 'pham', 'formula', 0, 0, 'Tự tính theo thành tiền; dùng để tính % hoàn thành chung'],
  ['bd', 'Bắt đầu', 11, 'kh', 'date', 1, 1, 'dd/mm/yyyy'],
  ['sn', 'Số ngày', 7, 'kh', 'int', 0, 1, 'Ngày lịch. Mốc ghi 0'],
  ['kt', 'Kết thúc', 11, 'kh', 'date', 1, 1, 'Để trống thì = Bắt đầu + Số ngày - 1'],
  ['truoc', 'Công việc trước', 12, 'kh', 'text', 0, 0, QUAN_HE],
  ['rbLoai', 'Ràng buộc', 14, 'kh', 'list:RANG_BUOC', 0, 0, ''],
  ['rbNgay', 'Ngày ràng buộc', 11, 'kh', 'date', 0, 0, ''],
  ['dotNT', 'Đợt nghiệm thu', 9, 'lk', 'text', 0, 1, 'Mã đợt ở trang "Mốc & thanh toán", ví dụ NT01'],
  ['dotTT', 'Đợt thanh toán', 9, 'lk', 'text', 0, 0, 'Ví dụ TT01'],
  ['phuTrach', 'Phụ trách (nhà thầu)', 14, 'nl', 'text', 0, 0, 'Người, tổ đội, nhà thầu phụ'],
  ['giamSat', 'Giám sát (TVGS)', 13, 'nl', 'text', 0, 0, ''],
  ['nhanLuc', 'Nhân lực (người)', 8, 'nl', 'int', 0, 0, 'Số người bình quân mỗi ngày'],
  ['may', 'Máy, thiết bị chính', 16, 'nl', 'text', 0, 0, ''],
  ['gocBd', 'Bản gốc: bắt đầu', 11, 'goc', 'date', 0, 0, 'Phần mềm điền theo bản kèm hợp đồng, không sửa'],
  ['gocKt', 'Bản gốc: kết thúc', 11, 'goc', 'date', 0, 0, 'Phần mềm điền, không sửa'],
  ['ttBd', 'Thực tế bắt đầu', 11, 'th', 'date', 0, 0, ''],
  ['ttKt', 'Thực tế hoàn thành', 11, 'th', 'date', 0, 0, ''],
  ['klTh', 'Khối lượng thực hiện lũy kế', 12, 'th', 'num', 0, 0, ''],
  ['pct', '% hoàn thành', 8, 'th', 'pct', 0, 0, 'Để trống thì = KL thực hiện / KL hợp đồng'],
  ['chenh', 'Chênh lệch so bản gốc (ngày)', 10, 'th', 'formula', 0, 0, 'Dương là chậm'],
  ['tt', 'Trạng thái', 10, 'th', 'list:TRANG_THAI', 0, 0, ''],
  ['ngNhan', 'Nguyên nhân chậm, vướng mắc', 22, 'th', 'text', 0, 0, ''],
  ['ghiChu', 'Ghi chú', 18, 'gc', 'text', 0, 1, ''],
  ['id', 'Mã hệ thống', 10, 'ht', 'text', 0, 0, 'Phần mềm điền để nhận đúng dòng khi đổi mã, đổi tên. Không sửa'],
];
export const GROUPS = { dinhdanh: 'ĐỊNH DANH', pham: 'KHỐI LƯỢNG, GIÁ TRỊ', kh: 'KẾ HOẠCH', lk: 'LIÊN KẾT', nl: 'NGUỒN LỰC', goc: 'BẢN GỐC', th: 'THỰC HIỆN', gc: '', ht: 'HỆ THỐNG' };
const GCOLOR = { dinhdanh: 'FF1F4E79', pham: 'FF375623', kh: 'FF2F5597', lk: 'FF7030A0', nl: 'FF806000', goc: 'FF595959', th: 'FFC55A11', gc: 'FF404040', ht: 'FF7F7F7F' };

// Thông tin chung (trang "Thông tin"): [khóa, nhãn, ghi chú]
export const INFO = [
  ['loaiBang', 'Loại bảng', 'Bản gốc kèm hợp đồng | Điều chỉnh lần N | Cập nhật định kỳ'],
  ['lanDC', 'Điều chỉnh lần', '0 là bản gốc'],
  ['kyBC', 'Kỳ cập nhật (đến ngày)', 'Với bảng cập nhật định kỳ'],
  ['soPL', 'Số phụ lục hợp đồng', ''],
  ['duAn', 'Tên dự án', ''], ['maDA', 'Mã dự án', ''], ['diaDiem', 'Địa điểm xây dựng', ''],
  ['cdt', 'Chủ đầu tư', ''], ['qlda', 'Tư vấn quản lý dự án', ''], ['tvgs', 'Tư vấn giám sát', ''], ['tvtk', 'Tư vấn thiết kế', ''],
  ['maGoi', 'Mã gói thầu', ''], ['goi', 'Tên gói thầu', ''], ['loaiHD', 'Loại hợp đồng', 'Thi công, EPC, EP, EC, cung cấp thiết bị, tư vấn'],
  ['soHD', 'Số hợp đồng', ''], ['ngayHD', 'Ngày ký hợp đồng', ''], ['nhaThau', 'Nhà thầu (liên danh ghi đủ thành viên)', ''],
  ['giaTri', 'Giá trị hợp đồng (đ)', ''], ['khoiCong', 'Ngày khởi công', ''], ['thoiGian', 'Thời gian thực hiện (ngày)', ''],
  ['hoanThanh', 'Ngày hoàn thành theo hợp đồng', ''], ['lich', 'Lịch làm việc', 'Ví dụ: 7 ngày/tuần, nghỉ lễ Tết theo quy định'],
  ['donVi', 'Biểu đồ ngang theo', 'Tuần | Tháng'], ['canCu', 'Căn cứ lập', 'Hồ sơ mời thầu, hồ sơ dự thầu, thiết kế được duyệt...'],
  ['lapBoi', 'Người lập (nhà thầu)', ''], ['ngayLap', 'Ngày lập', ''],
];

// Cột hiện sẵn ở mẫu nhà thầu lập (đơn giản). Cột khác vẫn có trong file, nhà thầu bỏ ẩn khi cần.
const LAP_COLS = ['ma', 'loai', 'ten', 'dv', 'kl', 'dg', 'tien', 'bd', 'sn', 'kt', 'dotNT', 'dotTT', 'phuTrach', 'ghiChu'];
const MS = 86400000;
const toD = s => s ? new Date(s + 'T00:00:00Z') : null;
const iso = d => d.toISOString().slice(0, 10);
const colL = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const thin = { style: 'thin', color: { argb: 'FF9E9E9E' } };
const box = { top: thin, left: thin, bottom: thin, right: thin };
/** Dòng hướng dẫn riêng dưới tiêu đề: gộp ô, xuống dòng, không đè lên bảng. */
const guide = (ws, r, text, ncols, h = 36) => { ws.mergeCells(r, 1, r, ncols); const c = ws.getCell(r, 1); c.value = text; c.font = { italic: true, color: { argb: 'FF595959' }, size: 10 }; c.alignment = { wrapText: true, vertical: 'top' }; c.fill = fill('FFF2F2F2'); ws.getRow(r).height = h; };
const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/**
 * Tạo bộ mẫu tiến độ.
 * @param {object} o
 *   info: { khóa INFO: giá trị }   rows: [{ khóa FIELDS: giá trị }]   moc: [...]  dieuChinh: [...]
 *   mode: 'phuluc' (chỉ hiện cột phụ lục HĐ) | 'lap' (nhà thầu lập: hiện cột kế hoạch) | 'capnhat' (hiện cả cột thực hiện) | 'day' (hiện hết)
 *   meta: { duAnId, goiId, ... } ghi vào trang ẩn để phần mềm nhận đúng gói thầu khi nhập lại.
 */
export async function buildTienDo(o = {}) {
  const info = o.info || {}; let rows = o.rows || []; const mode = o.mode || 'lap';
  const wb = new ExcelJS.Workbook(); wb.creator = 'Sổ Dự Án'; wb.title = 'Bảng tiến độ thực hiện hợp đồng';
  // Cột hiện: theo o.cols (danh sách khóa) nếu có, không thì theo mode. Cột luôn còn trong file, chỉ ẩn.
  const hide = new Set(o.hide || []); const only = o.cols ? new Set(o.cols) : null;
  const showCol = f => !hide.has(f[0]) && (only ? only.has(f[0]) : (mode === 'day' || (mode === 'phuluc' ? f[6] : mode === 'capnhat' ? f[3] !== 'ht' : LAP_COLS.includes(f[0]))));
  const sheets = new Set(o.sheets || ['moc', 'nguonluc', 'dieuchinh']);

  /* ---- Hướng dẫn (trang đầu) ---- */
  const hd = wb.addWorksheet('Hướng dẫn', { properties: { tabColor: { argb: 'FF00B050' } } });
  hd.getColumn(1).width = 26; hd.getColumn(2).width = 100;
  const ex = (t) => ({ richText: [{ text: t, font: { italic: true, color: { argb: 'FF2F5597' } } }] });
  const G = [
    ['HƯỚNG DẪN ĐIỀN BỘ MẪU TIẾN ĐỘ (đọc 3 phút)', ''],
    ['', ''],
    ['File này dùng để', 'Nhà thầu lập tiến độ → in thẳng ra PDF làm phụ lục hợp đồng → gửi lại để nhập vào phần mềm Sổ Dự Án. Một file, không phải làm lại.'],
    ['Chỉ cần 3 bước', '1) Trang "Thông tin": kiểm tra ô vàng.  2) Trang "Tiến độ": điền các dòng công việc.  3) Trang "Mốc & thanh toán": khai các đợt nghiệm thu, thanh toán. Xong thì File › In (đã đặt sẵn A3 ngang).'],
    ['Quy tắc chung', 'Chỉ điền ô nền trắng hoặc vàng. Ô xám là phần mềm tự tính. Không đổi tên trang, không xóa cột (cột không dùng thì ẩn: chuột phải vào chữ cái cột › Ẩn). Ngày ghi dd/mm/yyyy. Số không ghi chữ "đ" hay dấu chấm phân cách.'],
    ['', ''],
    ['TRANG "THÔNG TIN"', 'Mỗi dòng một ô. Phần mềm đã điền sẵn tên dự án, gói thầu, số hợp đồng. Nhà thầu điền: Người lập, Ngày lập, Căn cứ lập, Lịch làm việc. "Biểu đồ ngang theo" chọn Tuần (hợp đồng dưới 1 năm) hoặc Tháng.'],
    ['TRANG "TIẾN ĐỘ"', 'Mỗi dòng một công việc. Cột có dấu * bắt buộc. Di chuột vào tiêu đề cột để xem giải thích.'],
    ['   Mã công việc', 'Đánh số phân cấp: 1 là hạng mục, 1.1 và 1.2 là việc trong hạng mục đó. Mỗi mã chỉ dùng một lần. Phần mềm nhận dạng dòng theo mã này.'],
    ['   Loại', 'Hạng mục = dòng tổng (in đậm, không có khối lượng). Công việc = việc cụ thể. Mốc = sự kiện trong một ngày (khởi công, nghiệm thu, bàn giao), Số ngày ghi 0.'],
    ['   Ví dụ', ''],
    ['', ex('1 | Hạng mục | Phần móng | | | 18/01/2027 | 49 | 07/03/2027')],
    ['', ex('1.1 | Công việc | Ép cọc BTCT D300 | m | 2.400 | 420.000 | 18/01/2027 | 21 | (tự tính 07/02/2027) | NT01')],
    ['', ex('1.2 | Mốc | Nghiệm thu phần móng | | | | 07/03/2027 | 0 | 07/03/2027 | NT01')],
    ['   Ngày', 'Điền Bắt đầu và Số ngày, cột Kết thúc tự tính. Hoặc điền cả Bắt đầu và Kết thúc. Dòng Hạng mục điền ngày bao trùm các việc con.'],
    ['   Khối lượng, giá trị', 'Điền Đơn vị, Khối lượng, Đơn giá cho dòng Công việc; Thành tiền và Tỷ trọng tự tính. Nhờ đó phần mềm tính được % hoàn thành chung của hợp đồng.'],
    ['   Đợt nghiệm thu, thanh toán', 'Ghi mã đợt (NT01, TT01) đã khai ở trang "Mốc & thanh toán" vào dòng công việc thuộc đợt đó.'],
    ['   Cột nâng cao (đang ẩn)', 'Nhóm công việc, Vị trí, Công việc trước (1.1FS+2 = bắt đầu sau khi 1.1 xong 2 ngày), Ràng buộc, Giám sát, Nhân lực, Máy. Chỉ bỏ ẩn khi hợp đồng yêu cầu.'],
    ['   Khi cập nhật định kỳ', 'Phần mềm xuất file có thêm các cột cam "Thực hiện": điền Thực tế bắt đầu, Thực tế hoàn thành, Khối lượng thực hiện lũy kế (hoặc % hoàn thành), Trạng thái, Nguyên nhân chậm. Không sửa cột "Bản gốc".'],
    ['TRANG "MỐC & THANH TOÁN"', 'Mỗi dòng một đợt. Mã đợt: NT01, NT02 (nghiệm thu), TT01 (thanh toán), TU01 (tạm ứng), BG01 (bàn giao). Điền ngày theo hợp đồng, điều kiện (mã việc phải xong), % hoặc giá trị, hồ sơ phải nộp.'],
    ['', ex('NT01 | Nghiệm thu | Nghiệm thu hoàn thành phần móng | 07/03/2027 | 1.1; 1.2 | | | Biên bản nghiệm thu, bản vẽ hoàn công')],
    ['TRANG "NGUỒN LỰC"', 'Tùy chọn. Mỗi dòng một loại nhân lực hoặc máy, số lượng huy động theo từng tháng.'],
    ['', ex('Nhân lực | Công nhân xây dựng | người | 1.1; 1.2 | 25 | 30 | 30 | 20')],
    ['TRANG "ĐIỀU CHỈNH"', 'Chỉ điền khi xin điều chỉnh tiến độ: lần, ngày, căn cứ văn bản, lý do, nguyên nhân thuộc bên nào, mã việc ảnh hưởng, số ngày gia hạn, ngày hoàn thành mới. Phần mềm tạo phiếu chờ Giám đốc duyệt.'],
    ['TRANG "DANH MỤC"', 'Danh sách cho các ô chọn. Không sửa.'],
    ['', ''],
    ['Lỗi hay gặp', 'Mã trùng; dòng con không có mã cha; Bắt đầu sau Kết thúc; mốc có số ngày khác 0; ngày ngoài thời gian hợp đồng; mã đợt chưa khai ở trang Mốc. Phần mềm báo đúng dòng khi nhập.'],
    ['Căn cứ', 'Nghị định 210/2026/NĐ-CP về hợp đồng xây dựng, Điều 10: bên nhận thầu lập tiến độ thực hiện hợp đồng đề nghị bên giao thầu chấp thuận; hợp đồng EPC, EP, EC thể hiện tiến độ từng loại công việc; khuyến khích theo dõi tiến độ bằng phần mềm.'],
    ['', ''],
    ['DANH MỤC ĐẦY ĐỦ CÁC CỘT', 'Nhóm · khóa (phần mềm dùng) · in ở phụ lục · ghi chú'],
    ...FIELDS.map(f => [f[1] + (f[5] ? ' *' : ''), `${GROUPS[f[3]] || 'Ghi chú'} · ${f[0]}${f[6] ? ' · in ở phụ lục' : ''}${f[7] ? ' · ' + f[7] : ''}`]),
  ];
  G.forEach(([a, b], i) => { const c1 = hd.getCell(i + 1, 1), c2 = hd.getCell(i + 1, 2); c1.value = a; c2.value = b; c1.font = { bold: !a.startsWith('   '), size: a.startsWith('TRANG') || a.startsWith('DANH') ? 11 : 10 }; c2.alignment = { wrapText: true, vertical: 'top' }; c1.alignment = { vertical: 'top', wrapText: true };
    if (a.startsWith('TRANG') || a.startsWith('DANH')) { c1.fill = fill('FFE2EFDA'); c2.fill = fill('FFE2EFDA'); } });
  hd.getCell(1, 1).font = { bold: true, size: 14 };
  hd.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  /* ---- Trang Thông tin ---- */
  const ti = wb.addWorksheet('Thông tin', { properties: { tabColor: { argb: 'FF1F4E79' } } });
  ti.columns = [{ width: 38 }, { width: 60 }, { width: 50 }];
  ti.getCell('A1').value = 'THÔNG TIN HỢP ĐỒNG VÀ BẢNG TIẾN ĐỘ'; ti.getCell('A1').font = { bold: true, size: 14 };
  guide(ti, 2, 'Cách điền: chỉ sửa ô vàng. Phần mềm đã điền sẵn thông tin hợp đồng; nhà thầu điền Người lập, Ngày lập, Căn cứ lập, Lịch làm việc. Các ô này tự hiện ở đầu trang Tiến độ.', 3, 30);
  const infoRow = {};
  INFO.forEach(([k, l, g], i) => {
    const r = 4 + i; infoRow[k] = r;
    ti.getCell(r, 1).value = l; ti.getCell(r, 1).font = { bold: true };
    const v = info[k]; const c = ti.getCell(r, 2);
    c.value = /^(ngayHD|khoiCong|hoanThanh|ngayLap|kyBC)$/.test(k) && v ? toD(v) : (v ?? null);
    if (/^(ngayHD|khoiCong|hoanThanh|ngayLap|kyBC)$/.test(k)) c.numFmt = 'dd/mm/yyyy';
    if (k === 'giaTri') c.numFmt = '#,##0';
    c.fill = fill('FFFFF9E6'); c.protection = { locked: false };
    ti.getCell(r, 3).value = g; ti.getCell(r, 3).font = { italic: true, color: { argb: 'FF7F7F7F' } };
    [1, 2, 3].forEach(cc => { ti.getCell(r, cc).border = box; ti.getCell(r, cc).alignment = { vertical: 'middle', wrapText: true }; });
  });
  ti.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  ti.getCell(infoRow.loaiBang, 2).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Bản gốc kèm hợp đồng,Điều chỉnh,Cập nhật định kỳ"'] };
  ti.getCell(infoRow.donVi, 2).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Tuần,Tháng"'] };
  const I = k => `'Thông tin'!$B$${infoRow[k]}`;

  /* ---- Trang Tiến độ ---- */
  const ws = wb.addWorksheet('Tiến độ', { properties: { tabColor: { argb: 'FF2F5597' } }, views: [{ state: 'frozen', xSplit: 5, ySplit: 9 }] });
  const F = FIELDS; const NC = F.length; const col = Object.fromEntries(F.map((f, i) => [f[0], i + 1]));
  const L = k => colL(col[k]);
  // Thang thời gian của biểu đồ ngang.
  const ds = rows.flatMap(r => [r.bd, r.kt, r.gocBd, r.gocKt]).filter(Boolean).sort();
  const t0 = toD(info.khoiCong || ds[0] || iso(new Date()));
  const t1 = toD([info.hoanThanh, ds[ds.length - 1]].filter(Boolean).sort().pop() || iso(new Date(t0.getTime() + 180 * MS)));
  const byMonth = info.donVi === 'Tháng';
  const start = new Date(t0); if (!byMonth) start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7)); else start.setUTCDate(1);
  const slots = [];
  for (let d = new Date(start); d <= t1 && slots.length < 160; ) {
    const a = new Date(d); let b;
    if (byMonth) { b = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0)); d = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 1)); }
    else { b = new Date(a.getTime() + 6 * MS); d = new Date(a.getTime() + 7 * MS); }
    slots.push([a, b]);
  }
  const G0 = NC + 1; const GN = slots.length; const lastCol = NC + GN;
  // Tiêu đề trang (dòng 1-6) lấy từ trang Thông tin.
  const H = 9; // dòng tiêu đề cột
  ws.mergeCells(1, 1, 1, Math.min(lastCol, 30)); ws.getCell(1, 1).value = { formula: `IF(${I('loaiBang')}="Cập nhật định kỳ","BÁO CÁO CẬP NHẬT TIẾN ĐỘ THỰC HIỆN HỢP ĐỒNG${o.tieuDePhu ? ': ' + o.tieuDePhu.toUpperCase() : ''}","PHỤ LỤC "&IF(${I('soPL')}="","...",${I('soPL')})&": BẢNG TIẾN ĐỘ THỰC HIỆN HỢP ĐỒNG"&IF(${I('lanDC')}>0," (ĐIỀU CHỈNH LẦN "&${I('lanDC')}&")",""))` };
  ws.getCell(1, 1).font = { bold: true, size: 15 };
  const head = [
    [`"Dự án: "&${I('duAn')}`, `"Chủ đầu tư: "&${I('cdt')}`],
    [`"Gói thầu: "&${I('maGoi')}&" - "&${I('goi')}`, `"Nhà thầu: "&${I('nhaThau')}`],
    [`"Hợp đồng số: "&${I('soHD')}&IF(${I('ngayHD')}="",""," ngày "&TEXT(${I('ngayHD')},"dd/mm/yyyy"))`, `"Giá trị hợp đồng: "&TEXT(${I('giaTri')},"#,##0")&" đ"`],
    [`"Khởi công: "&TEXT(${I('khoiCong')},"dd/mm/yyyy")&"   Thời gian thực hiện: "&${I('thoiGian')}&" ngày   Hoàn thành: "&TEXT(${I('hoanThanh')},"dd/mm/yyyy")`, `"Loại bảng: "&${I('loaiBang')}&IF(${I('kyBC')}="",""," - cập nhật đến "&TEXT(${I('kyBC')},"dd/mm/yyyy"))`],
  ];
  head.forEach(([a, b], i) => { ws.mergeCells(2 + i, 1, 2 + i, col.bd - 1); ws.mergeCells(2 + i, col.bd, 2 + i, Math.min(lastCol, col.bd + 12)); ws.getCell(2 + i, 1).value = { formula: a }; ws.getCell(2 + i, col.bd).value = { formula: b }; [ws.getCell(2 + i, 1), ws.getCell(2 + i, col.bd)].forEach(c => { c.font = { size: 11 }; }); });
  // % hoàn thành chung theo tỷ trọng.
  ws.getCell(6, 1).value = { formula: `"Tổng giá trị theo bảng: "&TEXT(SUMIF(${L('loai')}${H + 1}:${L('loai')}5000,"<>Hạng mục",${L('tien')}${H + 1}:${L('tien')}5000),"#,##0")&" đ   Hoàn thành chung: "&TEXT(IFERROR(SUMPRODUCT((${L('loai')}${H + 1}:${L('loai')}5000<>"Hạng mục")*${L('tien')}${H + 1}:${L('tien')}5000*${L('pct')}${H + 1}:${L('pct')}5000)/SUMIF(${L('loai')}${H + 1}:${L('loai')}5000,"<>Hạng mục",${L('tien')}${H + 1}:${L('tien')}5000),0),"0.0%")` };
  ws.mergeCells(6, 1, 6, Math.min(lastCol, 30)); ws.getCell(6, 1).font = { italic: true };
  // Dòng nhóm cột (7), tên cột (8 = số thứ tự cột, 9 = tiêu đề). Dòng 8 ghi khóa cột cho phần mềm đọc (ẩn).
  let gs = 1;
  for (let i = 1; i <= NC + 1; i++) {
    if (i === NC + 1 || F[i - 1][3] !== F[gs - 1][3]) {
      const g = F[gs - 1][3];
      if (i - 1 > gs) ws.mergeCells(7, gs, 7, i - 1);
      const c = ws.getCell(7, gs); c.value = GROUPS[g]; c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9 }; c.fill = fill(GCOLOR[g]); c.alignment = { horizontal: 'center' };
      gs = i;
    }
  }
  F.forEach((f, i) => {
    const k = ws.getCell(8, i + 1); k.value = f[0]; k.font = { size: 8, color: { argb: 'FF9E9E9E' } };
    const c = ws.getCell(H, i + 1); c.value = f[1] + (f[5] ? ' *' : ''); c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = fill(GCOLOR[f[3]]); c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; c.border = box;
    if (f[7]) c.note = f[7];
    const cc = ws.getColumn(i + 1); cc.width = f[2]; cc.hidden = !showCol(f);
  });
  ws.getRow(8).hidden = true; ws.getRow(H).height = 48;
  // Tiêu đề biểu đồ ngang: tháng ở dòng 7, tuần/tháng ở dòng 9 (dòng 8 ghi ngày đầu kỳ để công thức tô màu dùng).
  slots.forEach(([a, b], j) => {
    const c = G0 + j; ws.getColumn(c).width = byMonth ? 5 : 3.2;
    ws.getCell(8, c).value = a; ws.getCell(8, c).numFmt = 'dd/mm/yy';
    const h = ws.getCell(H, c); h.value = byMonth ? `T${a.getUTCMonth() + 1}/${String(a.getUTCFullYear()).slice(2)}` : `${a.getUTCDate()}/${a.getUTCMonth() + 1}`;
    h.alignment = { textRotation: 90, vertical: 'middle', horizontal: 'center' }; h.font = { size: 8, bold: true }; h.fill = fill('FFD9E1F2'); h.border = box;
    if (!byMonth && (j === 0 || a.getUTCMonth() !== slots[j - 1][0].getUTCMonth())) { const m = ws.getCell(7, c); m.value = `T${a.getUTCMonth() + 1}/${a.getUTCFullYear()}`; m.font = { size: 8, bold: true }; }
  });
  if (byMonth) { ws.getCell(7, G0).value = 'TIẾN ĐỘ THEO THÁNG'; ws.getCell(7, G0).font = { size: 8, bold: true }; }
  else ws.getCell(7, G0).value = ws.getCell(7, G0).value || 'TIẾN ĐỘ THEO TUẦN';
  // Dữ liệu.
  if (!rows.length && mode === 'lap') {
    rows = [{ ma: '1', loai: 'Hạng mục', ten: 'VÍ DỤ (xóa 3 dòng này): Phần móng', bd: '2027-01-18', sn: 49, kt: '2027-03-07' },
      { ma: '1.1', loai: 'Công việc', ten: 'Ép cọc bê tông cốt thép D300', dv: 'm', kl: 2400, dg: 420000, bd: '2027-01-18', sn: 21, dotNT: 'NT01', phuTrach: 'Đội 1' },
      { ma: '1.2', loai: 'Mốc', ten: 'Nghiệm thu hoàn thành phần móng', bd: '2027-03-07', sn: 0, kt: '2027-03-07', dotNT: 'NT01' }];
    o.viDu = 3;
  }
  const nData = mode === 'phuluc' ? Math.max(rows.length, 1) : rows.length + 60;
  const R0 = H + 1, R1 = H + nData;
  for (let r = R0; r <= R1; r++) {
    const d = rows[r - R0] || {};
    F.forEach((f, i) => {
      const c = ws.getCell(r, i + 1); const k = f[0]; const v = d[k];
      if (k === 'cap') c.value = { formula: `IF(${L('ma')}${r}="","",LEN(${L('ma')}${r})-LEN(SUBSTITUTE(${L('ma')}${r},".",""))+1)` };
      else if (k === 'tien') c.value = v != null && v !== '' ? v : { formula: `IF(AND(ISNUMBER(${L('kl')}${r}),ISNUMBER(${L('dg')}${r})),${L('kl')}${r}*${L('dg')}${r},0)` };
      else if (k === 'tyTrong') c.value = { formula: `IF(OR(N(${L('tien')}${r})=0,${L('loai')}${r}="Hạng mục"),"",${L('tien')}${r}/SUMIF($${L('loai')}$${R0}:$${L('loai')}$${R1},"<>Hạng mục",$${L('tien')}$${R0}:$${L('tien')}$${R1}))` };
      else if (k === 'kt') c.value = v ? toD(v) : { formula: `IF(AND(ISNUMBER(${L('bd')}${r}),ISNUMBER(${L('sn')}${r})),${L('bd')}${r}+MAX(${L('sn')}${r},1)-1,"")` };
      else if (k === 'pct') c.value = v != null && v !== '' ? v : { formula: `IF(AND(ISNUMBER(${L('klTh')}${r}),${L('kl')}${r}>0),MIN(1,${L('klTh')}${r}/${L('kl')}${r}),0)` };
      else if (k === 'chenh') c.value = { formula: `IF(AND(ISNUMBER(${L('gocKt')}${r}),ISNUMBER(${L('kt')}${r})),${L('kt')}${r}-${L('gocKt')}${r},"")` };
      else if (f[4] === 'date') c.value = v ? toD(v) : null;
      else c.value = v ?? null;
      if (f[4] === 'date' || k === 'kt') c.numFmt = 'dd/mm/yyyy';
      if (f[4] === 'money') c.numFmt = '#,##0;-#,##0;""';
      if (f[4] === 'num') c.numFmt = '#,##0.###';
      if (f[4] === 'pct' || k === 'tyTrong') c.numFmt = '0.0%;-0.0%;""';
      if (f[4].startsWith('list:')) c.dataValidation = { type: 'list', allowBlank: true, formulae: [`=DM_${f[4].slice(5)}`] };
      if (f[4] === 'date') c.dataValidation = { type: 'date', operator: 'greaterThan', allowBlank: true, formulae: [new Date(Date.UTC(2000, 0, 1))], showErrorMessage: true, errorTitle: 'Ngày không hợp lệ', error: 'Ghi ngày dạng dd/mm/yyyy' };
      if (f[4] === 'int' || f[4] === 'num' || f[4] === 'money') c.dataValidation = { type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0], showErrorMessage: true, error: 'Ghi số không âm' };
      c.border = box; c.alignment = { vertical: 'middle', wrapText: ['ten', 'ngNhan', 'ghiChu', 'truoc'].includes(k) };
      c.font = { size: 10 };
      if (['cap', 'tyTrong', 'chenh', 'gocBd', 'gocKt', 'id'].includes(k)) { c.fill = fill('FFF2F2F2'); c.protection = { locked: true }; } else c.protection = { locked: false };
    });
    if (d.loai === 'Hạng mục') ws.getRow(r).font = { bold: true, size: 10 };
    if (o.viDu && r - R0 < o.viDu) F.forEach((f, i) => { const c = ws.getCell(r, i + 1); c.font = { size: 10, italic: true, color: { argb: 'FF2F5597' }, bold: d.loai === 'Hạng mục' }; if (!['cap', 'tyTrong', 'chenh', 'gocBd', 'gocKt', 'id'].includes(f[0])) c.fill = fill('FFFFF9E6'); });
    ws.getRow(r).getCell(col.ten).alignment = { vertical: 'middle', wrapText: true, indent: Math.max(0, String(d.ma || '').split('.').length - 1) };
    for (let j = 0; j < GN; j++) { const c = ws.getCell(r, G0 + j); c.border = { left: { style: 'hair', color: { argb: 'FFD9D9D9' } }, bottom: { style: 'hair', color: { argb: 'FFD9D9D9' } } }; c.protection = { locked: true }; }
  }
  // Tô biểu đồ ngang bằng định dạng có điều kiện: kế hoạch (xanh), hạng mục (xanh đậm), mốc (đỏ), thực tế (cam, khi có).
  const gr = `${colL(G0)}${R0}:${colL(lastCol)}${R1}`;
  const g1 = `${colL(G0)}$8`, g2 = byMonth ? `EOMONTH(${colL(G0)}$8,0)` : `${colL(G0)}$8+6`;
  const inRange = (a, b) => `AND(ISNUMBER($${L(a)}${R0}),ISNUMBER($${L(b)}${R0}),$${L(a)}${R0}<=${g2},$${L(b)}${R0}>=${g1})`;
  ws.addConditionalFormatting({ ref: gr, rules: [
    { type: 'expression', priority: 1, formulae: [`AND($${L('loai')}${R0}="Mốc",ISNUMBER($${L('kt')}${R0}),$${L('kt')}${R0}>=${g1},$${L('kt')}${R0}<=${g2})`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFC00000' } } } },
    { type: 'expression', priority: 2, formulae: [`AND(ISNUMBER($${L('ttBd')}${R0}),$${L('ttBd')}${R0}<=${g2},IF(ISNUMBER($${L('ttKt')}${R0}),$${L('ttKt')}${R0},${I('kyBC')})>=${g1})`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFF4B183' } } } },
    { type: 'expression', priority: 3, formulae: [`AND($${L('loai')}${R0}="Hạng mục",${inRange('bd', 'kt')})`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FF1F4E79' } } } },
    { type: 'expression', priority: 4, formulae: [inRange('bd', 'kt')], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FF5B9BD5' } } } },
  ] });
  // Khung chữ ký ngay dưới bảng (in kèm phụ lục).
  const used = R1 + 2;
  const sig = [['ĐẠI DIỆN NHÀ THẦU', '(Lập)'], ['TƯ VẤN GIÁM SÁT', '(Kiểm tra)'], ['TƯ VẤN QUẢN LÝ DỰ ÁN', '(Xem xét)'], ['ĐẠI DIỆN CHỦ ĐẦU TƯ', '(Chấp thuận)']];
  // Chia bốn ô chữ ký theo bề rộng thật của các cột đang hiện.
  const vis = F.map((f, i) => [i + 1, showCol(f) ? f[2] : 0]).concat(Array.from({ length: GN }, (_, j) => [G0 + j, byMonth ? 5 : 3.2])).filter(x => x[1] > 0);
  const totW = vis.reduce((a, x) => a + x[1], 0); const cuts = [0]; let acc = 0, q = 1;
  vis.forEach(([, w], i) => { acc += w; if (q < 4 && acc >= totW * q / 4) { cuts.push(i + 1); q++; } });
  cuts.push(vis.length);
  sig.forEach(([a, b], i) => {
    const c1 = vis[cuts[i]][0], c2 = vis[Math.max(cuts[i], cuts[i + 1] - 1)][0];
    ws.mergeCells(used + 1, c1, used + 1, c2); ws.mergeCells(used + 2, c1, used + 2, c2);
    const x = ws.getCell(used + 1, c1); x.value = a; x.font = { bold: true }; x.alignment = { horizontal: 'center' };
    const y = ws.getCell(used + 2, c1); y.value = b; y.font = { italic: true }; y.alignment = { horizontal: 'center' };
  });
  ws.mergeCells(used, 1, used, col.bd); ws.getCell(used, 1).value = 'Chú thích: ô xanh = kế hoạch; xanh đậm = hạng mục; đỏ = mốc; cam = thực tế đã làm.'; ws.getCell(used, 1).font = { italic: true, size: 9 };
  // Vùng in: A3 ngang, vừa một trang chiều ngang, lặp dòng tiêu đề, số trang.
  ws.pageSetup = { paperSize: 8, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }, printTitlesRow: `7:${H}`, printArea: `A1:${colL(lastCol)}${used + 7}` };
  ws.headerFooter = { oddFooter: `&L&8Sổ Dự Án - mẫu ${MAU_VER}&C&8Trang &P/&N&R&8&F` };
  ws.autoFilter = { from: { row: H, column: 1 }, to: { row: H, column: NC } };
  await ws.protect('', { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true, insertRows: true, deleteRows: true, sort: true, autoFilter: true });

  /* ---- Trang Mốc & thanh toán ---- */
  if (sheets.has('moc')) {
  const mc = wb.addWorksheet('Mốc & thanh toán', { properties: { tabColor: { argb: 'FF7030A0' } }, views: [{ state: 'frozen', ySplit: 4 }] });
  const MC = [['ma', 'Mã đợt *', 9], ['loai', 'Loại (Nghiệm thu / Thanh toán / Tạm ứng / Bàn giao)', 18], ['ten', 'Nội dung đợt *', 40], ['ngay', 'Ngày theo hợp đồng', 12, 'date'],
    ['dieuKien', 'Điều kiện (mã công việc phải hoàn thành)', 22], ['pct', '% giá trị hợp đồng', 9, 'pct'], ['tien', 'Giá trị (đ)', 15, 'money'], ['hoSo', 'Hồ sơ phải nộp', 30], ['ghiChu', 'Ghi chú', 20]];
  mc.getCell('A1').value = 'CÁC MỐC NGHIỆM THU, THANH TOÁN THEO HỢP ĐỒNG'; mc.getCell('A1').font = { bold: true, size: 13 };
  guide(mc, 2, 'Cách điền: mỗi dòng một đợt. Mã đợt NT01, TT01, TU01, BG01; ghi mã này vào cột "Đợt nghiệm thu / thanh toán" ở trang Tiến độ. Ví dụ: NT01 | Nghiệm thu | Nghiệm thu phần móng | 07/03/2027 | 1.1; 1.2', 9);
  MC.forEach(([k, l, w, t], i) => { mc.getColumn(i + 1).width = w; mc.getCell(3, i + 1).value = k; mc.getCell(3, i + 1).font = { size: 8, color: { argb: 'FF9E9E9E' } };
    const c = mc.getCell(4, i + 1); c.value = l; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fill('FF7030A0'); c.alignment = { wrapText: true, vertical: 'middle' }; c.border = box;
    if (t === 'date') mc.getColumn(i + 1).numFmt = 'dd/mm/yyyy'; if (t === 'pct') mc.getColumn(i + 1).numFmt = '0.0%'; if (t === 'money') mc.getColumn(i + 1).numFmt = '#,##0'; });
  mc.getRow(3).hidden = true; mc.getRow(4).height = 45;
  (o.moc || []).forEach((m, i) => MC.forEach(([k, , , t], j) => { const c = mc.getCell(5 + i, j + 1); c.value = t === 'date' && m[k] ? toD(m[k]) : (m[k] ?? null); c.border = box; }));
  for (let r = 5; r < 65; r++) mc.getCell(r, 2).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Nghiệm thu,Thanh toán,Tạm ứng,Bàn giao"'] };
  mc.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };
  }

  /* ---- Trang Nguồn lực ---- */
  if (sheets.has('nguonluc')) {
  const nl = wb.addWorksheet('Nguồn lực', { properties: { tabColor: { argb: 'FF806000' } } });
  nl.getCell('A1').value = 'KẾ HOẠCH HUY ĐỘNG NHÂN LỰC, MÁY THIẾT BỊ (theo tháng)'; nl.getCell('A1').font = { bold: true, size: 13 };
  const months = []; for (let d = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth(), 1)); d <= t1 && months.length < 60; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) months.push(d);
  guide(nl, 2, 'Cách điền (tùy chọn): mỗi dòng một loại nhân lực hoặc máy; cột tháng ghi số lượng huy động bình quân. Ví dụ: Nhân lực | Công nhân xây dựng | người | 1.1; 1.2 | 25 | 30 | 30', 4 + Math.min(months.length, 12), 30);
  ['Loại (Nhân lực / Máy)', 'Tên, chức danh', 'Đơn vị', 'Mã công việc liên quan', ...months.map(m => `T${m.getUTCMonth() + 1}/${m.getUTCFullYear()}`)].forEach((h, i) => {
    const c = nl.getCell(3, i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fill('FF806000'); c.alignment = { wrapText: true, vertical: 'middle' }; c.border = box; nl.getColumn(i + 1).width = i < 4 ? [16, 30, 8, 14][i] : 8; });
  nl.getRow(3).height = 32;
  (o.nguonLuc || []).forEach((x, i) => [x.loai, x.ten, x.dv, x.ma, ...(x.thang || [])].forEach((v, j) => { const c = nl.getCell(4 + i, j + 1); c.value = v ?? null; c.border = box; }));
  nl.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3' };
  }

  /* ---- Trang Điều chỉnh ---- */
  if (sheets.has('dieuchinh')) {
  const dc = wb.addWorksheet('Điều chỉnh', { properties: { tabColor: { argb: 'FFC00000' } } });
  dc.getCell('A1').value = 'NHẬT KÝ ĐIỀU CHỈNH TIẾN ĐỘ'; dc.getCell('A1').font = { bold: true, size: 13 };
  guide(dc, 2, 'Cách điền: chỉ khi xin điều chỉnh tiến độ. Mỗi lần một dòng: căn cứ văn bản, lý do, nguyên nhân thuộc bên nào, mã việc ảnh hưởng, số ngày gia hạn, ngày hoàn thành mới. Sửa ngày ở trang Tiến độ rồi nhập vào phần mềm, phần mềm tạo phiếu chờ Giám đốc duyệt.', 9);
  const DC = [['lan', 'Lần', 6], ['ngay', 'Ngày', 12], ['canCu', 'Căn cứ (văn bản, số, ngày)', 30], ['lyDo', 'Lý do', 36], ['doAi', 'Nguyên nhân thuộc (Chủ đầu tư / Nhà thầu / Bất khả kháng / Khác)', 20],
    ['cv', 'Công việc ảnh hưởng (mã)', 18], ['soNgay', 'Số ngày gia hạn', 9], ['hoanThanhMoi', 'Ngày hoàn thành mới', 12], ['pheDuyet', 'Người phê duyệt', 18]];
  DC.forEach(([k, l, w], i) => { dc.getColumn(i + 1).width = w; const c = dc.getCell(4, i + 1); c.value = l; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fill('FFC00000'); c.alignment = { wrapText: true, vertical: 'middle' }; c.border = box; dc.getCell(3, i + 1).value = k; dc.getCell(3, i + 1).font = { size: 8, color: { argb: 'FF9E9E9E' } }; });
  dc.getRow(3).hidden = true; dc.getRow(4).height = 45;
  (o.dieuChinh || []).forEach((x, i) => DC.forEach(([k], j) => { const c = dc.getCell(5 + i, j + 1); c.value = /ngay|hoanThanhMoi/.test(k) && x[k] ? toD(x[k]) : (x[k] ?? null); if (/ngay|hoanThanhMoi/.test(k)) c.numFmt = 'dd/mm/yyyy'; c.border = box; }));
  }

  /* ---- Danh mục cho ô chọn ---- */
  const dm = wb.addWorksheet('Danh mục', { properties: { tabColor: { argb: 'FF7F7F7F' } } });
  [['LOAI', LOAI], ['NHOM', NHOM], ['TRANG_THAI', TRANG_THAI], ['RANG_BUOC', RANG_BUOC]].forEach(([n, list], i) => {
    dm.getCell(1, i + 1).value = n; dm.getCell(1, i + 1).font = { bold: true }; dm.getColumn(i + 1).width = 26;
    list.forEach((v, j) => { dm.getCell(2 + j, i + 1).value = v; });
    wb.definedNames.add(`'Danh mục'!$${colL(i + 1)}$2:$${colL(i + 1)}$${1 + list.length}`, `DM_${n}`);
  });

  /* ---- Trang ẩn cho phần mềm ---- */
  const me = wb.addWorksheet('_SoDuAn', { state: 'veryHidden' });
  Object.entries({ mau: MAU_VER, xuat: new Date().toISOString(), mode, ...(o.meta || {}) }).forEach(([k, v], i) => { me.getCell(i + 1, 1).value = k; me.getCell(i + 1, 2).value = String(v ?? ''); });

  wb.views = [{ activeTab: 2 }];
  return wb;
}
