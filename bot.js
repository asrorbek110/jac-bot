// bot.js — Telegram bot + Wialon + web server (Render uchun)
// Kerakli Environment Variables: BOT_TOKEN, WEBAPP_URL, WIALON_HOST, WIALON_TOKEN

const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const TelegramBot = require("node-telegram-bot-api");

const { BOT_TOKEN, WEBAPP_URL, WIALON_TOKEN } = process.env;
let WIALON_HOST = process.env.WIALON_HOST || "https://hst-api.wialon.com";
const PORT = process.env.PORT || 3000;

if (!BOT_TOKEN || !WEBAPP_URL || !WIALON_TOKEN) {
  console.error("BOT_TOKEN, WEBAPP_URL va WIALON_TOKEN o‘rnatilmagan!");
  process.exit(1);
}
if (!/^https?:\/\//.test(WIALON_HOST)) WIALON_HOST = "https://" + WIALON_HOST;
WIALON_HOST = WIALON_HOST.replace(/\/+$/, "");

// Adminlar (Telegram ID). Render'da ADMIN_IDS o‘zgaruvchisi berilsa, shu ishlatiladi: 111;222;333
const ADMIN_IDS = new Set(
  (process.env.ADMIN_IDS || "5654580723;5006989;1134922357;1763176856;1271439657").split(/[;,\s]+/).filter(Boolean)
);

// ---------------------------------------------------------------- Haydovchilar
// Ro‘yxat drivers.js faylida (kalit — mashina raqami). Fayl topilmasa, bot ishlaydi, lekin ismlar chiqmaydi.
let DRIVERS = {// Haydovchilar ro‘yxati. Kalit — mashina raqami (Wialon’dagi unit nomi bilan bir xil bo‘lishi kerak).
// Bu faylni bot.js'dan alohida saqlang: bot.js yangilansa ham haydovchilar ma’lumoti o‘chib ketmaydi.

  "40S799JB": { name: "Shofyor", phone: "+998 12 123 12 12" },
  "40H774KA": { name: "Lochinbek", phone: "+998 12 345 67 89" },
  "40U527UB": { name: "Shofyor", phone: "+998 77 888 99 00" },
  "40O070OH": { name: "Shofyor", phone: "+998 20 001 01 02" },
  "40N294NN": { name: "Shofyor", phone: "+998 77 444 44 44" },
  "40F433SB": { name: "Akmal", phone: "+998 91 673 15 64" },
  "40D432UB": { name: "Shofyor", phone: "+998 91 652 71 76" },
  "40983OCA": { name: "Jumaboy", phone: "+998 50 175 27 69" },
  "40970OCA": { name: "Avazbek", phone: "+998 91 046 67 00" },
  "40908OCA": { name: "Temur", phone: "+998 91 884 55 54" },
  "40502RCA": { name: "Ilhomjon", phone: "+998 90 111 11 08" },
  "40474TBA": { name: "Olimjon", phone: "+998 90 900 11 11" },
  "40376RCA": { name: "Nuriddin", phone: "+998 91 124 00 56" },
  "40371RCA": { name: "Ganijon", phone: "+998 95 951 59 52" },
  "40318RCA": { name: "Shuhrat", phone: "+998 91 651 23 45" },
  "40316RCA": { name: "Azizhon", phone: "+998 99 649 61 56" },
  "40298RCA": { name: "YahYo", phone: "+998 90 100 00 00" },
  "40296RCA": { name: "Sharobiddin", phone: "+998 91 114 52 72" },
  "40287RCA": { name: "doniyorjon", phone: "+998 91 285 22 04" },
  "40274RCA": { name: "Zoirjon", phone: "+998 99 941 99 97" },
  "40260RCA": { name: "Umidjon", phone: "+998 91 045 47 77" },
  "40209RCA": { name: "Zoirjon", phone: "+998 50 999 29 14" },
  "40194RCA": { name: "Sherali", phone: "+998 90 230 95 03" },
  "40183RCA": { name: "Foziljon", phone: "+998 94 882 31 39" },
  "40146RCA": { name: "Ibaydullo", phone: "+998 33 778 28 52" },
  "40127RCA": { name: "Javlonbek", phone: "+998 95 040 52 57" },
  "40089RCA": { name: "Bahtiyor", phone: "+998 90 838 26 27" },
  "40061RCA": { name: "Bahrom", phone: "+998 90 111 11 89" },
  "40056RCA": { name: "Fazlidin", phone: "+998 94 490 60 40" },
};
try { DRIVERS = require("./drivers"); } catch (e) { console.error("drivers.js topilmadi:", e.message); }

// Raqamni solishtirish uchun tozalash: bo‘shliq, tire va h.k. olib tashlanadi
const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

const DRIVERS_BY_PLATE = {};
for (const [plate, d] of Object.entries(DRIVERS)) DRIVERS_BY_PLATE[norm(plate)] = { plate, ...d };

// Unit nomi "40 983 OCA", "40983OCA Damas" kabi bo‘lsa ham topadi
function findDriver(unitName) {
  const n = norm(unitName);
  if (DRIVERS_BY_PLATE[n]) return DRIVERS_BY_PLATE[n];
  for (const key of Object.keys(DRIVERS_BY_PLATE)) if (n.includes(key)) return DRIVERS_BY_PLATE[key];
  return null;
}

// "+998 xx xxx..." yoki "+998900000000" kabi to‘ldirilmagan raqamlarni o‘tkazib yuboramiz
function realPhone(p) {
  const digits = String(p || "").replace(/\D/g, "");
  if (digits.length !== 12 || !digits.startsWith("998")) return "";
  if (digits === "998900000000" || /^998(\d)\1{8}$/.test(digits)) return "";
  return "+" + digits;
}

// ---------------------------------------------------------------- Yo‘nalish (Farg‘ona ⇄ Quva)
// Farg‘ona vokzali koordinatasi
const CITY_F = { name: "Farg‘ona", stop: "Farg‘ona vokzali", lat: 40.389002, lon: 71.790823 };
const CITY_Q = { name: "Quva", stop: "Quva markazi", lat: 40.524107, lon: 72.066332 };
const CORRIDOR_KM = 8; // yo‘l chizig‘idan shuncha km uzoqdagi mashinalar hisobga olinmaydi

const KX = 111.32 * Math.cos((CITY_F.lat * Math.PI) / 180);
const KY = 110.57;
const toXY = (lat, lon) => ({ x: (lon - CITY_F.lon) * KX, y: (lat - CITY_F.lat) * KY });
const Q = toXY(CITY_Q.lat, CITY_Q.lon);

// t: 0 = Farg‘ona, 1 = Quva; off: yo‘l chizig‘idan chetlik (km)
function corridor(lat, lon) {
  const p = toXY(lat, lon);
  const t = (p.x * Q.x + p.y * Q.y) / (Q.x * Q.x + Q.y * Q.y);
  const c = Math.min(1, Math.max(0, t));
  return { t, off: Math.hypot(p.x - Q.x * c, p.y - Q.y * c) };
}

const ROUTE_KM = Math.hypot(Q.x, Q.y); // Farg‘ona–Quva orasidagi to‘g‘ri chiziq masofasi (km)

// Yo‘nalishni mashinaning oxirgi 3 daqiqadagi siljishidan aniqlaymiz (course'dan ishonchliroq)
// "toF" = Farg‘onaga ketyapti, "toQ" = Quvaga ketyapti
const lastDir = {};
const hist = {};
function direction(u, along) {
  const p = toXY(u.pos.y, u.pos.x);
  const dF = Math.hypot(p.x, p.y);
  const dQ = Math.hypot(p.x - Q.x, p.y - Q.y);
  const speed = u.pos.s || 0;
  const a = along * ROUTE_KM;
  const h = (hist[u.id] ||= []);
  if (!h.length || h[h.length - 1].ts !== u.pos.t) h.push({ ts: u.pos.t, a });
  while (h.length > 1 && u.pos.t - h[0].ts > 180) h.shift();
  const d = a - h[0].a;
  if (speed < 5 && dF < 1.5) lastDir[u.id] = "toQ"; // Farg‘onada turibdi -> Quvaga ketadi
  else if (speed < 5 && dQ < 1.5) lastDir[u.id] = "toF"; // Quvada turibdi -> Farg‘onaga ketadi
  else if (Math.abs(d) >= 0.15) lastDir[u.id] = d > 0 ? "toQ" : "toF";
  else if (speed >= 15 && u.pos.c != null) {
    const c = (u.pos.c * Math.PI) / 180;
    lastDir[u.id] = Math.sin(c) * Q.x + Math.cos(c) * Q.y >= 0 ? "toQ" : "toF";
  } else if (!lastDir[u.id]) lastDir[u.id] = dF < dQ ? "toQ" : "toF";
  return lastDir[u.id];
}

// Mashinalarning izi: faqat oxirgi 60 soniya saqlanadi (keyin o‘zi yo‘qoladi)
const TRAIL_MS = 60000;
const trails = {};
function pushTrail(u) {
  const now = Date.now();
  const t = (trails[u.id] ||= []);
  while (t.length && now - t[0][2] > TRAIL_MS + 10000) t.shift();
  const p = [+u.pos.y.toFixed(5), +u.pos.x.toFixed(5), now];
  const last = t[t.length - 1];
  const m = last ? Math.hypot((p[0] - last[0]) * 111320, (p[1] - last[1]) * 111320 * Math.cos((p[0] * Math.PI) / 180)) : 999;
  if (m > 15) t.push(p);
}
// Brauzerga nuqtalar yoshi (soniya) bilan beriladi, shunda soat farqi xalaqit bermaydi
function trailsOut() {
  const now = Date.now(), out = {};
  for (const id in trails) {
    const t = trails[id].filter((p) => now - p[2] < TRAIL_MS).map((p) => [p[0], p[1], Math.round((now - p[2]) / 1000)]);
    if (t.length > 1) out[id] = t;
  }
  return out;
}

// Liniyadan chiqqan (uyiga ketgan) mashinalarni aniqlash: uzoq vaqt bir joyda turib qolsa, xaritadan yashiriladi.
// Yana yura boshlasa, o‘zi darrov qaytib chiqadi.
const IDLE_AWAY_MIN = 15; // terminaldan uzoqda shuncha daqiqa turib qolsa -> liniyada emas
const IDLE_TERMINAL_MIN = 60; // vokzal/Quva terminalida kutish uchun ko‘proq vaqt beriladi
const still = {};
function idleMin(u) {
  const p = toXY(u.pos.y, u.pos.x), now = Date.now(), s = still[u.id];
  if (!s || Math.hypot(p.x - s.x, p.y - s.y) > 0.15) { // 150 m dan ko‘p siljigan bo‘lsa, hisob qaytadan boshlanadi
    still[u.id] = { x: p.x, y: p.y, since: now };
    return 0;
  }
  return (now - s.since) / 60000;
}
function isOffDuty(u, idle) {
  if ((u.pos.s || 0) >= 5) return false;
  const p = toXY(u.pos.y, u.pos.x);
  const nearTerminal = Math.min(Math.hypot(p.x, p.y), Math.hypot(p.x - Q.x, p.y - Q.y)) < 0.6;
  return idle > (nearTerminal ? IDLE_TERMINAL_MIN : IDLE_AWAY_MIN);
}

// Oxirgi 10 daqiqadagi o‘rtacha harakat tezligi (to‘xtab turgan paytlar hisobga olinmaydi)
const spd = {};
function avgSpeed(u) {
  const s = (spd[u.id] ||= []);
  const wall = Date.now() / 1000;
  if ((u.pos.s || 0) >= 5 && (!s.length || s[s.length - 1].ts !== u.pos.t)) s.push({ ts: u.pos.t, v: u.pos.s });
  while (s.length && wall - s[0].ts > 600) s.shift();
  return s.length >= 3 ? s.reduce((x, y) => x + y.v, 0) / s.length : 0;
}

// ---------------------------------------------------------------- Wialon
let sid = null;

async function wialon(svc, params, retry = true) {
  const body = new URLSearchParams({ svc, params: JSON.stringify(params) });
  if (sid && svc !== "token/login") body.set("sid", sid);

  const res = await fetch(`${WIALON_HOST}/wialon/ajax.html`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await res.json();

  if (data && typeof data === "object" && data.error) {
    // 1 = sessiya tugagan -> qayta kiramiz
    if (data.error === 1 && retry && svc !== "token/login") {
      await login();
      return wialon(svc, params, false);
    }
    throw new Error(`Wialon xatosi ${data.error} (${svc})`);
  }
  return data;
}

async function login() {
  const d = await wialon("token/login", { token: WIALON_TOKEN });
  sid = d.eid;
  console.log("Wialon’ga kirildi");
}

// Custom field qiymatini nomi bo‘yicha olish (Wialon’da unit -> Custom fields)
function field(unit, names) {
  const flds = unit.flds || {};
  for (const f of Object.values(flds)) {
    if (names.includes(String(f.n).trim().toLowerCase())) return String(f.v || "").trim();
  }
  return "";
}

let cache = { updated: 0, buses: [] };
let wstate = { ok: false, at: 0, err: "hali ulanmagan" };
let busy = false;

async function refresh() {
  if (busy) return;
  busy = true;
  try {
    if (!sid) await login();

    // 1 = asosiy, 8 = custom fields, 1024 = oxirgi xabar va pozitsiya
    const units = await wialon("core/search_items", {
      spec: { itemsType: "avl_unit", propName: "sys_name", propValueMask: "*", sortType: "sys_name" },
      force: 1,
      flags: 1 | 8 | 1024,
      from: 0,
      to: 0,
    });

    // Guruhlar = marshrutlar (masalan "Farg‘ona → Toshkent")
    const groups = await wialon("core/search_items", {
      spec: { itemsType: "avl_unit_group", propName: "sys_name", propValueMask: "*", sortType: "sys_name" },
      force: 1,
      flags: 1,
      from: 0,
      to: 0,
    });

    const routesByUnit = {};
    for (const g of groups.items || []) {
      for (const id of g.u || []) (routesByUnit[id] ||= []).push(g.nm);
    }

    const now = Math.floor(Date.now() / 1000);
    const buses = (units.items || [])
      .filter((u) => u.pos && typeof u.pos.y === "number")
      .map((u) => {
        const d = findDriver(u.nm);
        const cor = corridor(u.pos.y, u.pos.x);
        pushTrail(u);
        const idle = idleMin(u);
        return {
        id: u.id,
        name: u.nm, // Wialon’dagi unit nomi
        plate: d ? d.plate : u.nm,
        hidden: !!db.hidden[d ? d.plate : u.nm], // admin paneldan yashirilgan
        driver: d ? d.name : field(u, ["haydovchi", "driver", "водитель"]),
        phone: d ? realPhone(d.phone) : "",
        rating: d ? ratingOf(d.plate) : null,
        routes: routesByUnit[u.id] || [],
        lat: u.pos.y,
        lon: u.pos.x,
        speed: u.pos.s || 0,
        time: u.pos.t,
        online: now - u.pos.t < 10 * 60, // 10 daqiqadan yangi bo‘lsa
        idle: Math.round(idle), // necha daqiqadan beri bir joyda turibdi
        offDuty: isOffDuty(u, idle),
        dir: direction(u, cor.t),
        t: cor.t, // yo‘ldagi o‘rni: 0 = Farg‘ona, 1 = Quva
        age: now - u.pos.t, // signal necha soniya oldin kelgan
        avg: avgSpeed(u),
        onRoute: cor.off <= CORRIDOR_KM && cor.t > -0.25 && cor.t < 1.25,
        };
      });

    cache = { updated: Date.now(), buses, cities: { F: CITY_F, Q: CITY_Q } };
    wstate = { ok: true, at: Date.now(), err: "" };
  } catch (e) {
    console.error("Wialon yangilashda xato:", e.message);
    wstate = { ok: false, at: Date.now(), err: e.message };
  } finally {
    busy = false;
  }
}

refresh();
setInterval(refresh, 5000);

// ---------------------------------------------------------------- Statistika (admin panel uchun)
// Doimiy saqlash: Render'da UPSTASH_REDIS_REST_URL va UPSTASH_REDIS_REST_TOKEN berilsa, ma’lumot Upstash (Redis) bazasida
// saqlanadi va qayta deploy qilinganda ham o‘chmaydi. Berilmasa data.json ishlatiladi (Render'da u vaqtinchalik).
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");
const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/+$/, "");
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || "";
const USE_REDIS = !!(REDIS_URL && REDIS_TOKEN);
const DB_KEY = "jacbot:db";

let db = { users: {}, daily: {}, ratings: {}, hidden: {}, feedback: [] }; // hidden: admin yashirgan mashinalar, feedback: takliflar // ratings: { raqam: { foydalanuvchiId: [yulduz, vaqt] } }
let dbReady = false; // baza to‘liq yuklanmaguncha saqlamaymiz, aks holda eski ma’lumot ustiga bo‘sh yozib yuborishimiz mumkin
let dirty = false;
const sessions = new Map(); // foydalanuvchi -> oxirgi faollik vaqti

async function redis(cmd) {
  const r = await fetch(REDIS_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

// Haydovchining o‘rtacha bahosi (kesh bilan)
const aggCache = {};
function ratingOf(plate) {
  if (aggCache[plate]) return aggCache[plate];
  const r = Object.values(db.ratings[plate] || {});
  const n = r.length;
  return (aggCache[plate] = { avg: n ? +(r.reduce((s, x) => s + x[0], 0) / n).toFixed(2) : 0, n });
}

async function loadDb() {
  try {
    let loaded = null;
    if (USE_REDIS) {
      const v = await redis(["GET", DB_KEY]);
      if (v) loaded = JSON.parse(v);
    } else {
      try { loaded = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch (e) {}
    }
    if (loaded) db = loaded;
    db.users ||= {}; db.daily ||= {}; db.ratings ||= {}; db.hidden ||= {}; db.feedback ||= [];
    for (const k of Object.keys(aggCache)) delete aggCache[k];
    dbReady = true;
    console.log(`Baza yuklandi (${USE_REDIS ? "Upstash" : "data.json"}): ${Object.keys(db.users).length} ta foydalanuvchi`);
  } catch (e) {
    console.error("Baza yuklanmadi, 10 soniyadan keyin qayta uriniladi:", e.message);
    setTimeout(loadDb, 10000);
  }
}

async function saveDb() {
  if (!dirty || !dbReady) return;
  dirty = false;
  const cutoff = dayKey(Date.now() - 120 * 86400000);
  for (const k of Object.keys(db.daily)) if (k < cutoff) delete db.daily[k];
  try {
    const s = JSON.stringify(db);
    if (USE_REDIS) await redis(["SET", DB_KEY, s]);
    else { fs.writeFileSync(DATA_FILE + ".tmp", s); fs.renameSync(DATA_FILE + ".tmp", DATA_FILE); }
  } catch (e) {
    dirty = true; // keyingi safar qayta uriniladi
    console.error("Baza saqlanmadi:", e.message);
  }
}
setInterval(saveDb, USE_REDIS ? 60000 : 15000); // Upstash bepul limitini tejash uchun daqiqada bir marta
process.on("SIGTERM", async () => { await saveDb(); process.exit(0); });
loadDb();

function dayKey(ms = Date.now()) { return new Date(ms + 5 * 3600000).toISOString().slice(0, 10); } // O‘zbekiston vaqti
const dayRec = (k = dayKey()) => (db.daily[k] ||= { u: [], o: 0, FQ: 0, QF: 0 });

function touchUser(u) {
  const r = (db.users[u.id] ||= { first: dayKey(), opens: 0 });
  r.n = [u.first_name, u.last_name].filter(Boolean).join(" ");
  r.u = u.username || "";
  r.last = Date.now();
  dirty = true;
  return r;
}
function track(u, ev) {
  const r = touchUser(u);
  sessions.set(String(u.id), Date.now());
  if (ev === "open") {
    r.opens++;
    const d = dayRec();
    d.o++;
    if (!d.u.includes(String(u.id))) d.u.push(String(u.id));
  } else if (ev === "FQ" || ev === "QF") dayRec()[ev]++;
}

// Telegram miniapp'dan kelgan initData ni tekshiradi (soxtalashtirib bo‘lmaydi)
function verifyInitData(initData, maxAgeSec) {
  try {
    const p = new URLSearchParams(initData);
    const hash = p.get("hash");
    if (!hash) return null;
    p.delete("hash");
    const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
    const secret = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
    const calc = crypto.createHmac("sha256", secret).update(check).digest("hex");
    if (calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
    if (Date.now() / 1000 - Number(p.get("auth_date")) > maxAgeSec) return null;
    const u = JSON.parse(p.get("user"));
    return u && u.id ? u : null;
  } catch (e) { return null; }
}

function stats() {
  const now = Date.now(), today = dayKey();
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const k = dayKey(now - i * 86400000), d = db.daily[k] || { u: [], o: 0, FQ: 0, QF: 0 };
    days.push({ day: k.slice(8) + "." + k.slice(5, 7), users: d.u.length, opens: d.o, FQ: d.FQ, QF: d.QF });
  }
  const t = days[6];
  const all = Object.values(db.daily);
  const users = Object.values(db.users);
  const bs = cache.buses;
  const on = bs.filter((b) => b.online);
  return {
    now,
    online: [...sessions.values()].filter((x) => now - x < 90000).length,
    totalUsers: users.length,
    newToday: users.filter((u) => u.first === today).length,
    today: { users: t.users, opens: t.opens, FQ: t.FQ, QF: t.QF },
    total: { FQ: all.reduce((s, d) => s + d.FQ, 0), QF: all.reduce((s, d) => s + d.QF, 0), opens: all.reduce((s, d) => s + d.o, 0) },
    days,
    buses: {
      total: bs.length,
      online: on.length,
      line: on.filter((x) => !x.offDuty && !x.hidden).length, // liniyada ishlayotganlar
      off: on.filter((x) => x.offDuty).length, // uyiga ketganlar (yashirilgan)
      moving: on.filter((b) => b.speed >= 5).length,
      hiddenN: bs.filter((x) => x.hidden).length,
      list: bs
        .map((x) => ({ plate: x.plate, driver: x.driver, online: x.online, moving: x.speed >= 5, off: x.offDuty, hidden: !!x.hidden, ageMin: Math.round(x.age / 60) }))
        .sort((p, q) => String(p.plate).localeCompare(String(q.plate))),
      offline: bs.filter((b) => !b.online).sort((x, y) => y.age - x.age).slice(0, 12).map((b) => ({ plate: b.plate, driver: b.driver, ageMin: Math.round(b.age / 60) })),
    },
    ratings: Object.keys(db.ratings)
      .map((p) => ({ plate: p, driver: (DRIVERS_BY_PLATE[norm(p)] || {}).name || "", ...ratingOf(p) }))
      .filter((x) => x.n)
      .sort((x, y) => y.avg - x.avg || y.n - x.n)
      .slice(0, 40),
    storage: { redis: USE_REDIS, ready: dbReady },
    feedback: db.feedback.slice(0, 30),
    sources: users.reduce((m, u) => ((m[u.src || "boshqa"] = (m[u.src || "boshqa"] || 0) + 1), m), {}),
    wialon: wstate,
    recent: users.sort((x, y) => y.last - x.last).slice(0, 15).map((u) => ({ n: u.n, u: u.u, last: u.last, opens: u.opens })),
    broadcast: bc,
  };
}
let bc = null; // oxirgi xabar yuborish holati

// ---------------------------------------------------------------- Web server
const app = express();
app.use(express.json({ limit: "10kb" }));

// Faqat kerakli fayllarni beramiz (bot.js ni oshkor qilmaslik uchun)
// no-cache: Telegram eski sahifani eslab qolmasin, yangilanish darrov ko‘rinsin
app.get("/", (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.sendFile(path.join(__dirname, "index.html"));
});
// Mashina rasmi. Yangi nom: van.png (eski jac.png / jac.png.png fayllar bilan adashmaslik uchun).
// van.png bo‘lmasa, eski nomlar zaxira sifatida ishlatiladi. no-cache: rasm almashtirilsa, darrov yangisi ko‘rinadi.
app.get(["/van.png", "/jac.png"], (req, res) => {
  const f = ["van.png", "jac.png.png", "jac.png"].map((n) => path.join(__dirname, n)).find((p) => fs.existsSync(p));
  if (!f) return res.status(404).end();
  res.set("Cache-Control", "no-cache");
  res.type("png").sendFile(f);
});

app.get("/api/trails", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(trailsOut());
});

app.get("/api/buses", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ ...cache, buses: cache.buses.filter((x) => !x.hidden) }); // yashirilganlar yo‘lovchiga ko‘rinmaydi
});

