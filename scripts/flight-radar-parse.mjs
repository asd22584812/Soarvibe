import { createHash } from 'node:crypto';
import { airports } from './flight-radar-sources.mjs';

const hour = 3600000;
export const day = 24 * hour;
const origins = new Set(['TPE', 'TSA', 'RMQ', 'KHH']);
const stamp = ms => new Date(ms).toISOString();
const id = key => createHash('sha256').update(key).digest('hex').slice(0, 20);
export const taipeiDate = ms => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(ms);
const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
export const decode = text => text.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (whole, code) => {
  if (!code.startsWith('#')) return entities[code.toLowerCase()];
  const number = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return number <= 0x10ffff ? String.fromCodePoint(number) : whole;
});
export const clean = html => decode(html.replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<!--[\s\S]*?-->|<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
export function titleOf(html) {
  const heading = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map(m => clean(m[1]))
    .find(name => name && !/進行中請稍候|loading/i.test(name));
  return heading || clean(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
}
export function pageLinks(html, base) {
  const links = new Map();
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const url = new URL(decode(match[1]), base);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) continue;
      url.hash = '';
      for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/i.test(key)) url.searchParams.delete(key);
      const label = clean(match[2]);
      if (label.length > (links.get(url.href)?.length ?? -1)) links.set(url.href, label);
    } catch { /* invalid navigation link */ }
  }
  return [...links].map(([url, label]) => ({ url, label }));
}

function isoDate(year, month, date) {
  const value = [year, String(month).padStart(2, '0'), String(date).padStart(2, '0')].join('-');
  const epoch = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(epoch) && stamp(epoch).startsWith(value) ? value : null;
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const englishDate = '(\\d{1,2}) (' + months.join('|') + ') (\\d{2}|\\d{4}) \\(\\w+\\)';
const chinaCard = new RegExp('^Book Now\\s+(.+?) ([A-Z]{3}) to (.+?) ([A-Z]{3}) ' +
  englishDate + '(?:\\s*[-–]\\s*' + englishDate + ')? From (TWD)\\s*([\\d,]+) Seen: ([\\d]+) (min|hr|hour|day)s? ago (Round-trip|One-way) Economy$', 'i');
const parseEnglishDate = (d, m, y) => isoDate(Number(y.length === 2 ? '20' + y : y), months.indexOf(m) + 1, d);
export function fare({ source, origin, destination, city, departure, returning, price, tax, observedAt, now, maxAge, bookingUrl }) {
  if (!origins.has(origin) || !/^[A-Z]{3}$/.test(destination) || origin === destination ||
      !departure || departure < taipeiDate(now) || (returning && returning <= departure) ||
      !Number.isSafeInteger(price) || price <= 0 || observedAt + maxAge <= now) return null;
  return {
    id: id([source.name, origin, destination, departure, returning].join('|')),
    sourceKey: source.url, sourceUrl: source.url, bookingUrl: bookingUrl || source.url, publisher: source.publisher || source.name,
    airline: source.name, originAirport: origin, destinationAirport: destination,
    destinationCity: airports[destination]?.[0] || city, region: airports[destination]?.[1] || '其他',
    departureDate: departure, returnDate: returning || null, tripType: returning ? 'round-trip' : 'one-way',
    price, currency: 'TWD', tax, priceType: 'published-reference',
    observedAt: stamp(observedAt), lastVerifiedAt: stamp(now), expiresAt: stamp(observedAt + maxAge),
  };
}
export function extractFares(html, source, now, pageAt = now) {
  if (source.parser === 'china') {
    if (!/collected within the last 48\s*(?:hrs|hours)/i.test(clean(html))) return [];
    const cards = [...html.matchAll(/aria-label="(Book Now[^"]+)"/g)].flatMap(item => {
      const m = decode(item[1]).replace(/\s+/g, ' ').match(chinaCard);
      if (!m) return [];
      const [, , origin, city, destination, d, month, year, rd, rm, ry, , amount, age, unit, type] = m;
      if ((type === 'Round-trip') !== Boolean(rd)) return [];
      const returning = rd ? parseEnglishDate(rd, rm, ry) : null;
      if (rd && !returning) return [];
      const row = fare({ source, origin, destination, city, departure: parseEnglishDate(d, month, year),
        returning, price: Number(amount.replaceAll(',', '')), tax: 'unknown',
        observedAt: Math.min(pageAt, now) - (Number(age) + 1) * (unit === 'day' ? day : unit === 'min' ? 60000 : hour), now, maxAge: 72 * hour });
      return row ? [row] : [];
    });
    const daily = new RegExp('^([A-Z]{3})[–-]([A-Z]{3}), ' + englishDate + ' [–-] ' + englishDate + ': From TWD([\\d,]+)$');
    const bars = [...html.matchAll(/data-att="bar-fare-text"[^>]*>([^<]+)/g)].flatMap(item => {
      const m = decode(item[1]).trim().match(daily);
      if (!m) return [];
      const [, origin, destination, d, month, year, rd, rm, ry, amount] = m;
      const returning = parseEnglishDate(rd, rm, ry);
      if (!returning) return [];
      const row = fare({ source, origin, destination, city: destination, departure: parseEnglishDate(d, month, year),
        returning, price: Number(amount.replaceAll(',', '')), tax: 'unknown',
        observedAt: Math.min(pageAt, now) - 48 * hour, now, maxAge: 72 * hour });
      return row ? [{ ...row, observedAt: null }] : [];
    });
    return [...cards, ...bars];
  }
  const text = clean(html);
  if (!/單人單程未稅/.test(text)) return [];
  return [...text.matchAll(/(\d{4})\/(\d{1,2})\/(\d{1,2})\s*由\s*([A-Z]{3})\s*.{1,40}?出發\s*([A-Z]{3})\s*(.{1,40}?)\s*TWD\s*([\d,]+)\s*起/g)].flatMap(m => {
    const row = fare({ source, origin: m[4], destination: m[5], city: m[6].trim(),
      departure: isoDate(m[1], m[2], m[3]), price: Number(m[7].replaceAll(',', '')), tax: 'excluded',
      observedAt: Math.min(pageAt, now), now, maxAge: day });
    return row ? [row] : [];
  });
}

