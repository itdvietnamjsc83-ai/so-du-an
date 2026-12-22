//! Bản tin đồng bộ hai tệp (0.3.1).
//!
//! Mỗi gói gồm hai tệp cùng số thứ tự trong thư mục riêng của máy gửi:
//!   NNNNNNNN.tin  tệp tín hiệu, rất nhẹ, đồng bộ trước: máy gửi, số gói, thời điểm, ngày, loại gói,
//!                 gửi riêng cho máy nào, tên, cỡ và mã băm SHA-256 của tệp dữ liệu, dự án liên quan.
//!   NNNNNNNN.sdp  tệp dữ liệu đã mã hóa và ký.
//! Chỉ khi có đủ hai tệp và mã băm khớp nhau thì gói mới được đọc vào phần mềm.
//! Thiếu một tệp, tệp lệch (đang tải dở, bản cũ), hoặc mất gói ở giữa: chờ một thời gian
//! (Giám đốc đặt, mặc định 30 phút), quá hạn thì báo đỏ và ghi yêu cầu gửi lại vào báo cáo tình trạng.
//!   muc.json        danh mục gói máy đó còn giữ (từ số nào đến số nào), có chữ ký.
//!   trangthai.json  báo cáo tình trạng của máy: đã đọc đến gói nào của từng máy, gói thiếu cần gửi lại,
//!                   có cần bản đầy đủ không, dấu vân tay dữ liệu để máy Giám đốc so đủ/thiếu/thừa.
//! Gói cũ hơn số ngày Giám đốc đặt (mặc định 7) tự xóa. Máy nào dữ liệu quá cũ (nghỉ phép dài ngày,
//! máy mới) thì báo về; máy Giám đốc gửi một "bản đầy đủ" mã hóa riêng cho đúng máy đó, máy khác bỏ qua.
use super::*;
use ed25519_dalek::VerifyingKey;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

pub fn sha_hex(b: &[u8]) -> String { team::hex(&Sha256::digest(b)) }
fn tin_name(seq: i64) -> String { format!("{seq:08}.tin") }
fn sdp_name(seq: i64) -> String { format!("{seq:08}.sdp") }
fn idx_path(root: &Path, serial: &str) -> PathBuf { dir_may(root, serial).join("muc.json") }
fn report_path(root: &Path, serial: &str) -> PathBuf { dir_may(root, serial).join("trangthai.json") }
const DAY: i64 = 86_400_000;

/// Số gói tiếp theo của máy này.
pub(super) fn next_seq(c: &Connection, root: &Path, me: &Me) -> i64 {
    kv(c, "pkseq").and_then(|s| s.parse().ok()).unwrap_or(0).max(max_seq_in(&dir_may(root, &me.serial))) + 1
}

/// Các số gói có trong một thư mục máy (theo tên tệp .tin hoặc .sdp).
fn seqs_in(d: &Path) -> BTreeSet<i64> {
    std::fs::read_dir(d).map(|it| it.flatten().filter_map(|x| {
        let n = x.file_name().to_string_lossy().to_string();
        n.strip_suffix(".sdp").or_else(|| n.strip_suffix(".tin")).filter(|v| v.len() == 8).and_then(|v| v.parse::<i64>().ok())
    }).collect()).unwrap_or_default()
}

/// Đọc tệp có chữ ký. None: chưa có tệp hoặc đang tải dở. Some(Err): sai chữ ký.
fn read_signed(p: &Path, pk: &VerifyingKey) -> Option<Result<Value, ()>> {
    let b = std::fs::read(p).ok()?;
    let doc: Value = serde_json::from_slice(&b).ok()?;
    Some(team::verify_doc(pk, &doc).map_err(|_| ()))
}

/// Ghi một gói: tệp tín hiệu trước, tệp dữ liệu sau; cất bản sao để gửi lại khi máy khác báo thiếu.
pub(super) fn write_pair(c: &Connection, me: &Me, root: &Path, seq: i64, kind: &str, to: &str, sdp: &Value, n_ops: usize, da: Vec<String>) -> R<()> {
    let bytes = sdp.to_string().into_bytes();
    let now = now_ms();
    let body = json!({"app": "so-du-an", "v": 2, "s": me.serial, "seq": seq, "at": now, "day": team::today_str(), "kind": kind, "to": to,
        "file": sdp_name(seq), "size": bytes.len(), "sha": sha_hex(&bytes), "n": n_ops, "da": da});
    let tin = team::sign_doc(&signer(c, me)?, &body).to_string();
    let d = dir_may(root, &me.serial);
    write_atomic(&d.join(tin_name(seq)), tin.as_bytes())?;
    write_atomic(&d.join(sdp_name(seq)), &bytes)?;
    c.execute("INSERT OR REPLACE INTO sent(seq,at,kind,tin,sdp) VALUES(?1,?2,?3,?4,?5)",
        params![seq, now, kind, tin, String::from_utf8(bytes).unwrap_or_default()]).map_err(e)?;
    db::kv_set(c, "pkseq", &seq.to_string()).map_err(e)?;
    c.execute("INSERT INTO seen(serial,seq) VALUES(?1,?2) ON CONFLICT(serial) DO UPDATE SET seq=MAX(seq, excluded.seq)", params![me.serial, seq]).map_err(e)?;
    write_index(c, me, root)
}