// UptimeRobot shu manzilni har 5 daqiqada ping qilsin
app.get("/health", (req, res) => res.send("ok"));


// ---- Statistika va admin API
const tgUser = (req, maxAge) => verifyInitData(req.get("X-Init-Data") || "", maxAge);
app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "admin.html")));

app.post("/api/track", (req, res) => {
  const u = tgUser(req, 7 * 86400);
  if (u && ["open", "ping", "FQ", "QF"].includes(req.body && req.body.event)) track(u, req.body.event);
  res.json({ ok: true });
});

// Yo‘lovchi haydovchini baholaydi (1–5). Har bir odam har bir haydovchiga bitta baho beradi, qayta bossa yangilanadi.
app.post("/api/rate", (req, res) => {
  const u = tgUser(req, 7 * 86400);
  if (!u) return res.status(403).json({ error: "Telegram ichida oching" });
  const body = req.body || {};
  const d = DRIVERS_BY_PLATE[norm(body.plate)];
  const s = Math.round(Number(body.stars));
  if (!d || !(s >= 1 && s <= 5)) return res.status(400).json({ error: "noto‘g‘ri so‘rov" });
  (db.ratings[d.plate] ||= {})[u.id] = [s, Date.now()];
  delete aggCache[d.plate];
  dirty = true;
  res.json(ratingOf(d.plate));
});

