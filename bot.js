const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');

const BOT_TOKEN = process.env.BOT_TOKEN;
const WEBAPP_URL = process.env.WEBAPP_URL;
const WIALON_HOST = process.env.WIALON_HOST;
const WIALON_TOKEN = process.env.WIALON_TOKEN;

// ADMINLAR RO'YXATI:
const ADMIN_IDS = new Array(5654580723, 5006989, 1134922357, 1763176856, 1271439657);


// BARCHA MASHINALAR RO'YXATI:
const DRIVER_CONTACTS = {
  "40S799JB": { name: "JAC (40 S 799 JB)", phone: "" },
  "40H774KA": { name: "Lochinbek (40 H 774 KA)", phone: "" },
  "40U527UB": { name: "JAC (40 U 527 UB)", phone: "" },
  "40O070OH": { name: "JAC (40 O 070 OH)", phone: "" },
  "40N294NN": { name: "JAC (40 N 294 NN)", phone: "" },
  "40F433SB": { name: "JAC (40 F 433 SB)", phone: "+998916731564" },
  "40D432UB": { name: "JAC (40 D 432 UB)", phone: "+998916527176" },
  "40983OCA": { name: "Jumaboy (40 983 OCA)", phone: "" },
  "40970OCA": { name: "Avazbek (40 970 OCA)", phone: "" },
  "40908OCA": { name: "Temur (40 908 OCA)", phone: "" },
  "40502RCA": { name: "Ilhomjon (40 502 RCA)", phone: "" },
  "40474TBA": { name: "JAC (40 474 TBA)", phone: "" },
  "40376RCA": { name: "Nuriddin (40 376 RCA)", phone: "" },
  "40371RCA": { name: "Ganijon (40 371 RCA)", phone: "" },
  "40318RCA": { name: "Shuhrat (40 318 RCA)", phone: "" },
  "40316RCA": { name: "Azizhon (40 316 RCA)", phone: "" },
  "40298RCA": { name: "Yahyo (40 298 RCA)", phone: "" },
  "40296RCA": { name: "Sharobidin (40 296 RCA)", phone: "" },
  "40287RCA": { name: "Doniyorjon (40 287 RCA)", phone: "" },
  "40274RCA": { name: "Zoirjon (40 274 RCA)", phone: "" },
  "40260RCA": { name: "Umidjon (40 260 RCA)", phone: "" },
  "40209RCA": { name: "Zoirjon (40 209 RCA)", phone: "" },
  "40194RCA": { name: "Sherali (40 194 RCA)", phone: "" },
  "40183RCA": { name: "Foziljon (40 183 RCA)", phone: "" },
  "40146RCA": { name: "Ibaydullo (40 146 RCA)", phone: "" },
  "40127RCA": { name: "Javlonbek (40 127 RCA)", phone: "" },
  "40089RCA": { name: "Bahtiyor (40 089 RCA)", phone: "" },
  "40061RCA": { name: "Bahrom (40 061 RCA)", phone: "" },
  "40056RCA": { name: "Fazlidin (40 056 RCA)", phone: "" }
};

const app = express();
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

let cachedBuses = [];
const usersMap = new Map();
let mapOpensToday = 0;

async function fetchWialonUnits() {
  try {
    const loginRes = await fetch(`${WIALON_HOST}/wialon/ajax.html?svc=token/login&params=${encodeURIComponent(JSON.stringify({ token: WIALON_TOKEN }))}`);
    const loginData = await loginRes.json();
    if (!loginData.eid) return;

    const searchParams = {
      spec: { itemsType: "avl_unit", propName: "sys_name", propValueMask: "*", sortType: "sys_name" },
      force: 1,
      flags: 1025,
      from: 0,
      to: 50
    };

    const unitsRes = await fetch(`${WIALON_HOST}/wialon/ajax.html?svc=core/search_items&params=${encodeURIComponent(JSON.stringify(searchParams))}&sid=${loginData.eid}`);
    const unitsData = await unitsRes.json();

    if (unitsData.items) {
      cachedBuses = unitsData.items
        .filter(u => u.pos && u.pos.y && u.pos.x)
        .map(u => {
          const cleanKey = u.nm.replace(/\s+/g, '').toUpperCase();
          const matchedKey = Object.keys(DRIVER_CONTACTS).find(k => cleanKey.includes(k.replace(/\s+/g, '').toUpperCase()));
          const info = matchedKey ? DRIVER_CONTACTS[matchedKey] : null;
          const normalizedName = u.nm.replace(/Газель|Asiastar/gi, 'JAC').trim();

          return {
            id: u.id,
            name: info ? info.name : normalizedName,
            phone: info ? info.phone : "",
            lat: u.pos.y,
            lng: u.pos.x,
            lastTime: u.pos.t * 1000
          };
        });
    }
  } catch (err) {
    console.error("Wialon xatosi:", err.message);
  }
}

setInterval(fetchWialonUnits, 5000);
fetchWialonUnits();

app.get('/', (req, res) => {
  mapOpensToday++;
  res.sendFile(path.join(__dirname, 'index.html'));
});
app.get('/jac.png', (req, res) => res.sendFile(path.join(__dirname, 'jac.png')));
app.get('/api/buses', (req, res) => res.json(cachedBuses));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server ${PORT}-portda ishlamoqda`));

bot.onText(/\/start/, (msg) => {
  const u = msg.from;
  usersMap.set(u.id, {
    name: [u.first_name, u.last_name].filter(Boolean).join(' '),
    username: u.username ? `@${u.username}` : 'yo‘q',
    lastSeen: new Date().toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })
  });

  bot.sendMessage(msg.chat.id, "Farg'ona — Quva JAC mikroavtobuslarini kuzatish uchun xaritani oching:", {
    reply_markup: {
      inline_keyboard: [[{ text: "🚐 Xaritani ochish", web_app: { url: WEBAPP_URL } }]]
    }
  });
});

// ADMIN PANEL (/admin)
bot.onText(/\/admin/, (msg) => {
  if (!ADMIN_IDS.includes(msg.chat.id)) return;

  const recentUsers = Array.from(usersMap.values())
    .slice(-10)
    .map((u, i) => `${i + 1}. <b>${u.name}</b> (${u.username}) — ${u.lastSeen}`)
    .join('\n') || "Hali foydalanuvchilar yo'q";

  const report =
    `📊 <b>ADMIN PANEL — STATISTIKA</b>\n\n` +
    `👥 Jami foydalanuvchilar: <b>${usersMap.size} kishi</b>\n` +
    `🗺 Xarita ochilishlar soni: <b>${mapOpensToday} marta</b>\n` +
    `🚐 Wialon'dagi mashinalar: <b>${cachedBuses.length} ta</b>\n\n` +
    `🕒 <b>Oxirgi kirganlar:</b>\n${recentUsers}`;

  bot.sendMessage(msg.chat.id, report, { parse_mode: 'HTML' });
});

