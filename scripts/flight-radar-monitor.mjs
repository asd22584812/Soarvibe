import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const file = new URL('../flight-promotions.json', import.meta.url);
const sources = [{airline:'樂桃航空',url:'https://www.flypeach.com/tw/um/specials/sale/sale'}];
export function verifyCampaign(html,p,now=Date.now()){
  const plain=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  const end=Date.parse(p.saleEndAt);
  if(!Number.isFinite(end)||end<=now)return false;
  // Require explicit campaign title, route and deadline; never infer a new campaign.
  const d=new Date(end+8*3600000), month=d.getUTCMonth()+1, day=d.getUTCDate();
  const date=new RegExp('(?:'+month+'\\s*月\\s*'+day+'\\s*日|'+month+'\\s*[/.-]\\s*'+day+'(?!\\d))');
  return !!p.title && plain.includes(p.title) && !!p.destinationCity && plain.includes(p.destinationCity) && /桃園|TPE/.test(plain) && date.test(plain) && /23\s*[:：]\s*59/.test(plain);
}
if(process.argv.includes('--test')){
 const p={title:'測試活動',destinationCity:'沖繩',saleEndAt:'2099-12-07T23:59:00+08:00'};
 assert(verifyCampaign('<p>測試活動 桃園 沖繩 12/7 23:59</p>',p,0));
 assert(!verifyCampaign('<p>測試活動 桃園 沖繩</p>',p,0));
 assert(!verifyCampaign('<script>測試活動 桃園 沖繩 12/7 23:59</script>',p,0));
 assert(!verifyCampaign('測試活動 桃園 沖繩 12/7 23:59',p,Date.parse('2100-01-01')));
 console.log('4 tests passed');
}else{
 const old=JSON.parse(await fs.readFile(file,'utf8')),now=Date.now(),results=[],checks=[];
 for(const source of sources){
  try{
   const res=await fetch(source.url,{signal:AbortSignal.timeout(20000),headers:{'User-Agent':'SOARVIBE Flight Radar/1.0 (public promotion verification)'}});
   if(!res.ok)throw Error('HTTP '+res.status);
   const html=await res.text();
   if(html.length<500)throw Error('Incomplete response');
   let count=0;
   for(const p of old.candidates||old.promotions||[]){
    if(p.sourceUrl!==source.url||p.airline!==source.airline)continue;
    if(verifyCampaign(html,p,now)){results.push({...p,lastVerifiedAt:new Date(now).toISOString(),verificationStatus:'verified'});count++;}
   }
   checks.push({airline:source.airline,url:source.url,status:count?'verified':'unconfirmed',count});
  }catch(e){checks.push({airline:source.airline,url:source.url,status:'error',error:String(e.message)});}
 }
 const next={monitorStatus:checks.some(c=>c.status==='verified')?'ready':'unconfirmed',coverage:'Existing campaign verification only; discovery not implemented',checkedAt:new Date(now).toISOString(),sources:checks,promotions:results};
 // Keep candidate metadata separate from public verified results for subsequent retries.
 next.candidates=(old.candidates||old.promotions||[]).filter(p=>Date.parse(p.saleEndAt)>now);
 await fs.writeFile(file,JSON.stringify(next,null,2)+'\n');
 console.log(JSON.stringify(checks));
}