const adminOnly = (req, res, next) => {
  const u = tgUser(req, 86400);
  if (!u || !ADMIN_IDS.has(String(u.id))) return res.status(403).json({ error: "ruxsat yo‘q" });
  next();
};
app.get("/api/admin/stats", adminOnly, (req, res) => { res.set("Cache-Control", "no-store"); res.json(stats()); });

app.post("/api/admin/broadcast", adminOnly, (req, res) => {
  const text = String((req.body && req.body.text) || "").trim().slice(0, 3500);
  if (!text) return res.status(400).json({ error: "matn bo‘sh" });
  if (bc && !bc.done) return res.status(409).json({ error: "oldingi yuborish hali tugamagan" });
  const ids = Object.keys(db.users);
  bc = { total: ids.length, sent: 0, failed: 0, done: false };
  res.json(bc);
  (async () => {
    for (const id of ids) {
      try { await bot.sendMessage(id, text); bc.sent++; } catch (e) { bc.failed++; }
      await new Promise((r) => setTimeout(r, 60)); // Telegram limitiga tushmaslik uchun
    }
    bc.done = true;
  })();
});


// ---- Bot manzili (ulashish tugmasi va QR plakat uchun)
let botUsername = "";

app.get("/api/config", (req, res) => res.json({ bot: botUsername }));

