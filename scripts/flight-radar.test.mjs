import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFares, extractPromotions, readPeriod } from './flight-radar-parse.mjs';
import { reconcile } from './flight-radar-monitor.mjs';
import { normalizePartner } from './flight-radar-partner.mjs';

const now = Date.parse('2026-12-07T01:00:00+08:00');
const china = {name:'中華航空',url:'https://example.com/china',parser:'china'};
const tiger = {name:'台灣虎航',url:'https://example.com/tiger',parser:'tiger'};
const promo = {name:'亞洲航空',url:'https://example.com/news/promo'};
const sample = '<article><h1>機票75折起</h1><p>從台灣出發前往日本、馬來西亞。活動期間每日限量。訂票期間：2026年11月30日至12月8日。</p><p>出發期間：2027年1月11日至2027年10月30日</p><p>單程含稅TWD 2,320元起。</p></article>';
const card = '<button aria-label="Book Now Taipei TSA to Tokyo HND 21 Dec 26 (Mon) - 31 Dec 26 (Thu) From TWD15,547 Seen: 18 hrs ago Round-trip Economy"></button><p>Fares displayed have been collected within the last 48hrs</p>';
const partner = {success:true,currency:'twd',data:[{airline:'BR',origin_airport:'TPE',destination_airport:'NRT',departure_at:'2026-12-21T08:00:00+08:00',return_at:'2026-12-31T08:00:00+09:00',price:15547,link:'/search/TPE2112NRT31121'}]};

test('official round-trip fare preserves actual airports and return date', () => {
  const [row] = extractFares(card,china,now);
  assert.deepEqual([row.originAirport,row.destinationAirport,row.departureDate,row.returnDate,row.price,row.tripType,row.tax], ['TSA','HND','2026-12-21','2026-12-31',15547,'round-trip','unknown']);
});
test('daily route fares require dates and correct currency', () => {
  const row = extractFares('<span data-att="bar-fare-text">TPE–NRT, 07 Dec 26 (Mon) – 10 Dec 26 (Thu): From TWD15,245</span><p>collected within the last 48 hours</p>',china,now)[0];
  assert.equal(row.returnDate,'2026-12-10');
  assert.equal(row.observedAt,null);
  assert.equal(extractFares(card.replace('TWD','USD'),china,now).length,0);
});
test('Tigerair fare is attributed as untaxed one way', () => {
  const [row] = extractFares('<p>2026/12/19 由 RMQ 台中 出發 CJU 濟州 TWD 1,199 起</p><p>以上票價為單人單程未稅</p>',tiger,now);
  assert.deepEqual([row.price,row.tax,row.tripType,row.returnDate],[1199,'excluded','one-way',null]);
  assert.equal(extractFares('<div id=q-app></div>',tiger,now).length,0);
});
test('partner data requires the requested ticket type, TWD and exact airport codes', () => {
  assert.equal(normalizePartner(partner,'TPE',false,now)[0].publisher,'Aviasales');
  assert.equal(normalizePartner(partner,'TPE',true,now).length,0);
  assert.equal(normalizePartner(partner,'TSA',false,now).length,0);
  assert.throws(() => normalizePartner({...partner,currency:'USD'},'TPE',false,now));
  assert.equal(normalizePartner({...partner,data:[{...partner.data[0],return_at:'2026-02-31'}]},'TPE',false,now).length,0);
});
test('campaign dates honor Taipei time and separate travel from booking', () => {
  const [row] = extractPromotions(sample,promo,now);
  assert.equal(row.saleEndAt,'2026-12-08T16:00:00.000Z');
  assert.equal(row.travelStart,'2027-01-11');
  assert.equal(row.saleStartHasTime,false);
  assert.equal(row.saleEndHasTime,false);
  assert.equal(row.price,2320);
  assert.equal(extractPromotions(sample,promo,Date.parse(row.saleEndAt)).length,0);
  assert.equal(readPeriod('2026/12/31 21:00～1/2 23:59',2026).end.iso,'2027-01-02');
});
test('keeps verified campaigns on failed scans and deduplicates with discovery', () => {
  const [row] = extractPromotions(sample,promo,now);
  const past = { ...row, id:'expired', expiresAt:new Date(now-1).toISOString() };
  const fresh = {...row, discovery:[{name:'新聞來源',url:'https://example.com/news'}]};
  const previous = { fares:[], promotions:[row,past] };
  assert.equal(reconcile(previous,{fares:[],promotions:[],sources:[]},now).promotions.length,1);
  const merged = reconcile(previous,{fares:[],promotions:[fresh],sources:[]},now);
  assert.equal(merged.promotions.length,1);
  assert.equal(merged.promotions[0].discovery.length,1);
});
