// MFN Schedule Portal v9
// Front-end MVP (Call Center): حفظ/إلغاء/استرجاع + عرض فوري على التقويم + حد يومي 20 + طوارئ أحمر + تقديم/تأخير مع Availability

// ======= Config storage =======
let SUPABASE_URL = localStorage.getItem("mfn_supabase_url") || "";
let SUPABASE_ANON_KEY = localStorage.getItem("mfn_supabase_anon") || "";
let sb = null;

const el = (id)=>document.getElementById(id);
const qsa = (sel)=>Array.from(document.querySelectorAll(sel));

const STATE = {
  theme: localStorage.getItem("mfn_theme") || "dark",
  view: "calendar",
  rows: [],               // current dataset (local or supabase)
  currentId: null,        // editing id
  calendar: null,
  storage: "local",       // 'local' or 'supabase'
  maxDaily: parseInt(localStorage.getItem("mfn_max_daily") || "20", 10) || 20,
  providerCount: parseInt(localStorage.getItem("mfn_provider_count") || "20", 10) || 20, // concurrent capacity
  agentName: localStorage.getItem("mfn_agent_name") || "",
  // 24/7 (no working-hours restriction). We keep this for future rules if needed.
  business: { start: "00:00", end: "23:59" }
};

const LOCAL_KEY = "mfn_local_bookings_v9";
const LEGACY_LOCAL_KEYS = ["mfn_local_bookings_v7"]; // auto-migrate


const SERVICE_OPTIONS = [
  "تمريض منزلي",
  "رعاية كبار السن",
  "مرافق/ة مريض (24 ساعة)",
  "علاج طبيعي منزلي",
  "تصوير أشعة منزلي",
  "نقل مرضى",
  "توفير أجهزة ومستلزمات طبية",
  "محاليل وريدية (IV Fluids)",
  "حقن وإبر (عضلي/وريدي/فيتامينات)",
  "قياس العلامات الحيوية",
  "قياس سكر الدم + متابعة سكري",
  "عناية قدم سكري + عناية جلد",
  "غيارات جروح / تضميد",
  "رعاية ما بعد العمليات الجراحية",
  "قسطرة بولية (تركيب/تغيير/عناية)",
  "أنبوب أنفي معدي NG (تركيب/تغيير/عناية)",
  "سحب عينات منزلية (دم/جروح/زراعة)",
  "حقنة شرجية منزلية",
  "أخرى"
];


// Default durations per service (minutes) — used to auto-calc end_at
const SERVICE_DURATION_DEFAULTS = {
  "مرافق/ة مريض (24 ساعة)": 1440,
  "تصوير أشعة منزلي": 30,
  "قياس العلامات الحيوية": 30,
  "قياس سكر الدم + متابعة سكري": 30,
  "سحب عينات منزلية (دم/جروح/زراعة)": 30,
  "حقنة شرجية منزلية": 30,
  "حقن وإبر (عضلي/وريدي/فيتامينات)": 30,
  "توفير أجهزة ومستلزمات طبية": 30,
  "نقل مرضى": 60,
  "محاليل وريدية (IV Fluids)": 60,
  "غيارات جروح / تضميد": 60,
  "رعاية ما بعد العمليات الجراحية": 60,
  "قسطرة بولية (تركيب/تغيير/عناية)": 60,
  "أنبوب أنفي معدي NG (تركيب/تغيير/عناية)": 60,
  "علاج طبيعي منزلي": 60,
  "تمريض منزلي": 60,
  "رعاية كبار السن": 60,
  "عناية قدم سكري + عناية جلد": 60,
  "قياس العلامات الحيوية": 30,
  "أخرى": 60
};

