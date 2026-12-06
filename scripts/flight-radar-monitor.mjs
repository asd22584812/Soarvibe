import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { partnerFares } from './flight-radar-partner.mjs';
import { fareSources, airlineSources, publicationSources, officialCandidates } from './flight-radar-sources.mjs';
import { clean, day, dealKeyword, extractFares, extractPromotions, pageLinks, taipeiDate, titleOf } from './flight-radar-parse.mjs';

const workerName = 'SOARVIBE-Flight-Radar';
const configured = [...fareSources, ...airlineSources, ...publicationSources, ...officialCandidates];
const hosts = new Set(configured.map(source => new URL(source.url).origin));
const campaignPath = /\/(?:news|event|campaigns?|deals?|offer[^/]*|promot[^/]*|special[^/]*|activities|advisories|seat-sale)\//i;
const editorialPath = /\/(?:story|article|posts?|news)\//i;
const topic = /(?:機票|航班|航線|航空).*(?:優惠|促銷|開賣|折|搶購)|(?:優惠|促銷|開賣).*(?:機票|航班|航空)|fare|flight deal/i;
const robots = new Map();
const attempts = new Map();
const headers = { 'User-Agent': workerName, 'Accept': 'text/html,application/xhtml+xml' };

async function raw(url, wait = 15000, accept = headers.Accept) {
  return fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(wait), headers: { ...headers, Accept: accept } });
}

function robotsRules(text, url) {
  const groups = [];
  let group = { agents: [], rules: [] };
  for (const line of text.split(/\r?\n/)) {
    const m = line.replace(/#.*$/, '').trim().match(/^(user-agent|allow|disallow)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (group.rules.length) { groups.push(group); group = { agents: [], rules: [] }; }
      group.agents.push(m[2].toLowerCase());
    } else group.rules.push([key, m[2]]);
  }
  groups.push(group);
  const named = groups.filter(item => item.agents.some(agent => agent !== '*' && workerName.toLowerCase().startsWith(agent)));
  const applicable = named.length ? named : groups.filter(item => item.agents.includes('*'));
  const target = url.pathname + url.search;
  const rules = applicable.flatMap(item => item.rules).filter(([, pattern]) => pattern.startsWith('/')).filter(([, pattern]) => {
    const end = pattern.endsWith('$');
    const plain = end ? pattern.slice(0, -1) : pattern;
    const escaped = plain.split('*').map(part => part.replace(/[.\-+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp('^' + escaped + (end ? '$' : '')).test(target);
  });
  return !rules.length || rules.sort((a, b) => b[1].length - a[1].length || Number(b[0] === 'allow') - Number(a[0] === 'allow'))[0][0] === 'allow';
}

async function canRead(url) {
  if (!robots.has(url.origin)) {
    robots.set(url.origin, (async () => {
      let response = await raw(url.origin + '/robots.txt', 9000, '*/*');
      if ([301, 302, 307, 308].includes(response.status) && response.headers.has('location')) {
        const target = new URL(response.headers.get('location'), url);
        if (target.origin !== url.origin) throw Error('robots.txt 跨站重新導向');
        response = await raw(target, 9000, '*/*');
      }
      if (response.status === 404 || response.status === 410) return '';
      if (!response.ok) throw Error('robots.txt HTTP ' + response.status);
      return response.text();
    })());
  }
  return robotsRules(await robots.get(url.origin), url);
}

async function download(input) {
  let url = new URL(input);
  for (let redirects = 0; redirects < 4; redirects++) {
    if (!hosts.has(url.origin) || url.username || url.password) throw Error('重新導向至未列入的來源');
    if (!await canRead(url)) throw Error('robots.txt 限制此頁');
    const response = await raw(url);
    if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.has('location')) {
      url = new URL(response.headers.get('location'), url);
      continue;
    }
    if (!response.ok) throw Error('HTTP ' + response.status);
    const html = await response.text();
    if (/just a moment|access denied|request rejected|verify you are human/i.test(titleOf(html))) throw Error('網站限制讀取');
    const date = Date.parse(response.headers.get('date'));
    const age = Number(response.headers.get('age') || 0);
    const pageAt = Math.min(Number.isFinite(date) ? date : Date.now(), Date.now() - Math.max(0, age) * 1000);
    return { html, pageAt, url: url.href };
  }
  throw Error('重新導向過多');
}

function get(url) {
  if (!attempts.has(url)) attempts.set(url, download(url));
  return attempts.get(url);
}

async function mapLimit(rows, size, task) {
  const output = [];
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(size, rows.length) }, async () => {
    while (index < rows.length) {
      const i = index++;
      output[i] = await task(rows[i]);
    }
  }));
  return output;
}

