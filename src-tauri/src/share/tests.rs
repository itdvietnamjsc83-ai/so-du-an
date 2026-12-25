//! Mô phỏng nhiều máy dùng chung một thư mục (thư mục tạm thay cho Google Drive).
use super::*;
use crate::license::{self, Role};
use crate::team::{Grant, Rights};

fn master() {
    let _ = license::TEST_MASTER.set([7u8; 32]);
}
fn tmp(name: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("sda-test-{}-{}", name, uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(&p).unwrap();
    p
}
struct Machine { c: Connection, me: Me, dir: PathBuf }
fn machine(name: &str, key: &str) -> Machine {
    let dir = tmp(name);
    let c = db::open(&dir.join("so-du-an.db")).unwrap();
    ensure(&c).unwrap();
    db::kv_set(&c, "data_dir", &dir.to_string_lossy()).unwrap();
    let (info, sk) = license::verify(key).unwrap();
    let me = Me { serial: info.serial, director: info.director, role: info.role.into(), name: name.into(), machine: String::new(), lic_key: key.into(), gd_sk: sk, dpub: String::new() };
    Machine { c, me, dir }
}
fn ch(coll: &str, id: &str, data: Value) -> Change { Change { coll: coll.into(), id: id.into(), data: Some(data), label: String::new() } }
fn get(m: &Machine, coll: &str, id: &str) -> Value { data_of(&m.c, coll, id) }
fn edit(m: &mut Machine, coll: &str, id: &str, f: &str, v: Value) -> Outcome {
    let mut d = get(m, coll, id);
    d[f] = v;
    local_apply(&mut m.c, &m.me, &[ch(coll, id, d)], false).unwrap()
}
fn sync(m: &mut Machine) -> PullResult { push(&m.c, &m.me).unwrap(); let r = pull(&mut m.c, &m.me).unwrap(); push(&m.c, &m.me).unwrap(); r }

#[test]
fn nhieu_may_dong_bo_duyet_khoa_xoa() {
    master();
    let gd_key = license::issue_director(&[7u8; 32], "2030-01-01", "").unwrap();
    let (tn_key, tn_serial) = license::issue_sub(&gd_key, Role::TN, "2030-01-01", "").unwrap();
    let (nv_key, _) = license::issue_sub(&gd_key, Role::NV, "2030-01-01", "").unwrap();
    let root = tmp("drive");
    let mut gd = machine("Dung", &gd_key);
    let mut tn = machine("Hung", &tn_key);
    let mut nv = machine("Lan", &nv_key);

    // Dữ liệu có sẵn trên máy Giám đốc trước khi lập nhóm, kèm một tệp đính kèm.
    std::fs::create_dir_all(gd.dir.join("files")).unwrap();
    std::fs::write(gd.dir.join("files/ab-hd.pdf"), b"%PDF hop dong").unwrap();
    local_apply(&mut gd.c, &gd.me, &[
        ch("duAnList", "D1", json!({"id": "D1", "ten": "Trường học A"})),
        ch("goiThau", "G1", json!({"id": "G1", "da": "D1", "ten": "Xây lắp", "gt": 1000, "tep": "files/ab-hd.pdf"})),
        ch("congViec", "C1", json!({"id": "C1", "gt": "G1", "ten": "Đổ móng", "tt": "Chưa", "hh": "2026-12-01"})),
    ], false).unwrap();

    assert_eq!(gd_connect(&mut gd.c, &gd.me, &root, "ITD").unwrap(), "created");
    // Máy nhân viên có dữ liệu riêng từ trước: bị thay bằng dữ liệu nhóm.
    local_apply(&mut tn.c, &tn.me, &[ch("duAnList", "X", json!({"id": "X", "ten": "rác"}))], false).unwrap();
    staff_connect(&mut tn.c, &tn.me, &root).unwrap();
    staff_connect(&mut nv.c, &nv.me, &root).unwrap();
    assert_eq!(lock_state(&tn.c, &tn.me), "wait");
    assert!(get(&tn, "duAnList", "X").is_null());

    // Giám đốc nhận hai máy vào nhóm.
    let r = sync(&mut gd);
    assert_eq!(r.accepted.len(), 2);
    sync(&mut tn);
    sync(&mut nv);
    assert_eq!(lock_state(&tn.c, &tn.me), "");
    assert_eq!(eff_role(&tn.c, &tn.me), "TN");
    assert_eq!(get(&tn, "goiThau", "G1")["ten"], "Xây lắp");
    assert_eq!(std::fs::read(tn.dir.join("files/ab-hd.pdf")).unwrap(), b"%PDF hop dong");

    // Trưởng nhóm sửa tiến độ: mặc định phải chờ Giám đốc duyệt.
    let o = edit(&mut tn, "congViec", "C1", "tt", json!("Đang làm"));
    assert_eq!((o.direct, o.proposed), (0, 1));
    assert_eq!(get(&tn, "congViec", "C1")["tt"], "Chưa");
    let ph = o.phieu.unwrap();
    // Nhân viên sửa giá trị hợp đồng kèm lý do + tài liệu: đề xuất chờ duyệt, lý do và tệp đi theo gói tới máy Giám đốc.
    std::fs::create_dir_all(nv.dir.join("files")).unwrap();
    std::fs::write(nv.dir.join("files/cd-pl1.pdf"), b"%PDF phu luc 1").unwrap();
    let mut d = get(&nv, "goiThau", "G1"); d["gt"] = json!(5);
    let o = local_apply_ex(&mut nv.c, &nv.me, &[ch("goiThau", "G1", d)], false,
        &json!({"lyDo": "Theo phụ lục 01 ký ngày 10/12", "tep": ["files/cd-pl1.pdf", "../ngoai.txt"]})).unwrap();
    assert_eq!((o.direct, o.proposed, o.denied.len()), (0, 1, 0));
    assert_eq!(get(&nv, "goiThau", "G1")["gt"], 1000);
    let ph_nv = o.phieu.clone().unwrap();
    sync(&mut nv);
    sync(&mut tn);
    sync(&mut gd);
    assert_eq!(get(&gd, "phieu", &ph)["status"], "cho");
    assert_eq!(get(&gd, "phieu", &ph_nv)["lyDo"], "Theo phụ lục 01 ký ngày 10/12");
    assert_eq!(get(&gd, "phieu", &ph_nv)["tep"], json!(["files/cd-pl1.pdf"]));
    assert_eq!(std::fs::read(gd.dir.join("files/cd-pl1.pdf")).unwrap(), b"%PDF phu luc 1");
    assert_eq!(decide(&mut gd.c, &gd.me, &ph, &[0], true, "ok").unwrap(), 1);
    sync(&mut gd);
    sync(&mut tn);
    assert_eq!(get(&tn, "congViec", "C1")["tt"], "Đang làm");
    assert_eq!(get(&tn, "phieu", &ph)["status"], "dongy");

    // Giám đốc cấp toàn quyền tiến độ cho riêng Trưởng nhóm, trong dự án D1.
    let mut rights = Rights::default();
    rights.grants.push(Grant { who: tn_serial.clone(), scope: "D1".into(), data: "tiendo".into(), lv: "n".into(), from: String::new(), to: String::new(), on: true });
    gd_save(&gd.c, &gd.me, &[], Some(rights.clone()), None, None).unwrap();
    sync(&mut tn);
    let o = edit(&mut tn, "congViec", "C1", "tt", json!("Xong"));
    assert_eq!((o.direct, o.proposed), (1, 0));
    // Hạn hoàn thành vẫn phải duyệt.
    let o = edit(&mut tn, "congViec", "C1", "hh", json!("2027-01-01"));
    assert_eq!(o.proposed, 1);
    sync(&mut tn);
    let r = sync(&mut gd);
    assert_eq!(r.late, 0);
    assert_eq!(get(&gd, "congViec", "C1")["tt"], "Xong");
    assert_eq!(get(&gd, "congViec", "C1")["hh"], "2026-12-01");

    // Hai máy cùng sửa một trường: bản sửa sau cùng thắng, ở cả hai máy.
    edit(&mut tn, "congViec", "C1", "notes", json!("TN ghi"));
    std::thread::sleep(std::time::Duration::from_millis(5));
    edit(&mut gd, "congViec", "C1", "notes", json!("GĐ ghi"));
    sync(&mut tn); sync(&mut gd); sync(&mut tn);
    assert_eq!(get(&tn, "congViec", "C1")["notes"], "GĐ ghi");
    assert_eq!(get(&gd, "congViec", "C1")["notes"], "GĐ ghi");

    // Đổi vai trò: Lan lên Trưởng nhóm.
    let nv_serial = nv.me.serial.clone();
    gd_save(&gd.c, &gd.me, &[MemberEdit { serial: nv_serial.clone(), role: "TN".into(), status: "active".into(), eff_date: String::new(), ..Default::default() }], None, None, None).unwrap();
    sync(&mut nv);
    assert_eq!(eff_role(&nv.c, &nv.me), "TN");

    // Khóa máy Hùng. Hùng chưa nhận được lệnh khóa, vẫn sửa: máy Giám đốc chuyển thành phiếu sửa muộn.
    gd_save(&gd.c, &gd.me, &[MemberEdit { serial: tn_serial.clone(), role: "TN".into(), status: "lock".into(), eff_date: String::new(), ..Default::default() }], None, None, None).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(5));
    edit(&mut tn, "congViec", "C1", "tt", json!("Làm lại"));
    push(&tn.c, &tn.me).unwrap();
    let r = sync(&mut gd);
    assert_eq!(r.late, 1);
    assert_eq!(get(&gd, "congViec", "C1")["tt"], "Xong");
    let late = db::all_records(&gd.c).unwrap().into_iter().find(|r| r.coll == "phieu" && r.data["kind"] == "late").unwrap();
    decide(&mut gd.c, &gd.me, &late.id, &[], false, "không nhận").unwrap();
    sync(&mut gd);
    pull(&mut tn.c, &tn.me).unwrap();
    assert_eq!(lock_state(&tn.c, &tn.me), "lock");
    pull(&mut nv.c, &nv.me).unwrap();
    assert_eq!(get(&nv, "congViec", "C1")["tt"], "Xong");

    // Xóa máy Hùng: dữ liệu trên máy bị xóa sạch, khóa nhóm được thay.
    gd_save(&gd.c, &gd.me, &[MemberEdit { serial: tn_serial.clone(), role: "TN".into(), status: "off".into(), eff_date: String::new(), ..Default::default() }], None, None, None).unwrap();
    let r = pull(&mut tn.c, &tn.me).unwrap();
    assert_eq!(r.lock, "off");
    assert_eq!(lock_state(&tn.c, &tn.me), "off");
    assert!(db::all_records(&tn.c).unwrap().is_empty());
    assert!(!tn.dir.join("files/ab-hd.pdf").exists());
    assert_eq!(team_now(&gd.c).unwrap().keyver, 2);
    // Lan vẫn làm việc bình thường với khóa mới.
    edit(&mut gd, "duAnList", "D1", "ten", json!("Trường học A mở rộng"));
    sync(&mut gd); sync(&mut nv);
    assert_eq!(get(&nv, "duAnList", "D1")["ten"], "Trường học A mở rộng");

    // Máy Giám đốc cài lại, kết nối lại thư mục cũ: lấy lại toàn bộ dữ liệu.
    let mut gd2 = machine("Dung", &gd_key);
    assert_eq!(gd_connect(&mut gd2.c, &gd2.me, &root, "ITD").unwrap(), "reconnect");
    assert_eq!(get(&gd2, "duAnList", "D1")["ten"], "Trường học A mở rộng");
    assert_eq!(get(&gd2, "congViec", "C1")["tt"], "Xong");

    for m in [&gd, &tn, &nv, &gd2] { let _ = std::fs::remove_dir_all(&m.dir); }
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn an_truong_tai_chinh_voi_nhan_vien() {
    master();
    let gd_key = license::issue_director(&[7u8; 32], "2030-01-01", "").unwrap();
    let (nv_key, _) = license::issue_sub(&gd_key, Role::NV, "2030-01-01", "").unwrap();
    let root = tmp("drive2");
    let mut gd = machine("Dung", &gd_key);
    let mut nv = machine("Lan", &nv_key);
    local_apply(&mut gd.c, &gd.me, &[ch("goiThau", "G1", json!({"id": "G1", "da": "D1", "ten": "Xây lắp", "gt": 1000}))], false).unwrap();
    gd_connect(&mut gd.c, &gd.me, &root, "ITD").unwrap();
    staff_connect(&mut nv.c, &nv.me, &root).unwrap();
    sync(&mut gd);
    let mut rights = Rights::default();
    rights.grants.push(Grant { who: "NV".into(), scope: "all".into(), data: "tc".into(), lv: "h".into(), from: String::new(), to: String::new(), on: true });
    gd_save(&gd.c, &gd.me, &[], Some(rights), None, None).unwrap();
    sync(&mut nv);
    let mut all = db::load_all(&nv.c).unwrap();
    visible(&nv.c, &nv.me, &mut all);
    let g = &all["goiThau"][0];
    assert_eq!(g["ten"], "Xây lắp");
    assert!(g.get("gt").is_none());
    // Lưu bản ghi thiếu trường bị ẩn không làm mất trường đó.
    let o = local_apply(&mut nv.c, &nv.me, &[ch("goiThau", "G1", g.clone())], false).unwrap();
    assert_eq!((o.direct, o.proposed, o.denied.len()), (0, 0, 0));
    assert_eq!(get(&nv, "goiThau", "G1")["gt"], 1000);
    let _ = std::fs::remove_dir_all(&gd.dir); let _ = std::fs::remove_dir_all(&nv.dir); let _ = std::fs::remove_dir_all(&root);
}

fn person(gd: &Machine, name: &str, role: &str, all_da: bool, projects: &[&str]) -> String {
    gd_save(&gd.c, &gd.me, &[MemberEdit { name: Some(name.into()), role: role.into(), status: "active".into(), all_da: Some(all_da),
        projects: Some(projects.iter().map(|x| x.to_string()).collect()), ..Default::default() }], None, None, None).unwrap();
    team_now(&gd.c).unwrap().by_name(name).unwrap().serial.clone()
}
fn keyless(name: &str) -> Machine {
    let dir = tmp(name);
    let c = db::open(&dir.join("so-du-an.db")).unwrap();
    ensure(&c).unwrap();
    db::kv_set(&c, "data_dir", &dir.to_string_lossy()).unwrap();
    Machine { c, me: Me::default(), dir }
}

#[test]
fn nhan_vien_vao_bang_ho_ten_kich_hoat_du_an_va_xoa_toan_nhom() {
    master();
    let gd_key = license::issue_director(&[7u8; 32], "2030-01-01", "").unwrap();
    let root = tmp("drive3");
    let mut gd = machine("Dung", &gd_key);
    local_apply(&mut gd.c, &gd.me, &[
        ch("duAnList", "D1", json!({"id": "D1", "ten": "Trường A"})),
        ch("duAnList", "D2", json!({"id": "D2", "ten": "Bệnh viện B"})),
        ch("goiThau", "G1", json!({"id": "G1", "da": "D1", "ten": "Xây lắp A"})),
        ch("goiThau", "G2", json!({"id": "G2", "da": "D2", "ten": "Xây lắp B"})),
        ch("congViec", "C2", json!({"id": "C2", "gt": "G2", "ten": "Móng B"})),
    ], false).unwrap();
    gd_connect(&mut gd.c, &gd.me, &root, "ITD").unwrap();
    // Giám đốc lập danh sách nhân sự trước: Hùng chỉ được giao dự án D1.
    let hung = person(&gd, "Nguyễn Văn Hùng", "NV", false, &["D1"]);
    sync(&mut gd);

    // Nhập sai tên (thiếu dấu): không vào được.
    let mut nv = keyless("Hung");
    let err = staff_join_name(&mut nv.c, &root, "Nguyen Van Hung", "AAAA-BBBB").unwrap_err();
    assert!(err.contains("không có trong danh sách"));
    // Đúng tên (khác hoa thường, thừa khoảng trắng): gửi yêu cầu, chờ Giám đốc xác nhận máy.
    nv.me = staff_join_name(&mut nv.c, &root, "  nguyễn văn  HÙNG ", "AAAA-BBBB").unwrap();
    assert_eq!(nv.me.serial, hung);
    assert_eq!(lock_state(&nv.c, &nv.me), "wait");
    let r = sync(&mut gd);
    assert_eq!(r.hellos, 1);
    let w = kvj(&gd.c, "hello_wait");
    let ed = w[0]["ed_pub"].as_str().unwrap().to_string();
    gd_confirm(&gd.c, &gd.me, &hung, &ed, true).unwrap();
    assert!(act_issue(&gd.c, &gd.me, None).unwrap().is_some());
    sync(&mut gd);
    sync(&mut nv);
    assert_eq!(lock_state(&nv.c, &nv.me), "");
    assert_eq!(eff_role(&nv.c, &nv.me), "NV");
    // Chỉ thấy dự án được giao; dữ liệu dự án D2 không có trên máy.
    let mut all = db::load_all(&nv.c).unwrap();
    visible(&nv.c, &nv.me, &mut all);
    assert_eq!(all["duAnList"].as_array().unwrap().len(), 1);
    assert!(get(&nv, "goiThau", "G2").is_null());
    assert!(get(&nv, "congViec", "C2").is_null());
    assert_eq!(get(&nv, "goiThau", "G1")["ten"], "Xây lắp A");

    // Mọi sửa của nhân viên, kể cả thông tin đơn vị, đều chờ duyệt.
    let o = edit(&mut nv, "goiThau", "G1", "ten", json!("Xây lắp A1"));
    assert_eq!((o.direct, o.proposed), (0, 1));

    // Giao thêm dự án D2: máy nhân viên đọc lại và có dữ liệu D2.
    gd_save(&gd.c, &gd.me, &[MemberEdit { serial: hung.clone(), role: "NV".into(), status: "active".into(), projects: Some(vec!["D1".into(), "D2".into()]), ..Default::default() }], None, None, None).unwrap();
    sync(&mut nv);
    assert_eq!(get(&nv, "congViec", "C2")["ten"], "Móng B");
    // Thu hồi D2: dữ liệu D2 bị xóa khỏi máy.
    gd_save(&gd.c, &gd.me, &[MemberEdit { serial: hung.clone(), role: "NV".into(), status: "active".into(), projects: Some(vec!["D1".into()]), ..Default::default() }], None, None, None).unwrap();
    sync(&mut nv);
    assert!(get(&nv, "goiThau", "G2").is_null());

    // Hết hạn lệnh kích hoạt (giả lập: lệnh đã quá hạn): tự khóa.
    let mut a = kvj(&nv.c, "act");
    let keep = a.clone();
    a["until"] = json!(now_ms() - 1);
    kvs(&nv.c, "act", &a).unwrap();
    assert_eq!(lock_state(&nv.c, &nv.me), "lease");
    kvs(&nv.c, "act", &keep).unwrap();
    // Chỉnh đồng hồ lùi: khóa.
    db::kv_set(&nv.c, "max_now", &(now_ms() + 3_600_000).to_string()).unwrap();
    assert_eq!(lock_state(&nv.c, &nv.me), "clock");
    db::kv_set(&nv.c, "max_now", "0").unwrap();
    assert_eq!(lock_state(&nv.c, &nv.me), "");

    // Lệnh xóa dữ liệu toàn nhóm, có hiệu lực ngay (độ trễ 0 cho bài thử), giữ dữ liệu máy Giám đốc.
    gd_wipe(&gd.c, &gd.me, false, false, 0).unwrap();
    sync(&mut gd);
    let r = sync(&mut nv);
    assert!(r.wiped);
    assert!(get(&nv, "goiThau", "G1").is_null());
    assert_eq!(get(&gd, "goiThau", "G1")["ten"], "Xây lắp A");
    // Đọc lại không nạp lại dữ liệu cũ.
    sync(&mut nv);
    assert!(get(&nv, "goiThau", "G1").is_null());
    // Giám đốc gửi lại dữ liệu: nhân viên có lại (chỉ dự án được giao).
    std::thread::sleep(std::time::Duration::from_millis(5));
    republish_all(&mut gd.c, &gd.me, "gửi lại").unwrap();
    sync(&mut nv);
    assert_eq!(get(&nv, "goiThau", "G1")["ten"], "Xây lắp A");
    assert!(get(&nv, "goiThau", "G2").is_null());

    // Giám đốc gắn tên Hùng sang máy mới: máy cũ tự xóa dữ liệu.
    let mut nv2 = keyless("Hung2");
    nv2.me = staff_join_name(&mut nv2.c, &root, "Nguyễn Văn Hùng", "CCCC-DDDD").unwrap();
    sync(&mut gd);
    let w = kvj(&gd.c, "hello_wait");
    let ed2 = w.as_array().unwrap().iter().find(|x| x["machine"] == "CCCC-DDDD").unwrap()["ed_pub"].as_str().unwrap().to_string();
    gd_confirm(&gd.c, &gd.me, &hung, &ed2, true).unwrap();
    sync(&mut gd);
    let r = sync(&mut nv);
    assert_eq!(r.lock, "off");
    sync(&mut nv2);
    assert_eq!(lock_state(&nv2.c, &nv2.me), "");
    assert_eq!(get(&nv2, "goiThau", "G1")["ten"], "Xây lắp A");

    for m in [&gd, &nv, &nv2] { let _ = std::fs::remove_dir_all(&m.dir); }
    let _ = std::fs::remove_dir_all(&root);
}

/// Nhân viên vào nhóm bằng họ tên và được Giám đốc xác nhận máy.
fn join(gd: &mut Machine, root: &Path, name: &str, all_da: bool, projects: &[&str]) -> Machine {
    let serial = person(gd, name, "NV", all_da, projects);
    let mut m = keyless(name);
    m.me = staff_join_name(&mut m.c, root, name, "MAY-THU").unwrap();
    sync(gd);
    let w = kvj(&gd.c, "hello_wait");
    let ed = w.as_array().unwrap().iter().find(|h| h["serial"] == json!(serial)).unwrap()["ed_pub"].as_str().unwrap().to_string();
    gd_confirm(&gd.c, &gd.me, &serial, &ed, true).unwrap();
    act_issue(&gd.c, &gd.me, None).unwrap();
    sync(gd);
    sync(&mut m);
    assert_eq!(lock_state(&m.c, &m.me), "");
    m
}
fn health(gd: &Machine, who: &Machine) -> (String, String) {
    let h = kvj(&gd.c, "health");
    let x = &h[&who.me.serial];
    (x["st"].as_str().unwrap_or("").to_string(), x["txt"].as_str().unwrap_or("").to_string())
}
fn waiting(m: &Machine) -> i64 { m.c.query_row("SELECT COUNT(*) FROM waitq", [], |r| r.get(0)).unwrap() }
fn age_waitq(m: &Machine) { m.c.execute("UPDATE waitq SET since = since - 3600000", []).unwrap(); }

#[test]
fn ban_tin_hai_tep_gui_lai_ban_day_du_va_cai_dat_tu_giam_doc() {
    master();
    let gd_key = license::issue_director(&[7u8; 32], "2030-01-01", "").unwrap();
    let root = tmp("drive4");
    let mut gd = machine("Dung", &gd_key);
    local_apply(&mut gd.c, &gd.me, &[
        ch("duAnList", "D1", json!({"id": "D1", "ten": "Trường A"})),
        ch("duAnList", "D2", json!({"id": "D2", "ten": "Bệnh viện B"})),
        ch("goiThau", "G1", json!({"id": "G1", "da": "D1", "ten": "Xây lắp A", "gt": 100})),
        ch("goiThau", "G2", json!({"id": "G2", "da": "D2", "ten": "Xây lắp B"})),
    ], false).unwrap();
    gd_connect(&mut gd.c, &gd.me, &root, "ITD").unwrap();
    let gdir = dir_may(&root, &gd.me.serial);
    assert!(gdir.join("00000001.tin").exists() && gdir.join("00000001.sdp").exists() && gdir.join("muc.json").exists());
    let mut lan = join(&mut gd, &root, "Lê Thị Lan", true, &[]);
    let mut hung = join(&mut gd, &root, "Nguyễn Văn Hùng", false, &["D1"]);
    assert_eq!(get(&lan, "goiThau", "G2")["ten"], "Xây lắp B");
    assert!(get(&hung, "goiThau", "G2").is_null());

    // Máy nhân viên báo tình trạng, máy Giám đốc so dấu vân tay: đủ dữ liệu.
    sync(&mut lan); sync(&mut hung); sync(&mut gd);
    assert_eq!(health(&gd, &lan).0, "du", "{:?}", health(&gd, &lan));
    assert_eq!(health(&gd, &hung).0, "du", "{:?}", health(&gd, &hung));

    // Tệp tín hiệu về trước, tệp dữ liệu chưa về: chờ, không đọc dở.
    edit(&mut gd, "duAnList", "D1", "ten", json!("Trường A1"));
    push(&gd.c, &gd.me).unwrap();
    let seq: i64 = kv(&gd.c, "pkseq").unwrap().parse().unwrap();
    let sdp = gdir.join(format!("{seq:08}.sdp"));
    let keep = std::fs::read(&sdp).unwrap();
    std::fs::remove_file(&sdp).unwrap();
    sync(&mut lan);
    assert_eq!(get(&lan, "duAnList", "D1")["ten"], "Trường A");
    assert_eq!(waiting(&lan), 1);
    // Tệp dữ liệu là bản cũ / khác: không khớp mã băm, vẫn chờ.
    std::fs::write(&sdp, br#"{"v":2,"s":"x"}"#).unwrap();
    sync(&mut lan);
    assert_eq!(get(&lan, "duAnList", "D1")["ten"], "Trường A");
    // Đủ hai tệp khớp nhau: đọc vào.
    std::fs::write(&sdp, &keep).unwrap();
    sync(&mut lan);
    assert_eq!(get(&lan, "duAnList", "D1")["ten"], "Trường A1");
    assert_eq!(waiting(&lan), 0);

    // Gói ở giữa bị xóa mất cả hai tệp: gói sau vẫn đọc, gói mất được báo về và máy gửi ghi lại.
    edit(&mut gd, "goiThau", "G1", "ten", json!("Xây lắp A2"));
    push(&gd.c, &gd.me).unwrap();
    let mid: i64 = kv(&gd.c, "pkseq").unwrap().parse().unwrap();
    edit(&mut gd, "goiThau", "G1", "gt", json!(200));
    push(&gd.c, &gd.me).unwrap();
    for ext in ["tin", "sdp"] { std::fs::remove_file(gdir.join(format!("{mid:08}.{ext}"))).unwrap(); }
    sync(&mut lan);
    assert_eq!(get(&lan, "goiThau", "G1")["gt"], 200);
    assert_eq!(get(&lan, "goiThau", "G1")["ten"], "Xây lắp A1".replace("A1", "A"));
    assert_eq!(waiting(&lan), 1);
    age_waitq(&lan);
    let r = sync(&mut lan);
    assert!(r.errors.iter().any(|x| x.contains("yêu cầu gửi lại")), "{:?}", r.errors);
    let r = sync(&mut gd);
    assert_eq!(r.resent, 1);
    assert_eq!(health(&gd, &lan).0, "loi");
    sync(&mut lan);
    assert_eq!(get(&lan, "goiThau", "G1")["ten"], "Xây lắp A2");
    assert_eq!(waiting(&lan), 0);

    // Gói chỉ có dữ liệu dự án D2: máy Hùng (chỉ giao D1) đọc tệp tín hiệu là bỏ qua, không cần tệp dữ liệu.
    edit(&mut gd, "goiThau", "G2", "ten", json!("Xây lắp B1"));
    push(&gd.c, &gd.me).unwrap();
    let s2: i64 = kv(&gd.c, "pkseq").unwrap().parse().unwrap();
    let p2 = gdir.join(format!("{s2:08}.sdp"));
    let k2 = std::fs::read(&p2).unwrap();
    std::fs::remove_file(&p2).unwrap();
    sync(&mut hung);
    assert_eq!(waiting(&hung), 0);
    sync(&mut lan);
    assert_eq!(waiting(&lan), 1);
    std::fs::write(&p2, &k2).unwrap();
    sync(&mut lan);
    assert_eq!(get(&lan, "goiThau", "G2")["ten"], "Xây lắp B1");

    // Gói quá 7 ngày tự xóa (máy Giám đốc chỉ xóa gói của mình, luôn giữ gói mới nhất).
    gd.c.execute("UPDATE sent SET at = at - 8 * 86400000", []).unwrap();
    db::kv_set(&gd.c, "last_purge", "0").unwrap();
    sync(&mut gd);
    let left: Vec<_> = std::fs::read_dir(&gdir).unwrap().flatten().map(|x| x.file_name().to_string_lossy().to_string()).filter(|n| n.ends_with(".sdp")).collect();
    assert_eq!(left.len(), 1, "{left:?}");

    // Máy mới (hoặc nghỉ phép dài ngày): gói cũ đã xóa nên tự xin bản đầy đủ; máy Giám đốc gửi riêng cho máy đó.
    let mut mai = join(&mut gd, &root, "Trần Thị Mai", true, &[]);
    assert!(kvj(&mai.c, "need_full")["req"].is_string());
    let before_lan: i64 = lan.c.query_row("SELECT COUNT(*) FROM flog", [], |r| r.get(0)).unwrap();
    sync(&mut gd);
    assert_eq!(health(&gd, &mai).0, "cu");
    let r = sync(&mut mai);
    assert!(r.full);
    assert_eq!(get(&mai, "goiThau", "G1")["ten"], "Xây lắp A2");
    assert_eq!(get(&mai, "goiThau", "G1")["gt"], 200);
    assert_eq!(get(&mai, "goiThau", "G2")["ten"], "Xây lắp B1");
    assert!(kvj(&mai.c, "need_full").is_null());
    // Máy khác bỏ qua bản đầy đủ không gửi cho mình.
    sync(&mut lan);
    let after_lan: i64 = lan.c.query_row("SELECT COUNT(*) FROM flog", [], |r| r.get(0)).unwrap();
    assert_eq!(before_lan, after_lan);
    sync(&mut mai); sync(&mut lan); sync(&mut gd);
    assert_eq!(health(&gd, &mai).0, "du", "{:?}", health(&gd, &mai));

    // Dữ liệu trên máy nhân viên bị lệch (thừa bản ghi): máy Giám đốc phát hiện và gửi bản đầy đủ, máy nhân viên gỡ bản thừa.
    db::put_raw(&lan.c, &db::Rec { coll: "duAnList".into(), id: "RAC".into(), data: json!({"id": "RAC", "ten": "rác"}), updated_at: String::new(), updated_by: String::new(), deleted: false }).unwrap();
    lan.c.execute("INSERT INTO fclock(coll,id,f,t,m) VALUES('duAnList','RAC','ten',5,'khac')", []).unwrap();
    sync(&mut lan); sync(&mut gd);
    let (st, txt) = health(&gd, &lan);
    assert_eq!(st, "lech", "{txt}");
    assert!(txt.contains("thừa 1"), "{txt}");
    sync(&mut lan);
    assert!(get(&lan, "duAnList", "RAC").is_null());
    sync(&mut lan); sync(&mut gd);
    assert_eq!(health(&gd, &lan).0, "du", "{:?}", health(&gd, &lan));

    // Cài đặt đồng bộ do Giám đốc đặt, máy nhân viên tự áp dụng; chế độ thủ công giữ bản tin đến khi bấm Phát ngay.
    gd_sync_cfg(&gd.c, &gd.me, team::SyncCfg { every_min: 5, keep_days: 10, wait_min: 15, gd_auto: false, auto_full: true }).unwrap();
    sync(&mut lan);
    assert_eq!(team_now(&lan.c).unwrap().sync.every_min, 5);
    edit(&mut gd, "duAnList", "D2", "ten", json!("Bệnh viện B2"));
    let top0 = kv(&gd.c, "pkseq");
    sync(&mut gd);
    assert_eq!(kv(&gd.c, "pkseq"), top0);
    sync(&mut lan);
    assert_eq!(get(&lan, "duAnList", "D2")["ten"], "Bệnh viện B");
    publish_now(&mut gd.c, &gd.me).unwrap();
    sync(&mut lan);
    assert_eq!(get(&lan, "duAnList", "D2")["ten"], "Bệnh viện B2");
    let _ = (&mut hung, &mut mai);
}

#[test]
fn uy_quyen_truong_nhom_duyet_thay_giam_doc() {
    master();
    let gd_key = license::issue_director(&[7u8; 32], "2030-01-01", "").unwrap();
    let (tn_key, tn_serial) = license::issue_sub(&gd_key, Role::TN, "2030-01-01", "").unwrap();
    let (nv_key, _) = license::issue_sub(&gd_key, Role::NV, "2030-01-01", "").unwrap();
    let root = tmp("drive-uq");
    let mut gd = machine("Dung", &gd_key);
    let mut tn = machine("Lan", &tn_key);
    let mut nv = machine("Hung", &nv_key);
    local_apply(&mut gd.c, &gd.me, &[
        ch("duAnList", "D1", json!({"id": "D1", "ten": "Trường học A"})),
        ch("duAnList", "D2", json!({"id": "D2", "ten": "Bệnh viện B"})),
        ch("goiThau", "G1", json!({"id": "G1", "da": "D1", "ma": "XL02", "ten": "Xây lắp"})),
        ch("goiThau", "G2", json!({"id": "G2", "da": "D2", "ma": "XL09", "ten": "Khác"})),
        ch("congViec", "C1", json!({"id": "C1", "gt": "G1", "ten": "Đổ móng", "tt": "Đang làm"})),
        ch("congViec", "C9", json!({"id": "C9", "gt": "G2", "ten": "Sơn", "tt": "Chưa"})),
    ], false).unwrap();
    assert_eq!(gd_connect(&mut gd.c, &gd.me, &root, "ITD").unwrap(), "created");
    staff_connect(&mut tn.c, &tn.me, &root).unwrap();
    staff_connect(&mut nv.c, &nv.me, &root).unwrap();
    sync(&mut gd); sync(&mut tn); sync(&mut nv);
    // Cả hai đều được giao cả hai dự án (mặc định all_da), Lan là TN.
    gd_save(&gd.c, &gd.me, &[MemberEdit { serial: tn_serial.clone(), role: "TN".into(), status: "active".into(), eff_date: String::new(), ..Default::default() }], None, None, None).unwrap();
    // Ủy quyền duyệt cho Lan trong dự án D1.
    let mut rights = Rights::default();
    rights.grants.push(Grant { who: tn_serial.clone(), scope: "D1".into(), data: "duyet".into(), lv: "n".into(), from: String::new(), to: String::new(), on: true });
    gd_save(&gd.c, &gd.me, &[], Some(rights), None, None).unwrap();
    sync(&mut gd); sync(&mut tn); sync(&mut nv);

    // Nhân viên đề xuất sửa ở cả hai dự án.
    let o1 = edit(&mut nv, "congViec", "C1", "tt", json!("Hoàn thành"));
    let ph1 = o1.phieu.unwrap();
    let o2 = edit(&mut nv, "congViec", "C9", "tt", json!("Đang làm"));
    let ph2 = o2.phieu.unwrap();
    sync(&mut nv); sync(&mut tn);

    // Máy Lan nhận được phiếu D1; Lan không tự duyệt phiếu của mình và không duyệt được phiếu D2.
    assert_eq!(data_of(&tn.c, "phieu", &ph1)["status"], "cho");
    assert!(decide(&mut tn.c, &tn.me, &ph2, &[0], true, "").unwrap_err().contains("ủy quyền"));
    let own = edit(&mut tn, "congViec", "C1", "ghiChu", json!("note")); // TN tạo phiếu của mình (nhóm tiendo mức d)
    if let Some(own_ph) = own.phieu { assert!(decide(&mut tn.c, &tn.me, &own_ph, &[0], true, "").unwrap_err().contains("của mình")); }

    // Lan duyệt phiếu D1 thay Giám đốc.
    assert_eq!(decide(&mut tn.c, &tn.me, &ph1, &[0], true, "ok").unwrap(), 1);
    assert_eq!(data_of(&tn.c, "congViec", "C1")["tt"], "Hoàn thành");
    sync(&mut tn);
    let r = sync(&mut gd);
    assert_eq!(r.late, 0, "máy Giám đốc không được coi duyệt thay là sửa vượt quyền");
    assert_eq!(data_of(&gd.c, "congViec", "C1")["tt"], "Hoàn thành");
    assert_eq!(data_of(&gd.c, "phieu", &ph1)["status"], "dongy");
    sync(&mut nv);
    assert_eq!(data_of(&nv.c, "congViec", "C1")["tt"], "Hoàn thành");
    assert_eq!(data_of(&nv.c, "phieu", &ph1)["status"], "dongy");
    // Phiếu D2 vẫn chờ Giám đốc.
    assert_eq!(data_of(&gd.c, "phieu", &ph2)["status"], "cho");
    assert_eq!(decide(&mut gd.c, &gd.me, &ph2, &[0], true, "").unwrap(), 1);

    // Máy không được ủy quyền (NV) không duyệt được gì.
    let o3 = edit(&mut tn, "congViec", "C1", "tt", json!("Nghiệm thu"));
    if let Some(p3) = o3.phieu {
        sync(&mut tn); sync(&mut nv);
        assert!(decide(&mut nv.c, &nv.me, &p3, &[0], true, "").is_err());
    }
}
