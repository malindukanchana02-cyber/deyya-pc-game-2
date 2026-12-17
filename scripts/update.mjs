// DEYYA PC GAMES update bot. Node 18+, no dependencies.
// Writes data.json next to index.html with free games, deals and news.
// Sources (all public, no API keys): Epic free games, CheapShark (store prices),
// Steam store API (genre and description), open.er-api.com (USD to LKR), RSS feeds.
import { readFile, writeFile } from "node:fs/promises";

const OUT = new URL("../data.json", import.meta.url);
const UA = { headers: { "User-Agent": "DeyyaPCGamesBot/1.0 (game deals site)" } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(...a);

async function getText(url) {
  const r = await fetch(url, { ...UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}
const getJson = async url => JSON.parse(await getText(url));

const hashId = (s, base = 0) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return base + (h % 900000); };
const clean = s => String(s ?? "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, " ")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&nbsp;/g, " ")
  .replace(/\s+/g, " ").trim();
const cut = (s, n) => s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, "") + "...";

/* ---------- genre guess ---------- */
const GENRE_WORDS = [
  ["Horror", /horror|haunt|zombie|survival horror|nightmare/i], ["Racing", /racing|rally|drift|kart|motorsport|\bcar\b/i],
  ["Sports", /football|soccer|golf|cricket|basketball|\bnba\b|\bnfl\b|wrestling|tennis|fifa|hockey/i],
  ["Shooter", /shooter|\bfps\b|sniper|battle royale|first-person shooter/i], ["RPG", /\brpg\b|role-playing|role playing|dungeon|quest/i],
  ["Strategy", /strategy|tactics|tower defense|4x|real-time/i], ["Simulation", /simulat|tycoon|farming|builder|management|city/i],
  ["Adventure", /adventure|exploration|story|open world|open-world/i], ["Action", /action|fight|hack and slash|platformer/i]
];
const guessGenre = (text, fallback = "Adventure") => (GENRE_WORDS.find(([, re]) => re.test(text)) || [fallback])[0];
const STEAM_PRIORITY = ["Racing", "Sports", "RPG", "Strategy", "Simulation", "Adventure", "Action", "Casual", "Indie"];

/* ---------- exchange rate ---------- */
async function getRate(prev) {
  try {
    const j = await getJson("https://open.er-api.com/v6/latest/USD");
    const r = j?.rates?.LKR; if (r > 100 && r < 800) return Math.round(r * 100) / 100;
  } catch (e) { log("rate failed:", e.message); }
  return prev?.rate || 300;
}

/* ---------- Epic free games ---------- */
export function parseEpic(j, rate) {
  const els = j?.data?.Catalog?.searchStore?.elements ?? [], out = [];
  for (const e of els) {
    const price = e.price?.totalPrice; if (!price) continue;
    const dec = price.currencyInfo?.decimals ?? 2, usd = (price.originalPrice ?? 0) / 10 ** dec;
    const now = e.promotions?.promotionalOffers?.[0]?.promotionalOffers?.[0];
    const up = e.promotions?.upcomingPromotionalOffers?.[0]?.promotionalOffers?.[0];
    const freeNow = now && (now.discountSetting?.discountPercentage === 0 || price.discountPrice === 0);
    const freeLater = !freeNow && up && up.discountSetting?.discountPercentage === 0;
    if (!freeNow && !freeLater) continue;
    const slug = e.productSlug || e.urlSlug || e.offerMappings?.[0]?.pageSlug || e.catalogNs?.mappings?.[0]?.pageSlug;
    const img = (e.keyImages || []).find(k => /OfferImageWide|DieselStoreFrontWide|Thumbnail/.test(k.type))?.url;
    const text = `${e.title} ${e.description || ""}`;
    const w = freeNow ? now : up;
    out.push({
      id: hashId(e.id || slug, 100000000), title: e.title, genre: guessGenre(text), plat: "Epic",
      sale: 0, normal: Math.round(usd * rate / 10) * 10, hue: hashId(e.title) % 360, rating: 0,
      today: "free", upcoming: !!freeLater || undefined,
      endsAt: freeNow ? Date.parse(w.endDate) : (freeLater ? Date.parse(w.endDate) : undefined),
      startsAt: freeLater ? Date.parse(w.startDate) : undefined,
      img, desc: cut(clean(e.description), 220),
      url: slug ? `https://store.epicgames.com/en-US/p/${slug}` : "https://store.epicgames.com/en-US/free-games"
    });
  }
  return out.map(g => g.upcoming ? { ...g, today: undefined } : g);
}
async function epicFree(rate) {
  const j = await getJson("https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US");
  return parseEpic(j, rate);
}

/* ---------- CheapShark deals + Steam details ---------- */
const CS = "https://www.cheapshark.com/api/1.0";
async function storeNames() {
  const list = await getJson(`${CS}/stores`);
  return Object.fromEntries(list.filter(s => s.isActive).map(s => [s.storeID, s.storeName]));
}
export function parseOffers(info, stores, rate) {
  const seen = new Set(), offers = [];
  for (const d of [...(info.deals || [])].sort((a, b) => +a.price - +b.price)) {
    const name = stores[d.storeID]; if (!name || seen.has(name)) continue; seen.add(name);
    offers.push({ store: name, price: Math.round(+d.price * rate / 10) * 10, url: `https://www.cheapshark.com/redirect?dealID=${d.dealID}` });
    if (offers.length === 3) break;
  }
  return offers;
}
async function steamDetails(appId) {
  try {
    const j = await getJson(`https://store.steampowered.com/api/appdetails?appids=${appId}&l=english&cc=us`);
    const d = j?.[appId]?.success ? j[appId].data : null; if (!d) return null;
    const genres = (d.genres || []).map(g => g.description);
    return { genres, desc: cut(clean(d.short_description), 220), rel: d.release_date?.date, img: d.header_image };
  } catch { return null; }
}
async function deals(rate, stores) {
  const list = await getJson(`${CS}/deals?storeID=1&upperPrice=50&pageSize=60&steamRating=70&onSale=1`);
  const picks = list.filter(d => +d.savings >= 25 && +d.normalPrice > 0).slice(0, 24), out = [];
  for (const d of picks) {
    try {
      await sleep(300);
      const info = await getJson(`${CS}/games?id=${d.gameID}`);
      const offers = parseOffers(info, stores, rate); if (!offers.length) continue;
      const retail = Math.round(+d.normalPrice * rate / 10) * 10, best = offers[0];
      let sd = null; if (d.steamAppID) { await sleep(700); sd = await steamDetails(d.steamAppID); }
      const text = `${d.title} ${sd?.desc || ""}`;
      let genre = guessGenre(text, null);
      if (!genre && sd?.genres) genre = STEAM_PRIORITY.find(g => sd.genres.includes(g));
      out.push({
        id: +d.gameID, title: d.title, genre: genre || "Action", plat: best.store, sale: best.price, normal: Math.max(retail, best.price),
        hue: hashId(d.title) % 360, rating: Math.round(+d.steamRatingPercent) / 20 || 0, offers,
        lowest: info.cheapestPriceEver ? Math.round(+info.cheapestPriceEver.price * rate / 10) * 10 : undefined,
        img: d.steamAppID ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${d.steamAppID}/header.jpg` : d.thumb,
        desc: sd?.desc, rel: sd?.rel && !isNaN(Date.parse(sd.rel)) ? new Date(sd.rel).toISOString().slice(0, 10) : undefined,
        url: best.url
      });
    } catch (e) { log("deal skipped:", d.title, e.message); }
  }
  return out;
}
async function steamFree(rate) {
  const list = await getJson(`${CS}/deals?storeID=1&upperPrice=0&pageSize=10`);
  return list.filter(d => +d.normalPrice > 0).slice(0, 6).map(d => ({
    id: +d.gameID, title: d.title, genre: guessGenre(d.title, "Adventure"), plat: "Steam", sale: 0,
    normal: Math.round(+d.normalPrice * rate / 10) * 10, hue: hashId(d.title) % 360, rating: Math.round(+d.steamRatingPercent) / 20 || 0, today: "free",
    img: d.steamAppID ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${d.steamAppID}/header.jpg` : d.thumb,
    url: `https://www.cheapshark.com/redirect?dealID=${d.dealID}`
  }));
}

/* ---------- News (headline + short summary + link back) ---------- */
const FEEDS = [
  ["Rock Paper Shotgun", "https://www.rockpapershotgun.com/feed"],
  ["PC Gamer", "https://www.pcgamer.com/rss/"],
  ["GameSpot", "https://www.gamespot.com/feeds/news/"]
];
export function parseRss(xml, src) {
  const items = [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/g)].map(m => m[1]);
  const tag = (s, t) => (s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1];
  return items.map(it => {
    const title = clean(tag(it, "title")), link = clean(tag(it, "link")), date = new Date(clean(tag(it, "pubDate")));
    const sum = cut(clean(tag(it, "description") || tag(it, "content:encoded")), 170);
    return { title, url: link, date: isNaN(date) ? null : date.toISOString(), sum, src };
  }).filter(n => n.title && /^https?:/.test(n.url) && n.date);
}
const NEWS_CATS = [["REVIEW", /review/i, "#b58aff"], ["GUIDE", /guide|how to|best |tips|walkthrough/i, "#ffb347"], ["UPCOMING", /announce|release date|trailer|coming|reveal|upcoming/i, "#7ee0a0"]];
async function news() {
  const all = [];
  for (const [src, url] of FEEDS) {
    try { all.push(...parseRss(await getText(url), src)); } catch (e) { log("feed failed:", src, e.message); }
  }
  const seen = new Set(), out = [];
  for (const n of all.sort((a, b) => b.date.localeCompare(a.date))) {
    const k = n.title.toLowerCase(); if (seen.has(k)) continue; seen.add(k);
    const [cat, , col] = NEWS_CATS.find(([, re]) => re.test(n.title)) || ["NEWS", null, "var(--lime)"];
    out.push({ id: hashId(n.url, 200000000), cat, col, title: n.title, sum: n.sum || "Read the full story at the source.", url: n.url, src: n.src, date: n.date,
      g: { id: hashId(n.title, 300000000), genre: guessGenre(n.title + " " + n.sum, "Action"), hue: hashId(n.title) % 360 } });
    if (out.length >= 9) break;
  }
  return out;
}

/* ---------- main ---------- */
async function main() {
  let prev = {}; try { prev = JSON.parse(await readFile(OUT, "utf8")); } catch {}
  const rate = await getRate(prev);
  const results = {};
  const run = async (name, fn) => { try { results[name] = await fn(); log(name, "ok:", results[name].length); } catch (e) { log(name, "FAILED:", e.message); results[name] = null; } };
  let stores = null; try { stores = await storeNames(); } catch (e) { log("stores failed:", e.message); }
  await run("epic", () => epicFree(rate));
  await run("steamFree", () => steamFree(rate));
  await run("deals", () => stores ? deals(rate, stores) : Promise.reject(new Error("no store list")));
  await run("news", news);

  const prevGames = prev.games || [], keep = pred => prevGames.filter(pred);
  const epicNow = results.epic ?? keep(g => g.plat === "Epic" && (g.today || g.upcoming));
  const sFree = results.steamFree ?? keep(g => g.plat === "Steam" && g.today);
  const dealList = results.deals ?? keep(g => !g.today && !g.upcoming);
  const games = [...epicNow, ...sFree, ...dealList].filter((g, i, a) => a.findIndex(x => x.id === g.id) === i);
  const newsList = results.news ?? prev.news ?? [];

  if (!games.length && !newsList.length) { console.error("Nothing fetched and no previous data. Failing the run."); process.exit(1); }
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), rate, games, news: newsList }, null, 1));
  log(`Wrote data.json: ${games.length} games, ${newsList.length} news, rate ${rate}`);
}
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main();