// ---- Taklif va shikoyat: adminlarga botda keladi va admin panelda saqlanadi
const fbHits = new Map();
app.post("/api/feedback", (req, res) => {
  const u = tgUser(req, 7 * 86400);
  if (!u) return res.status(403).json({ error: "Telegram ichida oching" });
  const body = req.body || {};
  const text = String(body.text || "").trim().slice(0, 600);
  const type = body.type === "idea" ? "idea" : "complaint";
  const plate = String(body.plate || "").trim().slice(0, 20);
  if (text.length < 5) return res.status(400).json({ error: "matn qisqa" });
  const now = Date.now();
  const hits = (fbHits.get(u.id) || []).filter((t) => now - t < 3600000);
  if (hits.length >= 5) return res.status(429).json({ error: "juda ko‘p, keyinroq yozing" }); // soatiga 5 tagacha
  hits.push(now);
  fbHits.set(u.id, hits);
  const name = [u.first_name, u.last_name].filter(Boolean).join(" ");
  db.feedback.unshift({ id: u.id, n: name, u: u.username || "", type, text, plate, ts: now });
  db.feedback.length = Math.min(db.feedback.length, 200);
  dirty = true;
  const msg = `${type === "idea" ? "💡 Taklif" : "⚠️ Shikoyat"}${plate ? " · " + plate : ""}\n\n${text}\n\n— ${name || "Noma’lum"}${u.username ? " @" + u.username : ""} (${u.id})`;
  for (const id of ADMIN_IDS) bot.sendMessage(id, msg).catch(() => {});
  res.json({ ok: true });
});