/// Danh mục gói máy này còn giữ trong thư mục dùng chung.
fn write_index(c: &Connection, me: &Me, root: &Path) -> R<()> {
    let s = seqs_in(&dir_may(root, &me.serial));
    let top: i64 = kv(c, "pkseq").and_then(|x| x.parse().ok()).unwrap_or(0).max(s.last().copied().unwrap_or(0));
    let from = s.first().copied().unwrap_or(top + 1);
    let body = json!({"s": me.serial, "from": from, "to": top, "at": now_ms()});
    write_atomic(&idx_path(root, &me.serial), team::sign_doc(&signer(c, me)?, &body).to_string().as_bytes())
}

/// Dự án liên quan của các thay đổi (để máy không được giao dự án đó bỏ qua cả gói). "*" = dữ liệu chung.
pub(super) fn da_of_ops(c: &Connection, ops: &[Value]) -> Vec<String> {
    let mut out = BTreeSet::new();
    for o in ops {
        let Ok(op) = serde_json::from_value::<Op>(o.clone()) else { out.insert("*".to_string()); continue };
        if !SCOPED.contains(&op.coll.as_str()) { out.insert("*".into()); continue; }
        let mut d = data_of(c, &op.coll, &op.id);
        if !d.is_object() { d = json!({}); }
        for (k, v) in &op.f { if k != "_del" { d[k] = v.clone(); } }
        let sc = scope_of(c, &op.coll, &op.id, &d);
        out.insert(if sc.da.is_empty() { "*".into() } else { sc.da });
    }
    out.into_iter().collect()
}

/* ---------------- đọc thư mục của một máy ---------------- */

pub(super) struct Ctx<'a> { pub hist: &'a [Team], pub latest: &'a Team, pub ring: &'a Ring, pub epoch: i64, pub gd_keeps: bool }

enum St { Ready(Value), Skip, Wait(String), Bad(String) }

fn mark_got(c: &Connection, serial: &str, seq: i64) -> R<()> {
    c.execute("INSERT OR IGNORE INTO got(serial,seq) VALUES(?1,?2)", params![serial, seq]).map_err(e)?;
    c.execute("DELETE FROM waitq WHERE serial=?1 AND seq=?2", params![serial, seq]).map_err(e)?;
    Ok(())
}
fn note_bad(c: &Connection, why: &str) {
    let mut v = kvj(c, "tin_bad").as_array().cloned().unwrap_or_default();
    v.push(json!({"at": now_ms(), "why": why}));
    let n = v.len();
    if n > 20 { v.drain(0..n - 20); }
    let _ = kvs(c, "tin_bad", &json!(v));
}
pub(super) fn member_name(t: &Team, serial: &str) -> String {
    if serial == t.director { return "Giám đốc".into(); }
    t.member(serial).map(|m| m.name.clone()).unwrap_or_else(|| serial.to_string())
}

/// Máy nhân viên chỉ được giao một số dự án: gói chỉ chứa dữ liệu dự án khác thì bỏ qua cả gói.
fn skip_by_da(c: &Connection, me: &Me, da: &Value) -> bool {
    if me.is_gd() { return false; }
    let Some(m) = my_member(c, me) else { return false };
    if m.all_da { return false; }
    let Some(a) = da.as_array() else { return false };
    if a.is_empty() { return false; }
    !a.iter().filter_map(|x| x.as_str()).any(|x| x == "*" || m.sees(x))
}