const datePattern = /(?:(\d{4})\s*[年/.\-]\s*)?(\d{1,2})\s*[月/.]\s*(\d{1,2})(?:日)?(?!\d)(?:\s*[（(][一二三四五六日週星期MonTueWedThuFriSatSun]{1,5}[)）])?(?:\s*[（(]?\s*(上午|下午|晚上|晚間|凌晨|中午)?\s*(\d{1,2})[:：](\d{2}))?/g;
export function readPeriod(text, year, fallbackMonth = 1) {
  const matches = [...text.matchAll(datePattern)];
  if (!matches.length) return {};
  let priorMonth = fallbackMonth;
  const parsed = matches.slice(0, 2).map((m, i) => {
    const [, y, month, date, period, hrs, mins] = m;
    if (y) year = Number(y);
    else if (Number(month) < priorMonth && (i || (priorMonth >= 11 && Number(month) <= 2))) year++;
    priorMonth = Number(month);
    const iso = isoDate(year, month, date);
    let h = Number(hrs || 0);
    if (['下午', '晚上', '晚間', '中午'].includes(period) && h < 12) h += 12;
    if (['上午', '凌晨'].includes(period) && h === 12) h = 0;
    if (!iso || h > 23 || Number(mins || 0) > 59) return null;
    return { iso, at: Date.parse(iso + 'T' + String(h).padStart(2, '0') + ':' + (mins || '00') + ':00+08:00'), time: Boolean(hrs) };
  });
  const [first, second] = parsed;
  if (!first || (matches.length > 1 && !second)) return {};
  const isEndOnly = /^(?:即日起|自即日|最晚|截至|至|到)|止\s*$/.test(text.trim()) && !second;
  const end = second || (isEndOnly ? first : null);
  return { start: isEndOnly ? null : first, end, endAt: end ? end.at + (end.time ? 60000 : day) : null };
}

const promoKeyword = /機票|票價|航班|購票|航線|航點|機位|机票|flights?|fares?/i;
export const dealKeyword = /優惠|促銷|特價|折扣|限時|開賣|買一送一|搶購|\d{2}\s*折|deals?|discount|offers?|sale|promo/i;
const taiwan = /台[灣北中南]|臺[灣北中南]|桃園|高雄|松山|Taiwan|TPE|TSA|KHH|RMQ/i;
const saleLabel = /(?:販售|銷售|訂票|預訂|訂位|促銷|購票|購買|開票|活動)(?:適用)?(?:之)?(?:期間|日期|時間)(?:[（(][^）)]{1,20}[）)])?\s*[:：]?\s*/g;
const travelLabel = /(?:適用)?(?:搭乘|出發|旅遊|旅行|旅遊出發|航班適用)(?:期間|日期|時間|區間|日)\s*[:：]?\s*/g;
function sectionPeriod(text, pattern, year, month) {
  for (const label of text.matchAll(pattern)) {
    const tail = text.slice(label.index + label[0].length, label.index + label[0].length + 110);
    if (!/^(?:即日起|自即日|最晚|截至|至|到|20\d{2}|\d{1,2}[月/.])/.test(tail)) continue;
    const line = tail.split(/。|；|;|搭乘期間|出發期間|優惠內容|購票期間|適用航線|適用期間|優惠航線|\s+(?:依各|各航|旅行日)/)[0];
    const result = readPeriod(line, year, month);
    if (result.end || result.start) return result;
  }
  return {};
}
function regionList(text) {
  return [['日本', /日本|東京|大阪|名古屋|北海道|沖繩|宮古島|福岡|熊本/], ['韓國', /韓國|首爾|釜山|濟州/],
    ['東南亞', /東南亞|泰國|曼谷|馬來西亞|吉隆坡|新加坡|越南|菲律賓|宿霧|印尼/], ['港澳', /香港|澳門/]]
    .filter(([, regex]) => regex.test(text)).map(([region]) => region);
}
export function extractPromotions(html, source, now) {
  if (source.publisher === '雄獅旅遊') return extractLion(html, source, now);
  const title = titleOf(html);
  // Prefer the source article over global nav, footer and recommended stories.
  const article = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || html;
  const text = clean(article);
  if (!title || !promoKeyword.test(title + text.slice(0, 3000)) ||
      !dealKeyword.test(title) || !taiwan.test(text.slice(0, 8500)) ||
      /下次再見|^(?:活動|促銷)已結束/.test(text) || /^(?:促銷|優惠|最新消息|精選優惠|熱門優惠|訂購機票|限時優惠)[！!。 ]*$/.test(title)) return [];

  const current = taipeiDate(now).split('-').map(Number);
  const published = html.match(/(?:datePublished|article:published_time)["']\s*(?::|content=|\s+content=)\s*["'](20\d{2})-(\d{2})/i);
  const [, y, m] = published || [];
  const year = Number(y || current[0]);
  const month = Number(m || current[1]);
  const sale = sectionPeriod(text, saleLabel, year, month);
  const travel = sectionPeriod(text, travelLabel, year, month);
  const endpoint = text.match(/即日起(?:至|到|[~～])\s*(?:(?:20\d{2})[年/.\-])?\d{1,2}[月/.]\s*\d{1,2}日?(?:止)?/);
  const saleEnd = sale.endAt || (endpoint && readPeriod(endpoint[0], year, month).endAt);
  // A travel deadline cannot substitute for a sale deadline.
  if ((saleEnd && saleEnd <= now) || (travel.endAt && travel.endAt <= now) ||
      (sale.start?.at && saleEnd && sale.start.at >= saleEnd)) return [];
  const financial = text.match(/(單程|來回)\s*(含稅|未稅)\s*(?:TWD|NT\$|新台幣|新臺幣)\s*([\d,]+)\s*元?起/i);
  const discount = (title + ' ' + text.slice(0, 3200)).match(/(?:最高(?:可)?(?:可享|享|現折|折抵)?\s*(?:TWD|NT\$|新[台臺]幣)\s*[\d,]+\s*(?:元)?(?:折扣|折抵)?|\d{2}\s*折起?|買[一1]送[一1])/i)?.[0];
  const codes = [...new Set([...text.matchAll(/(?:優惠|促銷)(?:代碼|編號|碼)\s*[:：「『" ]*([A-Z][A-Z0-9]{4,19})/g)].map(match => match[1]))];
  // Undated guide pages and generic marketing copy require explicit route, pricing and an onward offer link.
  const routeMatches = [...text.slice(0, 3500).matchAll(/((?:台北(?:或高雄)?|高雄)往返[^。；，]{2,35}?)機票，輸入優惠編號「([A-Z][A-Z0-9]{4,19})」/g)]
    .map(match => ({ route:match[1], code:match[2] }));
  const codesByRoute = routeMatches.filter((item, index) => routeMatches.findIndex(other => other.code === item.code) === index);
  const cathayRoutes = [...new Set(codesByRoute.map(item => item.route))];
  const scope = (cathayRoutes.length ? cathayRoutes.join('、') : null) || text.match(/(?:適用航線|適用航點|適用路線|優惠航線)\s*[:：]?\s*([^。；;]{3,95})/)?.[1]
    || text.match(/(?:從|由)?(?:台灣|臺灣|台北(?:及高雄)?|高雄|台中|桃園)(?:出發|飛往|往返)\s*([^。；;，,]{2,85})/)?.[0];
  const ongoing = !saleEnd && !sale.start && scope && (financial || discount || codes.length) &&
    /\/(?:offers?|campaigns?|specials?)\//i.test(new URL(source.url).pathname) && !/限時|即將|截止|售完為止/.test(title);
  if (!(saleEnd || ongoing || (sale.start?.at > now && /開賣/.test(title))) || (!financial && !discount && !codes.length && !/開賣/.test(title + text.slice(0, 400)))) return [];
  const regions = regionList(title + ' ' + (scope || '') + ' ' + text.slice(0, 1100));
  return [{
    id: id([source.name, title, sale.start?.iso || saleEnd || source.url].join('|')),
    airline: source.name, publisher: source.publisher || source.name, title: title.replace(/\s*[|｜]\s*[^|｜]+$/, '').slice(0, 120),
    kind: codes.length ? 'code' : saleEnd ? 'limited' : 'ongoing',
    price: financial ? Number(financial[3].replaceAll(',', '')) : null, currency: financial ? 'TWD' : null,
    tax: financial ? (financial[2] === '含稅' ? 'included' : 'excluded') : 'unknown',
    tripType: financial ? (financial[1] === '單程' ? 'one-way' : 'round-trip') : null,
    discount: discount || null, codes, codesByRoute, regions, route: scope?.trim() || null,
    saleStartAt: sale.start ? stamp(sale.start.at) : null, saleEndAt: saleEnd ? stamp(saleEnd) : null,
    saleStartHasTime: Boolean(sale.start?.time), saleEndHasTime: Boolean(sale.end?.time),
    travelStart: travel.start?.iso || null, travelEnd: travel.end?.iso || null,
    lastVerifiedAt: stamp(now), expiresAt: stamp(saleEnd || Math.max(now, sale.start?.at || 0) + 2 * day),
    verificationStatus: 'verified', sourceUrl: source.url, discovery: source.discovery || [],
  }];
}

function extractLion(html, source, now) {
  const block = [...html.matchAll(/"description":("(?:[^"\\]|\\.)*")/g)].map(m => {
    try { return JSON.parse(m[1]); } catch { return ''; }
  }).find(value => /限量搶/.test(value) && /買一送一/.test(value) && /搶購票出發日/.test(value));
  if (!block) return [];
  const travelLine = block.match(/搶購票出發日[：:]([^\n]+)/)?.[1];
  const year = Number(travelLine?.match(/20\d{2}/)?.[0]);
  if (!year) return [];
  const travel = readPeriod(travelLine, year);
  const window = block.match(/(\d{1,2}):(\d{2})\s*準時開搶/);
  if (!window || !travel.start || !travel.end) return [];
  const cutoff = block.indexOf('含稅一口價');
  const amount = Number(block.slice(Math.max(0, cutoff - 20), cutoff).match(/\$([\d,]+)/)?.[1]?.replaceAll(',', ''));
  return [...block.matchAll(/▸(\d{1,2})\/(\d{1,2})\([一二三四五六日]\)\s*([^\n\t]+?)\s+來回機票/g)].flatMap(m => {
    const saleDate = isoDate(year, m[1], m[2]);
    if (!saleDate) return [];
    const start = Date.parse(saleDate + 'T' + window[1].padStart(2,'0') + ':' + window[2] + ':00+08:00');
    const expiry = Date.parse(saleDate + 'T00:00:00+08:00') + day;
    if (expiry <= now || start > now + 90 * day) return [];
    const flat = cutoff !== -1 && m.index > cutoff;
    const destination = m[3].trim();
    return [{
      id: id([source.url, saleDate, destination].join('|')), airline: source.name, publisher: source.publisher,
      title: destination + '來回限量搶購', kind: 'limited', price: flat && amount > 0 ? amount : null,
      currency: flat && amount > 0 ? 'TWD' : null, discount: flat ? null : '買一送一', codes: [],
      tax: 'included', tripType: 'round-trip', regions: regionList(destination), route: destination,
      saleStartAt: stamp(start), saleEndAt: null, saleStartHasTime: true, travelStart: travel.start.iso, travelEnd: travel.end.iso,
      lastVerifiedAt: stamp(now), expiresAt: stamp(expiry), verificationStatus: 'verified', sourceUrl: source.url,
      discovery: source.discovery || [], eligibility: flat ? '限量，售完為止' : '限兩位成人同筆訂購，售完為止',
    }];
  });
}