// ---- Admin: mashinani yo‘lovchilardan yashirish yoki qaytarish
app.post("/api/admin/hide", adminOnly, (req, res) => {
  const plate = String((req.body && req.body.plate) || "").slice(0, 30);
  if (!plate) return res.status(400).json({ error: "raqam yo‘q" });
  const hidden = !!(req.body && req.body.hidden);
  if (hidden) db.hidden[plate] = true; else delete db.hidden[plate];
  for (const x of cache.buses) if (x.plate === plate) x.hidden = hidden; // darrov ta’sir qilsin
  dirty = true;
  res.json({ ok: true });
});

// ---- Chop etiladigan QR plakat: /poster (bot manzili o‘zi aniqlanadi)
function posterHtml(svg, user) {
  return `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Plakat</title>
<style>
@page{size:A4;margin:0}
*{box-sizing:border-box}
body{margin:0;background:#e9edf1;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#0b1117}
.bar{position:sticky;top:0;z-index:2;padding:10px;text-align:center;background:#0b1117;color:#fff;font-size:14px}
.bar button{border:0;border-radius:999px;padding:10px 20px;font-weight:700;font-size:15px;background:#ffb703;color:#1a1100;cursor:pointer;margin-left:8px}
.page{width:210mm;height:297mm;margin:12px auto;background:#fff;padding:16mm 14mm;display:flex;flex-direction:column;align-items:center;text-align:center;position:relative;overflow:hidden}
.page::before{content:"";position:absolute;left:0;right:0;top:0;height:74mm;background:linear-gradient(135deg,#ffb703,#ff8a00)}
.hd{position:relative;color:#1a1100}
.hd h1{font-size:46pt;margin:0;line-height:1.05;font-weight:900}
.hd p{font-size:18pt;margin:5mm 0 0;font-weight:800}
.qr{position:relative;margin-top:12mm;background:#fff;padding:7mm;border-radius:8mm;box-shadow:0 6mm 14mm rgba(0,0,0,.2);width:108mm}
.qr svg{display:block;width:100%;height:auto}
.scan{margin-top:9mm;font-size:24pt;font-weight:900}
.user{font-size:20pt;font-weight:700;color:#555;margin-top:2mm}
.list{margin-top:9mm;font-size:16pt;line-height:1.7;font-weight:600}
.ru{margin-top:8mm;font-size:14pt;color:#444;max-width:150mm}
@media print{body{background:#fff}.bar{display:none}.page{margin:0}}
</style></head><body>
<div class="bar">A4 plakat <button onclick="window.print()">🖨 Chop etish / PDF qilib saqlash</button></div>
<div class="page">
  <div class="hd"><h1>Mikroavtobus<br>qayerda?</h1><p>Farg‘ona ⇄ Quva</p></div>
  <div class="qr">${svg}</div>
  <div class="scan">📱 Skanerlang va ko‘ring</div>
  <div class="user">@${user}</div>
  <div class="list">🚐 Eng yaqin mashina xaritada<br>⏱ Necha daqiqada kelishi<br>👤 Haydovchi va baho</div>
  <div class="ru">Где микроавтобус? Отсканируйте QR-код и смотрите на карте в реальном времени.</div>
</div></body></html>`;
}
app.get("/poster", async (req, res) => {
  if (!botUsername) return res.status(503).send("Bot manzili hali aniqlanmadi. Bir necha soniyadan keyin sahifani yangilang.");
  try {
    const QRCode = require("qrcode"); // package.json'da bor; o‘rnatilmagan bo‘lsa, xato xabari chiqadi
    const svg = await QRCode.toString(`https://t.me/${botUsername}?start=qr`, { type: "svg", margin: 0, color: { dark: "#0b1117", light: "#ffffff" } });
    res.set("Cache-Control", "no-cache").type("html").send(posterHtml(svg, botUsername));
  } catch (e) {
    res.status(500).send("Plakat tayyorlanmadi: " + e.message);
  }
});