pub(super) fn read_folder(c: &mut Connection, me: &Me, root: &Path, serial: &str, pk: &VerifyingKey, x: &Ctx, res: &mut PullResult, need: &mut HashSet<String>) -> R<()> {
    let d = dir_may(root, serial);
    let now = now_ms();
    let wait_ms = x.latest.sync.wait_min.max(1) as i64 * 60_000;
    let mut seen: i64 = c.query_row("SELECT seq FROM seen WHERE serial=?1", [serial], |r| r.get(0)).optional().map_err(e)?.unwrap_or(0);
    let files = seqs_in(&d);
    let idx = read_signed(&idx_path(root, serial), pk).and_then(|r| r.ok()).filter(|v| s(v, "s") == serial);
    let top = files.last().copied().unwrap_or(0).max(idx.as_ref().and_then(|v| v["to"].as_i64()).unwrap_or(0));
    let from = idx.as_ref().and_then(|v| v["from"].as_i64()).or_else(|| files.first().copied()).unwrap_or(1);
    let who = member_name(x.latest, serial);
    // Gói cũ máy gửi đã xóa mà máy này chưa đọc: dữ liệu máy này đã cũ, cần bản đầy đủ.
    if serial != me.serial && from > seen + 1 && top > 0 {
        if me.is_gd() {
            res.errors.push(format!("Máy {who} đã xóa gói {}–{} trước khi máy Giám đốc đọc", seen + 1, from - 1));
        } else {
            want_full(c, &format!("Gói cũ của {who} đã được xóa khi máy này chưa đọc (dữ liệu trên máy đã cũ)"))?;
        }
        seen = from - 1;
        c.execute("INSERT INTO seen(serial,seq) VALUES(?1,?2) ON CONFLICT(serial) DO UPDATE SET seq=MAX(seq, excluded.seq)", params![serial, seen]).map_err(e)?;
        c.execute("DELETE FROM waitq WHERE serial=?1 AND seq<=?2", params![serial, seen]).map_err(e)?;
    }
    let got: HashSet<i64> = c.prepare("SELECT seq FROM got WHERE serial=?1").map_err(e)?.query_map([serial], |r| r.get(0)).map_err(e)?.flatten().collect();
    for seq in (seen + 1)..=top {
        if got.contains(&seq) { continue; }
        let tin = read_signed(&d.join(tin_name(seq)), pk);
        let sdp_b = std::fs::read(d.join(sdp_name(seq))).ok();
        let st = match tin {
            Some(Err(())) => St::Bad(format!("Tệp tín hiệu gói {seq} của {who} sai chữ ký")),
            Some(Ok(t)) if s(&t, "s") != serial || t["seq"].as_i64() != Some(seq) => St::Bad(format!("Tệp tín hiệu gói {seq} của {who} không đúng tên tệp")),
            Some(Ok(t)) => {
                let to = s(&t, "to");
                if !to.is_empty() && to != me.serial { St::Skip }
                else if s(&t, "kind") == "ops" && serial != me.serial && skip_by_da(c, me, &t["da"]) { St::Skip }
                else {
                    match sdp_b {
                        None => St::Wait("Đã có tệp tín hiệu, chưa có tệp dữ liệu".into()),
                        Some(b) if sha_hex(&b) != s(&t, "sha") => St::Wait("Tệp dữ liệu không khớp tệp tín hiệu (đang tải dở hoặc là bản cũ)".into()),
                        Some(b) => match serde_json::from_slice::<Value>(&b) { Ok(v) => St::Ready(v), Err(_) => St::Bad(format!("Tệp dữ liệu gói {seq} của {who} hỏng")) },
                    }
                }
            }
            None => match sdp_b {
                None => St::Wait(if seq < top { "Thiếu cả hai tệp của gói (chưa về hoặc đã bị xóa giữa chừng)".into() } else { "Gói mới nhất chưa về".into() }),
                Some(b) => match serde_json::from_slice::<Value>(&b) {
                    Err(_) => St::Wait("Tệp dữ liệu đang tải dở".into()),
                    Ok(v) if v["v"].as_i64().unwrap_or(1) >= 2 => St::Wait("Đã có tệp dữ liệu, chưa có tệp tín hiệu".into()),
                    Ok(v) => St::Ready(v), // gói của bản 0.3.0 trở về trước: chỉ có một tệp
                },
            },
        };
        let st = match st { St::Ready(v) => apply_packet(c, me, serial, seq, &v, x, res, need)?, o => o };
        match st {
            St::Ready(_) | St::Skip => mark_got(c, serial, seq)?,
            St::Bad(why) => { res.errors.push(why.clone()); note_bad(c, &why); mark_got(c, serial, seq)?; }
            St::Wait(why) => {
                c.execute("INSERT INTO waitq(serial,seq,since,why) VALUES(?1,?2,?3,?4) ON CONFLICT(serial,seq) DO UPDATE SET why=excluded.why",
                    params![serial, seq, now, why]).map_err(e)?;
                let since: i64 = c.query_row("SELECT since FROM waitq WHERE serial=?1 AND seq=?2", params![serial, seq], |r| r.get(0)).map_err(e)?;
                if now - since > wait_ms { res.errors.push(format!("Gói {seq} của {who}: {why}. Đã yêu cầu gửi lại.")); }
                if !me.is_gd() && now - since > DAY { want_full(c, &format!("Gói {seq} của {who} thiếu quá 24 giờ"))?; }
            }
        }
    }
    // Đã đọc liền mạch đến đâu.
    let got: HashSet<i64> = c.prepare("SELECT seq FROM got WHERE serial=?1").map_err(e)?.query_map([serial], |r| r.get(0)).map_err(e)?.flatten().collect();
    while got.contains(&(seen + 1)) { seen += 1; }
    c.execute("INSERT INTO seen(serial,seq) VALUES(?1,?2) ON CONFLICT(serial) DO UPDATE SET seq=MAX(seq, excluded.seq)", params![serial, seen]).map_err(e)?;
    c.execute("DELETE FROM got WHERE serial=?1 AND seq<=?2", params![serial, seen]).map_err(e)?;
    Ok(())
}

