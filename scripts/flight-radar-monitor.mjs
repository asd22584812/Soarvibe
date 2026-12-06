import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sources=[
 ['日本航空','https://www.jal.co.jp/tw/zh-tw/',/\/tw\/zh-tw\/.*(?:campaign|offer|promotion)/i],
 ['全日空','https://www.ana.co.jp/zh/tw/',/\/zh\/tw\/.*(?:campaign|offer|promotion)/i],
 ['越捷航空','https://www.vietjetair.com/zh-TW',/\/zh-TW\/.*(?:promotion|news|offer)/i],
 ['樂桃航空','https://www.flypeach.com/tw/um/specials/sale/sale',/\/tw\/um\/specials\/sale/],
 ['台灣虎航','https://www.tigerairtw.com/zh-TW/',/\/zh-TW\/news\/\d+/i],
 ['香港快運','https://www.hkexpress.com/zh-TW',/\/zh-tw\/(?:offers\/campaigns|about-us\/media-centre)\//i],
 ['亞洲航空','https://newsroom.airasia.com/news?category=%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87',/\/news\/.+/i],
 ['酷航','https://www.flyscoot.com/zhtw/tw-travel-deals',/\/zh-tw\/(?:plan|promotions|deals)\/.*(?:sale|promo|deal)/i],
 ['捷星日本','https://www.jetstar.com/tw/zh/home',/\/tw\/zh\/(?:deals|special-offers|sale)/i],
 ['星宇航空','https://www.starlux-airlines.com/zh-TW',/\/zh-TW\/.*(?:promotion|campaign|offer)/i],
 ['中華航空','https://www.china-airlines.com/tw/zh',/\/tw\/zh\/.*(?:promotion|offer|special)/i],
 ['長榮航空','https://www.evaair.com/zh-tw/',/\/zh-tw\/.*(?:promotion|offer|special)/i],
 ['國泰航空','https://www.cathaypacific.com/cx/zh_TW.html',/\/cx\/zh_TW\/.*(?:offer|promotion|deal)/i]
];
const clean=s=>s.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/\s+/g,' ').trim();
const datePattern=/(\d{4})[年\/.-]\s*(\d{1,2})[月\/.-]\s*(\d{1,2})日?\s*(?:[（(]?(?:上午|下午|晚上|晚間)?\s*)?(\d{1,2})[:：](\d{2})/g;
function dates(s){return [...s.matchAll(datePattern)].map(m=>{let h=+m[4];if(/下午|晚上|晚間/.test(m[0])&&h<12)h+=12;return Date.parse(m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')+'T'+String(h).padStart(2,'0')+':'+m[5]+':00+08:00')})}
export function extract(html,airline,url,now=Date.now()){
 const t=clean(html),title=clean(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'');
 if(airline==='樂桃航空'){
 const m=t.match(/販售期間[】〗：:\s]*(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2}:\d{2})\s*[〜～~至－–-]\s*(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日\s*(\d{1,2}:\d{2})\s*\(TST\)/);
 if(m&&/台灣|台北|桃園|高雄/.test(t)&&/日本/.test(t)&&/促銷|優惠/.test(t)){
 const dt=(y,m,d,h)=>Date.parse(y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0')+'T'+h.padStart(5,'0')+':00+08:00');
 const start=dt(m[1],m[2],m[3],m[4]),end=dt(m[5]||m[1],m[6],m[7],m[8]);
 if(start<end&&end>now&&end-start<31*86400000&&/\/specials\/sale\/sale/.test(url))return [{id:createHash('sha256').update(airline+start).digest('hex').slice(0,20),airline,title:'樂桃航空限時促銷',region:'日本',destinationCity:'日本指定航線',saleStartAt:new Date(start).toISOString(),saleEndAt:new Date(end).toISOString(),lastVerifiedAt:new Date(now).toISOString(),verificationStatus:'verified',sourceUrl:url,fareType:'詳細航線與票價以官方活動頁為準'}];
 }}
 if(airline==='亞洲航空'){const m=t.match(/訂票期間[：:\s]*(\d{4})年(\d{1,2})月(\d{1,2})日至\s*(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/);if(m&&/台灣出發/.test(t)&&/日本/.test(t)&&/優惠|促銷|折起/.test(title)){const iso=(y,m,d)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');const start=Date.parse(iso(m[1],m[2],m[3])+'T00:00:00+08:00'),end=Date.parse(iso(m[4]||m[1],m[5],m[6])+'T00:00:00+08:00');if(start<end&&end>now&&end-start<31*86400000)return [{id:createHash('sha256').update(url).digest('hex').slice(0,20),airline,title,region:'日本',regions:['日本','東南亞'],destinationCity:'日本及東南亞等適用地區',...(()=>{const p=t.match(/單程含稅\s*TWD\s*([\d,]+)\s*元起/);return p?{price:Number(p[1].replaceAll(',','')),currency:'TWD',taxIncluded:true}:{}})(),saleStartAt:new Date(start).toISOString(),saleEndAt:new Date(end).toISOString(),lastVerifiedAt:new Date(now).toISOString(),verificationStatus:'verified',sourceUrl:url,fareType:'台灣出發單程最低價，非日本指定航線價格；截止日時間未公布，保守提前停止展示'}]}}
 if(!/促銷|限時|優惠|特價/.test(title)||/下次再見|活動已結束|促銷已結束/.test(t))return [];
 // Require an explicit Taiwan outbound statement and a bounded sale-period sentence.
 const sale=t.match(/(?:販售期間|銷售期間|購票期間|訂購期間|預訂期間|訂票期間|促銷期間|全員開賣期間)[：:\s]*([^。；;]{10,150})/);
 if(!sale||!/台灣出發|台灣(?:各地|地區)出發|由(?:台北|桃園|高雄|台中)出發/.test(t))return [];
 const ds=dates(sale[1]);if(ds.length!==2||!ds.every(Number.isFinite)||ds[0]>=ds[1]||ds[1]<=now||ds[1]-ds[0]>31*86400000)return [];
 return [{id:createHash('sha256').update(airline+title+ds[0]).digest('hex').slice(0,20),airline,title,originAirport:'',region:'',destinationCity:'',saleStartAt:new Date(ds[0]).toISOString(),saleEndAt:new Date(ds[1]).toISOString(),lastVerifiedAt:new Date(now).toISOString(),verificationStatus:'verified',sourceUrl:url,fareType:'適用航線、價格及資格以官方公告為準'}];
}
export function extractFares(html,url,now=Date.now()){
 const t=clean(html),out=[];
 if(!/單人單程未稅/.test(t))return out;
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date(now));
 for(const m of t.matchAll(/(\d{4}\/\d{2}\/\d{2})\s*由\s*([A-Z]{3})\s*([^。]{1,40}?)\s*出發\s*([A-Z]{3})\s*([^。]{1,40}?)\s*TWD\s*([\d,]+)\s*起/g)){
 const date=m[1].replaceAll('/','-'),price=Number(m[6].replaceAll(',',''));if(date<today||!Number.isFinite(price)||price<=0)continue;
 out.push({airline:'台灣虎航',originAirport:m[2],destinationAirport:m[4],destinationCity:m[5].trim(),departureDate:date,price,currency:'TWD',taxIncluded:false,fareType:'單人單程未稅起價',sourceUrl:url,lastVerifiedAt:new Date(now).toISOString()});
 }return out;
}
function links(html,base,pattern){const origin=new URL(base).origin;return [...new Set([...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].flatMap(m=>{try{const u=new URL(m[1],base);u.hash='';return u.origin===origin&&pattern.test(u.pathname)?[u.href]:[]}catch{return []}}))].slice(0,8)}
async function get(url){const r=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'follow',headers:{'User-Agent':'SOARVIBE Flight Radar/1.0'}});if(!r.ok)throw Error('HTTP '+r.status);if(new URL(r.url).origin!==new URL(url).origin)throw Error('Cross-origin redirect');return r.text()}
if(process.argv.includes('--test')){
 const sample='<h1>限時促銷</h1><p>台灣出發。販售期間：2099年12月4日12:00至2099年12月7日23:59。</p>';
 assert.equal(extract(sample,'測試','https://example.com',0).length,1);
 assert.equal(extract(sample.replace('台灣出發','日本出發'),'測試','https://example.com',0).length,0);
 assert.equal(extract(sample,'測試','https://example.com',Date.parse('2100-01-01')).length,0);
 assert.equal(extract(sample.replace('2099年12月7日23:59','日期未定'),'測試','https://example.com',0).length,0);
 assert.equal(links('<a href="/zh-TW/news/123">x</a><a href="https://evil.example/zh-TW/news/123">y</a>','https://example.com',/\/news\/\d+/).length,1);
 const aa='<h1>AirAsia生日慶優惠</h1><p>台灣出發前往日本。訂票期間：2026年11月30日至12月8日。單程含稅TWD 2,320元起</p>';
 assert.equal(extract(aa,'亞洲航空','https://example.com',Date.parse('2026-12-06')).at(0)?.price,2320);
 assert.equal(extractFares('2099/12/09 由 TPE 台北(桃園) 出發 OIT 大分 TWD 2,199 起 以上票價為單人單程未稅之票價','https://www.tigerairtw.com/zh-TW/',0)[0]?.price,2199);
 console.log('7 tests passed');
}else{
 const checks=[],promotions=[],fares=[];
 await Promise.all(sources.map(async ([airline,url,pattern])=>{
  try{const html=await get(url),found=[],errors=[];if(airline==='台灣虎航')fares.push(...extractFares(html,url));const pages=links(html,url,pattern).filter(x=>x!==url);
   if(airline==='亞洲航空')pages.unshift('https://newsroom.airasia.com/news/airasia-celebrates-its-25th-birthday-with-25-off-all-seats-on-all-flights-tw');
   found.push(...extract(html,airline,url));
   for(const page of pages){try{found.push(...extract(await get(page),airline,page))}catch(e){errors.push(String(e.message))}}
   promotions.push(...found);checks.push({airline,url,status:found.length?'verified':errors.length?'partial':'unconfirmed',count:found.length,pagesChecked:1+pages.length-errors.length});
  }catch(e){checks.push({airline,url,status:'error',count:0,error:String(e.message)})}
 }));
 checks.sort((a,b)=>sources.findIndex(x=>x[0]===a.airline)-sources.findIndex(x=>x[0]===b.airline));
 const unique=[...new Map(promotions.map(p=>[p.id,p])).values()];
 await fs.writeFile(new URL('../flight-promotions.json',import.meta.url),JSON.stringify({monitorStatus:unique.length?'ready':'unconfirmed',coverage:'Strict campaign discovery; only explicitly dated Taiwan outbound offers; route and price not extracted',checkedAt:new Date().toISOString(),sources:checks,promotions:unique,fares},null,2)+'\n');
 console.log(JSON.stringify(checks));
}
