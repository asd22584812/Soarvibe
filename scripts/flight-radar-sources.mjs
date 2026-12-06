const china = 'https://flights.china-airlines.com/en-tw/flights-from-';
export const fareSources = [
  ...['taiwan', 'kaohsiung', 'taichung', ...['tokyo', 'osaka', 'fukuoka', 'okinawa', 'seoul', 'bangkok', 'singapore', 'hanoi', 'ho-chi-minh-city', 'hong-kong'].map(city => 'taipei-to-' + city)]
    .map(route => ({ name: '中華航空', url: china + route, parser: 'china' })),
  { name: '台灣虎航', url: 'https://www.tigerairtw.com/zh-TW/', parser: 'tiger' },
];

export const airlineSources = [
  ['台灣虎航', 'https://www.tigerairtw.com/zh-TW/support/booking-tips'],
  ['樂桃航空', 'https://www.flypeach.com/tw/um/specials/sale/sale'],
  ['捷星日本', 'https://www.jetstar.com/tw/zh/deals'],
  ['亞洲航空', 'https://newsroom.airasia.com/news/category/%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87'],
  ['酷航', 'https://www.flyscoot.com/zhtw/tw-travel-deals'],
  ['香港快運', 'https://www.hkexpress.com/zh-tw/Offers/Promotions'],
  ['星宇航空', 'https://www.starlux-airlines.com/zh-TW/about-us/media-center/2026news'],
  ['長榮航空', 'https://www.evaair.com/zh-tw/plan-and-book/special-offers/'],
  ['中華航空', 'https://www.china-airlines.com/tw/zh/itinerary-booking/exclusive-offers/latest-events/index'],
  ['國泰航空', 'https://news.cathaypacific.com/zh-TW'],
  ['日本航空', 'https://www.jal.co.jp/tw/zh-tw/deals/'],
  ['ANA 全日空', 'https://www.ana.co.jp/zh/tw/plan-book/promotions/'],
  ['濟州航空', 'https://www.jejuair.net/zh-tw/event/event.do'],
  ['德威航空', 'https://www.twayair.com/app/promotion/event'],
  ['真航空', 'https://www.jinair.com/promotion/event'],
  ['越捷航空', 'https://www.vietjetair.com/zh-TW/pages/1331'],
  ['泰國航空', 'https://www.thaiairways.com/zh-tw/content/offers-Promotions/'],
  ['宿霧航空', 'https://www.cebupacificair.com/en-PH/pages/seat-sale'],
].map(([name, url]) => ({ name, url }));

export const publicationSources = [
  ['聯合新聞網', 'https://udn.com/news/cate/2/6649'],
  ['udn 女子漾', 'https://woman.udn.com/woman/amp/story/123162/9911380'],
  ['WalkerLand', 'https://www.walkerland.com.tw/'],
  ['旅遊經', 'https://www.travelrich.com.tw/'],
  ['旅遊咖', 'https://blog.tripbaa.com/'],
  ['FlyCheapGo', 'https://flycheapgo.com/promo/'],
  ['Skyscanner 編輯部', 'https://www.skyscanner.com.tw/flights/advice/flight-deals-for-taiwan-departures'],
].map(([name, url]) => ({ name, url }));

// Public official pages identified during validation. Only the source URLs are configured.
export const officialCandidates = [
  ['亞洲航空', 'https://newsroom.airasia.com/news/airasia-celebrates-its-25th-birthday-with-25-off-all-seats-on-all-flights-tw'],
  ['中華航空', 'https://www.china-airlines.com/tw/zh/itinerary-booking/exclusive-offers/latest-events/exclusive-promotion-for-selected-members.html'],
  ['國泰航空', 'https://www.cathaypacific.com/cx/zh_TW/offers/collection/special-promotion-from-taiwan.html'],
  ['國泰航空', 'https://news.cathaypacific.com/國泰航空推出雙12會員獨家優惠-暢遊香港-東北亞最高享twd600折扣'],
  ['星宇航空', 'https://event.liontravel.com/zh-tw/starlux-airlines/activity', '雄獅旅遊'],
  ['日本航空', 'https://www.jal.co.jp/tw/zh-tw/'],
  ['香港快運', 'https://www.hkexpress.com/zh-TW'],
  ['越捷航空', 'https://www.vietjetair.com/zh-TW'],
  ['長榮航空', 'https://www.evaair.com/zh-tw/'],
  ['Trip.com', 'https://tw.trip.com/sale/w/4823/flight-deals.html', 'Trip.com'],
  ['易遊網', 'https://flight.eztravel.com.tw/activity/tigerair-taiwan-IT/', '易遊網'],
].map(([name, url, publisher]) => ({ name, url: new URL(url).href, publisher }));

export const airports = {
  TPE: ['桃園', '台灣'], TSA: ['台北松山', '台灣'], RMQ: ['台中', '台灣'], KHH: ['高雄', '台灣'],
  NRT: ['東京成田', '日本'], HND: ['東京羽田', '日本'], KIX: ['大阪關西', '日本'],
  FUK: ['福岡', '日本'], OKA: ['沖繩那霸', '日本'], NGO: ['名古屋', '日本'], CTS: ['札幌新千歲', '日本'],
  SDJ: ['仙台', '日本'], HIJ: ['廣島', '日本'], KMJ: ['熊本', '日本'], KMQ: ['小松', '日本'],
  OIT: ['大分', '日本'], OKJ: ['岡山', '日本'], YGJ: ['米子', '日本'], TAK: ['高松', '日本'],
  MMY: ['宮古島', '日本'], SHI: ['下地島', '日本'], ISG: ['石垣島', '日本'], HKD: ['函館', '日本'],
  ICN: ['首爾仁川', '韓國'], GMP: ['首爾金浦', '韓國'], PUS: ['釜山', '韓國'], CJU: ['濟州', '韓國'],
  BKK: ['曼谷素萬那普', '東南亞'], DMK: ['曼谷廊曼', '東南亞'], CNX: ['清邁', '東南亞'],
  SIN: ['新加坡樟宜', '東南亞'], KUL: ['吉隆坡', '東南亞'], PEN: ['檳城', '東南亞'],
  HAN: ['河內', '東南亞'], SGN: ['胡志明市', '東南亞'], DAD: ['峴港', '東南亞'],
  MNL: ['馬尼拉', '東南亞'], CEB: ['宿霧', '東南亞'], CRK: ['克拉克', '東南亞'],
  CGK: ['雅加達', '東南亞'], DPS: ['峇里島', '東南亞'], PNH: ['金邊', '東南亞'], KTI: ['金邊', '東南亞'],
  HKG: ['香港', '港澳'], MFM: ['澳門', '港澳'],
};