async function checkFare(source, now) {
  try {
    const page = await get(source.url);
    const rows = extractFares(page.html, source, now, page.pageAt);
    return { rows, check: { name: source.name, type: 'evaluation', url: source.url, status: rows.length ? 'verified' : 'unreadable', count: rows.length,
      ...(rows.length ? {} : { detail: '未讀到可核對的日期與價格' }) } };
  } catch (error) {
    return { rows: [], check: { name: source.name, type: 'evaluation', url: source.url, status: 'error', count: 0, detail: error.message } };
  }
}

function knownPublisher(url) {
  const host = new URL(url).origin;
  return officialCandidates.find(item => item.publisher && new URL(item.url).origin === host) ||
    airlineSources.find(item => new URL(item.url).origin === host) || officialCandidates.find(item => new URL(item.url).origin === host);
}

async function discoverMedia(source) {
  try {
    const page = await get(source.url);
    const links = pageLinks(page.html, page.url);
    const origin = new URL(page.url).origin;
    const stories = links.filter(link => new URL(link.url).origin === origin &&
      editorialPath.test(new URL(link.url).pathname) && topic.test(link.label)).slice(0, 3);
    const storyChecks = await Promise.allSettled(stories.map(async story => {
      const result = await get(story.url);
      return { source: { name: source.name, url: story.url }, ...result, links: pageLinks(result.html, result.url) };
    }));
    const pages = [{ source, ...page, links }, ...storyChecks.filter(result => result.status === 'fulfilled').map(result => result.value)];
    const candidates = [];
    const clues = [];
    for (const item of pages) {
      const title = titleOf(item.html);
      if (topic.test(title)) clues.push({ ...item.source, title });
      for (const link of item.links) {
        const official = knownPublisher(link.url);
        if (official && (topic.test(link.label) || campaignPath.test(new URL(link.url).pathname))) {
          candidates.push({ ...official, url: link.url, discovery: [item.source] });
        }
      }
    }
    return { candidates: candidates.slice(0, 8), clues, check: { name: source.name, url: source.url, type: 'media', status: 'read', count: clues.length, pages: pages.length } };
  } catch (error) {
    return { candidates: [], clues: [], check: { name: source.name, url: source.url, type: 'media', status: 'error', count: 0, detail: error.message } };
  }
}

async function discoverOfficial(source, now) {
  try {
    const page = await get(source.url);
    const rows = extractPromotions(page.html, source, now);
    const origin = new URL(page.url).origin;
    const candidates = pageLinks(page.html, page.url).filter(link => new URL(link.url).origin === origin &&
      link.url !== page.url && campaignPath.test(new URL(link.url).pathname) &&
      (topic.test(link.label) || (dealKeyword.test(link.label) && /\/(?:news|offers?|campaigns?)\/.+/i.test(new URL(link.url).pathname))))
      .slice(0, 5).map(link => ({ ...source, url: link.url }));
    const content = clean(page.html);
    const status = rows.length ? 'verified' : !candidates.length && content.length < 240 ? 'unreadable' : 'read';
    return { rows, candidates, check: { name: source.name, url: source.url, type: 'official', status, count: rows.length } };
  } catch (error) {
    return { rows: [], candidates: [], check: { name: source.name, url: source.url, type: 'official', status: 'error', count: 0, detail: error.message } };
  }
}