app.listen(PORT, () => console.log(`Server ${PORT}-portda ishlayapti`));

// Render bepul tarifida 15 daqiqa so‘rov bo‘lmasa server uxlab qoladi.
// Ishlab turganda har 10 daqiqada o‘ziga so‘rov yuborib, uxlatmaymiz.
setInterval(() => {
  fetch(WEBAPP_URL.replace(/\/+$/, "") + "/health").catch(() => {});
}, 10 * 60 * 1000);

// ---------------------------------------------------------------- Telegram bot
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

// /start: sizning matningiz. Qo‘shimcha: manbani yozib boradi (qr, share) va "Do‘stingga yubor" tugmasi bor.
const WELCOME = `Assalomu alaykum! 👋

🚐 Dolina JAC Bot xizmatiga xush kelibsiz!

Endi Farg‘ona ⇄ Quva yo‘nalishida mikroavtobus kutib vaqtingizni yo‘qotmang!

📍 Mikroavtobuslarni xaritada jonli kuzating.
⏱ Sizga qancha vaqtda yetib kelishini bilib oling.
📞 Haydovchi bilan bir tugma orqali bog‘laning.
🚘 Yo‘nalishdagi boshqa mikroavtobuslarni ham ko‘ring.

Safaringizni oldindan rejalashtiring va vaqtingizni tejang! 😊

👇 Mikroavtobuslarni ko‘rish uchun quyidagi tugmani bosing:`;