/// Đọc một gói đã đủ hai tệp. Trả Ready nếu xong, Wait nếu chưa đọc được (chưa có khóa), Bad nếu hỏng.
fn apply_packet(c: &mut Connection, me: &Me, serial: &str, seq: i64, v: &Value, x: &Ctx, res: &mut PullResult, need: &mut HashSet<String>) -> R<St> {
    let who = member_name(x.latest, serial);
    let pk = if serial == x.latest.director { me.director_pub()? } else { match x.latest.member(serial).and_then(|m| team::vk(&m.ed_pub).ok()) { Some(k) => k, None => return Ok(St::Skip) } };
    if s(v, "kind") == "full" {
        let to = s(v, "to");
        let msg = format!("{}|{}|full|{}|{}", s(v, "s"), v["seq"], to, v["w"]);
        if s(v, "s") != serial || v["seq"].as_i64() != Some(seq) || !team::verify_bytes(&pk, msg.as_bytes(), &s(v, "sig")) {
            return Ok(St::Bad(format!("Bản đầy đủ gói {seq} sai chữ ký")));
        }
        if to != me.serial { return Ok(St::Skip); }
        let Ok(plain) = team::unwrap(&device(c)?.1, &v["w"]) else { return Ok(St::Bad("Không mở được bản đầy đủ (không phải gửi cho máy này)".into())) };
        let body: Value = serde_json::from_slice(&plain).unwrap_or(Value::Null);
        apply_full(c, me, &body, res, need)?;
        return Ok(St::Ready(Value::Null));
    }
    let msg = format!("{}|{}|{}|{}|{}", s(v, "s"), v["seq"], v["kv"], s(v, "n"), s(v, "c"));
    if s(v, "s") != serial || v["seq"].as_i64() != Some(seq) || !team::verify_bytes(&pk, msg.as_bytes(), &s(v, "sig")) {
        return Ok(St::Bad(format!("Bỏ qua gói {seq} của {who} vì chữ ký không hợp lệ")));
    }
    let Some(key) = x.ring.get(&(v["kv"].as_u64().unwrap_or(0) as u32)) else { return Ok(St::Wait("Chưa nhận được khóa nhóm mới để mở gói".into())) };
    let Ok(plain) = team::open(key, &s(v, "n"), &s(v, "c")) else { return Ok(St::Bad(format!("Không giải mã được gói {seq} của {who}"))) };
    let body: Value = serde_json::from_slice(&plain).unwrap_or(Value::Null);
    let ops: Vec<Op> = body["ops"].as_array().map(|a| a.iter().filter_map(|x| serde_json::from_value(x.clone()).ok()).collect()).unwrap_or_default();
    let tx = c.transaction().map_err(e)?;
    for op in &ops {
        if op.s != serial { continue; }
        if op.t < x.epoch && !(me.is_gd() && x.gd_keeps && serial == x.latest.director) { continue; }
        if !me.is_gd() && serial != me.serial {
            match op_visible(&tx, me, op) {
                Some(true) => {}
                Some(false) => continue,
                None => { tx.execute("INSERT OR REPLACE INTO parked(c, op) VALUES(?1, ?2)", params![op.c, serde_json::to_string(op).unwrap()]).map_err(e)?; continue; }
            }
        }
        observe(&tx, op.t);
        res.ops += 1;
        match if serial == me.serial { Admit::Apply } else { admit(&tx, me, x.hist, op) } {
            Admit::Apply => {
                let ch = apply_op(&tx, op, &me.serial, if serial == me.serial { "sửa" } else { "nhận" })?;
                if !ch.is_empty() { res.changed += 1; }
                let mut fs = HashSet::new();
                collect_files(&Value::Object(op.f.clone()), &mut fs);
                need.extend(fs);
            }
            Admit::Late(why) => { make_late(&tx, me, op, &why)?; res.late += 1; }
            Admit::Drop => {}
        }
    }
    tx.commit().map_err(e)?;
    Ok(St::Ready(Value::Null))
}

/* ---------------- bản đầy đủ gửi riêng một máy ---------------- */

/// Bản ghi này máy của người đó có được nhận không (cùng quy tắc với lúc đọc gói).
pub(super) fn visible_for(c: &Connection, m: &Member, coll: &str, id: &str, data: &Value) -> bool {
    if m.all_da || !SCOPED.contains(&coll) { return true; }
    let sc = scope_of(c, coll, id, data);
    if sc.da.is_empty() { !STRICT.contains(&coll) } else { m.sees(&sc.da) }
}

fn clocks(c: &Connection) -> R<std::collections::HashMap<(String, String), Vec<(String, i64, String)>>> {
    let mut out: std::collections::HashMap<(String, String), Vec<(String, i64, String)>> = Default::default();
    let mut st = c.prepare("SELECT coll,id,f,t,m FROM fclock").map_err(e)?;
    for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?, r.get::<_, String>(4)?))).map_err(e)?.flatten() {
        out.entry((r.0, r.1)).or_default().push((r.2, r.3, r.4));
    }
    Ok(out)
}

/// Máy nhân viên đánh dấu cần bản đầy đủ (máy Giám đốc đọc trong báo cáo tình trạng).
pub fn want_full(c: &Connection, why: &str) -> R<()> {
    let cur = kvj(c, "need_full");
    if cur["req"].as_str().is_some() { return Ok(()); }
    kvs(c, "need_full", &json!({"req": uuid::Uuid::new_v4().simple().to_string(), "why": why, "at": now_ms()}))
}