// ======= UI helpers =======
function escapeHtml(s){
  return String(s ?? "").replace(/[&<>\"']/g, (c)=>({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[c]));
}

function toast(title, desc){
  const wrap = el("toasts");
  const node = document.createElement("div");
  node.className = "toast";
  node.innerHTML = `<div style="font-weight:900;margin-bottom:2px">${escapeHtml(title)}</div>
                    <div style="opacity:.9;font-size:13px;line-height:1.5">${escapeHtml(desc)}</div>`;
  wrap.appendChild(node);
  setTimeout(()=>{
    node.style.opacity = "0";
    node.style.transform = "translateY(6px)";
    setTimeout(()=>node.remove(), 350);
  }, 3200);
}

function setTheme(next){
  STATE.theme = next;
  localStorage.setItem("mfn_theme", next);
  document.documentElement.setAttribute("data-theme", next);
}

function setStatus(msg, ok=true){
  const box = el("status");
  box.textContent = msg;
  box.style.background = ok ? "rgba(34,197,94,.12)" : "rgba(239,68,68,.12)";
  box.style.borderColor = ok ? "rgba(34,197,94,.25)" : "rgba(239,68,68,.25)";
}

function switchView(view){
  STATE.view = view;
  qsa(".nav-item").forEach(b=>b.classList.toggle("active", b.dataset.view === view));
  el("viewCalendar").classList.toggle("hidden", view !== "calendar");
  el("viewList").classList.toggle("hidden", view !== "list");
}

function pad(n){ return String(n).padStart(2,"0"); }


function buildTimeSlots30(){
  const out = [];
  for(let h=0; h<24; h++){
    for(let m=0; m<60; m+=30){
      out.push(`${pad(h)}:${pad(m)}`);
    }
  }
  return out;
}

function populateTimeSlots(){
  const sel = el("mTime");
  if(!sel) return;
  sel.innerHTML = "";
  for(const t of buildTimeSlots30()){
    const o = document.createElement("option");
    o.value = t;
    o.textContent = t;
    sel.appendChild(o);
  }
}

function syncPickersFromStartLocal(startLocal){
  // startLocal: YYYY-MM-DDTHH:MM
  if(!startLocal){
    // default: today + first slot
    const d = new Date();
    const date = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    if(el("mDate")) el("mDate").value = date;
    if(el("mTime")) el("mTime").value = el("mTime").value || "00:00";
    return;
  }
  const parts = String(startLocal).split("T");
  if(parts.length!==2) return;
  const date = parts[0];
  let time = parts[1].slice(0,5);
  // If time is not exactly a 30-min slot, round to nearest slot
  const rounded = roundLocalTo30(`${date}T${time}`) || `${date}T${time}`;
  time = String(rounded).split("T")[1]?.slice(0,5) || time;
  if(el("mDate")) el("mDate").value = date;
  if(el("mTime")) el("mTime").value = time;
}

function syncStartFromPickers(){
  const d = el("mDate")?.value;
  const t = el("mTime")?.value;
  if(!d || !t) return;
  const local = `${d}T${t}`;
  el("mStart").value = local;
}

function setStartLocal(localDT){
  if(!localDT) return;
  const rounded = roundLocalTo30(localDT) || localDT;
  el("mStart").value = rounded;
  syncPickersFromStartLocal(rounded);
  ensureEndFromDuration();
  showAvailHint();
}

function parseDateTimeLocal(v){
  // v: "YYYY-MM-DDTHH:MM" (datetime-local). Parse as LOCAL time robustly.
  const [datePart, timePart] = String(v).split("T");
  if(!datePart || !timePart) return null;
  const [y,m,d] = datePart.split("-").map(Number);
  const [hh,mm] = timePart.split(":").map(Number);
  if(!y || !m || !d || hh==null || mm==null) return null;
  return new Date(y, m-1, d, hh, mm, 0, 0);
}

function toLocalInputValue(iso){
  if(!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function dateToLocalInputValue(d){
  if(!(d instanceof Date) || isNaN(d)) return "";
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function roundLocalTo30(local){
  if(!local) return local;
  const d = new Date(local);
  if(isNaN(d)) return local;
  const mins = d.getMinutes();
  let rounded = Math.round(mins/30)*30;
  if(rounded===60){ d.setHours(d.getHours()+1); rounded = 0; }
  d.setMinutes(rounded, 0, 0);
  return dateToLocalInputValue(d);
}

function fromLocalInputValue(v){
  if(!v) return null;
  const d = parseDateTimeLocal(v);
  return d ? d.toISOString() : null;
}

function addMinutesLocal(localDT, mins){
  if(!localDT) return "";
  const d = parseDateTimeLocal(localDT);
  if(!d) return "";
  d.setMinutes(d.getMinutes() + mins);
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function dayKeyFromISO(iso){
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}

function withinBusinessHours(isoStart, isoEnd){
  const st = new Date(isoStart);
  const en = new Date(isoEnd || isoStart);

  const [sh, sm] = STATE.business.start.split(":").map(Number);
  const [eh, em] = STATE.business.end.split(":").map(Number);

  const startMin = st.getHours()*60 + st.getMinutes();
  const endMin = en.getHours()*60 + en.getMinutes();

  const bStart = sh*60 + sm;
  const bEnd = eh*60 + em;

  return startMin >= bStart && endMin <= bEnd && endMin > startMin;
}

function countOnDay(rows, dayKey, ignoreId=null){
  return rows.filter(r=>{
    if(!r.start_at) return false;
    if(ignoreId && r.id === ignoreId) return false;
    if(r.status === "canceled") return false;
    return dayKeyFromISO(r.start_at) === dayKey;
  }).length;
}

function maxDaily(){
  const v = parseInt(el("maxDaily").value || "20", 10);
  return Number.isFinite(v) && v>0 ? v : 20;
}

function providerCount(){
  const v = parseInt(el("providerCount").value || "20", 10);
  return Number.isFinite(v) && v>0 ? v : 20;
}

function overlaps(aStart, aEnd, bStart, bEnd){
  return (aStart < bEnd) && (aEnd > bStart);
}

function concurrentCount(rows, startIso, endIso, ignoreId=null){
  const s = new Date(startIso).getTime();
  const e = new Date(endIso || startIso).getTime();
  return rows.filter(r=>{
    if(!r.start_at) return false;
    if(ignoreId && r.id === ignoreId) return false;
    if(r.status === "canceled") return false;

    const rs = new Date(r.start_at).getTime();
    const re = new Date(r.end_at || r.start_at).getTime();
    return overlaps(s, e, rs, re);
  }).length;
}


// ======= Storage adapters (Local / Supabase) =======
const SB_FIELDS = ["id","full_name","phone","city","service_type","urgent","notes","start_at","end_at","status","source"]; // whitelist for Supabase

function currentAgent(){
  const inp = el("agentName");
  const v = (inp ? inp.value : STATE.agentName) || "";
  return String(v).trim();
}

function setModeUI(){
  el("modePill").textContent = (STATE.storage === "supabase") ? "SUPABASE MODE" : "LOCAL MODE";
}

function localLoad(){
  try{
    // Try current key
    const raw = localStorage.getItem(LOCAL_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if(Array.isArray(arr) && arr.length) return arr;

    // Auto-migrate from legacy keys (once)
    for(const k of (LEGACY_LOCAL_KEYS || [])){
      const legacyRaw = localStorage.getItem(k);
      if(!legacyRaw) continue;
      const legacyArr = JSON.parse(legacyRaw);
      if(Array.isArray(legacyArr) && legacyArr.length){
        localStorage.setItem(LOCAL_KEY, JSON.stringify(legacyArr));
        return legacyArr;
      }
    }
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}
function localSave(rows){
  localStorage.setItem(LOCAL_KEY, JSON.stringify(rows));
}

function hasSupabaseLib(){
  return typeof window !== "undefined" && window.supabase && typeof window.supabase.createClient === "function";
}

function ensureSupabaseClient(){
  if(!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  if(!hasSupabaseLib()){
    // Supabase library not loaded (offline/CDN blocked) => stay in Local Mode
    return false;
  }
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return true;
}

async function supabaseIsAuthed(){
  if(!ensureSupabaseClient()) return false;
  const { data } = await sb.auth.getUser();
  return !!data?.user;
}

async function refreshMode(){
  // Prefer supabase only if configured + authed
  const authed = await supabaseIsAuthed();
  STATE.storage = authed ? "supabase" : "local";
  setModeUI();

  el("btnLogout").classList.toggle("hidden", !authed);
  el("userPill").classList.toggle("hidden", !authed);
  el("btnLoginOpen").classList.toggle("hidden", authed);

  if(authed){
    const { data } = await sb.auth.getUser();
    el("userPill").textContent = data.user.email;
  }
}

async function loadRows(){
  if(STATE.storage === "supabase"){
    setStatus("تحميل من Supabase...");
    const { data, error } = await sb.from("bookings").select("*").order("start_at", {ascending:true}).limit(5000);
    if(error){
      toast("Supabase Error", error.message);
      setStatus("تعذر القراءة من Supabase. رجعنا Local Mode.", false);
      STATE.storage = "local";
      setModeUI();
      const local = localLoad();
      setStatus("تم التحميل (Local) ✅");
      return local;
    }
    setStatus("تم التحميل (Supabase) ✅");
    return data || [];
  }

  setStatus("تم التحميل (Local) ✅");
  return localLoad();
}

async function upsertRow(row, isNew=false){
  // Always save locally too (for safety)
  const clean = { ...row };
  // strip internal/local-only flags
  delete clean._local;
  delete clean._local_new;

  let rows = localLoad();
  const idx = rows.findIndex(r=>r.id === clean.id);
  if(idx >= 0) rows[idx] = clean; else rows.unshift(clean);
  localSave(rows);

  if(STATE.storage !== "supabase") return { ok:true, id: clean.id };

  // Supabase: insert/update (whitelisted columns to avoid schema mismatch)
  const payload = {};
  SB_FIELDS.forEach(k=>{ if(clean[k] !== undefined) payload[k] = clean[k]; });
  if(!payload.source) payload.source = "portal";

  let res;
  if(isNew){
    res = await sb.from("bookings").insert(payload).select("*").single();
  } else {
    res = await sb.from("bookings").update(payload).eq("id", clean.id).select("*").single();
  }

  if(res.error){
    toast("Supabase Error", res.error.message);
    setStatus("فشل الحفظ على Supabase (تم الحفظ محليًا).", false);
    STATE.storage = "local";
    setModeUI();
    return { ok:false, error: res.error.message, id: clean.id };
  }

  // sync local with supabase returned row (in case of server-generated changes)
  const saved = res.data;
  rows = localLoad();
  const idx2 = rows.findIndex(r=>r.id === saved.id);
  if(idx2 >= 0) rows[idx2] = saved;
  localSave(rows);

  return { ok:true, id: saved.id };
}

async function deleteRow(id){
  // local delete (soft delete not here)
  let rows = localLoad();
  rows = rows.filter(r=>r.id !== id);
  localSave(rows);

  if(STATE.storage !== "supabase") return { ok:true };

  const { error } = await sb.from("bookings").delete().eq("id", id);
  if(error){
    toast("Supabase Error", error.message);
    setStatus("فشل الحذف على Supabase (تم حذف محليًا).", false);
    STATE.storage = "local";
    setModeUI();
    return { ok:false, error: error.message };
  }
  return { ok:true };
}

// ======= Filters / Rendering =======
function applyFilters(rows){
  const st = el("fStatus").value;
  const urg = el("fUrgent").value;
  const s = el("fSearch").value.trim().toLowerCase();

  return rows.filter(r=>{
    if(!st && r.status === "canceled") return false;
    if(st && r.status !== st) return false;
    if(urg !== "" && urg != null){
      const b = (urg === "true");
      if(!!r.urgent !== b) return false;
    }
    if(s){
      const hay = `${r.full_name||""} ${r.phone||""} ${r.city||""} ${r.service_type||""}`.toLowerCase();
      if(!hay.includes(s)) return false;
    }
    return true;
  });
}

function eventTitle(r){
  const tags = [];
  if(r.status === "canceled" || r.cancelled) tags.push("⛔");
  else if(r.status === "confirmed") tags.push("✅");
  if(r.urgent && r.status !== "canceled") tags.push("🚨");
  if(tags.length === 0) tags.push("🩺");
  const svc = r.service_type || "";
  const city = r.city || "";
  const nm = r.full_name || "بدون اسم";
  const mid = [svc, city].filter(Boolean).join(" • ");
  return `${tags.join(" ")} ${mid || svc || "موعد"} — ${nm}`.trim();
}

function bookingToEvent(r){
  return {
    id: r.id,
    title: eventTitle(r),
    start: r.start_at,
    end: r.end_at || r.start_at,
    extendedProps: r
  };
}

function renderList(rows){
  const tbody = el("tblBookings").querySelector("tbody");
  tbody.innerHTML = "";
  el("listCount").textContent = String(rows.length);

  const fmt = (iso)=>{
    if(!iso) return "";
    const d = new Date(iso);
    return d.toLocaleString("ar-JO", { hour12:true });
  };

  rows.forEach(r=>{
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(r.status||"")}</td>
      <td>${r.urgent ? "نعم" : "لا"}</td>
      <td>${escapeHtml(r.agent_name||"")}</td>
      <td>${escapeHtml(r.full_name||"")}</td>
      <td>${escapeHtml(r.phone||"")}</td>
      <td>${escapeHtml(r.city||"")}</td>
      <td>${escapeHtml(r.service_type||"")}</td>
      <td>${escapeHtml(fmt(r.start_at))}</td>
      <td>${escapeHtml(fmt(r.end_at))}</td>
    `;
    tr.addEventListener("click", ()=>openModal(r));
    tbody.appendChild(tr);
  });
}

function updateDayCountChip(rows){
  // show today's count (non-canceled)
  const todayKey = dayKeyFromISO(new Date().toISOString());
  const c = countOnDay(rows, todayKey);
  el("dayCountChip").textContent = `${c}/${maxDaily()}`;
}

// ======= Availability checks =======
function availabilityFor(startIso, endIso, editingId=null){
  const dayKey = dayKeyFromISO(startIso);
  const daily = countOnDay(STATE.rows, dayKey, editingId);

  if(daily >= maxDaily()){
    return { ok:false, msg:`تم الوصول للحد اليومي (${maxDaily()}) في هذا اليوم.` };
  }

  // 24/7 capacity based on concurrent providers
  const conc = concurrentCount(STATE.rows, startIso, endIso, editingId);
  if(conc >= providerCount()){
    return { ok:false, msg:`لا يوجد مزوّد خدمة متاح في هذا الوقت (مشغولون الآن: ${conc}/${providerCount()}).` };
  }

  return { ok:true, msg:`متاح ✅ (طلبات اليوم: ${daily+1}/${maxDaily()} — مشغول الآن: ${conc}/${providerCount()})` };
}

function showAvailHint(){
  syncStartFromPickers();
  const startIso = fromLocalInputValue(el("mStart").value);
  const endIso = fromLocalInputValue(el("mEnd").value) || startIso;
  if(!startIso){
    el("availHint").textContent = "حدد وقت البداية أولاً.";
    return;
  }
  const res = availabilityFor(startIso, endIso, STATE.currentId);
  el("availHint").textContent = res.msg;
}

// ======= Modal logic =======
function openModal(booking){
  el("modal").classList.remove("hidden");
  STATE.currentId = booking?.id || null;

  el("modalSub").textContent = STATE.currentId ? `ID: ${STATE.currentId}` : "موعد جديد";

  el("mName").value = booking?.full_name || "";
  el("mPhone").value = booking?.phone || "";
  el("mCity").value = booking?.city || "";
  if(el("mAgent")) el("mAgent").value = booking?.agent_name || currentAgent() || "";

  // service
  const svc = booking?.service_type || "";
  if(SERVICE_OPTIONS.includes(svc)) {
    el("mService").value = svc;
    el("mServiceOtherWrap").classList.add("hidden");
  } else if(svc){
    el("mService").value = "أخرى";
    el("mServiceOtherWrap").classList.remove("hidden");
    el("mServiceOther").value = svc;
  } else {
    el("mService").value = SERVICE_OPTIONS[0];
    el("mServiceOtherWrap").classList.add("hidden");
    el("mServiceOther").value = "";
  }

  el("mUrgent").value = String(!!booking?.urgent);
  el("mStatus").value = booking?.status || "new";
  el("mNotes").value = booking?.notes || "";

  el("mStart").value = toLocalInputValue(booking?.start_at);
  // Round to 30-min slots, then reflect into Date+Time pickers
  if(el("mStart").value){
    const r = roundLocalTo30(el("mStart").value);
    if(r) el("mStart").value = r;
  }
  el("mEnd").value = toLocalInputValue(booking?.end_at);
  syncPickersFromStartLocal(el("mStart").value);

  el("btnDelete").classList.toggle("hidden", !STATE.currentId);
  el("btnCancel").classList.toggle("hidden", !STATE.currentId);

  showAvailHint();
}

function closeModal(){
  el("modal").classList.add("hidden");
  STATE.currentId = null;
}

function buildServiceValue(){
  const base = el("mService").value;
  if(base === "أخرى"){
    const other = el("mServiceOther").value.trim();
    return other || "أخرى";
  }
  return base;
}

function ensureEndFromDuration(){
  const s = el("mStart").value;
  if(!s) { el("mEnd").value=""; return; }
  const mins = parseInt(el("mDuration").value||"60",10);
  el("mEnd").value = addMinutesLocal(s, mins);
}

function guid(){
  // quick UUID-like
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c)=>{
    const r = Math.random()*16|0, v = (c==="x") ? r : (r&0x3|0x8);
    return v.toString(16);
  });
}

async function refreshUIImmediately(updatedRow){
  // Update STATE.rows in memory
  const idx = STATE.rows.findIndex(r=>r.id === updatedRow.id);
  if(idx >= 0) STATE.rows[idx] = updatedRow;
  else STATE.rows.unshift(updatedRow);

  // Update calendar without full reload
  const cal = STATE.calendar;
  if(cal){
    const showCanceled = (el("fStatus")?.value === "canceled");
    if(updatedRow.status === "canceled" && !showCanceled){
      const ev0 = cal.getEventById(updatedRow.id);
      if(ev0) ev0.remove();
    } else {
    const ev = cal.getEventById(updatedRow.id);
    if(ev){
      ev.setProp("title", eventTitle(updatedRow));
      ev.setStart(updatedRow.start_at);
      ev.setEnd(updatedRow.end_at || updatedRow.start_at);
      ev.setExtendedProp("urgent", updatedRow.urgent);
      ev.setExtendedProp("status", updatedRow.status);
      ev.setExtendedProp("service_type", updatedRow.service_type);
      ev.setExtendedProp("full_name", updatedRow.full_name);
      ev.setExtendedProp("phone", updatedRow.phone);
      ev.setExtendedProp("city", updatedRow.city);
      ev.setExtendedProp("notes", updatedRow.notes);
      // refresh classes
      ev.setProp("classNames", buildClassNames(updatedRow));
    } else {
      cal.addEvent({
        ...bookingToEvent(updatedRow),
        classNames: buildClassNames(updatedRow)
      });
    }
    }
  }

  // Update list
  const filtered = applyFilters(STATE.rows);
  renderList(filtered);
  updateDayCountChip(STATE.rows);
}

function buildClassNames(r){
  const cls = [];
  if(r.urgent && r.status !== "canceled") cls.push("evt-urgent");
  if(r.status === "canceled") cls.push("evt-canceled");
  if(r.status === "done") cls.push("evt-done");
  if(r.status === "confirmed") cls.push("evt-confirmed");
  return cls;
}

async function saveBooking(){
  // Ensure internal datetime-local is synced from Date+Time pickers
  syncStartFromPickers();
  ensureEndFromDuration();

  const startIso = fromLocalInputValue(el("mStart").value);
  const endIso = fromLocalInputValue(el("mEnd").value) || startIso;

  if(!startIso){
    toast("تنبيه", "حدد وقت/تاريخ البداية.");
    return;
  }

  const check = availabilityFor(startIso, endIso, STATE.currentId);
  if(!check.ok){
    toast("غير متاح", check.msg);
    return;
  }

  const row = {
    id: STATE.currentId || guid(),
    full_name: el("mName").value.trim(),
    phone: el("mPhone").value.trim(),
    city: el("mCity").value.trim(),
    service_type: buildServiceValue(),
    urgent: el("mUrgent").value === "true",
    status: el("mStatus").value,
    notes: el("mNotes").value.trim(),
    start_at: startIso,
    end_at: endIso,
    // Local-only metadata (won't be sent to Supabase unless you extend SB_FIELDS + schema)
    agent_name: (el("mAgent") ? el("mAgent").value.trim() : "") || currentAgent() || "",
    updated_local: new Date().toISOString()
  };

  const isNew = !STATE.currentId;
  if(isNew) row.created_local = row.updated_local;

  // If this booking was previously canceled, clicking "حفظ" restores it by default
  const prev = STATE.rows.find(b => b.id === row.id);

  if(row.status === "canceled" && (!prev || prev.status !== "canceled")){
    row.canceled_at = new Date().toISOString();
    row.canceled_by = currentAgent() || "";
  }

  if(prev && prev.status === "canceled" && row.status === "canceled"){
    row.status = "new";
    // clear cancellation metadata (local)
    delete row.canceled_at;
    delete row.canceled_by;
    // keep UI in sync
    el("mStatus").value = "new";
    toast("تمت استعادة الموعد ✅", "تمت إزالة الإلغاء ثم حفظ الموعد من جديد.");
  }

  // If not canceled, make sure we don't keep canceled fields
  if(row.status !== "canceled"){
    delete row.canceled_at;
    delete row.canceled_by;
  }

  // ✅ Show immediately (optimistic)
  await refreshUIImmediately(row);

  setStatus("جاري الحفظ...");
  const res = await upsertRow(row, isNew);
  if(res.ok){
    setStatus("تم الحفظ ✅");
    toast("تم ✅", "تم حفظ الموعد وظهر فورًا في التقويم");
    closeModal();
    // reload from storage to normalize (optional)
    STATE.rows = await loadRows();
    const filtered = applyFilters(STATE.rows);
    // keep calendar in sync
    if(STATE.calendar){
      STATE.calendar.removeAllEvents();
      STATE.calendar.addEventSource(filtered.filter(r=>r.start_at).map(r => ({...bookingToEvent(r), classNames: buildClassNames(r)})));
    }
    renderList(filtered);
    updateDayCountChip(STATE.rows);
  } else {
    setStatus("تم الحفظ محليًا فقط ✅", true);
    toast("Local ✅", "تم الحفظ محليًا (Supabase غير متاح).");
    closeModal();
  }
}

async function cancelBooking(){
  if(!STATE.currentId) return;

  const id = STATE.currentId;
  const row = STATE.rows.find(r=>r.id === id);
  if(!row){
    toast("خطأ", "لم يتم العثور على الموعد في الذاكرة.");
    return;
  }

  row.status = "canceled";
  row.canceled_at = new Date().toISOString();
  row.canceled_by = currentAgent() || "";

  // Optimistic UI: hide canceled by default (unless filter is 'canceled')
  const showCanceled = (el("fStatus")?.value === "canceled");

  if(STATE.calendar){
    const ev = STATE.calendar.getEventById(id);
    if(ev){
      if(showCanceled){
        ev.setProp("title", eventTitle(row));
        ev.setEnd(row.end_at || row.start_at);
        ev.setExtendedProp("status", "canceled");
        ev.setProp("classNames", buildClassNames(row));
      } else {
        ev.remove();
      }
    }
  }

  renderList(applyFilters(STATE.rows));
  updateDayCountChip(STATE.rows);

  setStatus("جاري الإلغاء...");
  const res = await upsertRow(row, false);
  if(res.ok){
    setStatus("تم الإلغاء ✅");
    toast("تم ✅", "تم إلغاء الموعد");
    closeModal();
    await refreshAll(); // respect current filters
  } else {
    setStatus("تم الإلغاء محليًا فقط ✅", true);
    toast("Local ✅", "تم الإلغاء محليًا (Supabase غير متاح).");
    closeModal();
    await refreshAll();
  }
}

async function deleteBooking(){
  if(!STATE.currentId) return;
  if(!confirm("حذف نهائي؟ هذا سيحذف الموعد بالكامل.")) return;

  // optimistic remove from calendar/list
  const id = STATE.currentId;
  const idx = STATE.rows.findIndex(r=>r.id === id);
  if(idx>=0) STATE.rows.splice(idx,1);

  if(STATE.calendar){
    const ev = STATE.calendar.getEventById(id);
    if(ev) ev.remove();
  }
  renderList(applyFilters(STATE.rows));
  updateDayCountChip(STATE.rows);

  setStatus("جاري الحذف...");
  const res = await deleteRow(id);
  if(res.ok){
    setStatus("تم الحذف ✅");
    toast("تم ✅", "تم حذف الموعد");
    closeModal();
  } else {
    setStatus("تم الحذف محليًا فقط ✅", true);
    toast("Local ✅", "تم حذف محليًا (Supabase غير متاح).");
    closeModal();
  }
}

async function shiftAndSave(deltaMinutes=0, deltaDays=0){
  syncStartFromPickers();
  ensureEndFromDuration();
  const startLocal = el("mStart").value;
  const endLocal = el("mEnd").value;

  if(!startLocal){
    toast("تنبيه", "حدد وقت البداية أولاً.");
    return;
  }

  const st = parseDateTimeLocal(startLocal);
  const en = endLocal ? parseDateTimeLocal(endLocal) : parseDateTimeLocal(addMinutesLocal(startLocal, parseInt(el("mDuration").value||"60",10)));
  if(!st || !en){
    toast("تنبيه", "صيغة الوقت غير صحيحة.");
    return;
  }

  if(deltaDays){
    st.setDate(st.getDate()+deltaDays);
    en.setDate(en.getDate()+deltaDays);
  }
  if(deltaMinutes){
    st.setMinutes(st.getMinutes()+deltaMinutes);
    en.setMinutes(en.getMinutes()+deltaMinutes);
  }

  // set back to inputs
  const stLocal = `${st.getFullYear()}-${pad(st.getMonth()+1)}-${pad(st.getDate())}T${pad(st.getHours())}:${pad(st.getMinutes())}`;
  const enLocal = `${en.getFullYear()}-${pad(en.getMonth()+1)}-${pad(en.getDate())}T${pad(en.getHours())}:${pad(en.getMinutes())}`;

  const stIso = fromLocalInputValue(stLocal);
  const enIso = fromLocalInputValue(enLocal) || stIso;

  const check = availabilityFor(stIso, enIso, STATE.currentId);
  if(!check.ok){
    toast("غير متاح", check.msg);
    return;
  }

  el("mStart").value = stLocal;
  syncPickersFromStartLocal(stLocal);
  el("mEnd").value = enLocal;
  showAvailHint();

  // Apply immediately by saving
  await saveBooking();
}

// ======= Calendar =======
async function initCalendar(){
  const calEl = el("calendar");
  if(!(window.FullCalendar && window.FullCalendar.Calendar)){
    // Library not loaded (offline/CDN blocked). Keep list mode usable.
    calEl.innerHTML = `<div class="hint">⚠️ لم يتم تحميل مكتبة التقويم (FullCalendar).<br/>تأكد من اتصال الإنترنت أو جرّب تشغيل المشروع عبر Live Server.</div>`;
    setStatus("FullCalendar غير متاح — التقويم لن يعمل حالياً.", false);
    STATE.calendar = null;
    return;
  }
  STATE.calendar = new window.FullCalendar.Calendar(calEl, {
    locale: "ar",
    direction: "rtl",
    initialView: "timeGridWeek",
    height: "auto",
    nowIndicator: true,
    editable: true,
    selectable: true,
    headerToolbar: {
      left: "prev,next today",
      center: "title",
      right: "dayGridMonth,timeGridWeek,timeGridDay"
    },

    eventClassNames: (arg)=>{
      const r = arg.event.extendedProps || {};
      return buildClassNames(r);
    },

    select: (info)=>{
      // open new booking at selected time
      openModal({ status: "new", start_at: info.startStr, end_at: info.endStr });
      const localStart = roundLocalTo30(toLocalInputValue(info.startStr)) || toLocalInputValue(info.startStr);
      setStartLocal(localStart);
    },

    eventClick: (info)=>{
      openModal(info.event.extendedProps);
    },

    eventDrop: async (info)=>{
      // Move appointment with availability check
      const id = info.event.id;
      const start_at = info.event.start?.toISOString();
      const end_at = (info.event.end ? info.event.end.toISOString() : start_at);

      const check = availabilityFor(start_at, end_at, id);
      if(!check.ok){
        toast("غير متاح", check.msg);
        info.revert();
        return;
      }

      // Update row in state
      const row = STATE.rows.find(r=>r.id === id);
      if(row){
        row.start_at = start_at;
        row.end_at = end_at;
        await upsertRow(row);
        await refreshUIImmediately(row);
        toast("تم ✅", "تم نقل الموعد");
      }
    },

    eventResize: async (info)=>{
      const id = info.event.id;
      const start_at = info.event.start?.toISOString();
      const end_at = (info.event.end ? info.event.end.toISOString() : start_at);

      const check = availabilityFor(start_at, end_at, id);
      if(!check.ok){
        toast("غير متاح", check.msg);
        info.revert();
        return;
      }

      const row = STATE.rows.find(r=>r.id === id);
      if(row){
        row.start_at = start_at;
        row.end_at = end_at;
        await upsertRow(row);
        await refreshUIImmediately(row);
        toast("تم ✅", "تم تعديل مدة الموعد");
      }
    }
  });

  STATE.calendar.render();
}

// ======= Data load + bind =======
async function refreshAll(){
  STATE.rows = await loadRows();
  const filtered = applyFilters(STATE.rows);

  if(STATE.calendar){
    STATE.calendar.removeAllEvents();
    STATE.calendar.addEventSource(filtered.filter(r=>r.start_at).map(r => ({...bookingToEvent(r), classNames: buildClassNames(r)})));
  }

  renderList(filtered);
  updateDayCountChip(STATE.rows);
}

function populateServices(){
  const s = el("mService");
  s.innerHTML = "";
  SERVICE_OPTIONS.forEach(opt=>{
    const o = document.createElement("option");
    o.value = opt;
    o.textContent = opt;
    s.appendChild(o);
  });
}

function wireUI(){
  setTheme(STATE.theme);
  el("maxDaily").value = String(STATE.maxDaily);
  if(el("providerCount")) el("providerCount").value = String(STATE.providerCount);
  if(el("agentName")) el("agentName").value = STATE.agentName;

  el("btnTheme").addEventListener("click", ()=>{
    setTheme(STATE.theme === "dark" ? "light" : "dark");
  });

  qsa(".nav-item").forEach(btn=>btn.addEventListener("click", ()=>switchView(btn.dataset.view)));

  ["fStatus","fUrgent","fSearch"].forEach(id=>{
    el(id).addEventListener("input", ()=>{
      const filtered = applyFilters(STATE.rows);
      if(STATE.calendar){
        STATE.calendar.removeAllEvents();
        STATE.calendar.addEventSource(filtered.filter(r=>r.start_at).map(r => ({...bookingToEvent(r), classNames: buildClassNames(r)})));
      }
      renderList(filtered);
      updateDayCountChip(STATE.rows);
    });
  });

  el("maxDaily").addEventListener("change", ()=>{
    const v = maxDaily();
    localStorage.setItem("mfn_max_daily", String(v));
    toast("تم ✅", `تم ضبط الحد اليومي إلى ${v}`);
    updateDayCountChip(STATE.rows);
    showAvailHint();
  });

  if(el("providerCount")){
    el("providerCount").addEventListener("change", ()=>{
      const v = providerCount();
      localStorage.setItem("mfn_provider_count", String(v));
      toast("تم ✅", `تم ضبط عدد المزودين المتاحين إلى ${v}`);
      showAvailHint();
    });
  }

  if(el("agentName")){
    el("agentName").addEventListener("input", ()=>{
      STATE.agentName = currentAgent();
      localStorage.setItem("mfn_agent_name", STATE.agentName);
    });
  }

  el("btnRefresh").addEventListener("click", refreshAll);

  // modal
  el("modalClose").addEventListener("click", closeModal);
  el("btnSave").addEventListener("click", saveBooking);
  el("btnDelete").addEventListener("click", deleteBooking);
  el("btnCancel").addEventListener("click", cancelBooking);
  el("btnConfirm").addEventListener("click", async ()=>{
    // Confirm should set status=confirmed + save immediately + remove any prior cancellation
    el("mStatus").value = "confirmed";
    await saveBooking();
    toast("تم ✅", "تم تأكيد الموعد");
  });

  // service other toggle
  el("mService").addEventListener("change", ()=>{
    const v = el("mService").value;
    el("mServiceOtherWrap").classList.toggle("hidden", v !== "أخرى");

    // Auto duration by service (still قابل للتعديل يدويًا)
    const mapped = SERVICE_DURATION_DEFAULTS[v];
    if(mapped){
      el("mDuration").value = String(mapped);
      syncStartFromPickers();
      ensureEndFromDuration();
      showAvailHint();
    }
  });

  // duration helper
  el("mDuration").addEventListener("change", ()=>{
    syncStartFromPickers();
    const startLocal = el("mStart").value;
    if(startLocal) el("mEnd").value = addMinutesLocal(startLocal, parseInt(el("mDuration").value||"60",10));
    showAvailHint();
  });  // Start picker is Date + Time slots (30 min). Sync into hidden mStart
  const onPickerChange = ()=>{
    syncStartFromPickers();
    ensureEndFromDuration();
    showAvailHint();
  };
  el("mDate").addEventListener("change", onPickerChange);
  el("mTime").addEventListener("change", onPickerChange);

  el("mEnd").addEventListener("change", showAvailHint);
  el("mUrgent").addEventListener("change", showAvailHint);

  // Reschedule buttons (save after availability)
  el("btnShiftMinus30").addEventListener("click", ()=>shiftAndSave(-30, 0));
  el("btnShiftPlus30").addEventListener("click", ()=>shiftAndSave(30, 0));
  el("btnShiftMinus60").addEventListener("click", ()=>shiftAndSave(-60, 0));
  el("btnShiftPlus60").addEventListener("click", ()=>shiftAndSave(60, 0));
  el("btnShiftMinusDay").addEventListener("click", ()=>shiftAndSave(0, -1));
  el("btnShiftPlusDay").addEventListener("click", ()=>shiftAndSave(0, 1));

  // New booking button
  el("btnNew").addEventListener("click", ()=>{
    openModal({ status:"new" });
    const now = new Date();
    now.setSeconds(0,0);
    // round UP to next 30-min slot
    const m = now.getMinutes();
    const up = Math.ceil(m/30)*30;
    if(up===60){ now.setHours(now.getHours()+1); now.setMinutes(0); }
    else now.setMinutes(up);
    const local = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
    setStartLocal(local);
  });

  // List row click already bound in renderList()

  // Supabase login modal
  const openLogin = ()=>{
    el("cfgUrl").value = SUPABASE_URL;
    el("cfgAnon").value = SUPABASE_ANON_KEY;
    el("loginModal").classList.remove("hidden");
  };
  el("btnLoginOpen").addEventListener("click", openLogin);
  el("loginClose").addEventListener("click", ()=>el("loginModal").classList.add("hidden"));

  el("btnDoLogin").addEventListener("click", async ()=>{
    SUPABASE_URL = el("cfgUrl").value.trim();
    SUPABASE_ANON_KEY = el("cfgAnon").value.trim();
    localStorage.setItem("mfn_supabase_url", SUPABASE_URL);
    localStorage.setItem("mfn_supabase_anon", SUPABASE_ANON_KEY);

    if(!ensureSupabaseClient()){
      toast("تنبيه", "ضع Project URL و Anon Key.");
      return;
    }

    const email = el("loginEmail").value.trim();
    const password = el("loginPass").value.trim();

    setStatus("جاري تسجيل الدخول...");
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if(error){
      setStatus("فشل الدخول", false);
      toast("فشل الدخول", error.message);
      return;
    }

    el("loginModal").classList.add("hidden");
    toast("تم ✅", "تم تسجيل الدخول");
    await refreshMode();
    await refreshAll();
  });

  el("btnLogout").addEventListener("click", async ()=>{
    if(!ensureSupabaseClient()) return;
    await sb.auth.signOut();
    toast("تم ✅", "تم تسجيل الخروج (رجعنا Local Mode)");
    await refreshMode();
    await refreshAll();
  });
}

(async function boot(){
  populateServices();
  populateTimeSlots();
  wireUI();
  await initCalendar();
  await refreshMode();
  await refreshAll();
})();