bot.onText(/^\/start(?:\s+(\S+))?/, (msg, m) => {
  if (msg.from) {
    const r = touchUser(msg.from);
    const src = (m && m[1] ? m[1] : "").slice(0, 20); // qr = plakatdan, share = do‘st yuborgan
    if (src && !r.src) { r.src = src; dirty = true; }
  }
  const kb = [[{ text: "🗺️ Xaritani ochish", web_app: { url: WEBAPP_URL } }]];
  if (botUsername) {
    const link = "https://t.me/share/url?url=" + encodeURIComponent(`https://t.me/${botUsername}?start=share`) + "&text=" + encodeURIComponent("Farg‘ona–Quva mikroavtobuslari qayerda? / Где микроавтобусы Фергана–Кува?");
    kb.push([{ text: "↗ Do‘stingga yubor / Отправить другу", url: link }]);
  }
  bot.sendMessage(msg.chat.id, WELCOME, { reply_markup: { inline_keyboard: kb } }).catch((e) => console.error("start:", e.message));
});

bot
  .setChatMenuButton({
    menu_button: JSON.stringify({ type: "web_app", text: "Xarita", web_app: { url: WEBAPP_URL } }),
  })
  .catch(() => {});

bot.getMe().then((me) => { botUsername = me.username || ""; }).catch(() => {});