/// Máy Giám đốc gửi bản đầy đủ (mọi dữ liệu người đó được giao, kèm đồng hồ từng trường) riêng cho một máy.
pub fn send_full(c: &Connection, me: &Me, serial: &str, req: &str, why: &str) -> R<i64> {
    if !me.is_gd() { return Err("Chỉ máy Giám đốc gửi bản đầy đủ".into()); }
    let root = root(c).ok_or("Chưa kết nối thư mục nhóm")?;
    let t = team_now(c).ok_or("Chưa có nhóm")?;
    let m = t.member(serial).cloned().ok_or("Không có người này trong nhóm")?;
    if m.status != "active" || !m.bound() || m.x_pub.is_empty() { return Err("Máy của người này chưa được xác nhận hoặc đang bị khóa".into()); }
    push_ex(c, me, true)?;
    let clk = clocks(c)?;
    let mut recs = vec![];
    for r in db::all_records(c).map_err(e)? {
        if !visible_for(c, &m, &r.coll, &r.id, &r.data) { continue; }
        let mut cm = Map::new();
        for (f, t, mm) in clk.get(&(r.coll.clone(), r.id.clone())).cloned().unwrap_or_default() { cm.insert(f, json!([t, mm])); }
        recs.push(json!({"coll": r.coll, "id": r.id, "del": r.deleted, "data": r.data, "clk": cm}));
    }
    let seq = next_seq(c, &root, me);
    let mut wm: BTreeMap<String, i64> = c.prepare("SELECT serial, seq FROM seen").map_err(e)?.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?.flatten().collect();
    wm.insert(me.serial.clone(), seq);
    let id = uuid::Uuid::new_v4().simple().to_string();
    let n = recs.len();
    let body = json!({"kind": "full", "id": id, "req": req, "to": serial, "at": tick(c), "why": why, "wm": wm, "team_ver": t.ver, "recs": recs});
    let w = team::wrap(&team::arr32(&m.x_pub)?, body.to_string().as_bytes());
    let msg = format!("{}|{}|full|{}|{}", me.serial, seq, serial, w);
    let sig = team::sign_bytes(&signer(c, me)?, msg.as_bytes());
    let sdp = json!({"v": 2, "s": me.serial, "seq": seq, "kind": "full", "to": serial, "w": w, "sig": sig, "at": now_ms()});
    write_pair(c, me, &root, seq, "full", serial, &sdp, n, vec![])?;
    let mut fs = kvj(c, "full_sent");
    if !fs.is_object() { fs = json!({}); }
    fs[serial] = json!({"req": req, "at": now_ms(), "seq": seq, "n": n, "why": why});
    kvs(c, "full_sent", &fs)?;
    Ok(seq)
}

/// Máy nhân viên nhận bản đầy đủ: gộp theo từng trường (bản mới hơn thắng), gỡ bản ghi thừa, nhảy mốc đã đọc.
fn apply_full(c: &mut Connection, me: &Me, body: &Value, res: &mut PullResult, need: &mut HashSet<String>) -> R<()> {
    let tx = c.transaction().map_err(e)?;
    let director = team_now(&tx).map(|t| t.director).unwrap_or_default();
    let mut inset = HashSet::new();
    for r in body["recs"].as_array().cloned().unwrap_or_default() {
        let coll = s(&r, "coll"); let id = s(&r, "id");
        inset.insert((coll.clone(), id.clone()));
        let data = r["data"].as_object().cloned().unwrap_or_default();
        let clk = r["clk"].as_object().cloned().unwrap_or_default();
        let mut groups: BTreeMap<(i64, String), Map<String, Value>> = BTreeMap::new();
        let mut put = |f: &str, v: Value| {
            let (t, m) = clk.get(f).and_then(|x| Some((x[0].as_i64()?, x[1].as_str()?.to_string()))).unwrap_or((0, String::new()));
            groups.entry((t, m)).or_default().insert(f.to_string(), v);
        };
        for (f, v) in &data { put(f, v.clone()); }
        put("_del", Value::Bool(r["del"].as_bool().unwrap_or(false)));
        for (i, ((t, m), f)) in groups.into_iter().enumerate() {
            if t > 0 { observe(&tx, t); }
            let op = Op { c: format!("full-{}-{i}", s(body, "id")), t, s: if m.is_empty() { director.clone() } else { m }, by: "Bản đầy đủ từ máy Giám đốc".into(), r: "GD".into(),
                coll: coll.clone(), id: id.clone(), f, note: "bản đầy đủ".into() };
            if !apply_op(&tx, &op, &me.serial, "bản đầy đủ")?.is_empty() { res.changed += 1; }
            let mut fs = HashSet::new();
            collect_files(&Value::Object(op.f.clone()), &mut fs);
            need.extend(fs);
        }
    }
    // Bản ghi máy này có mà bản đầy đủ không có (thừa): gỡ, trừ bản ghi do chính máy này tạo/sửa (Giám đốc có thể chưa nhận)
    // và dữ liệu phần mềm tự tạo (mẫu cài sẵn).
    let clk = clocks(&tx)?;
    let mut removed = 0;
    for r in db::all_records(&tx).map_err(e)? {
        if r.coll == "phieu" || inset.contains(&(r.coll.clone(), r.id.clone())) { continue; }
        let cs = clk.get(&(r.coll.clone(), r.id.clone())).cloned().unwrap_or_default();
        if cs.is_empty() || cs.iter().all(|(_, t, _)| *t == 0) || cs.iter().any(|(_, _, m)| m == &me.serial) { continue; }
        tx.execute("DELETE FROM records WHERE coll=?1 AND id=?2", params![r.coll, r.id]).map_err(e)?;
        tx.execute("DELETE FROM fclock WHERE coll=?1 AND id=?2", params![r.coll, r.id]).map_err(e)?;
        removed += 1;
    }
    res.changed += removed;
    if let Some(wm) = body["wm"].as_object() {
        for (sr, q) in wm {
            if sr == &me.serial { continue; }
            let q = q.as_i64().unwrap_or(0);
            tx.execute("INSERT INTO seen(serial,seq) VALUES(?1,?2) ON CONFLICT(serial) DO UPDATE SET seq=MAX(seq, excluded.seq)", params![sr, q]).map_err(e)?;
            tx.execute("DELETE FROM waitq WHERE serial=?1 AND seq<=?2", params![sr, q]).map_err(e)?;
            tx.execute("DELETE FROM got WHERE serial=?1 AND seq<=?2", params![sr, q]).map_err(e)?;
        }
    }
    tx.execute("DELETE FROM parked", []).map_err(e)?;
    tx.execute("DELETE FROM kv WHERE key='need_full'", []).map_err(e)?;
    kvs(&tx, "full_done", &json!({"id": body["id"], "req": body["req"], "at": now_ms(), "n": body["recs"].as_array().map(|a| a.len()), "removed": removed}))?;
    tx.commit().map_err(e)?;
    res.full = true;
    Ok(())
}

