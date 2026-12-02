const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');

const BOT_TOKEN = process.env.BOT_TOKEN;
const WEBAPP_URL = process.env.WEBAPP_URL;
const WIALON_HOST = process.env.WIALON_HOST;
const WIALON_TOKEN = process.env.WIALON_TOKEN;

const app = express();
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

let cachedBuses = [];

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
          const phoneMatch = u.nm.match(/\+?\d{9,12}/);
          const phone = phoneMatch ? (phoneMatch.startsWith('+') ? phoneMatch : '+' + phoneMatch) : "";
          const name = u.nm.replace(phoneMatch ? phoneMatch : "", "").trim();

          return {
            id: u.id,
            name: name || u.nm,
            phone: phone,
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

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/api/buses', (req, res) => res.json(cachedBuses));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server ${PORT}-portda ishlamoqda`));

bot.onText(/\/start/, (msg) => {
  bot.sendMessage(msg.chat.id, "Farg'ona — Quva JAC mikroavtobuslarini kuzatish uchun xaritani oching:", {
    reply_markup: {
      inline_keyboard: [[{ text: "🚐 Xaritani ochish", web_app: { url: WEBAPP_URL } }]]
    }
  });
});