bot.on("polling_error", (e) => console.error("Telegram:", e.message));

// Admin buyruqlari
const isAdmin = (msg) => msg.from && ADMIN_IDS.has(String(msg.from.id));

bot.onText(/^\/admin/, (msg) => {
  if (!isAdmin(msg)) return;
  bot.sendMessage(msg.chat.id, "Admin panel", {
    reply_markup: { inline_keyboard: [[{ text: "📊 Admin panelni ochish", web_app: { url: WEBAPP_URL.replace(/\/+$/, "") + "/admin" } }]] },
  });
});

bot.onText(/^\/stats/, (msg) => {
  if (!isAdmin(msg)) return;
  const s = stats();
  bot.sendMessage(
    msg.chat.id,
    `📊 Statistika\n\n🟢 Hozir onlayn: ${s.online}\n👥 Jami foydalanuvchi: ${s.totalUsers} (bugun yangi: ${s.newToday})\n📅 Bugun: ${s.today.users} kishi, ${s.today.opens} marta ochildi\n🧭 Bugun yo‘nalish: Farg‘ona→Quva ${s.today.FQ}, Quva→Farg‘ona ${s.today.QF}\n🚐 Mashinalar: ${s.buses.online}/${s.buses.total} onlayn, ${s.buses.moving} tasi yurmoqda\n📡 Wialon: ${s.wialon.ok ? "ulangan" : "xato — " + s.wialon.err}`
  );
});