/* ---------------- dấu vân tay dữ liệu ---------------- */

/// Dấu vân tay dữ liệu trong phạm vi một người được giao: hai máy có cùng dấu là có cùng dữ liệu.
/// Chỉ tính các trường đã có đồng hồ (bỏ dữ liệu phần mềm tự tạo) và bỏ phiếu đề xuất.
pub(super) fn digest(c: &Connection, m: Option<&Member>) -> R<Value> {
    let clk = clocks(c)?;
    let mut lines: Vec<String> = vec![];
    let mut per: BTreeMap<String, i64> = BTreeMap::new();
    for r in db::all_records(c).map_err(e)? {
        if r.coll == "phieu" { continue; }
        if let Some(m) = m { if !visible_for(c, m, &r.coll, &r.id, &r.data) { continue; } }
        let mut fs: Vec<&(String, i64, String)> = clk.get(&(r.coll.clone(), r.id.clone())).map(|v| v.iter().filter(|x| x.1 > 0).collect()).unwrap_or_default();
        if fs.is_empty() { continue; }
        fs.sort();
        let mut l = format!("{}\u{1}{}", r.coll, r.id);
        for (f, _, _) in fs {
            let v = if f == "_del" { Value::Bool(r.deleted) } else { r.data.get(f).cloned().unwrap_or(Value::Null) };
            l.push_str(&format!("\u{1}{f}={v}"));
        }
        lines.push(l);
        *per.entry(r.coll.clone()).or_default() += 1;
    }
    lines.sort();
    Ok(json!({"h": sha_hex(lines.join("\n").as_bytes()), "n": lines.len(), "c": per}))
}

/* ---------------- báo cáo tình trạng ---------------- */

fn my_report(c: &Connection, me: &Me) -> R<Value> {
    let t = team_now(c);
    let wait_ms = t.as_ref().map(|t| t.sync.wait_min.max(1) as i64 * 60_000).unwrap_or(1_800_000);
    let now = now_ms();
    let wm: BTreeMap<String, i64> = c.prepare("SELECT serial, seq FROM seen").map_err(e)?.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?.flatten().collect();
    let rows: Vec<(String, i64, i64, String)> = c.prepare("SELECT serial,seq,since,why FROM waitq ORDER BY serial,seq").map_err(e)?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).map_err(e)?.flatten().collect();
    let need: Vec<Value> = rows.iter().filter(|r| now - r.2 > wait_ms).map(|r| json!({"s": r.0, "seq": r.1, "since": r.2, "why": r.3})).collect();
    let pushed: i64 = kv(c, "pushed").and_then(|s| s.parse().ok()).unwrap_or(0);
    let out: i64 = c.query_row("SELECT COUNT(*) FROM outbox WHERE seq > ?1", [pushed], |r| r.get(0)).unwrap_or(0);
    let mem = t.as_ref().and_then(|t| t.member(&me.serial).cloned());
    Ok(json!({"app": "so-du-an", "s": me.serial, "name": me.name, "ver": env!("CARGO_PKG_VERSION"), "team_ver": t.as_ref().map(|t| t.ver),
        "act_seq": kvj(c, "act")["seq"], "lock": lock_state(c, me), "wm": wm, "top": kv(c, "pkseq").and_then(|s| s.parse::<i64>().ok()).unwrap_or(0),
        "out": out, "waiting": rows.len(), "need": need, "bad": kvj(c, "tin_bad"), "full": kvj(c, "need_full"), "full_done": kvj(c, "full_done"),
        "dig": if me.is_gd() { Value::Null } else { digest(c, mem.as_ref())? }, "read_at": kv(c, "last_pull").and_then(|s| s.parse::<i64>().ok())}))
}

