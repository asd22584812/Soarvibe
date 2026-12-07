const $ = id => document.getElementById(id);
const airportLabels = { TPE: '桃園', TSA: '松山', RMQ: '台中', KHH: '高雄' };
const taxLabels = { included: '含稅', excluded: '未稅', unknown: '稅費未標明' };
const tripLabels = { 'one-way': '單程', 'round-trip': '來回' };
const phases = { verified: '已核對', read: '已讀取，無新增可核對資料', unreadable: '未能辨識資料', error: '讀取失敗', pending: '待取得票價來源授權' };
const number = new Intl.NumberFormat('zh-TW');
const taipei = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Taipei'});
const promoDate = new Intl.DateTimeFormat('zh-TW', {timeZone:'Asia/Taipei', month:'numeric', day:'numeric'});
const dateTime = new Intl.DateTimeFormat('zh-TW', {timeZone:'Asia/Taipei', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
const dateLabel = value => value?.slice(0,10).replaceAll('-', '/') || '未公布';
const timeLabel = value => Number.isFinite(Date.parse(value)) ? dateTime.format(Date.parse(value)) : '未公布';
const dayEndLabel = value => {
  const end = new Date(Date.parse(value) - 60000);
  return timeLabel(end);
};
const shareKey = 'soarvibe-flight-radar-saved-v217';
const pageSize = 6;
let feed = null;
let phase = 'loading';
let active = 'fares';
let saved = readSaved();
let limits = new Map();
let refreshTimer;
let requestGeneration = 0;
let searching = false;
let applied = readFareFilters();

function readSaved() {
  try {
    const value = JSON.parse(localStorage.getItem(shareKey) || '{}');
    return value && !Array.isArray(value) && typeof value === 'object' ? value : {};
  } catch { return {}; }
}

function el(tag, content, className) {
  const element = document.createElement(tag);
  if (content != null) element.textContent = content;
  if (className) element.className = className;
  return element;
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function link(label, url, style = 'action-link') {
  const safe = safeUrl(url);
  if (!safe) return el('span', '', style);
  const element = el('a', label, style);
  element.href = safe;
  element.target = '_blank';
  element.rel = 'noopener noreferrer';
  return element;
}

function isCurrent(row, now = Date.now()) {
  return Date.parse(row.expiresAt || row.saleEndAt) > now &&
    (!row.departureDate || row.departureDate >= taipei.format(now)) &&
    (!row.travelEnd || row.travelEnd >= taipei.format(now));
}

function migrateSaved() {
  try {
    const prior = JSON.parse(localStorage.getItem('sv-flight-saved') || '[]');
    if (!Array.isArray(prior) || !prior.length) return;
    const migrated = new Set();
    for (const row of feed.promotions) {
      if (!prior.includes(row.legacyId) && !prior.includes(row.id)) continue;
      saved['promo:' + row.id] ||= { type:'promo', row, savedAt:Date.now() };
      migrated.add(row.legacyId);
      migrated.add(row.id);
    }
    localStorage.setItem(shareKey, JSON.stringify(saved));
    localStorage.setItem('sv-flight-saved', JSON.stringify(prior.filter(id => !migrated.has(id))));
    updateSavedCount();
  } catch { /* Storage may be disabled. */ }
}

function updateSavedCount() {
  const count = Object.keys(saved).length;
  $('saved-count').textContent = count ? String(count) : '';
}

function saveButton(row, type) {
  const key = type + ':' + row.id;
  const button = el('button', saved[key] ? '★' : '☆', 'save');
  button.type = 'button';
  button.setAttribute('aria-pressed', String(Boolean(saved[key])));
  button.setAttribute('aria-label', (saved[key] ? '移除收藏 ' : '收藏 ') + (row.title || row.destinationCity));
  button.addEventListener('click', () => {
    if (saved[key]) delete saved[key];
    else saved[key] = { type, row, savedAt: Date.now() };
    try { localStorage.setItem(shareKey, JSON.stringify(saved)); } catch { /* This session retains the selection. */ }
    updateSavedCount();
    const hadFocus = document.activeElement === button;
    renderTabs();
    if (hadFocus) {
      const replacement = [...document.querySelectorAll('#' + active + ' .save')].find(item => item.dataset.key === key);
      (replacement || $('tab-' + active)).focus();
    }
  });
  button.dataset.key = key;
  return button;
}

function price(row, className) {
  const amount = el('div', null, className);
  if (row.price != null && row.currency) {
    amount.append(el('small', row.currency), document.createTextNode(number.format(row.price)));
    if (row.publisher !== '雄獅旅遊') amount.append(el('small', '起'));
  } else {
    amount.textContent = row.discount || '優惠詳情';
    amount.classList.add('discount');
  }
  return amount;
}

function fareCard(row, expired = false) {
  const card = el('article', null, 'fare-card');
  const top = el('div', null, 'fare-top');
  const place = el('div');
  place.append(el('h3', (airportLabels[row.originAirport] || row.originAirport) + ' → ' + row.destinationCity, 'route'),
    el('p', row.originAirport + ' → ' + row.destinationAirport, 'airport-line'));
  top.append(place, expired ? el('span', '已失效', 'meta') : price(row, 'fare-price'));
  const itinerary = dateLabel(row.departureDate) + (row.returnDate ? ' 去 · ' + dateLabel(row.returnDate) + ' 回' : ' 出發');
  const bar = el('div', null, 'fare-actions');
  const actions = el('div', null, 'actions');
  actions.append(saveButton(row, 'fare'));
  if (!expired) actions.append(link('前往訂位', row.bookingUrl));
  bar.append(el('p', (row.publisher === row.airline ? row.airline + '官網' : row.publisher || row.airline) + ' · 核對 ' + timeLabel(row.lastVerifiedAt), 'meta'), actions);
  card.append(top, el('p', itinerary, 'itin'), el('p', row.airline + ' · ' + tripLabels[row.tripType] + ' · ' + taxLabels[row.tax], 'meta'), bar);
  return card;
}

function promoKind(row, now = Date.now()) {
  return Date.parse(row.saleStartAt) > now ? 'upcoming' : row.kind || 'limited';
}

function promoCard(row, expired = false) {
  const card = el('article', null, 'promo-card');
  const kind = { upcoming:'即將開賣', limited:'限時促銷', code:'折扣碼', ongoing:'一般優惠' };
  const top = el('div', null, 'promo-top');
  const heading = el('div');
  heading.append(el('p', row.airline + ' · ' + (expired ? '已失效' : kind[promoKind(row)]), 'promo-label'), el('h3', row.title, 'promo-title'));
  top.append(heading);
  if (!expired) top.append(price(row, 'promo-price'));
  const info = el('div', null, 'promo-info');
  if (row.route && !row.codesByRoute?.length) info.append(el('p', row.route, 'itin'));
  const tags = [row.tripType && tripLabels[row.tripType], row.tax && row.tax !== 'unknown' && taxLabels[row.tax]].filter(Boolean);
  if (tags.length) info.append(el('p', tags.join(' · '), 'meta'));
  const window = [
    row.saleStartAt && (row.saleStartHasTime ? timeLabel(row.saleStartAt) : promoDate.format(Date.parse(row.saleStartAt))) + ' 開賣',
    row.saleEndAt && (row.saleEndHasTime ? dayEndLabel(row.saleEndAt) : promoDate.format(Date.parse(row.saleEndAt) - 60000)) + ' 截止',
  ].filter(Boolean);
  if (!row.saleEndAt) window.push(row.eligibility || '截止日未公布');
  info.append(el('p', window.join(' · '), 'meta'));
  if (row.eligibility && row.saleEndAt) info.append(el('p', row.eligibility, 'meta'));
  if (row.travelStart || row.travelEnd) info.append(el('p', '搭乘 ' + [row.travelStart && dateLabel(row.travelStart), row.travelEnd && dateLabel(row.travelEnd)].filter(Boolean).join(' 至 '), 'meta'));
  if (!expired && row.codes?.length) {
    if (row.codesByRoute?.length) {
      for (const item of row.codesByRoute) info.append(el('p', item.route + '　' + item.code, 'codes'));
    } else info.append(el('p', '代碼 ' + row.codes.join(' ／ '), 'codes'));
  }
  const footer = el('div', null, 'promo-actions');
  const sources = el('div', null, 'meta');
  sources.append(el('span', (row.publisher || row.airline) + ' · 核對 ' + timeLabel(row.lastVerifiedAt)));
  if (row.discovery?.length) {
    sources.append(el('br'), document.createTextNode('情報 '), link(row.discovery[0].name, row.discovery[0].url, 'meta'));
  }
  const actions = el('div', null, 'actions');
  actions.append(saveButton(row, 'promo'));
  if (!expired) actions.append(link(row.publisher && row.publisher !== row.airline ? '活動頁' : '官方活動', row.sourceUrl));
  footer.append(sources, actions);
  card.append(top, info, footer);
  return card;
}

function showState(container, state, title, detail) {
  const box = el('div', null, 'empty');
  box.dataset.phase = state;
  box.setAttribute('role', state === 'error' ? 'alert' : 'status');
  box.append(el('p', title));
  if (detail) box.append(el('small', detail));
  if (state === 'error') {
    const retry = el('button', '重新載入', 'state-button');
    retry.addEventListener('click', () => load(true));
    box.append(retry);
  }
  container.replaceChildren(box);
}

function readResults(container) {
  if (feed) return true;
  if (phase === 'loading') showState(container, 'loading', '正在查閱最新資料…');
  if (phase === 'error' && !feed) showState(container, 'error', '暫時無法載入', '請稍後再試。');
  return Boolean(feed);
}

function within(iso, selected, tolerance) {
  if (!selected) return true;
  return iso && Math.abs(Date.parse(iso) - Date.parse(selected)) <= tolerance * 86400000;
}

function readFareFilters() {
  return {
    origin: $('origin').value, destination: $('destination').value, trip: $('trip').value,
    mode: $('date-mode').value, month: $('month').value, day: $('day').value,
    flex: Number($('flex').value), returning: $('return-day').value,
  };
}

function filteredFares() {
  const {origin, destination, trip, mode, month, day, flex, returning} = applied;
  return feed.fares.filter(row => isCurrent(row) &&
    (!origin || row.originAirport === origin) &&
    (!destination || row.destinationAirport === destination || row.region === destination) &&
    (trip === 'all' || row.tripType === trip) &&
    (mode !== 'month' || !month || row.departureDate.startsWith(month)) &&
    (mode !== 'day' || (within(row.departureDate, day, flex) && (trip === 'one-way' || within(row.returnDate, returning, flex)))));
}

function matchesPromoDates(row, filters) {
  if (filters.mode === 'any') return true;
  if (!row.travelStart || !row.travelEnd) return false;
  if (filters.mode === 'month') {
    return row.travelStart.slice(0, 7) <= filters.month && row.travelEnd.slice(0, 7) >= filters.month;
  }
  const origin = Date.parse(filters.day);
  const tolerance = filters.flex * 86400000;
  const start = Date.parse(row.travelStart);
  const end = Date.parse(row.travelEnd);
  const returning = filters.trip === 'one-way' ? null : filters.returning;
  return origin + tolerance >= start && origin - tolerance <= end &&
    (!returning || (row.tripType === 'round-trip' && returning >= row.travelStart && returning <= row.travelEnd));
}

function pricedOfferCard(row) {
  const card = el('article', null, 'fare-card offer-card');
  const top = el('div', null, 'fare-top');
  const place = el('div');
  const upcoming = promoKind(row) === 'upcoming';
  const route = row.publisher === '雄獅旅遊' && row.route ? row.route : '台灣出發優惠票價';
  place.append(el('p', row.airline + (upcoming ? ' · 即將開賣' : ' · 活動價'), 'promo-label'),
    el('h3', route, 'route'));
  top.append(place, price(row, 'fare-price'));
  const conditions = [tripLabels[row.tripType], taxLabels[row.tax]];
  if (upcoming) {
    const saleDate = Date.parse(row.saleStartAt);
    conditions.push((row.saleStartHasTime ? timeLabel(row.saleStartAt) : promoDate.format(saleDate)) + ' 開賣');
  } else if (row.saleEndAt) {
    conditions.push(promoDate.format(Date.parse(row.saleEndAt) - 60000) + ' 截止');
  }
  const bar = el('div', null, 'fare-actions');
  const actions = el('div', null, 'actions');
  actions.append(saveButton(row, 'promo'), link('看活動', row.sourceUrl));
  bar.append(el('span', (row.publisher || row.airline) + ' · ' + timeLabel(row.lastVerifiedAt), 'meta'), actions);
  card.append(top, el('p', conditions.join(' · '), 'itin'));
  if (row.travelStart && row.travelEnd) {
    card.append(el('p', '搭乘 ' + dateLabel(row.travelStart) + '–' + dateLabel(row.travelEnd), 'meta'));
  }
  if (row.publisher !== '雄獅旅遊' && row.regions?.length) {
    card.append(el('p', '適用地區含 ' + row.regions.join('、'), 'meta'));
  }
  card.append(bar);
  return card;
}

function renderPricedOffers() {
  const {origin, destination, trip} = applied;
  const rows = feed.promotions.filter(row => isCurrent(row) && row.verificationStatus === 'verified' &&
    Number.isFinite(row.price) && row.price > 0 && row.currency === 'TWD' &&
    (!origin || row.originAirport === origin) &&
    (!destination || row.destinationAirport === destination || row.regions?.includes(destination)) &&
    (trip === 'all' || row.tripType === trip) && matchesPromoDates(row, applied));
  rows.sort((a,b) => Number(promoKind(a)==='upcoming') - Number(promoKind(b)==='upcoming') || a.price - b.price);
  $('offer-prices').hidden = !rows.length;
  $('offer-price-count').textContent = rows.length + ' 則';
  $('offer-items').replaceChildren();
  visibleList($('offer-items'), rows, 'offer', pricedOfferCard, '更多活動票價');
}

const fareOrder = (a, b) => $('sort').value === 'date'
  ? a.departureDate.localeCompare(b.departureDate) || a.price - b.price
  : a.price - b.price || a.departureDate.localeCompare(b.departureDate);

function visibleList(container, rows, key, renderer, label, size = pageSize) {
  const limit = limits.get(key) || size;
  container.append(...rows.slice(0, limit).map(row => renderer(row)));
  if (rows.length > limit) {
    const button = el('button', label + '（還有 ' + (rows.length - limit) + ' 筆）', 'more');
    button.addEventListener('click', () => {
      limits.set(key, limit + size);
      renderTabs();
      const next = document.getElementById(key + '-items')?.querySelectorAll('article')[limit];
      if (next) { next.tabIndex = -1; next.focus(); }
    });
    container.append(button);
  }
}

const routeKey = row => [row.originAirport,row.destinationAirport,row.tripType,row.currency,row.tax].join(':');
function calendar(rows) {
  const routes = new Map();
  for (const row of [...rows].sort((a,b) => a.price - b.price)) {
    const key = routeKey(row);
    if (!routes.has(key)) routes.set(key, []);
    routes.get(key).push(row);
  }
  const guide = $('date-guide');
  guide.hidden = !rows.length;
  const controls = $('calendar-controls');
  const content = $('calendar-content');
  const current = controls.querySelector('select')?.value;
  controls.replaceChildren();
  content.replaceChildren();
  if (!rows.length) return;
  const select = el('select');
  select.setAttribute('aria-label', '低價日曆航線與票種');
  for (const [key, route] of routes) {
    const row = route[0];
    const option = el('option', row.originAirport + ' → ' + row.destinationAirport + ' ' + tripLabels[row.tripType] + '／' + taxLabels[row.tax]);
    option.value = key;
    select.append(option);
  }
  if (routes.has(current)) select.value = current;
  controls.append(select);
  const monthSelect = el('select');
  monthSelect.setAttribute('aria-label', '低價日曆月份');
  function renderRoute() {
    content.replaceChildren();
    const monthData = new Map();
    for (const row of routes.get(select.value)) {
      const month = row.departureDate.slice(0,7);
      if (!monthData.has(month)) monthData.set(month, new Map());
      const dates = monthData.get(month);
      if (!dates.has(row.departureDate)) dates.set(row.departureDate, row);
    }
    const monthList = el('ol', null, 'calendar-months');
    const ranked = [...monthData].sort((a,b) => [...a[1].values()][0].price - [...b[1].values()][0].price);
    for (const [month, dates] of ranked) {
      const lowest = [...dates.values()][0];
      const item = el('li');
      item.append(el('span', month + ' 最低'), el('strong', lowest.currency + ' ' + number.format(lowest.price)));
      monthList.append(item);
    }
    content.append(monthList);
    monthSelect.replaceChildren(...[...monthData.keys()].sort().map(month => el('option',month)));
    monthSelect.value = ranked[0][0];
    content.append(monthSelect);
    const datesArea = el('div');
    content.append(datesArea);
    function renderMonth() {
      datesArea.replaceChildren();
      const [year, month] = monthSelect.value.split('-').map(Number);
      const dates = monthData.get(monthSelect.value);
      if (dates.size >= 3) {
        const grid = el('div', null, 'calendar-grid');
        grid.setAttribute('aria-label', '每日最低參考票價');
        for (const symbol of '日一二三四五六') grid.append(el('div', symbol, 'cal-cell blank'));
        for (let offset=0; offset<new Date(year, month-1, 1).getDay(); offset++) grid.append(el('div', null, 'cal-cell blank'));
        for (let d=1; d<=new Date(year, month, 0).getDate(); d++) {
          const row = dates.get(monthSelect.value + '-' + String(d).padStart(2,'0'));
          const cell = el('div', String(d), 'cal-cell');
          cell.append(el('b', row ? number.format(row.price) : '—'));
          grid.append(cell);
        }
        datesArea.append(grid);
      }
      const rank = el('ol', null, 'calendar-months');
      for (const row of [...dates.values()].slice(0,5)) {
        const item = el('li');
        item.append(el('span', dateLabel(row.departureDate) + (row.returnDate ? ' → ' + dateLabel(row.returnDate) : '')),
          el('strong', row.currency + ' ' + number.format(row.price)));
        rank.append(item);
      }
      datesArea.append(rank);
    }
    monthSelect.onchange = renderMonth;
    renderMonth();
  }
  select.onchange = renderRoute;
  renderRoute();
}

function renderFares() {
  const container = $('fare-results');
  if (!readResults(container)) return;
  const rows = filteredFares();
  const sorted = rows.length > 0;
  $('sort-field').hidden = !sorted;
  renderPricedOffers();
  calendar(rows);
  if (!rows.length) {
    const failed = feed.sources.some(source => source.type === 'fares') && feed.sources.filter(source => source.type === 'fares').every(source => source.status === 'error');
    const pending = !feed.fares.some(row => isCurrent(row)) && feed.sources.some(source => source.type === 'fares' && source.status === 'pending');
    const hasOffers = !$('offer-prices').hidden;
    showState(container, failed ? 'error' : 'empty',
      failed ? '暫時無法更新航班票價' : pending ? '航班票價來源尚未開通' : '目前沒有符合條件的航班票價',
      failed || hasOffers ? '' : pending ? '可在航空優惠分頁查看各家活動。' : '試試其他機場、日期或航程。');
    return;
  }
  container.replaceChildren();
  const groups = new Map();
  for (const row of rows.sort(fareOrder)) {
    const key = [row.tripType,row.currency,row.tax].join('-');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const [key, group] of groups) {
    const section = el('section', null, 'radar-group');
    const heading = el('div', null, 'group-head');
    const first = group[0];
    heading.append(el('strong', tripLabels[first.tripType] + ' · ' + taxLabels[first.tax]), el('span', group.length + ' 筆', 'total'));
    const unique = new Map();
    for (const row of group) {
      const route = row.originAirport + ':' + row.destinationAirport;
      if (!unique.has(route)) unique.set(route,row);
    }
    const grid = el('div');
    grid.id = key + '-items';
    visibleList(grid, [...unique.values()], key, fareCard, '更多航線', 7);
    section.append(heading, grid);
    container.append(section);
  }
}

function renderPromos() {
  const container = $('promo-results');
  if (!readResults(container)) return;
  const kind = $('promo-kind').value, region = $('promo-region').value;
  const rows = feed.promotions.filter(row => isCurrent(row) && (!kind || promoKind(row) === kind) && (!region || row.regions?.includes(region)));
  rows.sort((a,b) => Number(promoKind(a)==='upcoming') - Number(promoKind(b)==='upcoming') ||
    Date.parse(a.saleEndAt || a.saleStartAt || a.expiresAt) - Date.parse(b.saleEndAt || b.saleStartAt || b.expiresAt));
  $('promo-count').textContent = rows.length ? rows.length + ' 則' : '';
  if (!rows.length) {
    const failed = feed.sources.some(source => source.type === 'official') && feed.sources.filter(source => source.type === 'official').every(source => source.status === 'error');
    showState(container, failed ? 'error' : 'empty', failed ? '活動來源暫時無法讀取' : '目前沒有符合條件的航空優惠');
    return;
  }
  container.replaceChildren();
  container.id = 'promo-results';
  visibleList(container, rows, 'promo', promoCard, '更多優惠', 8);
}

function renderSaved() {
  const container = $('saved-results');
  const rows = Object.entries(saved).filter(([,value]) => value?.row?.id);
  if (!rows.length) return showState(container, 'empty', '還沒有收藏', '按下票價或優惠旁的星號即可收藏。');
  const fresh = new Map([...(feed?.fares || []).map(row => ['fare:' + row.id, row]), ...(feed?.promotions || []).map(row => ['promo:' + row.id, row])]);
  container.replaceChildren(...rows.sort((a,b) => b[1].savedAt - a[1].savedAt).map(([key, entry]) => {
    const row = fresh.get(key) || entry.row;
    return (entry.type === 'fare' ? fareCard : promoCard)(row, !isCurrent(row));
  }));
}

function renderSources() {
  if (!feed) return;
  const list = el('ul');
  for (const source of feed.sources) {
    const label = source.name + ' · ' + ({ fares:'票價', official:'官方活動', media:'情報', evaluation:'票價評估' }[source.type] || '');
    const item = el('li');
    item.append(link(label, source.url, 'meta'),
      el('span', '　' + (phases[source.status] || '待核對') + (source.count ? ' ' + source.count + ' 筆' : ''), 'meta'));
    list.append(item);
  }
  $('source-results').replaceChildren(el('p', '最近更新 ' + timeLabel(feed.checkedAt) + '（台灣時間）', 'meta'), list);
}

function renderTabs() {
  const render = { fares:renderFares, promos:renderPromos, saved:renderSaved };
  render[active]();
}

const tabs = [...document.querySelectorAll('[role=tab]')];
function switchTab(tab, focus = false) {
  active = tab.getAttribute('aria-controls');
  for (const item of tabs) {
    const selected = item === tab;
    item.setAttribute('aria-selected', String(selected));
    item.tabIndex = selected ? 0 : -1;
    $(item.getAttribute('aria-controls')).hidden = !selected;
  }
  renderTabs();
  if (focus) tab.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => switchTab(tab));
  tab.addEventListener('keydown', event => {
    const next = { ArrowLeft:(index+tabs.length-1)%tabs.length, ArrowRight:(index+1)%tabs.length, Home:0, End:tabs.length-1 }[event.key];
    if (next != null) { event.preventDefault(); switchTab(tabs[next], true); }
  });
});

function dateFields() {
  const mode = $('date-mode').value;
  $('month-field').hidden = mode !== 'month';
  $('day-field').hidden = mode !== 'day';
  $('flex-field').hidden = mode !== 'day';
  $('return-field').hidden = $('trip').value === 'one-way';
  $('month').required = mode === 'month';
  $('day').required = mode === 'day';
  $('return-day').min = $('day').value || taipei.format(Date.now());
  if ($('return-day').value && $('return-day').value < $('return-day').min) $('return-day').value = '';
}
for (const id of ['trip','date-mode','day']) $(id).addEventListener('change', dateFields);
for (const id of ['sort','promo-kind','promo-region']) {
  $(id).addEventListener('change', () => { limits = new Map(); renderTabs(); });
}
$('filters').addEventListener('submit', event => {
  event.preventDefault();
  applied = readFareFilters();
  limits = new Map();
  searching = true;
  $('search-fares').disabled = true;
  $('search-label').textContent = '搜尋中…';
  $('fare-results').setAttribute('aria-busy', 'true');
  load(true);
});
$('day').min = taipei.format(Date.now());
$('month').min = $('day').min.slice(0,7);
dateFields();

async function load(manual = false) {
  const generation = ++requestGeneration;
  if (!feed) { phase = 'loading'; renderTabs(); }
  try {
    const response = await fetch('./flight-promotions.json', {cache:'no-cache', signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    if (generation !== requestGeneration) return;
    if (data.schemaVersion !== 2 || !Array.isArray(data.fares) || !Array.isArray(data.promotions) || !Array.isArray(data.sources)) throw new Error('Unexpected feed');
    feed = data;
    phase = 'ready';
    migrateSaved();
    const prior = $('destination').selectedOptions[0];
    const options = new Map(feed.fares.filter(row => isCurrent(row)).map(row => [row.destinationAirport,row.destinationCity]));
    $('airports').replaceChildren(...[...options].sort((a,b)=>a[1].localeCompare(b[1],'zh-TW')).map(([code,name]) => {
      const option = el('option', name + ' ' + code); option.value = code; return option;
    }));
    if (prior?.value) {
      if (![...$('destination').options].some(option => option.value === prior.value)) $('airports').append(prior);
      $('destination').value = prior.value;
    }
    renderSources();
  } catch {
    if (generation !== requestGeneration) return;
    phase = 'error';
    if (feed) $('source-results').prepend(el('p', '本次更新失敗，顯示上次已核對且仍在有效期內的資料。', 'meta'));
  }
  renderTabs();
  if (searching) {
    searching = false;
    $('search-fares').disabled = false;
    $('search-label').textContent = '搜尋機票';
    $('fare-results').removeAttribute('aria-busy');
    if (active === 'fares') $('fare-heading-text').focus({preventScroll:true});
  }
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(load, manual ? 300000 : 600000);
}

updateSavedCount();
load();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load();
});
setInterval(() => { if (!document.hidden && feed) renderTabs(); },60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js').catch(() => {});
