import { airports } from './flight-radar-sources.mjs';
import { day, fare } from './flight-radar-parse.mjs';

const sourceUrl = 'https://www.aviasales.com/';
const service = 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates';
const airlines = {
  CI:'中華航空', BR:'長榮航空', JX:'星宇航空', IT:'台灣虎航', AE:'華信航空',
  CX:'國泰航空', UO:'香港快運', HB:'大灣區航空', JL:'日本航空', NH:'ANA 全日空',
  MM:'樂桃航空', GK:'捷星日本', TR:'酷航', SQ:'新加坡航空', KE:'大韓航空',
  OZ:'韓亞航空', '7C':'濟州航空', TW:'德威航空', LJ:'真航空', VJ:'越捷航空',
  TG:'泰國航空', '5J':'宿霧航空', AK:'亞洲航空', FD:'泰國亞洲航空', D7:'亞洲航空長途',
  Z2:'菲律賓亞洲航空', VN:'越南航空', PR:'菲律賓航空', MH:'馬來西亞航空',
};

function providerDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) return null;
  const date = value.slice(0, 10);
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === date ? date : null;
}

export function normalizePartner(payload, origin, oneWay, now) {
  if (payload.success !== true || payload.currency?.toUpperCase() !== 'TWD' || !Array.isArray(payload.data)) {
    throw Error('票價回應格式或幣別不符');
  }
  return payload.data.flatMap(item => {
    const airline = airlines[item.airline];
    const destination = item.destination_airport;
    const departure = providerDate(item.departure_at);
    const returning = providerDate(item.return_at);
    if (!airline || origin !== item.origin_airport || Boolean(returning) === oneWay ||
        (oneWay && item.return_at) || typeof item.link !== 'string' || !item.link.startsWith('/search/')) return [];
    const booking = new URL(item.link, sourceUrl);
    if (booking.hostname !== 'www.aviasales.com' || !booking.pathname.startsWith('/search/')) return [];
    const row = fare({ source:{ name:airline, publisher:'Aviasales', url:sourceUrl }, origin, destination,
      city:airports[destination]?.[0] || destination, departure, returning, price:item.price,
      tax:'unknown', observedAt:now, now, maxAge:day / 12, bookingUrl:booking.href });
    return row ? [{ ...row, observedAt:null }] : [];
  });
}

export async function partnerFares(now, token = process.env.TRAVELPAYOUTS_DATA_TOKEN) {
  if (!token) return [{ rows:[], check:{ name:'Aviasales', url:sourceUrl, type:'fares', status:'pending', count:0 } }];
  const jobs = ['TPE','TSA','RMQ','KHH'].flatMap(origin => [true,false].map(oneWay => ({origin,oneWay})));
  return Promise.all(jobs.map(async ({origin,oneWay}) => {
    const check = { name:'Aviasales ' + origin + (oneWay ? ' 單程' : ' 來回'), url:sourceUrl, type:'fares' };
    try {
      const url = new URL(service);
      for (const [key,value] of Object.entries({origin, one_way:oneWay, direct:true, currency:'twd', cy:'twd', market:'tw', limit:100, sorting:'price', token})) {
        url.searchParams.set(key,String(value));
      }
      const response = await fetch(url,{signal:AbortSignal.timeout(12000),redirect:'error'});
      if (!response.ok) throw Error('HTTP ' + response.status);
      const rows = normalizePartner(await response.json(), origin, oneWay, now);
      return { rows, check:{ ...check, status:rows.length ? 'verified' : 'read', count:rows.length } };
    } catch {
      return { rows:[], check:{ ...check, status:'error', count:0, detail:'合作來源無法讀取' } };
    }
  }));
}