/// Ghi báo cáo tình trạng của máy này (chỉ khi có thay đổi, hoặc 6 giờ một lần) để máy kia biết.
pub(super) fn write_report(c: &Connection, me: &Me, root: &Path) -> R<()> {
    let body = my_report(c, me)?;
    let mut cmp = body.clone();
    if let Some(o) = cmp.as_object_mut() { o.remove("read_at"); }
    let h = sha_hex(cmp.to_string().as_bytes());
    let last = kvj(c, "report_w");
    if last["h"].as_str() == Some(h.as_str()) && now_ms() - last["at"].as_i64().unwrap_or(0) < 6 * 3_600_000 && report_path(root, &me.serial).exists() { return Ok(()); }
    let mut b = body;
    b["at"] = json!(now_ms());
    write_atomic(&report_path(root, &me.serial), team::sign_doc(&signer(c, me)?, &b).to_string().as_bytes())?;
    kvs(c, "report_w", &json!({"h": h, "at": now_ms()}))
}

/// Đọc báo cáo tình trạng của các máy khác (có chữ ký đúng).
pub(super) fn read_reports(me: &Me, root: &Path, t: &Team) -> R<BTreeMap<String, Value>> {
    let mut out = BTreeMap::new();
    let mut who: Vec<(String, VerifyingKey)> = t.members.iter().filter(|m| m.status != "off" && m.bound()).filter_map(|m| team::vk(&m.ed_pub).ok().map(|k| (m.serial.clone(), k))).collect();
    who.push((t.director.clone(), me.director_pub()?));
    for (serial, pk) in who {
        if serial == me.serial { continue; }
        if let Some(Ok(v)) = read_signed(&report_path(root, &serial), &pk) { if s(&v, "s") == serial { out.insert(serial, v); } }
    }
    Ok(out)
}

