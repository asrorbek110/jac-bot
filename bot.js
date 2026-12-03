// bot.js — Telegram bot + Wialon + web server (Render uchun)
// Kerakli Environment Variables: BOT_TOKEN, WEBAPP_URL, WIALON_HOST, WIALON_TOKEN

const express = require("express");
const path = require("path");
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

// ---------------------------------------------------------------- Haydovchilar
// Kalit — mashina raqami (Wialon’dagi unit nomi bilan bir xil bo‘lishi kerak)
const DRIVERS = {
  "40S799JB": { name: "Ism", phone: "+998 xx xxx xx xx" },
  "40H774KA": { name: "Lochinbek", phone: "+998 xx xxx xx xx" },
  "40U527UB": { name: "Ism", phone: "+998 xx xxx xx xx" },
  "40O070OH": { name: "Ism", phone: "+998 xx xxx xx xx" },
  "40N294NN": { name: "Ism", phone: "+998900000000" },
  "40F433SB": { name: "Ism", phone: "+998 91 673 15 64" },
  "40D432UB": { name: "Ism", phone: "+998 91 652 71 76" },
  "40983OCA": { name: "Jumaboy", phone: "+998900000000" },
  "40970OCA": { name: "Avazbek", phone: "+998900000000" },
  "40908OCA": { name: "Temur", phone: "+998900000000" },
  "40502RCA": { name: "Ilhomjon", phone: "+998900000000" },
  "40474TBA": { name: "Ism", phone: "+998900000000" },
  "40376RCA": { name: "Nuriddin", phone: "+998900000000" },
  "40371RCA": { name: "Ganijon", phone: "+998900000000" },
  "40318RCA": { name: "Shuhrat", phone: "+998900000000" },
  "40316RCA": { name: "Azizhon", phone: "+998900000000" },
  "40298RCA": { name: "YahYo", phone: "+998900000000" },
  "40296RCA": { name: "Sharobidin", phone: "+998900000000" },
  "40287RCA": { name: "doniyorjon", phone: "+998900000000" },
  "40274RCA": { name: "Zoirjon", phone: "+998900000000" },
  "40260RCA": { name: "Umidjon", phone: "+998900000000" },
  "40209RCA": { name: "Zoirjon", phone: "+998900000000" },
  "40194RCA": { name: "Sherali", phone: "+998900000000" },
  "40183RCA": { name: "Foziljon", phone: "+998900000000" },
  "40146RCA": { name: "Ibaydullo", phone: "+998900000000" },
  "40127RCA": { name: "Javlonbek", phone: "+998900000000" },
  "40089RCA": { name: "Bahtiyor", phone: "+998900000000" },
  "40061RCA": { name: "Bahrom", phone: "+998900000000" },
  "40056RCA": { name: "Fazlidin", phone: "+998900000000" },
};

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
const CITY_Q = { name: "Quva", stop: "Quva vokzali", lat: 40.524107, lon: 72.066332 };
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

// "toF" = Farg‘onaga ketyapti, "toQ" = Quvaga ketyapti
const lastDir = {};
function direction(u) {
  const p = toXY(u.pos.y, u.pos.x);
  const dF = Math.hypot(p.x, p.y);
  const dQ = Math.hypot(p.x - Q.x, p.y - Q.y);
  if ((u.pos.s || 0) >= 5 && u.pos.c != null) {
    const c = (u.pos.c * Math.PI) / 180;
    lastDir[u.id] = Math.sin(c) * Q.x + Math.cos(c) * Q.y >= 0 ? "toQ" : "toF";
  } else if (dF < 1.5) lastDir[u.id] = "toQ"; // Farg‘onada turibdi -> Quvaga ketadi
  else if (dQ < 1.5) lastDir[u.id] = "toF"; // Quvada turibdi -> Farg‘onaga ketadi
  else if (!lastDir[u.id]) lastDir[u.id] = dF < dQ ? "toQ" : "toF";
  return lastDir[u.id];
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
        return {
        id: u.id,
        name: u.nm, // Wialon’dagi unit nomi
        plate: d ? d.plate : u.nm,
        driver: d ? d.name : field(u, ["haydovchi", "driver", "водитель"]),
        phone: d ? realPhone(d.phone) : "",
        routes: routesByUnit[u.id] || [],
        lat: u.pos.y,
        lon: u.pos.x,
        speed: u.pos.s || 0,
        time: u.pos.t,
        online: now - u.pos.t < 10 * 60, // 10 daqiqadan yangi bo‘lsa
        dir: direction(u),
        onRoute: cor.off <= CORRIDOR_KM && cor.t > -0.25 && cor.t < 1.25,
        };
      });

    cache = { updated: Date.now(), buses, cities: { F: CITY_F, Q: CITY_Q } };
  } catch (e) {
    console.error("Wialon yangilashda xato:", e.message);
  } finally {
    busy = false;
  }
}

refresh();
setInterval(refresh, 5000);

// ---------------------------------------------------------------- Web server
const app = express();

// Faqat kerakli fayllarni beramiz (bot.js ni oshkor qilmaslik uchun)
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/jac.png", (req, res) => res.sendFile(path.join(__dirname, "jac.png")));

app.get("/api/buses", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(cache);
});

// UptimeRobot shu manzilni har 5 daqiqada ping qilsin
app.get("/health", (req, res) => res.send("ok"));

app.listen(PORT, () => console.log(`Server ${PORT}-portda ishlayapti`));

// ---------------------------------------------------------------- Telegram bot
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

bot.onText(/\/start/, (msg) => {
  bot.sendMessage(
    msg.chat.id,
    "Salom! Eng yaqin mikroavtobusni topish uchun xaritani oching.",
    {
      reply_markup: {
        inline_keyboard: [[{ text: "🚐 Mikroavtobuslarni ko‘rish", web_app: { url: WEBAPP_URL } }]],
      },
    }
  );
});

bot
  .setChatMenuButton({
    menu_button: JSON.stringify({ type: "web_app", text: "Xarita", web_app: { url: WEBAPP_URL } }),
  })
  .catch(() => {});

bot.on("polling_error", (e) => console.error("Telegram:", e.message));