export function reconcile(previous, fresh, now) {
  const fares = [...previous.fares || [], ...fresh.fares].filter(row => row.id && row.priceType === 'published-reference' &&
    Date.parse(row.expiresAt) > now && row.departureDate >= taipeiDate(now));
  const priceByFlight = new Map();
  for (const row of fares) {
    const old = priceByFlight.get(row.id);
    if (!old || Date.parse(row.lastVerifiedAt) > Date.parse(old.lastVerifiedAt) ||
      (row.lastVerifiedAt === old.lastVerifiedAt && ((row.observedAt && !old.observedAt) ||
        (Boolean(row.observedAt) === Boolean(old.observedAt) && row.price < old.price)))) priceByFlight.set(row.id, row);
  }
  const campaigns = new Map();
  const legacy = new Map((previous.promotions || []).filter(row => !row.kind).map(row => [row.sourceUrl, row.id]));
  for (const row of [...previous.promotions || [], ...fresh.promotions]) {
    const expiry = Date.parse(row.expiresAt || row.saleEndAt);
    if (!row.kind || !row.id || row.verificationStatus !== 'verified' || !(expiry > now) ||
      (row.travelEnd && row.travelEnd < taipeiDate(now))) continue;
    // Keep verified finite offers through transient source failures.
    const key = row.publisher === '雄獅旅遊' ? row.id : [row.airline, row.title.replace(/\s/g, ''), row.saleStartAt || ''].join('|');
    const old = campaigns.get(key);
    if (!old || Date.parse(row.lastVerifiedAt) >= Date.parse(old.lastVerifiedAt)) {
      const discovery = [...old?.discovery || [], ...row.discovery || []];
      campaigns.set(key, { ...row, legacyId: row.legacyId || old?.legacyId || legacy.get(row.sourceUrl), discovery: [...new Map(discovery.map(item => [item.url, item])).values()] });
    }
  }
  return {
    schemaVersion: 2, checkedAt: new Date(now).toISOString(), sources: fresh.sources,
    fares: [...priceByFlight.values()].sort((a, b) => a.price - b.price || a.departureDate.localeCompare(b.departureDate)),
    promotions: [...campaigns.values()].sort((a, b) => (a.saleStartAt || '').localeCompare(b.saleStartAt || '')),
  };
}

export async function refresh(previous, now = Date.now(), evaluate = false) {
  const [media, official, fares, partner] = await Promise.all([
    mapLimit(publicationSources, 3, discoverMedia),
    mapLimit(airlineSources, 5, source => discoverOfficial(source, now)),
    evaluate ? mapLimit(fareSources, 3, source => checkFare(source, now)) : [],
    partnerFares(now),
  ]);
  const candidates = new Map();
  for (const source of [...officialCandidates, ...official.flatMap(row => row.candidates), ...media.flatMap(row => row.candidates)]) {
    const old = candidates.get(source.url);
    const discovery = [...old?.discovery || [], ...source.discovery || []];
    candidates.set(source.url, { ...source, ...old, discovery: [...new Map(discovery.map(item => [item.url, item])).values()] });
  }
  // Identify an exact organizer and airline pair when the article does not link to the organizer.
  const lion = [...candidates.values()].find(source => source.publisher === '雄獅旅遊' && source.name === '星宇航空');
  if (lion) {
    lion.discovery.push(...media.flatMap(result => result.clues).filter(clue =>
      /雄獅/.test(clue.title) && /星宇/.test(clue.title) && /買一送一|2888|2,888/.test(clue.title))
      .map(({ name, url }) => ({ name, url })));
  }
  const details = await mapLimit([...candidates.values()], 5, source => discoverOfficial(source, now));
  return reconcile(previous, {
    sources: [...partner, ...fares, ...official, ...media, ...details].map(row => row.check),
    fares: [...partner, ...fares].flatMap(row => row.rows), promotions: [...official, ...details].flatMap(row => row.rows),
  }, now);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = new URL('../flight-promotions.json', import.meta.url);
  const previous = JSON.parse(await fs.readFile(path, 'utf8'));
  const evaluate = process.argv.includes('--evaluate-fares');
  const outputIndex = process.argv.indexOf('--output');
  if (evaluate && outputIndex < 0) throw Error('Source evaluation requires a separate output path.');
  const feed = await refresh({ ...previous, fares: previous.fares?.filter(row => row.publisher === 'Aviasales') }, Date.now(), evaluate);
  const output = outputIndex >= 0 ? process.argv[outputIndex + 1] : path;
  if (evaluate && new URL(path).pathname === new URL(output, pathToFileURL(process.cwd() + '/')).pathname) throw Error('Evaluation cannot replace the hosting feed.');
  if (!feed.fares.length && !feed.promotions.length && feed.sources.every(source => source.status === 'error')) {
    throw Error('All sources failed. Existing feed preserved.');
  }
  await fs.writeFile(output, JSON.stringify(feed, null, 2) + '\n');
  console.log(JSON.stringify({
    checkedAt: feed.checkedAt, fares: feed.fares.length, promotions: feed.promotions.length,
    sources: feed.sources.reduce((counts, source) => ({ ...counts, [source.status]: (counts[source.status] || 0) + 1 }), {}),
  }));
}