/// Máy khác báo thiếu gói của máy này: ghi lại đúng gói đó (cả hai tệp) từ bản sao đã cất.
pub(super) fn serve_resends(c: &Connection, me: &Me, root: &Path, reports: &BTreeMap<String, Value>) -> R<usize> {
    let mut n = 0;
    let d = dir_may(root, &me.serial);
    let mut done = HashSet::new();
    for r in reports.values() {
        for x in r["need"].as_array().cloned().unwrap_or_default() {
            if s(&x, "s") != me.serial { continue; }
            let Some(seq) = x["seq"].as_i64() else { continue };
            if !done.insert(seq) { continue; }
            let row: Option<(String, String)> = c.query_row("SELECT tin, sdp FROM sent WHERE seq=?1", [seq], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(e)?;
            let Some((tin, sdp)) = row else { continue };
            let same = |p: PathBuf, b: &str| std::fs::read(p).map(|x| x == b.as_bytes()).unwrap_or(false);
            if same(d.join(tin_name(seq)), &tin) && same(d.join(sdp_name(seq)), &sdp) { continue; }
            write_atomic(&d.join(tin_name(seq)), tin.as_bytes())?;
            write_atomic(&d.join(sdp_name(seq)), sdp.as_bytes())?;
            n += 1;
        }
    }
    if n > 0 { write_index(c, me, root)?; }
    Ok(n)
}

/// Máy Giám đốc: tình trạng dữ liệu từng máy, tự gửi bản đầy đủ khi máy báo cũ hoặc lệch.
pub(super) fn gd_health(c: &Connection, me: &Me, t: &Team, reports: &BTreeMap<String, Value>, allow_send: bool) -> R<Value> {
    let now = now_ms();
    let gd_seen: BTreeMap<String, i64> = c.prepare("SELECT serial, seq FROM seen").map_err(e)?.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?.flatten().collect();
    let pushed: i64 = kv(c, "pushed").and_then(|s| s.parse().ok()).unwrap_or(0);
    let gd_out: i64 = c.query_row("SELECT COUNT(*) FROM outbox WHERE seq > ?1", [pushed], |r| r.get(0)).unwrap_or(0);
    let mut fs = kvj(c, "full_sent");
    if !fs.is_object() { fs = json!({}); }
    let mut out = Map::new();
    for m in t.members.iter().filter(|m| m.status == "active" && m.bound()) {
        let Some(r) = reports.get(&m.serial) else {
            out.insert(m.serial.clone(), json!({"st": "chua", "txt": "Chưa có báo cáo tình trạng (máy chưa mở phần mềm bản mới)"}));
            continue;
        };
        let mut st = "du"; let mut txt: String; let mut diff = Value::Null;
        let errs = r["need"].as_array().map(|a| a.len()).unwrap_or(0);
        let want = &r["full"];
        let sent = &fs[&m.serial];
        if want["req"].as_str().is_some() {
            let req = s(want, "req");
            st = "cu";
            if s(sent, "req") == req { txt = format!("Dữ liệu cũ ({}). Đã gửi bản đầy đủ, chờ máy nhận.", s(want, "why")); }
            else if allow_send && t.sync.auto_full {
                match send_full(c, me, &m.serial, &req, &s(want, "why")) { Ok(_) => txt = format!("Dữ liệu cũ ({}). Vừa gửi bản đầy đủ.", s(want, "why")), Err(x) => { st = "loi"; txt = x; } }
                fs = kvj(c, "full_sent");
            } else { txt = format!("Dữ liệu cũ ({}). Chờ Giám đốc bấm Gửi bản đầy đủ.", s(want, "why")); }
        } else if errs > 0 {
            st = "loi";
            txt = format!("Máy báo thiếu {errs} gói, đang chờ máy gửi gửi lại: {}", r["need"].as_array().unwrap().iter().take(3).map(|x| format!("gói {} của {}", x["seq"], member_name(t, &s(x, "s")))).collect::<Vec<_>>().join(", "));
        } else {
            let wm = r["wm"].as_object().cloned().unwrap_or_default();
            let mut behind = 0;
            for (sr, q) in &gd_seen { if sr != &m.serial { behind += (q - wm.get(sr).and_then(|x| x.as_i64()).unwrap_or(0)).max(0); } }
            let ahead = wm.iter().any(|(sr, q)| sr != &m.serial && q.as_i64().unwrap_or(0) > gd_seen.get(sr).copied().unwrap_or(0));
            let mine_unread = r["top"].as_i64().unwrap_or(0) > gd_seen.get(&m.serial).copied().unwrap_or(0);
            if behind > 0 { st = "dang"; txt = format!("Đang cập nhật, còn {behind} gói chưa đọc"); }
            else if ahead || mine_unread || r["out"].as_i64().unwrap_or(0) > 0 || gd_out > 0 || r["waiting"].as_i64().unwrap_or(0) > 0 { st = "dang"; txt = "Đang chờ đồng bộ".into(); }
            else {
                let mine = digest(c, Some(m))?;
                if mine["h"] == r["dig"]["h"] { txt = format!("Đủ dữ liệu ({} bản ghi)", mine["n"]); }
                else {
                    st = "lech";
                    let (a, b) = (mine["c"].as_object().cloned().unwrap_or_default(), r["dig"]["c"].as_object().cloned().unwrap_or_default());
                    let mut thieu = 0; let mut thua = 0;
                    for k in a.keys().chain(b.keys()).collect::<BTreeSet<_>>() {
                        let d = a.get(k).and_then(|x| x.as_i64()).unwrap_or(0) - b.get(k).and_then(|x| x.as_i64()).unwrap_or(0);
                        if d > 0 { thieu += d } else { thua -= d }
                    }
                    diff = json!({"thieu": thieu, "thua": thua});
                    txt = if thieu == 0 && thua == 0 { "Dữ liệu lệch nội dung so với máy Giám đốc".into() } else { format!("Lệch so với máy Giám đốc: thiếu {thieu}, thừa {thua} bản ghi") };
                    let last = sent["at"].as_i64().unwrap_or(0);
                    if allow_send && t.sync.auto_full && now - last > DAY {
                        let req = format!("lech-{}", now);
                        if send_full(c, me, &m.serial, &req, "lệch dữ liệu").is_ok() { txt.push_str(". Vừa gửi bản đầy đủ."); fs = kvj(c, "full_sent"); }
                    } else if now - last <= DAY { txt.push_str(". Đã gửi bản đầy đủ trong 24 giờ qua."); }
                }
            }
        }
        let at = r["at"].as_i64().unwrap_or(0);
        let days = (now - at) / DAY;
        if days >= 1 { txt.push_str(&format!(" · {days} ngày chưa đọc thư mục nhóm")); if st == "du" { st = "vang"; } }
        out.insert(m.serial.clone(), json!({"st": st, "txt": txt, "at": at, "ver": r["ver"], "team_ver": r["team_ver"], "lock": r["lock"], "diff": diff,
            "bad": r["bad"].as_array().map(|a| a.len()).unwrap_or(0), "full_done": r["full_done"]}));
    }
    let v = Value::Object(out);
    kvs(c, "health", &v)?;
    Ok(v)
}

/// Xóa gói cũ của chính máy này (không bao giờ xóa tệp của máy khác).
/// Máy nhân viên chỉ xóa gói máy Giám đốc đã đọc. Gói mới nhất luôn được giữ.
pub(super) fn purge_own(c: &Connection, me: &Me, root: &Path, keep_days: u32, gd_wm: Option<i64>) -> R<usize> {
    let now = now_ms();
    let last = kv(c, "last_purge").and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
    if now - last < 30 * 60_000 { return Ok(0); }
    db::kv_set(c, "last_purge", &now.to_string()).map_err(e)?;
    let keep = keep_days.max(1) as i64 * DAY;
    let d = dir_may(root, &me.serial);
    let all = seqs_in(&d);
    let Some(&top) = all.last() else { return Ok(0) };
    let mut n = 0;
    for seq in all {
        if seq == top { break; }
        let at: i64 = c.query_row("SELECT at FROM sent WHERE seq=?1", [seq], |r| r.get(0)).optional().map_err(e)?
            .or_else(|| std::fs::read(d.join(tin_name(seq))).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).and_then(|v| v["body"]["at"].as_i64()))
            .or_else(|| std::fs::read(d.join(sdp_name(seq))).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).and_then(|v| v["at"].as_i64()))
            .unwrap_or(now);
        if now - at < keep { break; }
        if !me.is_gd() && gd_wm.map(|w| seq > w).unwrap_or(true) { break; }
        let _ = std::fs::remove_file(d.join(tin_name(seq)));
        let _ = std::fs::remove_file(d.join(sdp_name(seq)));
        n += 1;
    }
    c.execute("DELETE FROM sent WHERE at < ?1", [now - keep - 30 * DAY]).map_err(e)?;
    if n > 0 { write_index(c, me, root)?; }
    Ok(n)
}
