/* 식도락 여행 — app.js
 * 데이터: data/db.json (GitHub 저장소). 토큰이 있으면 GitHub API로 읽고 쓰며, 없으면 읽기 전용.
 * 지도: Leaflet + OSM(CARTO) 타일. 좌표 검색: 카카오 SDK(국내) / Nominatim(해외).
 */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const CFG = {
  repo: 'Butimsorry83/foodtrip',        // GitHub owner/repo (설정에서 변경 가능)
  branch: 'main',
  path: 'data/db.json',
};
const OFFLINE = !!window.EMBED_DB;   // 단일 HTML(오프라인) 빌드 여부
const LS = {
  get(k, d) { try { const v = localStorage.getItem('ft.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ft.' + k, JSON.stringify(v)); } catch {} },
};
const REGION_LABEL = { domestic: '국내', nhatrang: '나트랑', danang: '다낭', bangkok: '방콕', guam: '괌', pyeongchang: '평창' };
const CUISINE_COLOR = { '한식': '#c0392b', '중식': '#d35400', '일식': '#7d3c98', '양식': '#2471a3', '기타': '#7f8c8d',
  '현지': '#c0392b', '해산물': '#1b7f8c', '쌀국수': '#d4a017', 'BBQ': '#8e3b1f', '카페': '#6d4c41' };
const SPOT_COLOR = '#14213d';
const TAGS = {
  restaurant: ['아이동반', '놀이방', '유모차', '좌식', '주차', '예약필수', '웨이팅', '노키즈존', '어르신OK', '매운맛', '한국입맛', '미슐랭', '블루리본', '픽드랍', '배달', '카드수수료無'],
  spot: ['실내', '야외', '물놀이', '체험', '동물', '역사·문화', '놀이시설', '무료', '유아OK', '초등추천', '어르신OK', '눈썰매', '매점'],
  mine: ['본가', '처가', '친척', '친구', '단골', '캠핑', '아지트', '주차가능'],   // 우리 장소 (시안 외 추가)
};
const isMine = p => p?.type === 'mine';
function kindLabel(p) { return p.type === 'spot' ? '휴양지' : isMine(p) ? '우리 장소' : (cuisineOf(p)[0] || '식당'); }
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const PARK_TYPES = ['공영', '민영유료', '무료', '노상', '전용', '없음', '미확인'];
const CROWD = ['여유', '주말붐빔', '항상붐빔'];
const PUBLIC_RE = /공영|공용|시영|구영|군영|노외|시립|공공|public|municipal/i;

const S = {
  db: null, sha: null,
  base: null,
  view: 'list', mobileView: 'map',
  scope: 'all', region: 'domestic', flags: new Set(), tags: new Set(), q: '', sort: 'dist',
  sel: null, trip: null, tripDay: 0,
  token: LS.get('token', ''), repo: LS.get('repo', CFG.repo),
  markers: new Map(), baseMarker: null, ring: null,
  kakaoReady: false,
};

/* ---------------- 유틸 ---------------- */
function haversine(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function fmtKm(km) { return km == null ? '—' : km < 10 ? km.toFixed(1) : Math.round(km).toString(); }
function roadEst(km, country) {           // 직선 → 도로거리·소요시간 추정 (국내 1.3배·55km/h, 해외 1.4배·35km/h)
  if (km == null) return null;
  const f = country === 'KR' ? (km > 80 ? 1.2 : 1.3) : 1.4;
  const v = country === 'KR' ? (km > 150 ? 85 : km > 60 ? 70 : 55) : 35;   // 장거리는 고속도로 속도 (덕소→남해 390km ≈ 4.7h)
  const road = km * f; return { road, min: Math.round(road / v * 60) + 5 };
}
function fmtMin(m) { return m == null ? '—' : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; }
/* 11/06 별점 반 개: 4.5 → ★★★★ + 반쪽 ★ */
function starHtml(n, dim = .25) { n = Math.round((+n || 0) * 2) / 2; const f = Math.floor(n), h = n - f >= .5; return '★'.repeat(f) + (h ? '<span class="hst">★</span>' : '') + `<span style="opacity:${dim}">` + '★'.repeat(5 - f - (h ? 1 : 0)) + '</span>'; }
function stars(n) { return n ? starHtml(n) : '<span style="opacity:.35">미평가</span>'; }
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => t.hidden = true, ms); }
function uid(p = 'p') { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function placeById(id) { return S.db.places.find(p => p.id === id) || S.tmpPlaces?.get(id); }   // tmp: 플래너가 카카오에서 임시로 가져온 현지 관광지
function cuisineOf(p) { return Array.isArray(p.cuisine) ? p.cuisine : (p.cuisine ? [p.cuisine] : []); }
function colorOf(p) { if (p.type === 'spot') return SPOT_COLOR; if (isMine(p)) return '#8a5a9e'; const c = cuisineOf(p)[0]; return CUISINE_COLOR[c] || '#7f8c8d'; }
function hasCoord(p) { return typeof p.lat === 'number' && typeof p.lng === 'number'; }
function baseFor(p) {                                        // 장소 나라에 맞는 거점: 국내 장소는 집, 해외는 그 지역 거점 (나트랑 여행 보던 중 국내 장소 열어도 '깜란 출발' 안 뜨게)
  const b = S.base; if (!p || !b || b.country === p.country) return b;
  return S.db.bases.find(x => x.default_for === p.region) || S.db.bases.find(x => x.country === p.country) || b;
}
function distFromBase(p) { const b = baseFor(p); return hasCoord(p) && b ? haversine(b, p) : null; }
function regionsInDb() {
  const set = new Map();
  for (const p of S.db.places) set.set(p.region, (set.get(p.region) || 0) + 1);
  return [...set.entries()];
}
function regionCountry(region) { if (/^cc:/.test(region || '')) return region.slice(3); const p = S.db.places.find(x => x.region === region); return p ? p.country : 'KR'; }
const inRegion = (p, r) => /^cc:/.test(r) ? (p.country || 'KR') === r.slice(3) : p.region === r;   /* 11/07 'cc:VN' = 나라 전체 (홈 컬렉션) */
function areaOf(p) { return [...new Set([p.do, p.si].filter(Boolean))].join(' '); }
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function toMin(hhmm) { const m = /^(\d{1,2}):?(\d{2})$/.exec((hhmm || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : null; }
/* 영업 상태: open | break | closed | dayoff | null(정보 없음) */
function openState(p, when = new Date()) {
  const h = p.hours; if (!h || (!h.open && !(h.closed || []).length)) return null;
  if ((h.closed || []).includes(DAYS[when.getDay()])) return 'dayoff';
  const o = toMin(h.open), c = toMin(h.close); if (o == null || c == null) return null;
  const now = when.getHours() * 60 + when.getMinutes();
  const inRange = c > o ? (now >= o && now < c) : (now >= o || now < c);   // 자정 넘김 허용
  if (!inRange) return 'closed';
  const bs = toMin(h.breakStart), be = toMin(h.breakEnd);
  if (bs != null && be != null && now >= bs && now < be) return 'break';
  return 'open';
}
const OPEN_LABEL = { open: ['영업중', 'ok'], break: ['브레이크', 'warn'], closed: ['영업종료', 'off'], dayoff: ['휴무일', 'off'] };
function parkBadge(p) {
  const k = p.parking; if (!k || !k.type || k.type === '미확인') return '';
  const cls = k.type === '공영' ? 'pk pub' : k.type === '없음' ? 'pk none' : 'pk';
  return `<span class="badge ${cls}">P ${esc(k.type)}${k.crowd === '항상붐빔' ? ' !' : ''}</span>`;
}
function migrate(db) {
  try { const old = JSON.parse(localStorage.getItem('ft.ovCities') || '[]'); if (old.length) { db.meta.ovCities = [...(db.meta.ovCities || []), ...old.filter(o => !(db.meta.ovCities || []).some(c => c.cc === o.cc && c.name === o.name))]; localStorage.removeItem('ft.ovCities'); S.migratedCities = true; } } catch {}   // 기기에만 있던 해외 도시 → db.json
  db.meta.family ||= { adults: 2, kids: [], seniors: 0, spicyOK: false, notes: '' };
  db.lived ||= []; db.growth ||= [];   // 살았던 곳 · 성장 앨범
  for (const p of db.places) { p.tags ||= []; p.visitLog ||= []; p.visits ||= 0; if (p.wish == null) p.wish = false; p.visitLog.forEach((v, i) => { v.id ||= `v_${p.id}_${v.date || ''}_${i}`; }); }   // 기록마다 고정 id (앨범·편집용)
  return db;
}
function rawUrl(path) { return `https://raw.githubusercontent.com/${S.repo}/${CFG.branch}/${path}`; }

/* ---------------- 링크 ---------------- */
function links(p) {
  const name = encodeURIComponent(p.name.replace(/\s*\(.*?\)\s*/g, ' ').trim());
  const q = p.country === 'KR' ? encodeURIComponent(((p.si || '') + ' ' + p.name).trim()) : name;
  const out = {};
  out.naver = p.naver?.url || `https://map.naver.com/p/search/${q}`;
  out.kakao = p.kakao?.url || `https://map.kakao.com/?q=${q}`;
  out.google = p.google?.url || (hasCoord(p) ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + ' ' + (p.address || ''))}`);
  if (S.base && hasCoord(p)) {
    const b = S.base, bn = encodeURIComponent(b.name), pn = name;
    out.route_naver = `https://map.naver.com/p/directions/${b.lng},${b.lat},${bn}/${p.lng},${p.lat},${pn}/-/car`;
    out.route_kakao = `https://map.kakao.com/link/from/${bn},${b.lat},${b.lng}/to/${pn},${p.lat},${p.lng}`;
    out.route_google = `https://www.google.com/maps/dir/?api=1&origin=${b.lat},${b.lng}&destination=${p.lat},${p.lng}&travelmode=driving`;
    out.route_naver_app = `nmap://route/car?slat=${b.lat}&slng=${b.lng}&sname=${bn}&dlat=${p.lat}&dlng=${p.lng}&dname=${pn}&appname=foodtrip`;
  }
  return out;
}

/* ---------------- 데이터 로드/저장 ---------------- */
async function ghGet() {
  const url = `https://api.github.com/repos/${S.repo}/contents/${CFG.path}?ref=${CFG.branch}&t=${Date.now()}`;   /* 11/08 캐시된 옛 파일 방지 */
  const r = await fetch(url, { cache: 'no-store', headers: { Authorization: 'Bearer ' + S.token, Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error('GitHub ' + r.status);
  const j = await r.json();
  const txt = new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\n/g, '')), c => c.charCodeAt(0)));
  return { db: JSON.parse(txt), sha: j.sha };
}
async function load() {
  setSync('busy');
  try {
    if (S.token && !OFFLINE) { const { db, sha } = await ghGet(); S.db = db; S.sha = sha; setSync('ok'); }
    else if (OFFLINE) {
      const local = LS.get('localdb', null);
      S.db = local && (local.meta?.updated || '') >= (window.EMBED_DB.meta?.updated || '') ? local : JSON.parse(JSON.stringify(window.EMBED_DB));
      setSync('local');
    }
    else {
      const r = await fetch(`data/db.json?v=${Date.now()}`);
      S.db = await r.json(); setSync('local');
    }
  } catch (e) {
    console.error(e); toast('데이터 불러오기 실패: ' + e.message, 4000);
    try { const r = await fetch(`data/db.json?v=${Date.now()}`); S.db = await r.json(); setSync('err'); } catch {}
  }
  if (!S.db) S.db = { meta: {}, bases: [], places: [], trips: [] };
  S.db.bases ||= []; S.db.places ||= []; S.db.trips ||= []; S.db.meta ||= {}; S.db.trash ||= [];
  migrate(S.db);
  if ((trashPurge() > 0 || S.migratedCities) && S.token) { S.migratedCities = false; markDirty(); }
  S.baseDb = clone(S.db);                                       // 3-way 병합 기준 (마지막으로 서버와 일치한 상태)
  if (String(LS.get('font', '')).startsWith('c:')) try { applyTheme(); } catch {}   /* 내 글꼴은 데이터 읽은 뒤 적용 */
  if (S.token && !OFFLINE && !S.db.meta.lostFix1) {   /* 11/07 1회: 사진만 올라가고 기록이 사라진 안성팜랜드 2022.10.08 복구 (사진 33장) */
    const p = placeById('p0098'); if (p && !(p.visitLog || []).some(v => v.date === '2022-10-08')) { const ph = Array.from({ length: 33 }, (_, i) => `photos/p0098/2022-10-08_mw6fygt8_${i}.jpg`);
      (p.visitLog ||= []).push({ id: uid('v'), date: '2022-10-08', dateEnd: null, meal: '', rating: null, memo: null, story: null, who: coreFamily(), photos: ph, photo: ph[0], trip: null }); p.visitLog.sort((a, b) => (a.date || '').localeCompare(b.date || '')); p.visits = (p.visits || 0) + 1;
      setTimeout(() => toast('안성팜랜드 2022.10.08 기록 복구 (사진 33장) · 별점·메모는 편집에서', 4500), 2200); }
    S.db.meta.lostFix1 = today(); markDirty(); }
  if (S.token && !OFFLINE && !S.db.meta.typeFix2) { let n = 0;   /* 11/08 1회: 여러 날(여행) 기록이 있는 식당 → 휴양지 (삼척시 사례) */
    for (const p of S.db.places) if (p.type === 'restaurant' && (p.visitLog || []).some(v => v.dateEnd && v.dateEnd > (v.date || ''))) { p.type = 'spot'; n++; }
    S.db.meta.typeFix2 = today(); if (n) { markDirty(); setTimeout(() => toast(`여행 기록이 식당으로 들어간 곳 ${n}곳을 휴양지로 고쳤어요`, 3500), 4200); } }
  if (S.token && !OFFLINE && !S.db.meta.typeFix1) { let n = 0;   /* 11/08 1회: 식당으로 잘못 저장된 여행지·호텔 → 휴양지 (음식 탭 분리) */
    for (const id of ['pmw452b528slt', 'pmw4vhw0agwsa', 'pmw4y97bspojr', 'pmw52l828rjdr', 'pmw52szbnys92', 'pmw53vqxpdj1f', 'pmw5wj7s60mjh', 'pmw5wous41a90', 'pmw5zgqyuoseb', 'pmw5zjq35cp3m', 'pmw5zopcuq4cu']) { const p = placeById(id); if (p && p.type === 'restaurant') { p.type = 'spot'; n++; } }
    S.db.meta.typeFix1 = today(); markDirty(); if (n) setTimeout(() => toast(`식당으로 잘못 들어간 여행지 ${n}곳을 휴양지로 고쳤어요`, 3500), 3800); }
  if (S.token && !OFFLINE && !S.db.meta.tpDateFix1) { let n = 0; const fix = {};   /* 11/07 1회: 여행 사진 날짜가 올린 날(11월 2026)로 들어간 것 → 여행 첫날 (방콕 2024 22장) */
    for (const t of S.db.trips) { const r = tripRange(t); if (!r) continue; for (const x of t.photos || []) if (x.date && x.date >= '2026-11-01' && (x.date < dAdd(r[0], -3) || x.date > dAdd(r[1], 3))) { x.date = r[0]; fix[x.path] = r[0]; n++; } }
    for (const g of S.db.growth || []) if (fix[g.photo]) g.date = fix[g.photo];
    for (const t of S.db.trips) if (t.photos?.some(x => fix[x.path])) t.photos.sort((a, c) => (a.date || '').localeCompare(c.date || ''));
    S.db.meta.tpDateFix1 = today(); markDirty(); if (n) setTimeout(() => toast(`여행 사진 ${n}장 날짜를 여행 첫날로 고쳤어요 (방콕 2024 등)`, 4000), 3000); }
  if (S.token && !OFFLINE && !S.db.meta.viaFix1) { const n = fixVia1(); markDirty(); if (n) setTimeout(() => toast(`경유 항로 ${n}건 넣었어요 (이탈리아·방콕 2024·가나)`, 3500), 1600); }   /* 11/07 1회 경유 */
  if (S.token && !OFFLINE && !S.db.meta.nameFix1) { const n = fixNames1(); markDirty(); if (n) setTimeout(() => toast(`영문 이름 ${n}개 첫 글자를 대문자로 정리했어요`, 3500), 800); }   /* 1회 이름 정리 */
  if (S.token && !OFFLINE && !S.db.meta.autoTrip1) { const n = autoTripsFromVisits(); markDirty(); if (n) setTimeout(() => toast(`해외 기록 ${n}건을 여행으로 묶었어요 — 여행 탭`, 4000), 1500); }   // 1회 자동 정리
}
/* 사진 등 신규 파일 업로드 (base64 본문) */
async function ghPutFile(path, b64, msg) {
  if (!S.token) throw new Error('토큰 필요');
  const r = await fetch(`https://api.github.com/repos/${S.repo}/contents/${path}`, {
    method: 'PUT', headers: { Authorization: 'Bearer ' + S.token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: msg || 'jjtrip: photo', content: b64, branch: CFG.branch }),
  });
  if (!r.ok) throw new Error('업로드 실패 ' + r.status);
  return path;
}
async function ghPutFiles(files, msg) {                              // 사진 여러 장 → 커밋 1번 (Git Data API: blob → tree → commit → ref)
  if (!S.token) throw new Error('토큰 필요'); if (!files.length) return [];
  if (files.length === 1) return [await ghPutFile(files[0].path, files[0].b64, msg)];
  const H = { Authorization: 'Bearer ' + S.token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, A = `https://api.github.com/repos/${S.repo}/git`;
  const j = async (u, o) => { const r = await fetch(u, { headers: H, ...o }); if (!r.ok) throw new Error('업로드 실패 ' + r.status); return r.json(); };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ref = await j(`${A}/ref/heads/${CFG.branch}`), head = ref.object.sha, base = await j(`${A}/commits/${head}`);
      const blobs = []; for (const f of files) { f.onStep?.(); blobs.push(await j(`${A}/blobs`, { method: 'POST', body: JSON.stringify({ content: f.b64, encoding: 'base64' }) })); }
      const tree = await j(`${A}/trees`, { method: 'POST', body: JSON.stringify({ base_tree: base.tree.sha, tree: files.map((f, i) => ({ path: f.path, mode: '100644', type: 'blob', sha: blobs[i].sha })) }) });
      const cm = await j(`${A}/commits`, { method: 'POST', body: JSON.stringify({ message: msg || `jjtrip: photo ×${files.length}`, tree: tree.sha, parents: [head] }) });
      await j(`${A}/refs/heads/${CFG.branch}`, { method: 'PATCH', body: JSON.stringify({ sha: cm.sha }) });
      return files.map(f => f.path);
    } catch (e) { if (attempt === 2) throw e; await new Promise(r => setTimeout(r, 1200)); }   // 그 사이 다른 저장이 끼면 다시
  }
}
/* 12/05 동영상 — 기기에서 최대 30초 · 720p로 다시 녹화해 저장 (원본은 올리지 않음) */
const VID_MAX = 30;
function vidSlides(vids, off = 0, tot = 0) {   /* 12/05 글 보기 사진 넘김 안에 동영상 칸 */
  return (vids || []).map((x, j) => `<div class="jr-ph jr-vid${off + j === 0 ? ' on' : ''}"><video poster="${photoUrl(x.poster)}" controls playsinline preload="none"><source src="${esc(x.path)}"><source src="${vidUrl(x.path)}"></video>${tot > 1 ? `<span class="n">${off + j + 1}/${tot}</span>` : ''}<span class="vtag">🎬 ${x.dur || ''}초</span></div>`).join(''); }
function vidUrl(path) { return /^(blob:|data:|https?:)/.test(path || '') ? path : rawUrl(path); }
function blobB64(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); }); }
function vidMeta(file) { return new Promise((res, rej) => { const v = document.createElement('video'), url = URL.createObjectURL(file); v.preload = 'metadata'; v.muted = true; v.playsInline = true; v.src = url;
  v.onloadedmetadata = () => res({ url, dur: v.duration || 0, w: v.videoWidth, h: v.videoHeight }); v.onerror = () => rej(new Error('이 영상은 읽을 수 없어요')); }); }
async function shrinkVideo(file, start = 0, len = VID_MAX, onProg) {
  if (!window.MediaRecorder) throw new Error('이 브라우저는 영상 줄이기를 못 해요 (크롬 권장)');
  const v = document.createElement('video'), url = URL.createObjectURL(file); v.src = url; v.playsInline = true; v.preload = 'auto'; v.muted = false; v.style.cssText = 'position:fixed;left:-9999px;width:2px;height:2px'; document.body.appendChild(v);
  try {
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('이 영상은 읽을 수 없어요')); });
    const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight, 1)), W = Math.max(2, Math.round(v.videoWidth * k / 2) * 2), H = Math.max(2, Math.round(v.videoHeight * k / 2) * 2);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    const end = Math.min(v.duration || len, start + len);
    v.currentTime = start; await new Promise(r => { v.onseeked = r; setTimeout(r, 1500); });
    g.drawImage(v, 0, 0, W, H); const poster = cv.toDataURL('image/jpeg', .8).split(',')[1];
    let aud = [], ac = null; const cap = v.captureStream || v.mozCaptureStream;
    if (cap) { try { aud = cap.call(v).getAudioTracks(); } catch {} }
    if (!aud.length) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); const src = ac.createMediaElementSource(v), dst = ac.createMediaStreamDestination(); src.connect(dst); aud = dst.stream.getAudioTracks(); } catch {} }
    if (cap) v.muted = true;   // 소리는 녹음 쪽으로만 (스피커로는 안 나감)
    const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...aud]);
    const mime = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || '';
    const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 2200000, audioBitsPerSecond: 96000 }), chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise(r => { rec.onstop = r; });
    rec.start(1000); await v.play();
    await new Promise(done => { let fin = false; const finish = () => { if (fin) return; fin = true; clearInterval(iv); clearTimeout(to); onProg?.(end - start, end - start); done(); };   /* 12/09 영상 끝에선 다음 화면 신호가 안 와서 멈추던 문제 → 끝남·시간·타이머 3중 확인 */
      const tick = () => { if (fin) return; g.drawImage(v, 0, 0, W, H); onProg?.(Math.min(len, v.currentTime - start), end - start);
        if (v.ended || v.currentTime >= end - .05) return finish(); (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)); };
      const iv = setInterval(() => { if (v.ended || v.paused || v.currentTime >= end - .05) finish(); else g.drawImage(v, 0, 0, W, H); }, 250);
      const to = setTimeout(finish, (end - start) * 1000 + 10000); v.addEventListener('ended', finish, { once: true }); tick(); });
    v.pause(); rec.stop(); await stopped; stream.getTracks().forEach(t => t.stop()); try { ac?.close(); } catch {}
    const type = (rec.mimeType || mime || 'video/webm').split(';')[0], blob = new Blob(chunks, { type });
    return { blob, ext: /mp4/.test(type) ? 'mp4' : 'webm', poster, dur: Math.round(end - start), w: W, h: H };
  } finally { v.remove(); URL.revokeObjectURL(url); }
}
/* 이미지 → 최대 1280px JPEG base64 */
function resizeImage(file, max = 1280) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.82).split(',')[1]);
    };
    img.onerror = () => rej(new Error('이미지 읽기 실패')); img.src = url;
  });
}
function b64utf8(str) {                       // 큰 문자열도 스택 넘침 없이 base64 (UTF-8)
  const bytes = new TextEncoder().encode(str); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
/* ---------------- 저장 충돌 병합 (3-way) · 휴지통 ---------------- */
const clone = o => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function mergeItem(base, mine, theirs) {                       // 같은 id: 내가 안 바꿨으면 상대 것, 상대가 안 바꿨으면 내 것, 둘 다면 필드별
  if (!base) return mine;                                       // 둘 다 새로 추가(동일 id) — 내 것 우선
  if (same(mine, base)) return theirs; if (same(theirs, base)) return mine;
  const out = { ...theirs };
  for (const k of new Set([...Object.keys(mine), ...Object.keys(base)])) {
    if (k === 'visitLog') {   /* 11/08 같은 기록은 3-way(필드별) — 전엔 상대 것 우선이라 사진 순서·수정이 되돌아감 */
      const key = v => v.id || (v.date + '|' + (v.memo || '') + '|' + (v.who || []).join(',')), mp = L => new Map((L || []).map(v => [key(v), v]));
      const B = mp(base.visitLog), M = mp(mine.visitLog), T = mp(theirs.visitLog), lst = [];
      for (const [id, t] of T) { const m = M.get(id), b = B.get(id); if (m) lst.push(mergeItem(b, m, t)); else if (!b || !same(b, t)) lst.push(t); }
      for (const [id, m] of M) if (!T.has(id)) { const b = B.get(id); if (!b || !same(b, m)) lst.push(m); }
      out.visitLog = lst.sort((a, b) => (a.date || '').localeCompare(b.date || '')); out.visits = Math.max(mine.visits || 0, theirs.visits || 0, out.visitLog.length); continue; }
    if (k === 'tags') { out.tags = [...new Set([...(theirs.tags || []), ...(mine.tags || []).filter(t => !(base.tags || []).includes(t) || (theirs.tags || []).includes(t))])].filter(t => (mine.tags || []).includes(t) || !(base.tags || []).includes(t)); continue; }
    if (k === 'visits' && 'visitLog' in out) continue;
    if (!same(mine[k], base[k])) out[k] = mine[k];              // 내가 바꾼 필드는 내 것
  }
  return out;
}
function mergeList(baseL, mineL, theirsL) {
  const B = new Map((baseL || []).map(x => [x.id, x])), M = new Map((mineL || []).map(x => [x.id, x])), T = new Map((theirsL || []).map(x => [x.id, x]));
  const out = []; const seen = new Set();
  for (const [id, t] of T) { seen.add(id); const m = M.get(id), b = B.get(id);
    if (m) out.push(mergeItem(b, m, t)); else if (!b) out.push(t); else if (!same(b, t)) out.push(t); /* 내가 지웠지만 상대가 수정 → 살림 */ }
  for (const [id, m] of M) { if (seen.has(id)) continue; const b = B.get(id);
    if (!b) out.push(m); else if (!same(b, m)) out.push(m); /* 상대가 지웠지만 내가 수정 → 살림 */ }
  return out;
}
function mergeDb(base, mine, theirs) {
  const out = { ...theirs };
  for (const k of ['places', 'trips', 'bases', 'lived', 'growth', 'social']) out[k] = mergeList(base?.[k] || [], mine[k] || [], theirs[k] || []);   // lived: 살았던 곳 · growth: 성장 앨범
  out.trash = mergeList(base?.trash, mine.trash, theirs.trash);
  const trashed = new Set(out.trash.map(x => x.id));
  for (const k of ['places', 'trips', 'bases']) out[k] = out[k].filter(x => !trashed.has(x.id) || (!(base?.trash || []).some(z => z.id === x.id) && !(mine.trash || []).some(z => z.id === x.id) && (mine[k] || []).some(z => z.id === x.id && !same(z, (base?.[k] || []).find(y => y.id === x.id)))));
  out.meta = mergeItem(base?.meta || {}, mine.meta || {}, theirs.meta || {});
  out.meta.updated = [mine.meta?.updated, theirs.meta?.updated].filter(Boolean).sort().pop() || '';
  return out;
}
function trashPut(kind, item) {                               // 소프트 삭제: 휴지통에 30일 보관
  S.db.trash ||= []; S.db.trash.push({ id: item.id, kind, at: today(), name: item.name || item.title || '', item: clone(item) });
}
function trashRestore(id) {
  const i = (S.db.trash || []).findIndex(x => x.id === id); if (i < 0) return;
  const e = S.db.trash.splice(i, 1)[0]; const list = { place: S.db.places, trip: S.db.trips, base: S.db.bases }[e.kind];
  if (list && !list.some(x => x.id === e.id)) list.push(e.item); markDirty(); return e;
}
function trashPurge(days = 30) { const lim = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10); const n = (S.db.trash || []).length; S.db.trash = (S.db.trash || []).filter(x => (x.at || '') >= lim); return n - S.db.trash.length; }
let saveTimer = null, saving = false, dirty = false;
function markDirty() { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(save, 1200); S.homeStale = true; }
async function save() {
  if (OFFLINE) { S.db.meta.updated = new Date().toISOString().slice(0, 10); LS.set('localdb', S.db); setSync('ok'); return; }
  if (!S.token) { setSync('local'); toast('읽기 전용: 설정에서 GitHub 토큰을 입력하면 저장됩니다'); return; }
  if (saving) { dirty = true; return; }
  saving = true; dirty = false; setSync('busy');
  try {
    let remote = null; try { remote = await ghGet(); } catch {}
    S.shaSeen ||= new Set(); if (remote && remote.sha !== S.sha && S.shaSeen.has(remote.sha)) remote = null;   /* 11/08 방금 내가 덮어쓴 옛 버전이 늦게 읽힘 → 병합하지 않음 (수정이 되돌아가던 원인) */
    if (remote && remote.sha !== S.sha) {                        // 다른 기기가 먼저 저장 → 3-way 병합 후 저장
      const merged = mergeDb(S.baseDb, S.db, migrate(remote.db)); const nBefore = S.db.places.length;
      S.db = merged; S.sha = remote.sha; S.baseDb = clone(remote.db);
      if (S.base) S.base = S.db.bases.find(b => b.id === S.base.id) || S.db.bases[0]; if (S.trip) S.trip = S.db.trips.find(t => t.id === S.trip.id) || null;
      toast(`다른 기기의 변경과 합쳤습니다 (장소 ${nBefore}→${S.db.places.length})`, 3000); S.homeStale = true;
      if (S.view === 'explore') renderList(); if (S.view === 'trips') renderTrips();
    } else if (remote) S.sha = remote.sha;
    S.db.meta.updated = new Date().toISOString().slice(0, 10);
    const body = JSON.stringify(S.db);
    if (remote && remote.sha === S.sha && body === JSON.stringify(remote.db)) { S.baseDb = clone(S.db); setSync('ok'); saving = false; if (dirty) markDirty(); return; }   /* 11/07 바뀐 게 없으면 저장(커밋·배포) 안 함 */
    const b64 = b64utf8(body);
    const r = await fetch(`https://api.github.com/repos/${S.repo}/contents/${CFG.path}`, {
      method: 'PUT', headers: { Authorization: 'Bearer ' + S.token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'foodtrip: update ' + S.db.meta.updated, content: b64, sha: S.sha, branch: CFG.branch }),
    });
    if (r.status === 409 || r.status === 422) {     // 경합 → 병합 경로로 1회 재시도
      S.sha = null; saving = false; S.retry = (S.retry || 0) + 1; if (S.retry <= 2) return save(); throw new Error('저장 경합 반복 — 잠시 후 다시');
    }
    if (!r.ok) throw new Error('저장 실패 ' + r.status);
    const j = await r.json(); S.shaSeen.add(S.sha); S.sha = j.content.sha; S.baseDb = clone(S.db); S.retry = 0; setSync('ok');
  } catch (e) { console.error(e); setSync('err'); toast(e.message + ' — 1분 후 자동 재시도', 4000); clearTimeout(S.retryT); S.retryT = setTimeout(() => { if (!saving) save(); }, 60000); }
  saving = false; if (dirty) markDirty();
}
function setSync(st) { const el = $('#sync'); el.className = 'sync ' + st; el.title = { ok: 'GitHub 동기화됨', busy: '저장 중…', err: '저장 오류', local: '읽기 전용(토큰 없음)' }[st] || ''; }

/* ---------------- 지도 ---------------- */
let map;
function isDark() { const t = LS.get('theme', 'auto'); return t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches); }
function tileUrl() { return 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'; }   // CARTO가 키를 요구(2026)해 OSM 표준 타일로 교체 · 다크모드는 CSS 필터(style.css .dark-tiles)
/* 지도 레이어(일반·위성·위성+지명·지형·대중교통) */
const OSM_AT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/', ESRI_AT = 'Powered by Esri &middot; Esri, Maxar, Earthstar Geographics, and the GIS User Community';
const TILES = {
  std: { n: '일반', g: 'roadmap', l: () => [[tileUrl(), { maxZoom: 19, attribution: OSM_AT }]] },
  sat: { n: '위성', g: 'satellite', l: () => [[ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18, attribution: ESRI_AT }]] },
  hyb: { n: '위성+지명', g: 'satellite', l: () => [[ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18, attribution: ESRI_AT }], [ESRI + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18, opacity: .75 }], [ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18 }]] },
  ter: { n: '지형', g: 'terrain', l: () => [['https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { subdomains: 'abc', maxZoom: 19, maxNativeZoom: 17, attribution: OSM_AT + ', SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' }]] },
  bus: { n: '대중교통', g: 'roadmap', l: () => [['https://tile.memomaps.de/tilegen/{z}/{x}/{y}.png', { maxZoom: 19, maxNativeZoom: 18, attribution: OSM_AT + ' | <a href="https://memomaps.de/">memomaps.de</a> (CC-BY-SA)' }]] },
};
function setTiles(k) {
  if (!TILES[k]) k = 'std';
  (S.tileLays || []).forEach(l => map.removeLayer(l));
  S.tileLays = TILES[k].l().map(([u, o]) => L.tileLayer(u, o).addTo(map)); S.tiles = S.tileLays[0]; S.lay = k;
  map.getContainer().classList.toggle('is-photo', k === 'sat' || k === 'hyb');
  let bad = 0; if (k !== 'std') S.tiles.on('tileerror', () => { if (++bad === 12 && S.lay === k) { toast(TILES[k].n + ' 지도를 불러오지 못해 일반 지도로 돌아갑니다'); setTiles('std'); } });
  LS.set('maplayer', k); drawLayerMenu();
}
function drawLayerMenu() {
  const m = $('#lay-menu'); if (!m) return;
  m.querySelectorAll('button[data-l]').forEach(b => { b.classList.toggle('on', b.dataset.l === S.lay); b.setAttribute('aria-pressed', b.dataset.l === S.lay); });
}
function openGoogleLayer(layer) {
  const c = map.getCenter(), b = TILES[S.lay] || TILES.std;
  window.open(`https://www.google.com/maps/@?api=1&map_action=map&center=${c.lat.toFixed(6)},${c.lng.toFixed(6)}&zoom=${Math.round(map.getZoom())}&basemap=${b.g}&layer=${layer}`, '_blank', 'noopener');
}
function initLayerMenu() {
  const bt = $('#lay-btn'), m = $('#lay-menu'); if (!bt || !m) return;
  const show = v => { m.hidden = !v; bt.setAttribute('aria-expanded', v); };
  bt.onclick = e => { e.stopPropagation(); show(m.hidden); };
  m.onclick = e => { e.stopPropagation(); const b = e.target.closest('button'); if (!b) return; if (b.dataset.l) { setTiles(b.dataset.l); show(false); } else if (b.dataset.g) { openGoogleLayer(b.dataset.g); show(false); } };
  document.addEventListener('click', () => show(false)); map.on('movestart', () => show(false)); drawLayerMenu();
}
function initMap() {
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView([36.5, 127.8], 7);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  setTiles(LS.get('maplayer', 'std'));
  S.cluster = L.markerClusterGroup({ maxClusterRadius: 42, showCoverageOnHover: false, spiderfyOnMaxZoom: true, disableClusteringAtZoom: 13,
    iconCreateFunction: c => { const ms = c.getAllChildMarkers(); const sp = ms.filter(m => m.options.kind === 'spot').length; const n = ms.length;
      const sz = n >= 50 ? 64 : n >= 10 ? 48 : 40;
      return L.divIcon({ className: '', html: `<div class="clu${n >= 50 ? ' big' : n < 10 ? ' sm' : ''}"><b>${n}</b>${sp ? `<small>휴 ${sp}</small>` : ''}</div>`, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] }); } });
  map.addLayer(S.cluster);
  map.on('click', e => {
    if (S.pickFor) { const p = placeById(S.pickFor); S.pickFor = null; map.getContainer().classList.remove('picking'); if (p) { p.lat = +e.latlng.lat.toFixed(6); p.lng = +e.latlng.lng.toFixed(6); p.geo_src = '직접'; markDirty(); renderList(); toast(`위치 저장: ${p.name}`); openDetail(p.id); } return; }
    if (S.sel) { S.sel = null; renderList(); } drawRoute(null); });
  map.getContainer().addEventListener('click', e => { const b = e.target.closest('.popcard [data-detail]'); if (b) { e.stopPropagation(); openDetail(b.dataset.detail); } });
}
function pinIcon(p, sel) {
  return L.divIcon({ className: '', html: `<div class="pin${p.type === 'spot' ? ' spot' : isMine(p) ? ' mine' : ''}${sel ? ' sel' : ''}" style="background:${catColor(p)}"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] });
}
function renderMarkers() {
  const visible = new Set(filtered().map(p => p.id));
  for (const [id, m] of S.markers) if (!visible.has(id)) { S.cluster.removeLayer(m); S.markers.delete(id); }
  for (const p of S.db.places) {
    if (!visible.has(p.id) || !hasCoord(p)) continue;
    let m = S.markers.get(p.id);
    if (!m) {
      m = L.marker([p.lat, p.lng], { icon: pinIcon(p, false), kind: p.type }); S.cluster.addLayer(m);
      m.on('click', () => window.innerWidth <= 860 ? openDetail(p.id) : selectOnMap(p.id));
      m.bindTooltip(p.name, { direction: 'top', offset: [0, -6] });
      S.markers.set(p.id, m);
    } else m.setLatLng([p.lat, p.lng]);
    m.setIcon(pinIcon(p, S.sel === p.id));
    m.setZIndexOffset(S.sel === p.id ? 1000 : 0);
  }
  renderBaseMarker();
}
function renderBaseMarker() {
  if (S.baseMarker) { map.removeLayer(S.baseMarker); S.baseMarker = null; }
  if (S.ring) { map.removeLayer(S.ring); S.ring = null; }
  if (!S.base) return;
  S.baseMarker = L.marker([S.base.lat, S.base.lng], { icon: L.divIcon({ className: '', html: '<div class="basepin">⌂</div>', iconSize: [38, 38], iconAnchor: [19, 19] }), zIndexOffset: 2000 }).addTo(map);
  S.baseMarker.bindTooltip('거점: ' + S.base.name, { direction: 'top', offset: [0, -10] });
  S.ring = L.layerGroup([10, 30, 60].map(km => L.circle([S.base.lat, S.base.lng], { radius: km * 1000, color: '#f2b134', weight: 1, dashArray: '4 6', fill: false, interactive: false, className: 'ring' }))).addTo(map);
}
function selectOnMap(id) {                                    // W2: 핀/행 선택 → 지도 위 카드 (상세는 '상세 →')
  const p = placeById(id); if (!p) return; S.sel = id; renderList();
  if (!hasCoord(p)) return;
  const d = distInfo(p), dl = distFromBase(p), L_ = links(p);
  const html = `<div class="popcard"><div class="top">${thumbHtml(p, 'tile')}<div style="flex:1;min-width:0"><b class="nm">${esc(p.name)}</b><p class="sub">${esc([kindLabel(p), areaOf(p)].filter(Boolean).join(' · '))}</p><p class="dist">${dl != null ? `직선 ${fmtKm(dl)} · ` : ''}${d ? `${d.real ? '실경로' : '도로'} ${fmtKm(d.km)}km · <b>${minText(d.min)}</b>` : '위치 없음'}</p></div></div>
    <div class="acts${m3Of(p) ? ' has3d' : ''}"><a class="n" href="${L_.route_naver || L_.naver}" target="_blank" rel="noopener">N 길찾기</a><a class="k" href="${L_.route_kakao || L_.kakao}" target="_blank" rel="noopener">카카오</a>${m3Of(p) ? `<a class="m3" href="map/#${m3Of(p)}" data-m3="${m3Of(p)}">준준지도</a>` : ''}<button data-detail="${p.id}">상세 →</button></div></div>`;
  const pop = L.popup({ closeButton: false, autoPan: true, offset: [0, -10], maxWidth: 360 }).setLatLng([p.lat, p.lng]).setContent(html).openOn(map);
}
function fitToVisible() {
  const pts = filtered().filter(hasCoord).map(p => [p.lat, p.lng]);
  if (S.base) pts.push([S.base.lat, S.base.lng]);
  if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 13 });
}

/* ---------------- 거점 ---------------- */
function setBase(id, silent) {
  S.base = S.db.bases.find(b => b.id === id) || S.db.bases[0] || null;
  LS.set('base', S.base?.id);
  $('#base-name').textContent = S.base ? S.base.name : '거점 없음'; $('#base-name2') && ($('#base-name2').textContent = baseShort()); $('#base-chip-name') && ($('#base-chip-name').textContent = baseShort());
  renderBaseMarker(); renderList();
  if (!silent && S.base) { map.setView([S.base.lat, S.base.lng], Math.max(map.getZoom(), 9)); toast('거점: ' + S.base.name); }
}
function baseMenu() {                                          // 04 거점 선택 시트
  closeMenu();
  const ico = b => b.id === 'b_home' ? '<span class="bi home">⌂</span>' : `<span class="bi hotel"><svg class="i" viewBox="0 0 24 24"><path d="M3 21V9l9-6 9 6v12M9 21v-6h6v6"></path></svg></span>`;
  openSheet(`<div class="base-pick">
    <div class="grip2"></div>
    <div class="bp-h"><b>어디서 출발할까요?</b><button class="lnk rw" data-act="edit-bases">편집</button></div>
    <p class="bp-sub">거리·경로·추천이 모두 이 거점 기준으로 바뀝니다</p>
    <div class="bp-list">${S.db.bases.map(b => `<button class="bp-row${S.base?.id === b.id ? ' on' : ''}" data-id="${b.id}">${ico(b)}<span class="t"><b>${esc(b.name)}</b><p>${esc(b.note || areaOf(b) || '')}${b.default_for ? ` · <em>${esc(REGION_LABEL[b.default_for] || b.default_for)} 기본</em>` : ''}${b.approx ? ' · 좌표 추정' : ''}</p></span>${S.base?.id === b.id ? '<span class="ck">✓</span>' : ''}</button>`).join('')}
      <button class="bp-row" data-id="__geo"><span class="bi geo">${ICO.loc}</span><span class="t"><b>지금 내 위치</b><p>여행 중 즉석으로 · 저장 안 함</p></span></button></div>
    <button class="bp-cta rw" data-id="__add">+ 새 거점 추가 (호텔·숙소)</button></div>`);
  $('#sheet-inner').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'edit-bases') { S.baseEdit = !S.baseEdit; closeSheet(); showView('settings'); return; }
    const id = b.dataset.id; if (!id) return;
    if (id === '__add') return openBaseForm();
    if (id === '__geo') { if (!navigator.geolocation) return toast('위치 사용 불가'); navigator.geolocation.getCurrentPosition(pos => { S.base = { id: '__geo', name: '지금 내 위치', lat: pos.coords.latitude, lng: pos.coords.longitude, country: 'KR' }; $('#base-name').textContent = S.base.name; $('#base-name2') && ($('#base-name2').textContent = '내 위치'); $('#base-chip-name') && ($('#base-chip-name').textContent = '내 위치'); renderBaseMarker(); renderList(); map.setView([S.base.lat, S.base.lng], 12); closeSheet(); toast('거점: 지금 내 위치'); }, () => toast('위치 권한 필요')); return; }
    closeSheet(); setBase(id);
  };
}
function closeMenu() { $('#menu')?.remove(); }
function openBaseForm(base) {
  const b = base || { id: uid('b'), name: '', country: S.region === 'domestic' ? 'KR' : regionCountry(S.region), lat: '', lng: '', note: '' };
  openSheet(`
    <div class="sheet-head"><h2>${base ? '거점 수정' : '거점 추가'}</h2><button class="close" data-act="close">✕</button></div>
    <form class="form" id="base-form">
      <label>이름<input name="name" value="${esc(b.name)}" required placeholder="예: 하얏트 리젠시 다낭"></label>
      <div class="inline"><label>주소·장소 검색<input id="bq" placeholder="호텔명 또는 주소"></label><button type="button" class="primary" data-act="bsearch">검색</button></div>
      <div class="hits" id="bhits" hidden></div>
      <div class="three">
        <label>국가<select name="country">${countryOptions(b.country || 'KR')}</select></label>
        <label>위도<input name="lat" value="${b.lat}" required inputmode="decimal"></label>
        <label>경도<input name="lng" value="${b.lng}" required inputmode="decimal"></label>
      </div>
      <label>메모<input name="note" value="${esc(b.note || '')}"></label>
      <div class="btns"><button type="button" data-act="geoloc">📍 현재 위치 사용</button><button type="submit" class="primary">저장</button>${base ? '<button type="button" class="danger" data-act="bdel">삭제</button>' : ''}</div>
    </form>`);
  const f = $('#base-form');
  f.addEventListener('submit', e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    Object.assign(b, { name: niceName(d.name), country: d.country, lat: +d.lat, lng: +d.lng, note: d.note.trim(), approx: false });
    if (!S.db.bases.includes(b)) S.db.bases.push(b);
    markDirty(); closeSheet(); setBase(b.id); renderSettings();
  });
  f.addEventListener('click', async e => {
    const act = e.target.dataset.act;
    if (act === 'geoloc') navigator.geolocation?.getCurrentPosition(pos => { f.lat.value = pos.coords.latitude.toFixed(6); f.lng.value = pos.coords.longitude.toFixed(6); toast('현재 위치 입력됨'); }, () => toast('위치 권한 거부됨'));
    if (act === 'bsearch') { const hits = await geoSearch($('#bq').value, f.country.value); showHits($('#bhits'), hits, h => { f.name.value ||= h.name; f.lat.value = h.lat; f.lng.value = h.lng; }); }
    if (act === 'bdel') { trashPut('base', b); S.db.bases = S.db.bases.filter(x => x !== b); markDirty(); closeSheet(); setBase(S.db.bases[0]?.id); renderSettings(); }
  });
}

/* ---------------- 필터·목록 ---------------- */
function filtered() {
  const q = S.q.trim().toLowerCase();
  return S.db.places.filter(p => {
    if (S.scope !== 'all' && p.type !== S.scope) return false;
    if (S.region !== 'all' && !inRegion(p, S.region)) return false;
    for (const f of S.flags) {
      if (['봄', '여름', '가을', '겨울'].includes(f)) {
        if (p.type === 'spot' && !(p.seasons || []).includes(f)) return false;
        if (p.type === 'restaurant') { const sp = p.spot_id && placeById(p.spot_id); if (sp && !(sp.seasons || []).includes(f)) return false; }
      }
      if (f === 'unvisited' && (p.visits || 0) > 0) return false;
      if (f === 'saved' && !p.naver?.saved) return false;
      if (f === 'wish' && !p.wish) return false;
      if (f === 'open' && openState(p) !== 'open') return false;
    }
    for (const t of S.tags) if (!(p.tags || []).includes(t)) return false;
    if (S.radius && S.base) { const dk = distInfo(p)?.km; if (dk != null && dk > S.radius) return false; }
    if (q) {
      const hay = [p.name, p.si, p.do, p.zone, p.address, p.desc, p.pros, p.cons, p.signature, p.note, p.spot_name, ...cuisineOf(p), ...(p.tags || []), p.country && p.country !== 'KR' ? `${ccKo(p.country)} ${regionEn(p.country)}` : ''].join(' ').toLowerCase();
      if (!hay.includes(q) && !q.split(/\s+/).filter(Boolean).every(w => hay.includes(w))) return false;   // 「italy firenze」처럼 단어 순서·나라 이름도 찾기
    }
    return true;
  });
}
function sorted(list) {
  const key = S.sort;
  return list.slice().sort((a, b) => {
    if (key === 'dist') { const da = distFromBase(a), db = distFromBase(b); if (da == null && db == null) return 0; if (da == null) return 1; if (db == null) return -1; return da - db; }
    if (key === 'rating') return (ratingOf(b) - ratingOf(a)) || a.name.localeCompare(b.name, 'ko');
    if (key === 'reviews') return ((b.naver?.reviews || 0) - (a.naver?.reviews || 0)) || a.name.localeCompare(b.name, 'ko');
    return a.name.localeCompare(b.name, 'ko');
  });
}
function ratingOf(p) { if (p.rating) return p.rating; if (p.type === 'restaurant' && p.spot_id) return placeById(p.spot_id)?.rating || 0; return 0; }
function renderRegionChips() {
  const el = $('#f-region'); if (!el) return;
  const regs = regionsInDb();
  el.innerHTML = regs.map(([r, n]) => `<button data-v="${r}" class="${S.region === r ? 'on' : ''}">${regionLabel(r)} <span class="mono" style="opacity:.6">${n}</span></button>`).join('')
    + `<button data-v="all" class="${S.region === 'all' ? 'on' : ''}">전체</button>`;
  const dd = $('#region-dd'); if (dd) { dd.textContent = (S.region === 'all' ? '전체 지역' : regionLabel(S.region)) + ' ▾'; dd.classList.toggle('on', S.region !== 'all'); }
  const sd = $('#season-dd'); if (sd) { const cur = ['봄', '여름', '가을', '겨울'].find(x => S.flags.has(x)); sd.textContent = (cur || '계절') + ' ▾'; sd.classList.toggle('on', !!cur); }
  $$('#f-season button[data-v]').forEach(x => x.classList.toggle('on', S.flags.has(x.dataset.v)));
  $('#base-name2') && ($('#base-name2').textContent = baseShort());
  $('#base-chip-name') && ($('#base-chip-name').textContent = baseShort());
}
function pickMenu(anchor, items, onPick) {                      // 칩 드롭다운 (지역·계절)
  closeMenu();
  const m = document.createElement('div'); m.className = 'menu'; m.id = 'menu';
  m.innerHTML = items.map(([v, label, on]) => `<button data-v="${esc(v)}" class="${on ? 'on' : ''}">${label}</button>`).join('');
  m.onclick = e => { const b = e.target.closest('button'); if (!b) return; onPick(b.dataset.v); closeMenu(); };
  document.body.appendChild(m); const r = anchor.getBoundingClientRect(); m.style.left = Math.min(r.left, window.innerWidth - 250) + 'px'; m.style.top = (r.bottom + 6) + 'px'; m.style.position = 'fixed';
  S.menu = m; setTimeout(() => document.addEventListener('click', closeMenu, { once: true }), 0);
}
function renderTagChips() {
  const pool = TAGS[S.scope] || [...TAGS.spot, ...TAGS.restaurant, ...TAGS.mine];
  const cnt = new Map();
  for (const p of S.db.places) if (S.region === 'all' || inRegion(p, S.region)) for (const t of p.tags || []) cnt.set(t, (cnt.get(t) || 0) + 1);
  for (const t of [...S.tags]) if (!pool.includes(t)) S.tags.delete(t);
  const shown = [...new Set(pool)].filter(t => cnt.get(t) || S.tags.has(t));
  const top = shown.slice().sort((a, b) => (cnt.get(b) || 0) - (cnt.get(a) || 0));
  const lim = S.tagsMore ? top : [...new Set([...top.slice(0, 4), ...[...S.tags]])];
  $('#f-tags').innerHTML = lim.map(t => `<button data-v="${esc(t)}" class="${S.tags.has(t) ? 'on' : ''}">#${esc(t)}</button>`).join('') + (top.length > 4 ? `<button class="more" data-more="1">${S.tagsMore ? '접기' : `+${top.length - lim.length}`}</button>` : '');
}
function rowLine3(p, sub = false) {                       // 목록 셋째 줄 규칙(12): 영업 상태 → 방문 횟수 → P공영(거리) → 필터와 겹치는 태그, 최대 3개 + N
  const items = [];
  const os = openState(p);
  if (os) items.push(`<span class="${OPEN_LABEL[os][1] === 'ok' ? 'ok' : OPEN_LABEL[os][1] === 'warn' ? 'warn' : 'off'}">${OPEN_LABEL[os][0]}</span>`);
  else if (p.hours?.open && os !== 'open') items.push(`<span class="off">${esc(p.hours.open)} 오픈</span>`);
  if (p.visits) items.push(`<span class="g">방문 ${p.visits}회</span>`);
  const lot = (p.parking?.lots || []).find(l => l.public) || (p.parking?.type === '공영' ? { name: '공영' } : null);
  if (lot) items.push(`<span class="pk">P공영${lot.dist != null ? `(${Math.round(lot.dist)}m)` : ''}</span>`);
  const tags = (p.tags || []).filter(t => S.tags.size ? S.tags.has(t) : true);
  for (const t of tags) items.push(`<span class="g">#${esc(t)}</span>`);
  const shown = items.slice(0, 3); const more = items.length - shown.length;
  return shown.join('') + (more > 0 ? `<span class="g">+${more}</span>` : '');
}
function rowHtml(p) {
  const d = distInfo(p);
  const sub = isMine(p) ? [(p.tags || [])[0] || '우리 장소', areaOf(p)] : p.type === 'spot' ? [areaOf(p), (p.seasons || []).join('·')] : [cuisineOf(p)[0], areaOf(p), p.spot_name ? p.spot_name + ' 근처' : (p.zone || '')];
  return `<button class="row${S.sel === p.id ? ' sel' : ''}" data-id="${p.id}">
    ${thumbHtml(p, 'tile')}
    <span class="main"><span class="name"><b>${esc(p.name)}</b>${p.naver?.saved ? '<span class="nv">N✔</span>' : ''}${p.wish ? '<span class="ws">★</span>' : ''}</span>
      <span class="sub">${sub.filter(Boolean).map(esc).join(' · ')}</span>
      <span class="st">${rowLine3(p)}</span></span>
    <span class="dist">${d ? `<b>${fmtKm(d.km)}<small>km</small></b><p>${minText(d.min)}</p>` : '<span class="none">위치 없음</span>'}</span>
  </button>`;
}
function filterCount() { return S.flags.size + S.tags.size + (S.scope !== 'all' ? 1 : 0) + (S.radius ? 1 : 0); }
function emptyHtml() {                                         // 시안 11a: 결과 없음
  const where = S.region === 'all' ? '내 리스트' : (regionLabel(S.region)), n = filterCount(), q = S.q.trim();
  const sub = [q ? `「${esc(q)}」` : '', n ? `필터 ${n}개 적용 중` : '', S.radius ? `${S.radius}km 이내` : ''].filter(Boolean).join(' · ') || '등록된 장소 없음';
  const nextKm = S.radius ? ({ 10: 30, 30: 60, 60: null })[S.radius] : null;
  return `<div class="empty11"><img src="${asset('assets/mark-globe.png')}" alt=""><b>${esc(where)}에서는 못 찾았어요</b><p class="cap">${sub}</p>
    <div class="acts">${n ? '<button class="btn line" data-act="clear">필터 모두 풀기</button>' : ''}${S.radius ? `<button class="btn line" data-act="km">${nextKm ? `반경 ${S.radius}km → ${nextKm}km` : '반경 제한 해제'}</button>` : ''}${S.region !== 'all' ? '<button class="btn line" data-act="allregion">전체 지역에서 찾기</button>' : ''}<button class="btn kakao rw" data-act="newplace">${/[A-Za-z]{3,}/.test(q) ? '🌍 전 세계에서 새로 찾기' : (S.region === 'all' || regionCountry(S.region) === 'KR') ? '🌍 국내·전 세계에서 새로 찾기' : '구글에서 새로 찾기'}</button>${q ? '<small class="cap">검색칸에서 엔터 = 바로 새로 찾기</small>' : ''}</div></div>`;
}
function emptyAct(act) {
  if (act === 'clear') { S.flags.clear(); S.tags.clear(); S.scope = 'all'; $$('#f-scope button').forEach(x => x.classList.toggle('on', x.dataset.v === 'all')); renderRegionChips(); renderTagChips(); renderList(); }
  if (act === 'km') { const nextKm = ({ 10: 30, 30: 60, 60: null })[S.radius] ?? null; S.radius = nextKm; LS.set('radius', S.radius); $$('#km-pills button').forEach(b => b.classList.toggle('on', S.radius != null && +b.dataset.km <= S.radius)); $('#fab-km').textContent = S.radius ? S.radius + 'km' : 'km'; $('#fab-km').classList.toggle('on', !!S.radius); renderList(); }
  if (act === 'allregion') { S.region = 'all'; LS.set('region', 'all'); renderRegionChips(); renderTagChips(); renderList(); fitToVisible(); }
  if (act === 'newplace') { const foreign = /[A-Za-z]{3,}/.test(S.q); const rc = S.region && !['all', 'domestic'].includes(S.region) ? (S.db.places.find(x => inRegion(x, S.region) && x.country && x.country !== 'KR')?.country || regionCountry(S.region)) : null; /* 11/06 Italy 필터 중이면 이탈리아 */ const p = { id: uid(), type: foreign ? 'spot' : 'restaurant', country: rc && rc !== 'OTHER' && rc !== 'KR' ? rc : foreign ? 'OTHER' : S.region === 'domestic' || S.region === 'all' ? 'KR' : regionCountry(S.region), region: S.region === 'all' ? 'domestic' : /^cc:/.test(S.region) ? (S.db.places.find(x => x.country === S.region.slice(3))?.region || 'domestic') : S.region, name: S.q.trim(), cuisine: [], seasons: [], rating: 0, visits: 0, naver: {}, kakao: {}, tags: [], visitLog: [] }; openPlaceForm(p); if (p.name) setTimeout(() => $('#pf [data-act=psearch]')?.click(), 50); }
}
function renderList() {
  const items = sorted(filtered());
  const sortLabel = { dist: '가까운 순', rating: '별점순', reviews: '네이버 리뷰순', name: '이름순' }[S.sort] || '';
  $('#count').textContent = items.length;
  $('#count-sub').textContent = (S.radius ? S.radius + 'km 이내 · ' : '') + sortLabel;
  $('#count2').innerHTML = `<b>${items.length}곳</b> <span>· ${S.radius ? S.radius + 'km 이내' : '전체'}</span>`;
  const el = $('#list');
  if (!items.length) { el.innerHTML = emptyHtml(); renderMarkers(); return; }
  const q = S.q.trim();   /* 11/07 결과가 있어도 항상 「새로 찾기」 (엔터 = 새로 찾기) */
  el.innerHTML = (q ? `<div class="newfind"><button class="rw" data-act="newplace">🌍 <b>「${esc(q)}」</b> 새로 찾기 <small>${/[A-Za-z]{3,}/.test(q) ? '전 세계' : '국내 + 전 세계'} · 엔터</small></button></div>` : '') + items.map(rowHtml).join('');
  renderMarkers();
}

/* ---------------- 상세 ---------------- */
function openSheet(html) { S.sheetDirty = false; const s = $('#sheet'); $('#sheet-inner').innerHTML = html; s.hidden = false; $('#sheet-inner').scrollTop = 0; const sc = $('#sheet-inner .sheet-scroll'); if (sc) sc.scrollTop = 0; kbDates($('#sheet-inner')); }
/* 11/06 PC(마우스)에서 날짜 칸을 키보드로: 숫자만 쳐도 2013-05-29로 맞춰짐 · 📅 = 달력 · 폰은 원래 달력 그대로 */
function kbDates(root) {
  if (!root || !matchMedia('(pointer: fine)').matches) return;
  root.querySelectorAll('input[type=date]:not([data-kd])').forEach(o => {
    o.dataset.kd = 1; const w = document.createElement('span'); w.className = 'kd'; o.parentNode.insertBefore(w, o);
    const t = document.createElement('input'); t.type = 'text'; t.className = (o.className || '') + ' kd-t'; t.inputMode = 'numeric'; t.placeholder = 'YYYY-MM-DD'; t.maxLength = 10; t.value = o.value; t.autocomplete = 'off'; if (o.id) t.setAttribute('aria-label', o.id);
    const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'kd-b'; bt.title = '달력'; bt.textContent = '📅';
    w.append(t, bt, o); o.classList.add('kd-o'); o.tabIndex = -1;
    const fmt = v => { const d = v.replace(/\D/g, '').slice(0, 8); return d.length > 6 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d.length > 4 ? `${d.slice(0, 4)}-${d.slice(4)}` : d; };
    const ok = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T00:00')) && new Date(v + 'T00:00').toISOString().slice(0, 10) === v || (/^\d{4}-\d{2}-\d{2}$/.test(v) && (() => { const [y, m, d] = v.split('-').map(Number), x = new Date(y, m - 1, d); return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d; })());
    const push = v => { if (o.max && v > o.max) { toast(`${o.max.replace(/-/g, '.')} 이후 날짜는 넣을 수 없어요`); return false; } if (o.min && v < o.min) { toast(`${o.min.replace(/-/g, '.')} 이전 날짜는 넣을 수 없어요`); return false; } o.value = v; o.dispatchEvent(new Event('input', { bubbles: true })); o.dispatchEvent(new Event('change', { bubbles: true })); return true; };
    const norm = v => { const ps = v.trim().split(/[-./\s]+/).filter(Boolean); if (ps.length === 3 && ps[0].length === 4) return `${ps[0]}-${ps[1].padStart(2, '0')}-${ps[2].padStart(2, '0')}`; return fmt(v); };
    t.addEventListener('input', () => { if (!/[./\s]/.test(t.value)) t.value = fmt(t.value); const v = norm(t.value); if (v.length === 10 && ok(v) && (/[./\s]/.test(t.value) ? /\d{1,2}$/.test(t.value) && t.value.split(/[-./\s]+/).filter(Boolean).length === 3 && t.value.split(/[-./\s]+/)[2].length === 2 : true)) push(v); });   /* 숫자만 → 자동 - · 점·빗금으로 쳐도 OK */
    t.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); t.blur(); } if (/^Arrow(Up|Down)$/.test(e.key) && ok(t.value)) { e.preventDefault(); const x = new Date(t.value + 'T00:00'); x.setDate(x.getDate() + (e.key === 'ArrowUp' ? 1 : -1)); const v = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; t.value = v; push(v); } });
    t.addEventListener('focus', () => { if (document.activeElement === t && !t.value) t.value = o.value; t.select(); });
    t.addEventListener('blur', () => { const v = norm(t.value); if (!t.value.trim()) { if (o.value) { o.value = ''; o.dispatchEvent(new Event('change', { bubbles: true })); } return; }
      if (ok(v) && push(v)) t.value = v; else { if (!ok(v)) toast('날짜를 2013-05-29처럼 넣어주세요'); t.value = o.value; } });
    o.addEventListener('change', () => { if (document.activeElement !== t) t.value = o.value; });
    bt.onclick = () => { try { o.showPicker(); } catch { o.focus(); } };
  });
}
function closeSheet() { $('#sheet').hidden = true; }
function nocoordHtml(p) {                                       // 시안 11c: 좌표 없음
  const ap = approxCoord(p);
  return `<div class="nocoord"><div class="box"><span class="q">?</span><b>지도 위치가 없어요</b><p class="cap">${ap ? `${esc(p.si || areaOf(p))} 중심으로 대략 계산 중 · 정확한 거리·경로는 위치 지정 후` : '주소만 있고 좌표가 없어 거리·경로를 계산할 수 없어요'}</p></div>
    <div class="field"><span class="cap">주소</span><span class="v">${esc(p.address || [p.do, p.si, p.zone].filter(Boolean).join(' ') || '주소 없음')}</span></div>
    <button class="btn pri rw" data-act="geocode">주소로 위치 찾기 (${p.country === 'KR' ? '카카오' : googleKey() ? '구글' : 'OSM'})</button>
    <button class="btn line rw" data-act="pinpick">지도에서 직접 찍기</button></div>`;
}
function startPinPick(p) {
  closeSheet(); showView('map'); S.pickFor = p.id;
  const ap = approxCoord(p); if (ap) map.setView([ap.lat, ap.lng], 12);
  map.getContainer().classList.add('picking');
  toast(`지도를 탭해서 「${p.name}」 위치 지정 · 다시 열려면 목록에서 선택`, 4000);
}
function openDetail(id) {
  const p = placeById(id); if (!p) return;
  S.sel = id; renderList();
  drawRoute(null);
  if (hasCoord(p)) { map.setView([p.lat, p.lng], Math.max(map.getZoom(), 13), { animate: S.view === 'explore' }); }
  const d = distFromBase(p), r = roadEst(d, p.country), L_ = links(p), di = distInfo(p);
  const spot = p.spot_id && placeById(p.spot_id);
  const rests = (p.restaurants || []).map(placeById).filter(Boolean);
  const kv = [];
  if (p.type === 'spot') { kv.push(['지역', areaOf(p)]); kv.push(['계절', (p.seasons || []).join(' · ') || '—']); if (p.lodging) kv.push(['숙박', p.lodging]); if (p.desc) kv.push(['설명', p.desc]); if (p.pros) kv.push(['장점', p.pros]); if (p.cons) kv.push(['단점', p.cons]); if (p.dist_home_km != null) kv.push(['집 기준', `${p.dist_home_km} km (엑셀)`]); }
  else { kv.push(['종류', cuisineOf(p).join(' · ') || '—']); if (spot) kv.push(['연계', spot.name]); if (p.zone) kv.push(['구역', p.zone + (p.ac ? ' · 에어컨' : '')]); if (p.signature) kv.push(['시그니처', p.signature]); if (p.pay?.length) kv.push(['결제', p.pay.join(' · ')]); if (p.dist_base_km != null) kv.push(['숙소 기준', `${p.dist_base_km} km · ${p.time_base_min}분 (엑셀)`]); }
  if (p.address) kv.push(['주소', p.address]);
  if (p.kakao?.phone) kv.push(['전화', p.kakao.phone]);
  if (p.note) kv.push(['비고', p.note]);
  const n = p.naver || {};
  const os = openState(p), h = p.hours, ol = os && OPEN_LABEL[os];
  const pk = p.parking || {};
  const tagPool = TAGS[p.type] || TAGS.restaurant;
  const extraTags = (p.tags || []).filter(t => !tagPool.includes(t));
  const img = imgOf(p), nPhotos = (p.visitLog || []).filter(v => v.photo).length + (p.basePhoto ? 1 : 0);
  const kind = isMine(p) ? '우리 장소' + ((p.tags || [])[0] ? ' · ' + p.tags[0] : '') : p.type === 'spot' ? '휴양지' + ((p.tags || [])[0] ? ' · ' + p.tags[0] : '') : cuisineOf(p).join(' · ') || '식당';
  const todayHrs = os === 'dayoff' ? '휴무' : h?.open ? (os === 'open' ? `~${h.close || ''}` : h.open) : null;
  const lots = (pk.lots || []).slice(0, 3);
  const cover = img
    ? `<div class="cover" style="--cat:${catColor(p)};background-image:url('${img}')"><div class="handle"></div><span class="cat-chip">${esc(kind)}</span><span class="nph">${familyPhoto(p) ? '우리 가족 사진' : '사진 한국관광공사'}${nPhotos > 1 ? ` · ${nPhotos}장` : ''}</span></div>`
    : `<div class="cover info" style="--cat:${catColor(p)}"><div class="handle"></div><span class="cat-chip">${esc(kind)}</span>
        <div class="stat3"><div><small>${esc(baseShort(p))}에서</small><b>${di ? fmtKm(di.km) + '<small>km</small>' : '—'}</b></div><div><small>${di?.fly ? '비행 약' : '차로'}</small><b>${di ? minText(di.min).replace(/(\d+)(시간|분)/g, '$1<small>$2</small>') : '—'}</b></div><div><small>${isMine(p) ? '분류' : '오늘'}</small><b>${isMine(p) ? `<small>${esc((p.tags || [])[0] || '우리 장소')}</small>` : todayHrs ? `<span class="mono" style="font-size:18px">${esc(todayHrs)}</span><small> ${os === 'dayoff' ? '' : os === 'open' ? '영업중' : '오픈'}</small>` : '<small>영업 미입력</small>'}</b></div></div>
        <div class="tags">${(p.tags || []).slice(0, 3).map(t => `<span>#${esc(t)}</span>`).join('')}</div>
        <div class="nophoto"><span>아직 사진이 없어요</span><button class="rw" data-act="visitlog">+ 첫 사진 올리기</button></div></div>`;
  openSheet(`
    <div class="sheet-scroll">
    <div style="position:relative">${cover}<div class="cover-acts"><button class="rw" data-act="edit" title="이름·정보 수정">✎</button><button data-act="share" title="공유">↗</button><button data-act="close">✕</button></div></div>
    <div class="d-head">
      <div class="kind"><span class="chip" style="--cat:${catColor(p)}">${esc(kind)}</span><span>${esc(areaOf(p))}${p.address ? ' · ' + esc(p.address.replace(/^\S+\s/, '')) : ''}</span></div>
      <h1>${esc(p.name)}</h1>
      <div class="rt">${n.rating ? `<span><span class="nv">N</span> <span class="mono">${n.rating}</span>${n.reviews ? ` <span class="mono cnt">(${n.reviews.toLocaleString()})</span>` : ''}</span>` : ''}${p.google?.rating ? `<span><span class="gg">G</span> <span class="mono">${p.google.rating}</span>${p.google.reviews ? ` <span class="mono cnt">(${p.google.reviews.toLocaleString()})</span>` : ''}</span>` : ''}${ratingOf(p) ? `<span class="us">우리 ★${ratingOf(p)}.0</span>` : ''}${p.wish ? '<span class="us">★ 가고싶다</span>' : ''}${!n.rating && !p.google?.rating && !ratingOf(p) ? '<span style="color:var(--text-3)">평점 미입력 — 아래 더보기에서 입력</span>' : ''}</div>
    </div>
    ${roBanner()}${!hasCoord(p) ? nocoordHtml(p) : baseFor(p) ? `<div class="distbox${di?.real ? ' real' : ''}"><div><small>직선</small><b>${fmtKm(d)}<small>km</small></b></div><div><small>도로${di?.real ? '' : ' 추정'}</small><b>${di ? fmtKm(di.km) : '—'}<small>km</small></b></div><div><small>소요</small><b class="t">${di ? minText(di.min).replace(/(\d+)(시간|분)/g, '$1<small>$2</small>') : '—'}</b></div></div><p class="dist-cap">${esc(baseFor(p).name)} 출발 · ${di?.real ? '카카오 실경로' : '지금 기준 추정'}</p>` : ''}
    ${hasCoord(p) ? `<div class="d-map" id="d-map" title="찾기 지도에서 크게 보기"></div>` : ''}
    <div class="d-tags rw-chips">${tagPool.map(t => `<span class="chip ${(p.tags || []).includes(t) ? 'tag' : 'off'}" data-tag="${esc(t)}">#${esc(t)}</span>`).join('')}${extraTags.map(t => `<span class="chip tag" data-tag="${esc(t)}">#${esc(t)}</span>`).join('')}<span class="chip plus" data-act="tagedit">＋ 태그</span></div>
    <div class="d-grid">
      <span>영업</span><div class="hrs">${h && (h.open || (h.closed || []).length) ? `${ol ? `<b class="${ol[1]}">${ol[0]}</b>` : '<b class="off">시간 등록</b>'}${h.lastOrder ? ` · ${esc(h.lastOrder)} 라스트오더` : h.close && os === 'open' ? ` · ${esc(h.close)} 마감` : ''}<p>${(h.closed || []).length ? `휴무 ${esc(h.closed.join('·'))} · ` : '매일 '}${esc(h.open || '?')}–${esc(h.close || '?')}${h.breakStart ? ` · 브레이크 ${esc(h.breakStart)}–${esc(h.breakEnd || '?')}` : ''}</p>` : '<span style="color:var(--text-3)">미입력</span>'} <button class="mini rw" data-act="hours">${h ? '수정' : '입력'}</button></div>
      <span>주차</span><div class="lots">${lots.length ? lots.map((l, i) => `<div class="lot"><span class="chip ${l.public ? 'pub' : 'paid'}">${l.public ? '공영' : '민영'}</span><span>${esc(l.name)}</span><span class="m">${l.dist != null ? Math.round(l.dist) + 'm' : ''}</span><span class="lot-a"><a class="mini k" href="https://map.kakao.com/link/to/${encodeURIComponent(l.name)},${l.lat},${l.lng}" target="_blank" rel="noopener">K</a><button class="mini ghost rw" data-unpin="${i}">✕</button></span></div>`).join('') : `<div class="lot">${pk.type ? `<span class="chip ${pk.type === '공영' ? 'pub' : 'paid'}">${esc(pk.type)}</span><span>${esc([pk.fee, pk.crowd, pk.note].filter(Boolean).join(' · ') || '상세 미입력')}</span>` : '<span style="color:var(--text-3)">미입력</span>'}</div>`}
        <div class="lot" style="gap:6px"><button class="mini" data-act="parkfind" ${hasCoord(p) ? '' : 'disabled'}>주변 주차장 찾기</button><button class="mini rw" data-act="parkedit">${pk.type ? '수정' : '입력'}</button></div><div id="lotfind"></div></div>
    </div>
    ${isMine(p) ? `<div class="d-sec"><div class="h"><b>거점</b><button data-act="asbase" ${hasCoord(p) ? '' : 'disabled'}>${S.db.bases.some(b => b.placeId === p.id) ? (S.base?.placeId === p.id ? '지금 거점 ✓' : '이 곳 기준으로 보기 →') : '거점으로 등록 →'}</button></div></div>` : ''}
    <div class="d-sec"><div class="h"><b>${p.type === 'spot' ? '근처 식당' : '이 근처'}</b><button data-act="reco" ${hasCoord(p) ? '' : 'disabled'}>${p.type === 'spot' ? '추천 보기 →' : '다른 식당 추천 →'}</button></div></div>
    <div class="d-sec"><div class="h"><b>방문 기록</b><span style="display:flex;gap:12px">${(p.visitLog || []).length ? '<button data-act="journal">모아보기</button>' : ''}<button class="rw" data-act="visitlog">+ 기록 추가</button></span></div>
      ${(p.visitLog || []).length ? `<div class="tl-v">${p.visitLog.slice().reverse().map((v, ri) => { const i = p.visitLog.length - 1 - ri;
        return `<div class="v${ri ? ' old' : ''}"><span class="dot"></span><div class="vh"><b class="mono">${esc((v.date || '').replace(/-/g, '.'))}</b><span class="st">${starsTxt(v.rating)}</span>${visitPhotos(v).length ? `<button class="mini rw" data-vgr="${i}" title="이 기록 사진을 성장 앨범에">🌱 성장앨범</button>` : ''}<button class="mini rw" data-vedit="${i}" title="편집">편집</button><button class="mini ghost rw" data-vdel="${i}" title="삭제">✕</button></div>${v.memo ? `<p>${esc(v.memo)}</p>` : ''}${(() => { const ph = visitPhotos(v); return ph.length ? `<div class="vstrip${ph.length === 1 ? ' one' : ''}">${ph.map((u, k) => `<button type="button" data-vlb="${i}" data-k="${k}"><img src="${u}" alt="" loading="lazy">${ph.length > 1 && k === 0 ? `<span>${ph.length}장</span>` : ''}</button>`).join('')}</div>` : ''; })()}${!ri ? `<img class="stamp" src="${asset('assets/mark-stamp.png')}" alt="">` : ''}</div>`; }).join('')}</div>`
      : `<div class="novisit"><img src="${asset('assets/mark-stamp.png')}" alt=""><div><b>아직 안 가본 곳</b><small>다녀오면 스탬프가 찍혀요</small></div></div>`}
    </div>
    ${rests.length ? `<div class="d-sec"><div class="h"><b>추천 식당 ${rests.length}</b></div><div class="sublist" style="margin:12px 0 0">${rests.map(x => `<button data-go="${x.id}"><span><span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${catColor(x)};margin-right:6px"></span>${esc(x.name)}</span><span class="mono" style="color:var(--text-2)">${distInfo(x) ? fmtKm(distInfo(x).km) + 'km' : ''}</span></button>`).join('')}</div></div>` : ''}
    ${spot ? `<div class="d-sec"><div class="h"><b>연계 휴양지</b></div><div class="sublist" style="margin:12px 0 0"><button data-go="${spot.id}"><span>${esc(spot.name)}</span><span class="stars">${stars(spot.rating)}</span></button></div></div>` : ''}
    <details class="d-more"><summary>더보기 · 평점 입력 · 정보 · 관리</summary>
      <div class="sec">평점 <span class="sec-note">네이버·구글 직접 확인 후 입력</span></div>
      <div class="naverbox" id="naverbox">
        <label>방문자 리뷰 수<input name="reviews" inputmode="numeric" value="${n.reviews ?? ''}"></label>
        <label>블로그 리뷰 수<input name="blog" inputmode="numeric" value="${n.blog ?? ''}"></label>
        <label>별점<input name="rating" inputmode="decimal" value="${n.rating ?? ''}"></label>
        <label>'전국 맛집 지도' 저장<select name="saved"><option value="">아니오</option><option value="1"${n.saved ? ' selected' : ''}>예 ✔</option></select></label>
        <label class="wide">네이버 플레이스 URL<input name="url" value="${esc(n.url || '')}" placeholder="https://naver.me/… 또는 place 링크"></label>
        <label>구글 별점<input name="g_rating" inputmode="decimal" value="${p.google?.rating ?? ''}"></label>
        <label>구글 리뷰 수<input name="g_reviews" inputmode="numeric" value="${p.google?.reviews ?? ''}"></label>
        <label class="wide">조회일<input name="date" value="${esc(n.date || '')}" placeholder="${today()}"></label>
        <div class="wide btns rw" style="margin:0"><button class="primary" data-act="nsave">평점 저장</button><a class="mini g" href="${L_.google}" target="_blank" rel="noopener" style="padding:7px 11px">구글에서 확인</a><a class="mini n" href="${L_.naver}" target="_blank" rel="noopener" style="padding:7px 11px">네이버에서 확인</a></div>
      </div>
      <div class="sec">정보</div><dl class="kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <div class="sec">지도에서 열기</div><div class="btns" style="margin:0">${m3Of(p) ? `<a class="g" href="map/#${m3Of(p)}" data-m3="${m3Of(p)}" style="background:#1f7a6b;color:#fff">준준지도</a>` : ''}<a class="n" href="${L_.naver}" target="_blank" rel="noopener">네이버지도</a><a class="k" href="${L_.kakao}" target="_blank" rel="noopener">카카오맵</a><a class="g" href="${L_.google}" target="_blank" rel="noopener">구글맵</a>${/iPhone|Android/i.test(navigator.userAgent) && L_.route_naver_app ? `<a href="${L_.route_naver_app}">네이버앱 길찾기</a>` : ''}</div>
      <div class="sec">관리</div><div class="btns" style="margin:0"><button class="rw" data-act="geocode">좌표 찾기</button><button class="rw" data-act="edit">수정</button><button class="rw danger" data-act="del">삭제</button></div>
    </details>
    </div>
    <div class="d-foot">
      <div class="nav3${m3Of(p) ? ' has3d' : ''}"><a class="n" href="${L_.route_naver || L_.naver}" target="_blank" rel="noopener">N 길찾기</a><a class="k" href="${L_.route_kakao || L_.kakao}" target="_blank" rel="noopener">카카오</a><a href="${L_.route_google || L_.google}" target="_blank" rel="noopener">구글</a>${m3Of(p) ? `<a class="m3" href="map/#${m3Of(p)}" data-m3="${m3Of(p)}" title="준준지도로 보기">준준지도</a>` : ''}</div>
      <div class="row2"><button class="wishbtn rw${p.wish ? ' on' : ''}" data-act="wish" title="가고싶다">${p.wish ? '★' : '☆'}</button>${p.visits ? `<button class="cta" data-act="plan-with">${p.type === 'spot' ? '근처 식당과 묶어서 일정 만들기' : '근처 휴양지와 묶어서 일정 만들기'}</button>` : `<button class="cta rw" data-act="visitlog">다녀왔어요 · 기록 남기기</button>`}</div>
    </div>`);
  const sheet = $('#sheet-inner');
  let found = [];
  drawDetailMap(p); refineDetailRoute(p);
  sheet.onclick = async e => {
    const go = e.target.closest('[data-go]'); if (go) return openDetail(go.dataset.go);
    const tg = e.target.closest('[data-tag]');
    if (tg) { if (document.body.classList.contains('ro')) return; const t = tg.dataset.tag; const set = new Set(p.tags || []); set.has(t) ? set.delete(t) : set.add(t); p.tags = [...set]; tg.classList.toggle('tag'); tg.classList.toggle('off'); markDirty(); renderTagChips(); renderList(); return; }
    const vlb = e.target.closest('[data-vlb]'); if (vlb) { const v = p.visitLog[+vlb.dataset.vlb]; openLightbox(visitPhotos(v), +vlb.dataset.k, `${p.name} · ${(v.date || '').replace(/-/g, '.')}`, visitLbMeta(p, v, () => openDetail(p.id))); return; }
    const vgr = e.target.closest('[data-vgr]'); if (vgr) { openVisitGrowth(p.visitLog[+vgr.dataset.vgr]); return; }   /* 11/07 */
    const vedit = e.target.closest('[data-vedit]'); if (vedit) { openVisitForm(p, p.visitLog[+vedit.dataset.vedit]); return; }
    const vdel = e.target.closest('[data-vdel]');
    if (vdel) { if (vdel.dataset.confirm) { p.visitLog.splice(+vdel.dataset.vdel, 1); p.visits = Math.max(0, (p.visits || 1) - 1); markDirty(); openDetail(id); } else { vdel.dataset.confirm = 1; vdel.textContent = '삭제?'; } return; }
    const pin = e.target.closest('[data-pin]');
    if (pin) { const l = found[+pin.dataset.pin]; p.parking ||= { type: '미확인' }; p.parking.lots ||= []; if (!p.parking.lots.some(x => x.name === l.name)) p.parking.lots.push(l); p.parking.lots = p.parking.lots.slice(-3); if (!p.parking.type || p.parking.type === '미확인') p.parking.type = l.public ? '공영' : '민영유료'; markDirty(); openDetail(id); toast('주차장 저장'); return; }
    const unpin = e.target.closest('[data-unpin]');
    if (unpin) { p.parking.lots.splice(+unpin.dataset.unpin, 1); markDirty(); openDetail(id); return; }
    const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
    if (act === 'close') { if (S.returnTo) { const f = S.returnTo; S.returnTo = null; return f(); } return closeSheet(); }   // 플래너에서 열었으면 플래너로 복귀
    if (act === 'tagedit') { const box = sheet.querySelector('.d-tags'); box.classList.toggle('edit'); e.target.textContent = box.classList.contains('edit') ? '완료' : '＋ 태그'; return; }
    if (act === 'share') { shareLink('p', p.id, p.name); return; }
    if (act === 'wish') { p.wish = !p.wish; markDirty(); openDetail(id); toast(p.wish ? '가고싶다 ★' : '해제'); }
    if (act === 'edit') openPlaceForm(p);
    if (act === 'reco') openRecommend(p);
    if (act === 'plan-with') openPlanner(p.type === 'spot' ? { with: p.id, region: p.region } : { region: p.region, with: p.spot_id || undefined });
    if (act === 'hours') openHoursForm(p);
    if (act === 'parkedit') openParkingForm(p);
    if (act === 'visitlog') openVisitForm(p);
    if (act === 'parkfind') { const box = $('#lotfind'); box.innerHTML = '<div class="help">검색 중…</div>'; found = await findParking(p); box.innerHTML = renderFoundLots(found, p); }
    if (act === 'del') { if (sheet.dataset.confirm === id) { trashPut('place', p); S.db.places = S.db.places.filter(x => x !== p); for (const s of S.db.places) if (s.restaurants) s.restaurants = s.restaurants.filter(x => x !== id); const m = S.markers.get(id); if (m) { S.cluster.removeLayer(m); S.markers.delete(id); } markDirty(); closeSheet(); S.sel = null; renderList(); toast('휴지통으로 이동 (설정 › 휴지통에서 복원)'); } else { sheet.dataset.confirm = id; e.target.textContent = '정말 삭제? (다시 클릭)'; } }
    if (act === 'pinpick') { startPinPick(p); return; }
    if (act === 'journal') { openJournal({ placeId: p.id }); return; }
    if (act === 'asbase') { let b = S.db.bases.find(x => x.placeId === p.id); if (!b) { if (isRO()) return goToken(); b = { id: uid('b'), name: p.name, country: p.country, lat: p.lat, lng: p.lng, note: (p.tags || [])[0] || '우리 장소', si: p.si || null, placeId: p.id }; S.db.bases.push(b); markDirty(); toast('거점 등록: ' + p.name); } setBase(b.id); openDetail(p.id); return; }
    if (act === 'geocode') { e.target.textContent = '검색 중…'; const ok = await geocodePlace(p); if (ok) { markDirty(); renderList(); openDetail(id); toast('좌표 저장: ' + ok); } else { toast('검색 결과 없음 — 수정에서 직접 입력'); openDetail(id); } }
    if (act === 'nsave') {
      const box = $('#naverbox'); const g = k => box.querySelector(`[name=${k}]`).value.trim();
      p.naver = { ...(p.naver || {}), reviews: g('reviews') ? +g('reviews').replace(/,/g, '') : null, blog: g('blog') ? +g('blog').replace(/,/g, '') : null, rating: g('rating') ? +g('rating') : null, saved: !!g('saved'), url: g('url') || null, date: g('date') || today() };
      const gr = g('g_rating'), gv = g('g_reviews');
      if (gr || gv || p.google) p.google = { ...(p.google || {}), rating: gr ? +gr : null, reviews: gv ? +gv.replace(/,/g, '') : null };
      markDirty(); renderList(); toast('평점 저장됨');
    }
  };
}

/* ---------------- 주차장 ---------------- */
function lotRow(l, i, pinned) {
  const nav = S.base ? `https://map.naver.com/p/directions/${S.base.lng},${S.base.lat},${encodeURIComponent(S.base.name)}/${l.lng},${l.lat},${encodeURIComponent(l.name)}/-/car` : `https://map.naver.com/p/search/${encodeURIComponent(l.name)}`;
  const kk = `https://map.kakao.com/link/to/${encodeURIComponent(l.name)},${l.lat},${l.lng}`;
  return `<div class="lot"><span class="lot-n"><span class="badge ${l.public ? 'pk pub' : 'pk'}">${l.public ? '공영' : '유료/민영'}</span> ${esc(l.name)}<small>${l.dist != null ? Math.round(l.dist) + 'm · ' : ''}${esc(l.address || '')}</small></span>
    <span class="lot-a"><a class="mini n" href="${nav}" target="_blank" rel="noopener">N</a><a class="mini k" href="${kk}" target="_blank" rel="noopener">K</a>${pinned ? `<button class="mini ghost" data-unpin="${i}">✕</button>` : `<button class="mini" data-pin="${i}">저장</button>`}</span></div>`;
}
function renderFoundLots(lots, p) {
  if (!lots.length) return `<div class="help">반경 1km 내 검색 결과 없음${p.country === 'KR' && !S.kakaoReady ? ' (카카오 키 필요)' : ''}</div>`;
  const pub = lots.map((l, i) => [l, i]).filter(([l]) => l.public), paid = lots.map((l, i) => [l, i]).filter(([l]) => !l.public);
  const crowded = p.parking?.crowd === '항상붐빔';
  const sec = (title, arr) => arr.length ? `<div class="lot-sec">${title}</div>${arr.map(([l, i]) => lotRow(l, i, false)).join('')}` : '';
  return `<div class="lots">${crowded
    ? sec('항상 붐빔 → 유료라도 확실한 곳 (거리순)', paid) + sec('공영 (참고 · 만차 가능)', pub)
    : sec('공영·공용 1순위', pub) + sec('유료·민영 대안', paid)}</div>`;
}
async function findParking(p) {
  if (!hasCoord(p)) return [];
  if (p.country === 'KR') {
    await loadKakao();
    if (window.kakao?.maps?.services) {
      return new Promise(res => {
        new kakao.maps.services.Places().categorySearch('PK6', (data, st) => {
          if (st !== kakao.maps.services.Status.OK) return res([]);
          res(data.map(d => ({ name: d.place_name, lat: +d.y, lng: +d.x, dist: +d.distance, address: d.road_address_name || d.address_name, url: d.place_url, public: PUBLIC_RE.test(d.place_name + ' ' + d.category_name) }))
            .sort((a, b) => a.dist - b.dist).slice(0, 12));
        }, { location: new kakao.maps.LatLng(p.lat, p.lng), radius: 1000, sort: kakao.maps.services.SortBy.DISTANCE });
      });
    }
  }
  // 해외: 구글 키 있으면 구글, 없으면 OSM Overpass
  if (googleKey()) { const g = await googleNearby(p, ['parking'], 1000, 'DISTANCE', 15); if (g.length) return g.map(h => ({ name: h.name, lat: h.lat, lng: h.lng, dist: h.dist, address: [h.address, h.rating ? 'G' + h.rating : ''].filter(Boolean).join(' · '), public: PUBLIC_RE.test(h.name) })); }
  try {
    const q = `[out:json][timeout:15];(node(around:1000,${p.lat},${p.lng})[amenity=parking];way(around:1000,${p.lat},${p.lng})[amenity=parking];);out center 30;`;
    const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q) });
    const j = await r.json();
    return j.elements.map(e => { const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon; const t = e.tags || {};
      return { name: t.name || (t.fee === 'no' ? '무료 주차장' : '주차장'), lat, lng, dist: haversine(p, { lat, lng }) * 1000, address: [t.fee === 'no' ? '무료' : t.fee === 'yes' ? '유료' : '', t.capacity ? t.capacity + '면' : ''].filter(Boolean).join(' · '), public: PUBLIC_RE.test((t.name || '') + ' ' + (t.operator || '') + ' ' + (t.access || '')) || t.access === 'public' };
    }).filter(l => l.lat).sort((a, b) => a.dist - b.dist).slice(0, 12);
  } catch { return []; }
}
function openParkingForm(p) {
  const k = p.parking || {};
  openSheet(`<div class="sheet-head"><h2>주차 정보</h2><button class="close" data-act="back">✕</button></div>
    <form class="form" id="pkf">
      <label>유형<div class="chips small" id="pk-type">${PARK_TYPES.map(t => `<button type="button" data-v="${t}" class="${k.type === t ? 'on' : ''}">${t}</button>`).join('')}</div></label>
      <label>붐빔<div class="chips small" id="pk-crowd">${CROWD.map(t => `<button type="button" data-v="${t}" class="${k.crowd === t ? 'on' : ''}">${t}</button>`).join('')}</div></label>
      <label>요금<input name="fee" value="${esc(k.fee || '')}" placeholder="예: 30분 1,000원 / 식사 시 2시간 무료"></label>
      <label>메모<input name="note" value="${esc(k.note || '')}" placeholder="예: 주말 11시 이전 도착 권장"></label>
      <div class="help">"항상붐빔"이면 주변 주차장 찾기에서 유료 주차장이 먼저 표시됩니다.</div>
      <div class="btns"><button class="primary">저장</button><button type="button" data-act="back">취소</button></div></form>`);
  const f = $('#pkf');
  f.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.v) { [...b.parentElement.children].forEach(x => x.classList.toggle('on', x === b && !x.classList.contains('on'))); } if (b.dataset.act === 'back') openDetail(p.id); });
  f.addEventListener('submit', e => { e.preventDefault();
    p.parking = { ...(p.parking || {}), type: $('#pk-type .on')?.dataset.v || null, crowd: $('#pk-crowd .on')?.dataset.v || null, fee: f.fee.value.trim() || null, note: f.note.value.trim() || null };
    markDirty(); renderList(); openDetail(p.id); toast('주차 정보 저장'); });
}

/* ---------------- 영업시간 ---------------- */
function openHoursForm(p) {
  const h = p.hours || {};
  openSheet(`<div class="sheet-head"><h2>영업시간</h2><button class="close" data-act="back">✕</button></div>
    <form class="form" id="hf">
      <div class="two"><label>오픈<input name="open" type="time" value="${esc(h.open || '')}"></label><label>마감<input name="close" type="time" value="${esc(h.close || '')}"></label></div>
      <div class="three"><label>브레이크 시작<input name="breakStart" type="time" value="${esc(h.breakStart || '')}"></label><label>브레이크 끝<input name="breakEnd" type="time" value="${esc(h.breakEnd || '')}"></label><label>라스트오더<input name="lastOrder" type="time" value="${esc(h.lastOrder || '')}"></label></div>
      <label>정기 휴무<div class="chips small" id="h-days">${DAYS.map(d => `<button type="button" data-d="${d}" class="${(h.closed || []).includes(d) ? 'on' : ''}">${d}</button>`).join('')}</div></label>
      <div class="btns"><button class="primary">저장</button><button type="button" data-act="clear">지우기</button><button type="button" data-act="back">취소</button></div></form>`);
  const f = $('#hf');
  f.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.d) b.classList.toggle('on'); if (b.dataset.act === 'back') openDetail(p.id); if (b.dataset.act === 'clear') { p.hours = null; markDirty(); renderList(); openDetail(p.id); } });
  f.addEventListener('submit', e => { e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    p.hours = { open: d.open || null, close: d.close || null, breakStart: d.breakStart || null, breakEnd: d.breakEnd || null, lastOrder: d.lastOrder || null, closed: $$('#h-days .on').map(b => b.dataset.d) };
    markDirty(); renderList(); openDetail(p.id); toast('영업시간 저장'); });
}

/* ---------------- 방문 기록 ---------------- */
const FAMILY_DEFAULT = ['아빠', '엄마', '하준', '이준'];
/* 11/06 지역 이름: 정해진 이름 → 해외 지역이 나라 이름(italy 등)이면 한글 나라 이름(이탈리아) → 첫 글자 대문자 */
function regionLabel(r) { if (!r) return ''; if (/^cc:/.test(r)) return ccKo(r.slice(3)) || r.slice(3); if (REGION_LABEL[r]) return REGION_LABEL[r]; const cs = [...new Set((S.db?.places || []).filter(p => p.region === r && p.country && p.country !== 'KR').map(p => p.country))];
  if (cs.length === 1) { const ko = ccKo(cs[0]), en = (regionEn(cs[0]) || '').toLowerCase().replace(/\s+/g, ''); if (ko && en === r.toLowerCase().replace(/[\s_-]+/g, '')) return ko; } return niceName(r); }
const REL_RE = /(이모|이모부|고모|고모부|삼촌|숙모|외숙모|큰엄마|큰아빠|작은엄마|작은아빠|할머니|할아버지|사촌|조카|장모|장인|손님)/;
function coreFamily() { const f = familyNames(), i = f.findIndex(x => REL_RE.test(x)); return i < 0 ? f : f.slice(0, Math.max(2, i)); }   /* 11/05 앞쪽 = 우리 가족 (첫 친척 이름 전까지) */
function familyNames() { const f = S.db.meta.family || {}; return (f.names || []).length ? f.names : FAMILY_DEFAULT; }
/* 11/05 사진 순서 바꾸기 — PC는 바로 끌기, 폰은 꾹(0.3초) 눌렀다 끌기 · 첫 장 = 표지 */
function bindReorder(grid, getList, redraw) {
  if (!grid || grid._rd) return; grid._rd = true;
  let from = null, timer = null, sx = 0, sy = 0, active = false, ghost = null;
  const itemAt = (x, y) => document.elementFromPoint(x, y)?.closest('.rd[data-ri]');
  const end = () => { clearTimeout(timer); timer = null; if (active) { grid.classList.remove('rd-on'); ghost?.remove(); ghost = null; redraw(); S.sheetDirty = true; } active = false; from = null; };
  const start = (x, y) => { active = true; grid.classList.add('rd-on'); const it = grid.querySelector(`.rd[data-ri="${from}"]`); it?.classList.add('rd-me'); navigator.vibrate?.(15);
    if (it) { ghost = it.cloneNode(true); ghost.className = 'vph rd-ghost'; const r = it.getBoundingClientRect(); ghost.style.width = r.width + 'px'; ghost.style.height = r.height + 'px'; document.body.appendChild(ghost); move(x, y); } };
  const move = (x, y) => { if (ghost) { ghost.style.left = x - ghost.offsetWidth / 2 + 'px'; ghost.style.top = y - ghost.offsetHeight / 2 + 'px'; }
    ghost && (ghost.style.visibility = 'hidden'); const t = itemAt(x, y); ghost && (ghost.style.visibility = '');
    if (!t || !grid.contains(t)) return; const to = +t.dataset.ri; if (to === from) return;
    const me = grid.querySelector(`.rd[data-ri="${from}"]`); if (!me) return; to > from ? t.after(me) : t.before(me);   /* 요소를 옮기기만 (다시 그리면 잡고 있던 터치가 끊김) */
    const L = getList(); const [m] = L.splice(from, 1); L.splice(to, 0, m); [...grid.querySelectorAll('.rd[data-ri]')].forEach((x, k) => { x.dataset.ri = k; }); from = to; };
  grid.addEventListener('pointerdown', e => { const it = e.target.closest('.rd[data-ri]'); if (!it || e.target.closest('button')) return; from = +it.dataset.ri; sx = e.clientX; sy = e.clientY;
    if (e.pointerType === 'mouse') { const mv = ev => { if (!active && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) start(ev.clientX, ev.clientY); if (active) move(ev.clientX, ev.clientY); }; const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); end(); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); e.preventDefault(); }
    else timer = setTimeout(() => start(sx, sy), 300); });
  /* 끄는 중 사진이 다시 그려지면 처음 누른 요소가 사라져 터치 이벤트가 grid까지 안 옴 → 문서 전체에서 받기 */
  document.addEventListener('touchmove', e => { if (from == null) return; const t = e.touches[0]; if (active) { e.preventDefault(); move(t.clientX, t.clientY); } else if (timer && Math.hypot(t.clientX - sx, t.clientY - sy) > 10) { clearTimeout(timer); timer = null; } }, { passive: false });
  document.addEventListener('touchend', () => { if (from != null || timer) end(); }); document.addEventListener('touchcancel', () => { if (from != null || timer) end(); });
  grid.addEventListener('contextmenu', e => { if (e.target.closest('.rd')) e.preventDefault(); });
}
function openVisitForm(p, edit, back) {                          // 시안 07: 방문 기록 · 내 사진 올리기 (edit = 기존 기록 편집)
  const di = distInfo(p); const mealNow = (() => { const h = new Date().getHours(); return h < 11 ? '아침' : h < 15 ? '점심' : h < 17 ? '간식' : '저녁'; })();
  const st = edit ? { photos: (edit.photos?.length ? edit.photos : edit.photo ? [edit.photo] : []).map(path => ({ path, url: photoUrl(path) })), videos: (edit.videos || []).map(x => ({ ...x })), rating: edit.rating || 0, who: new Set(edit.who || []), menu: (edit.menu || []).map(m => typeof m === 'string' ? m : m.name || '') } : { photos: [], videos: [], rating: 0, who: new Set(coreFamily()),   /* 11/07 기본 = 우리 가족(아빠·엄마·하준·이준) · 친척은 그때그때 */ menu: [] };
  const d0 = edit?.date || today();
  const dateTxt = iso => { const d = new Date(iso + 'T00:00:00'); return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} (${DAYS[d.getDay()]})`; };
  openSheet(`<div class="vf-sheet">
    <div class="hd"><button class="lnk" data-act="back">취소</button><b>${edit ? '기록 편집' : '방문 기록'}</b><button class="lnk pri" data-act="save">저장</button></div>
    <div class="vf-scroll">
      <div class="vf-place">${thumbHtml(p, 'tile')}<div style="flex:1;min-width:0"><b>${esc(p.name)}</b><p class="cap">${esc(areaOf(p))}${di ? ` · ${fmtKm(di.km)}km` : ''}</p></div></div>
      <div class="vsec"><h4>사진 <span class="cap3">장수 제한 없음 · 첫 장이 표지</span></h4><div class="vgrid" id="vgrid"></div><p class="cap3" style="margin-top:8px">기기에서 1280px로 줄여 저장 · 원본은 올리지 않음${S.token || OFFLINE ? '' : ' · <b>GitHub 토큰 없으면 사진은 이 기기에만 남음</b>'}</p><input type="file" id="vfile" accept="image/*" multiple hidden></div>
      <div class="vsec"><h4>동영상 <span class="cap3">한 편 최대 ${VID_MAX}초 · 720p로 줄여 저장</span></h4><div class="vvids" id="vvids"></div><div id="vvtrim"></div><p class="cap3" style="margin-top:8px">기기에서 다시 녹화하듯 줄여요 · 줄이는 동안(최대 ${VID_MAX}초) 화면을 켜 두세요${S.token || OFFLINE ? '' : ' · <b>GitHub 토큰이 있어야 저장돼요</b>'}</p><input type="file" id="vvfile" accept="video/*" hidden></div>
      <div class="vsec"><h4>날짜</h4><label class="field vdate-f"><input type="date" id="vdate" class="num" value="${d0}" max="${today()}"><span class="cap" id="vdate-txt">${dateTxt(d0).slice(-3)}</span><select id="vmeal" class="cap" style="margin-left:auto">${['아침', '점심', '간식', '저녁', '야식'].map(m => `<option${m === (edit?.meal || mealNow) ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
        <div class="vtrip"><label class="cap">마지막 날 <span class="cap3">(여행이면)</span><input type="date" id="vend" class="num" value="${esc(edit?.dateEnd || '')}" max="${today()}"></label><label class="ti-chk" style="margin:0"><input type="checkbox" id="vtie" ${(edit?.trip || (p.country && p.country !== 'KR')) ? 'checked' : ''}> ✈ 여행으로도 묶기</label></div></div>
      <div class="vsec"><h4>함께 간 사람</h4><div class="chips" id="vwho">${[...new Set([...familyNames(), ...st.who])].map(n => `<button type="button" class="chip${st.who.has(n) ? ' on' : ''}" data-who="${esc(n)}">${esc(n)}</button>`).join('')}<button type="button" class="chip" data-who="+">+ 손님</button></div></div>
      <div class="vsec"><h4>별점 <span class="cap3">별 왼쪽을 누르면 반 개</span></h4><div class="vstars" id="vstars">${[1, 2, 3, 4, 5].map(n => `<span data-r="${n}">★</span>`).join('')}<span class="num val" id="vval">—</span></div></div>
      <div class="vsec"><h4>한줄평</h4><textarea id="vmemo" class="vmemo" placeholder="예: 하준이가 순두부 국물까지 다 마심">${esc(edit?.memo || '')}</textarea></div>
      <div class="vsec"><h4>여행기 본문 <span class="cap3">선택 · 초안은 인터넷 없이 · 다시 누르면 다른 문장</span></h4><textarea id="vstory" class="vmemo vstory" placeholder="길게 남기고 싶은 이야기. 「여행기 글 만들기」로 재료를 복사해 클로드에 붙이면 글을 다듬어 줍니다">${esc(edit?.story || '')}</textarea><div class="vstory-acts"><button type="button" class="chip on" data-act="storydraft">✍ 바로 초안 쓰기</button>${edit ? '<button type="button" class="chip" data-act="storykit">✎ 클로드로 다듬기 (재료 복사)</button>' : ''}</div></div>
      <div class="vsec"><h4>먹은 메뉴</h4><div class="chips" id="vmenu"><button type="button" class="chip" data-menu="+">+ 메뉴</button></div></div>
      <div style="height:20px"></div></div>
    <div class="vf-foot">${edit ? '<button class="btn-line" data-act="vdelete" style="flex:0 0 auto;padding:0 16px;color:var(--danger)">기록 삭제</button>' : ''}<button class="btn-pri" data-act="save">${edit ? '수정 저장' : '기록 저장하고 스탬프 찍기'}</button></div></div>`);
  const sheet = $('#sheet-inner');
  const drawPhotos = () => { $('#vgrid').innerHTML = st.photos.map((ph, i) => `<div class="vph rd" data-ri="${i}" style="background-image:url('${ph.url}')">${i === 0 ? '<span class="cv">표지</span>' : `<button type="button" class="cvset" data-cover="${i}" title="표지로">★</button>`}<button type="button" class="x" data-rm="${i}">✕</button></div>`).join('') + '<button type="button" class="vph add" data-act="addphoto"><b>+</b>사진 추가</button>' + (st.photos.length > 1 ? '<p class="cap3 rd-tip">사진을 꾹 눌러 끌면 순서 변경 · ★ = 표지로</p>' : ''); };
  bindReorder($('#vgrid'), () => st.photos, drawPhotos);
  const drawMenu = () => { $('#vmenu').innerHTML = st.menu.map((m, i) => `<button type="button" class="chip soft" data-rmmenu="${i}">${esc(m)} ✕</button>`).join('') + '<button type="button" class="chip" data-menu="+">+ 메뉴</button>'; };
  const drawStars = () => { $$('#vstars [data-r]').forEach(x => { const n = +x.dataset.r; x.classList.toggle('on', n <= st.rating); x.classList.toggle('half', n - .5 === st.rating); }); $('#vval').textContent = st.rating ? (st.rating % 1 ? st.rating.toFixed(1) : st.rating + '.0') : '—'; };
  const drawVids = () => { $('#vvids').innerHTML = st.videos.map((x, i) => `<div class="vvid"><img src="${x.posterB64 ? 'data:image/jpeg;base64,' + x.posterB64 : photoUrl(x.poster)}" alt=""><span class="pl">▶</span><span class="d num">0:${String(x.dur || 0).padStart(2, '0')}</span><button type="button" class="x" data-vrm="${i}" title="빼기">✕</button></div>`).join('') + `<button type="button" class="vvadd" data-act="addvid"><b>＋</b><span>동영상 추가</span></button>`; };
  drawVids();
  let vvPending = null;   /* 12/09 영상 고르고 「넣기」 안 누른 채 저장하면 영상이 빠지던 문제 → 저장할 때 자동으로 줄여서 같이 올림 */
  $('#vvfile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; let m; try { m = await vidMeta(f); } catch (er) { return toast(er.message); }
    const long = m.dur > VID_MAX + .5, box = $('#vvtrim');
    box.innerHTML = `<div class="vvtrim"><video src="${m.url}" playsinline muted controls preload="metadata"></video><div class="vvt-r">${long ? `<label class="cap">${VID_MAX}초 고르기 · 시작 <b class="num" id="vvst">0:00</b><input type="range" id="vvs" min="0" max="${Math.floor(m.dur - VID_MAX)}" step="1" value="0"></label>` : `<p class="cap">${Math.round(m.dur)}초 · 줄이는 중이에요 (화면을 켜 두세요)</p>`}
      <div class="vvt-b"><button type="button" class="btn-line" data-act="vvcancel">취소</button><button type="button" class="btn-pri" data-act="vvgo">${long ? `이 ${VID_MAX}초 넣기` : '넣기'}</button></div><div class="vvbar"><i></i></div></div></div>`;
    const vv = box.querySelector('video'), sl = $('#vvs'), go = box.querySelector('[data-act=vvgo]'); if (sl) sl.oninput = () => { const t = +sl.value; $('#vvst').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; vv.currentTime = t; };
    let job = null;
    const run = () => job ||= (async () => { go.disabled = true; vv.pause(); const bar = box.querySelector('.vvbar i'); go.textContent = '줄이는 중…';
      try { const r = await shrinkVideo(f, sl ? +sl.value : 0, VID_MAX, (t, n) => { bar.style.width = Math.round(t / n * 100) + '%'; go.textContent = `줄이는 중 ${Math.round(t)}/${Math.round(n)}초`; });
        if (r.blob.size > 40e6) throw new Error('줄여도 너무 커요 (40MB 초과) · 더 짧게 골라 주세요');
        st.videos.push({ blob: r.blob, ext: r.ext, posterB64: r.poster, dur: r.dur, w: r.w, h: r.h }); S.sheetDirty = true; box.innerHTML = ''; URL.revokeObjectURL(m.url); vvPending = null; drawVids(); toast(`🎬 ${r.dur}초 · ${(r.blob.size / 1e6).toFixed(1)}MB 준비 완료`, 3000); return true; }
      catch (er) { job = null; go.disabled = false; go.textContent = '다시 넣기'; toast(er.message || '영상을 줄이지 못했어요', 3500); return false; } })();
    vvPending = run; S.sheetDirty = true;
    box.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; ev.stopPropagation();
      if (b.dataset.act === 'vvcancel') { if (job) return; box.innerHTML = ''; URL.revokeObjectURL(m.url); vvPending = null; return; }
      if (b.dataset.act === 'vvgo') run(); };
    if (!long) run(); };   // 30초 이하는 고르자마자 바로 줄이기
  drawPhotos(); drawMenu(); if (st.rating) drawStars();
  $('#vdate').onchange = e => { $('#vdate-txt').textContent = dateTxt(e.target.value || today()).slice(-3); };   // 요일 표시
  $('#vdate').addEventListener('pointerup', e => { if (e.pointerType === 'touch') { try { e.target.showPicker(); } catch {} } });   /* PC는 kbDates가 글자 칸으로 */   /* 11/06 폰: 칸 어디를 눌러도 달력 · PC: 숫자 키보드로 입력(달력 아이콘은 그대로) */
  $('#vfile').onchange = async e => { const fs = [...e.target.files]; let k = 0; for (const f of fs) { k++; if (fs.length > 3) $('#vgrid').dataset.busy = `사진 줄이는 중 ${k}/${fs.length}`; try { const b64 = await resizeImage(f); st.photos.push({ b64, url: 'data:image/jpeg;base64,' + b64 }); } catch { toast('사진을 읽지 못했습니다'); } } delete $('#vgrid').dataset.busy; drawPhotos(); e.target.value = ''; };
  sheet.onclick = async e => {
    const b = e.target.closest('button, [data-r]'); if (!b) return;
    if (b.dataset.act === 'back') return back ? back() : openDetail(p.id);
    if (b.dataset.act === 'vdelete') { if (!b.dataset.c) { b.dataset.c = 1; b.textContent = '정말 삭제?'; return; } p.visitLog = (p.visitLog || []).filter(v => v !== edit); p.visits = Math.max(0, (p.visits || 1) - 1); markDirty(); toast('기록 삭제'); return back ? back() : openDetail(p.id); }
    if (b.dataset.act === 'addphoto') return $('#vfile').click();
    if (b.dataset.act === 'addvid') { if (!S.token && !OFFLINE) return toast('동영상은 GitHub 토큰이 있는 기기에서 올릴 수 있어요', 3000); return $('#vvfile').click(); }
    if (b.dataset.vrm != null) { if (!confirm('이 동영상을 뺄까요? (저장하면 적용)')) return; st.videos.splice(+b.dataset.vrm, 1); S.sheetDirty = true; drawVids(); return; }
    if (b.dataset.act === 'storykit') return copyStoryKit([{ p, v: { ...edit, memo: $('#vmemo').value.trim() || edit.memo, rating: st.rating || edit.rating, who: [...st.who], menu: st.menu } }]);
    if (b.dataset.act === 'storydraft') { const ta = $('#vstory'); if (ta.value.trim() && ta.dataset.draft !== ta.value && !confirm('지금 쓴 본문을 초안으로 바꿀까요?')) return; st.draftN = (st.draftN ?? -1) + 1;
      const v = { ...(edit || {}), id: edit?.id || p.id + ($('#vdate').value || ''), date: $('#vdate').value, meal: $('#vmeal')?.value, memo: $('#vmemo').value.trim(), rating: st.rating || edit?.rating || 0, who: [...st.who], menu: st.menu, photos: st.photos.map(x => x.path || x.url) };
      ta.value = draftStory(p, v, st.draftN); ta.dataset.draft = ta.value; ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; toast(st.draftN ? '다른 문장으로 다시 썼어요' : '초안 완성 · 직접 다듬어도 돼요'); return; }
    if (b.dataset.rm != null) { st.photos.splice(+b.dataset.rm, 1); drawPhotos(); return; }
    if (b.dataset.cover != null) { const [x] = st.photos.splice(+b.dataset.cover, 1); st.photos.unshift(x); S.sheetDirty = true; drawPhotos(); toast('표지로 바꿨어요 · 저장하면 적용'); return; }
    if (b.dataset.r) { const rc = b.getBoundingClientRect(), half = e.clientX && e.clientX < rc.left + rc.width / 2; let r = +b.dataset.r - (half ? .5 : 0); if (r === st.rating) r = r - .5 >= .5 ? r - .5 : r;   /* 왼쪽 반 = .5 · 같은 칸 다시 누르면 반 개 내림 */
      st.rating = r; drawStars(); return; }
    if (b.dataset.who) { if (b.dataset.who === '+') { const n = prompt('함께 간 사람 이름'); if (n && n.trim()) { st.who.add(n.trim()); b.insertAdjacentHTML('beforebegin', `<button type="button" class="chip on" data-who="${esc(n.trim())}">${esc(n.trim())}</button>`); } return; } st.who.has(b.dataset.who) ? st.who.delete(b.dataset.who) : st.who.add(b.dataset.who); b.classList.toggle('on'); return; }
    if (b.dataset.menu === '+') { const m = prompt('먹은 메뉴'); if (m && m.trim()) { st.menu.push(m.trim()); drawMenu(); } return; }
    if (b.dataset.rmmenu != null) { st.menu.splice(+b.dataset.rmmenu, 1); drawMenu(); return; }
    if (b.dataset.act === 'save') {
      $$('[data-act=save]').forEach(x => { x.disabled = true; }); $('.vf-foot .btn-pri').textContent = '저장 중…';
      if (vvPending) { $('.vf-foot .btn-pri').textContent = '동영상 줄이는 중…'; $('#vvtrim')?.scrollIntoView({ block: 'center' }); if (!(await vvPending())) { $$('[data-act=save]').forEach(x => { x.disabled = false; }); $('.vf-foot .btn-pri').textContent = edit ? '수정 저장' : '기록 저장하고 스탬프 찍기'; return; } }   /* 12/09 */
      const entry = { date: $('#vdate').value || today(), dateEnd: ($('#vend').value && $('#vend').value > ($('#vdate').value || today())) ? $('#vend').value : null, meal: $('#vmeal').value, rating: st.rating || null, memo: $('#vmemo').value.trim() || null, story: $('#vstory').value.trim() || null, who: [...st.who], menu: st.menu.slice(), photo: null, photos: [] };
      const fresh = st.photos.filter(ph => !ph.path);                // 새 사진은 한꺼번에 (커밋 1번)
      const up = await uploadPhotos(fresh.map(ph => ({ b64: ph.b64, url: ph.url, date: entry.date })), p.id, { onStep: (i, n) => { if (n > 1) $('.vf-foot .btn-pri').textContent = `사진 올리는 중 ${i}/${n}`; } });
      { const p2 = placeById(p.id); if (p2 && p2 !== p) { if (edit) edit = (p2.visitLog || []).find(v => v.id === edit.id) || edit; p = p2; } }   /* 11/07 사진 올리는 동안 다른 기기 저장과 합쳐지면 장소 객체가 바뀜 → 새 객체에 기록 (기록이 사라지던 문제) */
      let ui = 0; for (const ph of st.photos) { if (ph.path) entry.photos.push(ph.path); else if (up[ui]) entry.photos.push(up[ui++].path); }
      entry.photo = entry.photos[0] || null;
      { const nv = st.videos.filter(x => x.blob), ts = Date.now(), out = [];   /* 12/05 동영상 + 표지 그림 — 커밋 1번 */
        if (nv.length) { $('.vf-foot .btn-pri').textContent = '동영상 올리는 중…'; const files = [];
          for (const [i, x] of nv.entries()) { const base = `${entry.date}_${ts}_${i}`; x.path = `videos/${p.id}/${base}.${x.ext}`; x.poster = `photos/${p.id}/${base}_v.jpg`; files.push({ path: x.path, b64: await blobB64(x.blob) }, { path: x.poster, b64: x.posterB64 }); }
          try { await ghPutFiles(files, `jjtrip: video ×${nv.length} (${p.id})`); } catch (er) { toast('동영상 올리기 실패 — 다시 저장해 주세요 · ' + er.message, 4000); $$('[data-act=save]').forEach(x => { x.disabled = false; }); $('.vf-foot .btn-pri').textContent = edit ? '수정 저장' : '기록 저장하고 스탬프 찍기'; return; } }
        for (const x of st.videos) if (x.path) out.push({ path: x.path, poster: x.poster, dur: x.dur, w: x.w, h: x.h });
        entry.videos = out.length ? out : null; }
      if (p.type === 'restaurant' && entry.dateEnd && entry.dateEnd > (entry.date || '')) { p.type = 'spot'; setTimeout(() => toast('여러 날 여행이라 유형을 휴양지로 바꿨어요', 3000), 1800); }   /* 11/08 삼척시 사례 */
      if ($('#vtie')?.checked) { const tt = tieVisitTrip(p, { ...edit, ...entry, trip: edit?.trip }); if (tt) { entry.trip = tt.id; setTimeout(() => toast(`✈ 「${tt.title || tripCity(tt)}」 여행에 묶음`, 3000), 900); } } else entry.trip = null;
      if (edit) { Object.assign(edit, entry); p.visitLog.sort((a, b) => (a.date || '').localeCompare(b.date || '')); markDirty(); toast('기록 수정'); return back ? back() : openDetail(p.id); }
      p.visitLog ||= []; entry.id ||= uid('v'); p.visitLog.push(entry); p.visits = (p.visits || 0) + 1;
      markDirty(); renderList(); openDetail(p.id); toast('기록 저장 · 스탬프 찍힘'); stampFx();
    }
  };
}

/* ---------------- 추천 엔진 (규칙 기반) ----------------
 * scoreRestaurant(r, ctx) → {score, reasons[]}   ctx: {origin:{lat,lng}, season, family, mode:'plan'|'today', spotCrowded, country}
 * scoreSpot(s, ctx)       → {score, reasons[]}   (③ 플래너·계절 추천용)
 */
const SEASON_KW = {
  '여름': /냉면|막국수|물회|콩국수|빙수|해산물|회\b|조개|새우|랍스타|과일/i,
  '겨울': /국밥|해장국|칼국수|순두부|짬뽕|전골|곰탕|설렁탕|어묵|라멘|쌀국수|탕\b/i,
  '봄': /나물|비빔|두부|한정식|딸기/i,
  '가을': /전어|대하|꽃게|한우|갈비|버섯|송이/i,
};
function seasonNow(d = new Date()) { const m = d.getMonth() + 1; return m <= 2 || m === 12 ? '겨울' : m <= 5 ? '봄' : m <= 8 ? '여름' : '가을'; }
function famProfile() { const f = S.db.meta.family || {}; const kids = f.kids || []; return { toddler: kids.some(a => a < 7), school: kids.some(a => a >= 7 && a <= 12), teen: kids.some(a => a > 12), senior: (f.seniors || 0) > 0, spicyOK: !!f.spicyOK, kids: kids.length > 0 }; }
function distScore(km) { if (km == null) return [0, null]; if (km <= 1) return [30, `${fmtKm(km)}km`]; if (km <= 3) return [22, `${fmtKm(km)}km`]; if (km <= 7) return [12, `${fmtKm(km)}km`]; if (km <= 15) return [5, `${fmtKm(km)}km`]; if (km <= 20) return [0, `${fmtKm(km)}km`]; return [-999, null]; }

function scoreRestaurant(r, ctx) {
  const tags = new Set(r.tags || []), fam = ctx.family || famProfile(), reasons = [];
  let s = 0;
  const km = ctx.origin && hasCoord(r) ? haversine(ctx.origin, r) : null;
  const [ds, dl] = distScore(km); if (ds <= -999) return null; s += ds; if (dl) reasons.push([ds, dl]);
  if (!hasCoord(r)) { s -= 3; reasons.push([-3, '좌표無']); }
  // 계절
  const kw = SEASON_KW[ctx.season]; const txt = [r.name, r.signature, r.desc, r.note, ...cuisineOf(r)].join(' ');
  if (kw && kw.test(txt)) { s += 6; reasons.push([6, ctx.season + ' 제철']); }
  // 가족
  if (tags.has('노키즈존') && fam.kids) return null;
  if (fam.toddler) { if (tags.has('아이동반')) { s += 8; reasons.push([8, '아이동반']); } if (tags.has('놀이방')) { s += 6; reasons.push([6, '놀이방']); } if (tags.has('유모차')) { s += 4; reasons.push([4, '유모차']); } }
  else if (fam.school) { if (tags.has('아이동반')) { s += 5; reasons.push([5, '아이동반']); } if (tags.has('좌식')) { s += 2; reasons.push([2, '좌식']); } }
  if (fam.senior) { if (tags.has('어르신OK')) { s += 8; reasons.push([8, '어르신OK']); } if (cuisineOf(r).includes('한식')) { s += 4; reasons.push([4, '한식']); } if (tags.has('웨이팅')) { s -= 4; reasons.push([-4, '웨이팅']); } }
  if (tags.has('매운맛') && !fam.spicyOK) { s -= 8; reasons.push([-8, '매운맛']); }
  if (tags.has('한국입맛') && r.country !== 'KR') { s += 3; reasons.push([3, '한국입맛']); }
  // 평가
  const rt = r.rating || 0, sp = r.spot_id && placeById(r.spot_id);
  if (rt) { s += rt * 3; reasons.push([rt * 3, '★' + rt]); } else if (sp?.rating) { s += sp.rating * 1.5; reasons.push([sp.rating * 1.5, '연계 ★' + sp.rating]); }
  const gg = r.google || {};
  if (gg.rating && !(r.naver || {}).rating) { const v = Math.round((gg.rating - 4) * 5); s += v; reasons.push([v, `G${gg.rating}`]); }
  if (gg.reviews && !(r.naver || {}).reviews) { const v = Math.round(Math.log10(gg.reviews + 1) * 3); s += v; reasons.push([v, `G리뷰 ${gg.reviews.toLocaleString()}`]); }
  const nv = r.naver || {};
  if (nv.reviews) { const v = Math.round(Math.log10(nv.reviews + 1) * 3); s += v; reasons.push([v, `리뷰 ${nv.reviews.toLocaleString()}`]); }
  if (nv.rating) { const v = Math.round((nv.rating - 4) * 5); s += v; reasons.push([v, `N${nv.rating}`]); }
  if (tags.has('미슐랭')) { s += 5; reasons.push([5, '미슐랭']); }
  // 주차
  const pk = r.parking?.type;
  if (pk === '공영' || pk === '무료') { s += 8; reasons.push([8, 'P' + pk]); } else if (pk === '민영유료' || pk === '전용') { s += 4; reasons.push([4, 'P' + pk]); } else if (pk === '없음') { s -= 8; reasons.push([-8, '주차 없음']); }
  if (ctx.spotCrowded && (pk === '전용' || pk === '무료' || tags.has('주차'))) { s += 6; reasons.push([6, '자체주차']); }
  // 이력·오늘 모드
  if (r.visits) { s += 3; reasons.push([3, `방문 ${r.visits}`]); }
  if (r.wish) { s += 4; reasons.push([4, '가고싶다★']); }
  if (ctx.mode === 'today') {
    const os = openState(r, ctx.when); if (os === 'closed' || os === 'dayoff') return null; if (os === 'open') { s += 4; reasons.push([4, '영업중']); }
    if (tags.has('예약필수') || tags.has('웨이팅')) { s -= 2; reasons.push([-2, '예약/웨이팅']); }
  }
  reasons.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
  return { score: Math.round(s), reasons: reasons.map(x => x[1]).filter(Boolean) };
}

function scoreSpot(sp, ctx) {
  const tags = new Set(sp.tags || []), fam = ctx.family || famProfile(), reasons = []; let s = 0;
  const km = ctx.origin && hasCoord(sp) ? haversine(ctx.origin, sp) : (ctx.origin?.id === 'b_home' && sp.dist_home_km != null ? sp.dist_home_km : null);
  if (km != null) { const v = km <= 30 ? 15 : km <= 80 ? 10 : km <= 150 ? 5 : 0; s += v; reasons.push([v, `${fmtKm(km)}km`]); }
  if ((sp.seasons || []).includes(ctx.season)) { s += 12; reasons.push([12, ctx.season + ' 추천']); } else if ((sp.seasons || []).length) { s -= 10; reasons.push([-10, ctx.season + ' 비추']); }
  if (ctx.season === '여름' && tags.has('물놀이')) { s += 6; reasons.push([6, '물놀이']); }
  { const off = offSeason(sp, ctx.season); if (off) { s -= 40; reasons.push([-40, off]); } }   // 11월 야외 수영장 등 제외
  if ((ctx.season === '여름' || ctx.season === '겨울') && tags.has('실내')) { s += 4; reasons.push([4, '실내']); }
  if (ctx.season === '겨울' && tags.has('눈썰매')) { s += 6; reasons.push([6, '눈썰매']); }
  if (fam.toddler) { if (tags.has('유아OK')) { s += 8; reasons.push([8, '유아OK']); } if (tags.has('동물')) { s += 4; reasons.push([4, '동물']); } }
  if (fam.school) { if (tags.has('초등추천')) { s += 8; reasons.push([8, '초등추천']); } if (tags.has('체험')) { s += 4; reasons.push([4, '체험']); } }
  if (fam.teen && tags.has('역사·문화')) { s += 4; reasons.push([4, '역사·문화']); }
  if (fam.senior && tags.has('야외') && !tags.has('실내')) { s -= 2; }
  if (sp.rating) { s += sp.rating * 3; reasons.push([sp.rating * 3, '★' + sp.rating]); }
  if (tags.has('무료')) { s += 2; reasons.push([2, '무료']); }
  if ((sp.restaurants || []).length) { s += 2; reasons.push([2, `식당 ${sp.restaurants.length}`]); }
  if (sp.wish) { s += 5; reasons.push([5, '가고싶다★']); }
  if (!sp.visits) { s += 2; reasons.push([2, '미방문']); }
  reasons.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
  return { score: Math.round(s), reasons: reasons.map(x => x[1]) };
}

/* A: 내 DB에서 추천 */
const normSi = s => (s || '').replace(/(특별|광역)?시$|군$/, '').trim();
function siMatch(si, list) { const a = normSi(si); if (!a) return false; return (list || []).filter(Boolean).some(x => { const b = normSi(x); if (!b) return false; if (a === b || a.startsWith(b) || b.startsWith(a)) return true; if ((b === '서울' && /구$/.test(a)) || (a === '서울' && /구$/.test(b))) return true; return false; }); }
const SUMMER_ONLY_RE = /워터파크|워터월드|워터랜드|물놀이|수영장|해수욕장|캐리비안|캘리포니아비치|비치$|아쿠아월드|아쿠아필드|래프팅|수상레저/;   // 야외 물놀이 = 여름만
const WINTER_ONLY_RE = /스키|눈썰매|썰매장|얼음|빙어|스케이트장/;
function offSeason(p, season) {                                   // 계절 안 맞는 곳 (직접 넣은 계절이 우선, 실내·온천은 예외)
  if (!season || (p.seasons || []).includes(season)) return '';
  const t = [p.name, p.cat, p.category, p.desc, ...(p.tags || [])].filter(Boolean).join(' ');
  if (/실내|스파|온천|아쿠아리움|사우나/.test(t)) return '';
  if (season !== '여름' && SUMMER_ONLY_RE.test(t)) return '여름 전용';
  if (season !== '겨울' && WINTER_ONLY_RE.test(t)) return '겨울 전용';
  return '';
}
function recommendFromDb(ctx, limit = 8) {
  const out = [];
  for (const r of S.db.places) {
    if (r.type !== 'restaurant') continue;
    if (ctx.country && r.country !== ctx.country) continue;
    if (ctx.excludeId && r.id === ctx.excludeId) continue;
    if (ctx.spotId && r.spot_id && r.spot_id !== ctx.spotId && !hasCoord(r)) continue;                  // 다른 휴양지 전용 식당 제외
    const rr = ctx.allowApprox ? withCoord(r) : r;                                                       // 플래너: 좌표 없으면 시·군 중심으로 대략
    if (!hasCoord(rr) || !hasCoord(ctx.origin || {})) { const near = ctx.spotId && r.spot_id === ctx.spotId; if (!near && !siMatch(r.si, ctx.siList || [ctx.si])) continue; }   // 좌표 없으면 같은 시·군(거점은 인근 시·군 목록)만
    const sc = scoreRestaurant(rr, ctx); if (!sc) continue;
    out.push({ place: r, ...sc, approx: !!rr.approx, km: ctx.origin && hasCoord(rr) ? haversine(ctx.origin, rr) : null });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
/* B: 카카오 주변 신규 후보 (국내, 키 필요) */
const KAKAO_CUISINE = [['한식', '한식'], ['중식', '중식'], ['일식', '일식'], ['양식', '양식'], ['분식', '기타'], ['카페', '카페'], ['치킨', '기타'], ['패스트푸드', '기타'], ['아시아', '기타']];
const NOMEAL_RE = /패스트푸드|햄버거|버거|롯데리아|맥도날드|맘스터치|버거킹|KFC|서브웨이|프랭크버거|노브랜드|카페|커피|제과|베이커리|도넛|디저트|아이스크림|빙수|편의점|간식|떡,한과/i;   // 여행 식사로 부적합 (점심·저녁 공통)
const NODINNER_RE = /피자|치킨|분식|김밥|토스트|샌드위치|햄버거|버거|양식|파스타|브런치|핫도그|도미노|피자헛|파파존스|떡볶이/i;   // 저녁 제외
const catShort = cat => (cat || '').split('>').map(x => x.trim()).filter(x => x && x !== '음식점').slice(-2).join(' › ');   // 카카오 세부 분류 (예: 해물,생선 › 게,대게)
const mealOK = (c, slot) => { const t = (c.name || '') + ' ' + (c.category || '') + ' ' + (c.cuisine || ''); return !NOMEAL_RE.test(t) && !(/dinner/.test(slot || '') && NODINNER_RE.test(t)); };
async function gRate(c) {                                        // 카카오 후보에 구글 평점·리뷰 수 붙이기 (기기 캐시 30일, 키 있을 때만)
  if (!googleKey() || !hasCoord(c)) return c;
  const cache = LS.get('gRate', {}), k = c.name.replace(/\s/g, '') + '@' + (+c.lat).toFixed(3) + ',' + (+c.lng).toFixed(3), hit = cache[k];
  if (hit && Date.now() - hit.t < 30 * 864e5) { if (hit.r) c.google = { rating: hit.r, reviews: hit.n, url: hit.u }; return c; }
  try { const res = await gPlaces('searchText', { textQuery: c.name, maxResultCount: 3, locationBias: { circle: { center: { latitude: +c.lat, longitude: +c.lng }, radius: 500 } } });
    const g = (res || []).map(x => gHit(x)).find(x => x.lat != null && haversine(c, x) < 0.4);
    cache[k] = g && g.rating ? { r: g.rating, n: g.reviews || 0, u: g.url, t: Date.now() } : { t: Date.now() }; LS.set('gRate', cache);
    if (g && g.rating) c.google = { rating: g.rating, reviews: g.reviews || 0, url: g.url };
  } catch (e) { console.warn(e); }
  return c;
}
const rateBonus = c => { const g = c.google; if (!g || !g.rating) return 0; const n = g.reviews || 0; return (g.rating - 4) * (n >= 30 ? 20 : 8) + Math.min(12, Math.log10(n + 1) * 4); };
async function recommendNearbyKakao(origin, ctx, radius = 3000) {
  if (!origin || !hasCoord(origin)) return [];
  await loadKakao(); if (!window.kakao?.maps?.services) return [];
  const known = new Set(S.db.places.map(p => p.kakao?.url).filter(Boolean));
  const knownNames = new Set(S.db.places.map(p => p.name.replace(/\s/g, '')));
  const fam = ctx.family || famProfile();
  const run = page => new Promise(res => new kakao.maps.services.Places().categorySearch('FD6', (data, st, pg) => res(st === kakao.maps.services.Status.OK ? data : []), { location: new kakao.maps.LatLng(origin.lat, origin.lng), radius, sort: kakao.maps.services.SortBy.DISTANCE, page }));
  const p1 = await run(1); skelStep(1, 2); const data = [...p1, ...await run(2)]; skelStep(2, 2);
  return data.filter(d => !known.has(d.place_url) && !knownNames.has(d.place_name.replace(/\s/g, ''))).map(d => {
    const cat = d.category_name || ''; const cu = (KAKAO_CUISINE.find(([k]) => cat.includes(k)) || [null, '기타'])[1];
    const km = d.distance / 1000; const [ds, dl] = distScore(km); const reasons = [dl, cat.split('>').pop().trim()].filter(Boolean);
    let s = ds;
    if (/냉면|막국수|국밥|해장국|칼국수|순두부/.test(d.place_name) && SEASON_KW[ctx.season]?.test(d.place_name)) { s += 6; reasons.push(ctx.season + ' 제철'); }
    if (fam.kids && /키즈|가족/.test(cat + d.place_name)) { s += 4; reasons.push('가족'); }
    if (/(술집|호프|바|포장마차|노래)/.test(cat) && fam.kids) s -= 15;
    return { candidate: { name: d.place_name, lat: +d.y, lng: +d.x, address: d.road_address_name || d.address_name, phone: d.phone, url: d.place_url, cuisine: cu, category: cat }, score: Math.round(s), reasons, km };
  }).filter(x => ctx.mode !== 'plan' || mealOK(x.candidate)).sort((a, b) => b.score - a.score).slice(0, ctx.mode === 'plan' ? 12 : 8);
}

/* 추천 화면 */
function skelHtml(title, src, saved) {                        // 시안 11b: 로딩 스켈레톤
  const row = w => `<div class="sk-row"><div class="th sk"></div><div class="m"><div class="sk" style="height:14px;width:${w[0]}%"></div><div class="sk" style="height:11px;width:${w[1]}%"></div><div class="sk" style="height:11px;width:${w[2]}%"></div></div></div>`;
  return `<div class="skel"><div class="h"><b>${title}</b><span class="num cap" id="sk-step">${esc(src)} · 0/2</span></div><div class="bar"><i id="sk-bar" style="width:12%"></i></div>${row([60, 85, 40])}${row([50, 75, 35])}${row([65, 80, 45])}<p class="cap3">${saved ? `저장된 ${saved}곳은 바로 보이고, 새 후보만 불러오는 중` : '새 후보 불러오는 중'}</p></div>`;
}
function skelStep(i, n) { const s = $('#sk-step'), b = $('#sk-bar'); if (s) s.textContent = s.textContent.replace(/\d+\/\d+$/, `${i}/${n}`); if (b) b.style.width = Math.round(12 + 88 * i / n) + '%'; }
async function openRecommend(spot, opts = {}) {                // 시안 10: 근처 추천 · 내 리스트 + 새 후보
  const mode = opts.mode || 'plan';
  const origin = opts.origin || spot || S.base;
  const season = opts.season || seasonNow();
  const hr = new Date().getHours(); const meal = opts.meal || (hr < 11 ? '아침' : hr < 15 ? '점심' : hr < 17 ? '간식' : '저녁');
  const radius = opts.radius || (mode === 'today' ? 5 : 5);
  const onlyOpen = opts.onlyOpen ?? (mode === 'today');
  const fam = famProfile(); const famTag = fam.toddler ? '아이동반' : fam.school ? '아이동반' : fam.senior ? '어르신OK' : null;
  const ctx = { origin, season, mode, country: origin?.country || spot?.country || 'KR', spotCrowded: spot?.parking?.crowd === '항상붐빔', when: new Date(), excludeId: spot?.id, spotId: spot?.type === 'spot' ? spot.id : spot?.spot_id, si: spot?.si || origin?.si, siList: spot ? [spot.si] : [origin?.si, ...(origin?.near || []), ...(!origin?.si ? [S.base?.si, ...(S.base?.near || [])] : [])] };
  const title = mode === 'today' ? '오늘 뭐 먹지' : `${spot.name} 근처 추천`;
  const cap = mode === 'today' ? `${esc(origin?.name || '거점')} 기준` : (spot.type === 'spot' ? '휴양지 기준' : isMine(spot) ? '우리 장소 기준' : '식당 기준');
  let A = recommendFromDb(ctx, 40).filter(x => x.km == null || x.km <= radius);
  if (onlyOpen) A = A.filter(x => { const os = openState(x.place); return !os || os === 'open'; });
  if (famTag && opts.famOn) A = A.filter(x => (x.place.tags || []).includes(famTag));
  A = A.slice(0, 12);
  const tab = opts.tab || 'mine';
  const reasonChip = (r) => { const neg = /^-|없음|매운|웨이팅|비추/.test(r); const gold = /제철|계절|봄|여름|가을|겨울/.test(r) || /^★/.test(r); const cls = neg ? 'background:var(--danger-soft);color:var(--danger)' : gold ? 'background:var(--accent-soft);color:#8a6400' : 'background:var(--primary-soft);color:var(--primary)'; return `<span class="bd" style="${cls}">${esc(r.replace(/^★(\d)$/, '우리 ★$1'))}</span>`; };
  const rowA = (x, i) => { const p = x.place; const re = x.km != null ? roadEst(x.km, p.country) : null; const di = re ? { km: re.road, min: re.min } : (origin?.id === S.base?.id ? distInfo(p) : null); const os = openState(p), ol = os && OPEN_LABEL[os];
    const chips = [ol ? `<span class="bd" style="background:var(--${ol[1] === 'ok' ? 'success' : ol[1] === 'warn' ? 'warning' : 'bg'}-soft);color:var(--${ol[1] === 'ok' ? 'success' : ol[1] === 'warn' ? 'warning' : 'text-2'})">${ol[0]}</span>` : '', p.wish ? '<span class="bd" style="background:var(--primary-soft);color:var(--primary)">가고싶다</span>' : '', ...x.reasons.filter(r => !/km$|좌표/.test(r)).map(reasonChip)].filter(Boolean).slice(0, 2).join('');
    return `<button class="rc-row" data-go="${p.id}"><b class="num rk${i === 0 ? ' top' : ''}">${i + 1}</b>${thumbHtml(p, 'tile')}<div class="m"><div class="nm"><b>${esc(p.name)}</b>${p.visits ? `<span class="bd" style="background:var(--stamp);color:#fff">${p.visits}회</span>` : ''}${p.wish ? '<span class="bd" style="background:var(--accent);color:#000">★</span>' : ''}</div><p class="cap">${esc([cuisineOf(p)[0] || (p.type === 'spot' ? '휴양지' : '식당'), di ? `${fmtKm(di.km)}km` : areaOf(p), di ? (di.km < 1.2 ? `걸어서 ${Math.round(di.km * 15)}분` : `차로 ${minText(di.min)}`) : ''].filter(Boolean).join(' · '))}</p><div class="chips2">${chips}</div></div></button>`; };
  openSheet(`<div class="rc-sheet">
    <div class="hd"><button class="back" data-act="back">‹</button><div style="flex:1;min-width:0"><p class="cap3">${cap}</p><b>${esc(title)}</b></div></div>
    <div class="rc-chips"><span class="chip on">${meal}</span><button class="chip${radius >= 30 ? ' on' : ''}" data-radius="${radius >= 30 ? 5 : 30}">${radius}km 이내</button><button class="chip${onlyOpen ? ' on' : ''}" data-open="1">영업중</button>${famTag ? `<button class="chip${opts.famOn ? ' on' : ''}" data-fam="1">#${famTag}</button>` : ''}<button class="chip" data-season="1">${season}</button></div>
    <div class="seg rc-seg"><button class="${tab === 'mine' ? 'on' : ''}" data-tab="mine">내 리스트 ${A.length}</button><button class="${tab === 'new' ? 'on' : ''}" data-tab="new">새 후보 <span id="rc-nb">…</span></button></div>
    <div class="rc-body">
      <div id="rc-a" class="${tab === 'mine' ? '' : 'hide'}">${A.length ? A.map(rowA).join('') : `<div class="empty">조건에 맞는 등록 식당 없음${!hasCoord(origin || {}) ? '<br><small>좌표 수집 후엔 거리 기준으로 더 찾습니다</small>' : ''}</div>`}</div>
      <div id="rc-b" class="${tab === 'new' ? '' : 'hide'}"><div class="rc-new"><div class="h"><span class="bd" style="background:var(--${ctx.country === 'KR' ? 'kakao' : 'google'});color:${ctx.country === 'KR' ? 'var(--on-kakao)' : '#fff'}">${ctx.country === 'KR' ? '카카오' : '구글'}</span><b>주변 새 후보</b><span class="cap3">리스트에 없는 곳</span></div><div id="rc-bl">${skelHtml(`${esc(origin?.name || '거점')} 주변 찾는 중…`, ctx.country === 'KR' ? '카카오' : '구글', A.length)}</div></div></div>
    </div></div>`);
  const sheet = $('#sheet-inner');
  let B = [];
  const rowB = (x, i) => { const c = x.candidate; return `<div class="rc-row nb"><div class="m"><b>${esc(c.name)}</b><p class="cap">${esc([c.cuisine?.[0] || c.category?.split('>').slice(-1)[0], x.km != null ? `${fmtKm(x.km)}km` : '', c.google?.reviews ? `리뷰 ${c.google.reviews.toLocaleString()}` : x.reasons[1] || ''].filter(Boolean).join(' · '))}</p></div><a class="mini ${c.google ? 'g' : 'k'}" href="${c.url}" target="_blank" rel="noopener">보기</a><button class="chip rw" data-addc="${i}">+ 리스트</button></div>`; };
  const fill = () => { const el = $('#rc-bl'); if (!el) return; el.innerHTML = B.length ? B.map(rowB).join('') : `<div class="help">${ctx.country === 'KR' ? (S.kakaoReady ? '반경 내 새 후보 없음' : '설정에서 카카오 JavaScript 키를 켜면 주변 식당을 자동으로 찾습니다') : (googleKey() ? '반경 내 새 후보 없음' : '설정에서 구글 Places 키를 넣으면 해외 주변 식당을 찾습니다')}</div>`; const nb = $('#rc-nb'); if (nb) nb.textContent = B.length; };
  if (hasCoord(origin || {})) { B = ctx.country === 'KR' ? await recommendNearbyKakao(origin, ctx, radius * 1000) : await recommendNearbyGoogle(origin, ctx, radius * 1000); } 
  else { const nb = $('#rc-nb'); if (nb) nb.textContent = '0'; const el = $('#rc-bl'); if (el) el.innerHTML = '<div class="help">좌표가 없어 주변 검색을 못 합니다 — 상세 › 더보기 › 좌표 찾기</div>'; }
  if (hasCoord(origin || {})) fill();
  sheet.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'back') { spot && mode !== 'today' ? openDetail(spot.id) : closeSheet(); return; }
    if (b.dataset.tab) { openRecommend(spot, { ...opts, tab: b.dataset.tab }); return; }
    if (b.dataset.radius) { openRecommend(spot, { ...opts, radius: +b.dataset.radius }); return; }
    if (b.dataset.open) { openRecommend(spot, { ...opts, onlyOpen: !onlyOpen }); return; }
    if (b.dataset.fam) { openRecommend(spot, { ...opts, famOn: !opts.famOn }); return; }
    if (b.dataset.season) { const seq = ['봄', '여름', '가을', '겨울']; openRecommend(spot, { ...opts, season: seq[(seq.indexOf(season) + 1) % 4] }); return; }
    if (b.dataset.go) { openDetail(b.dataset.go); return; }
    if (b.dataset.addc != null) {
      const c = B[+b.dataset.addc].candidate;
      openPlaceForm({ id: uid(), type: 'restaurant', country: ctx.country, region: spot?.region || (ctx.country === 'KR' ? 'domestic' : S.region), name: c.name, lat: c.lat, lng: c.lng, address: c.address, cuisine: c.cuisine, seasons: [], rating: 0, visits: 0, naver: {}, kakao: c.google ? {} : { url: c.url, phone: c.phone }, google: c.google || null, spot_id: spot && spot.type === 'spot' ? spot.id : null, tags: [], note: c.category });
    }
  };
}
function recoRow(x, i) {
  const p = x.place || x.candidate; const isNew = !x.place;
  const reasons = x.reasons.slice(0, 4).map(r => `<span class="badge ${/^-|없음|매운|웨이팅|비추/.test(r) ? 'neg' : ''}">${esc(r)}</span>`).join('');
  return `<div class="reco-row"><span class="rank mono">${i + 1}</span>
    <span class="reco-main"><b>${esc(p.name)}</b> <span class="mono reco-score">${x.score}</span><span class="sub">${isNew ? esc(p.category.split('>').slice(-1)[0]) : [cuisineOf(p).join('·'), p.spot_name ? '↳ ' + p.spot_name : ''].filter(Boolean).map(esc).join(' · ')}</span><span class="reasons">${reasons}</span></span>
    ${isNew ? `<span class="reco-acts"><a class="mini ${p.google ? 'g' : 'k'}" href="${p.url}" target="_blank" rel="noopener">보기</a><button class="mini" data-addc="${i}">＋등록</button></span>` : `<button class="mini" data-go="${p.id}">상세</button>`}</div>`;
}
/* 오늘 뭐 먹지: 현재 위치(허용 시) 또는 거점 기준 */
function todayPick() {
  const go = origin => openRecommend(null, { mode: 'today', origin });
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(pos => go({ lat: pos.coords.latitude, lng: pos.coords.longitude, name: '현재 위치', country: S.base?.country || 'KR' }), () => go(S.base), { timeout: 4000, maximumAge: 60000 });
  } else go(S.base);
}

/* ---------------- 여행 플래너 ----------------
 * buildPlan(cfg) → {days:[{label, date, items:[{time,activity,place,place_id,note,kind,km,min}], totalKm, totalMin}]}
 */
const STAY_RULES = [['놀이시설', 240], ['물놀이', 180], ['눈썰매', 180], ['체험', 150], ['동물', 150], ['역사·문화', 120], ['실내', 120], ['야외', 90]];
function stayMin(sp) { const t = new Set(sp.tags || []); for (const [k, m] of STAY_RULES) if (t.has(k)) return m; return 120; }
function hhmm(min) { min = ((min % 1440) + 1440) % 1440; return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`; }
function addDays(iso, n) { if (!iso) return null; const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d; }
function dayLabel(iso, i) { const d = addDays(iso, i); return d ? `${d.getMonth() + 1}/${d.getDate()} (${DAYS[d.getDay()]})` : `${i + 1}일차`; }
function leg(a, b) { const km = haversine(a, b); const r = roadEst(km, (a.country || b.country || 'KR')); return r ? { km: r.road, min: r.min } : { km: 0, min: 0 }; }
function isFamous(p) { const n = p.naver || {}, g = p.google || {}; return /미슐랭|블루리본/.test((p.tags || []).join()) || (p.rating || 0) >= 5 || (n.reviews || 0) >= 1000 || (n.blog || 0) >= 1000 || ((g.rating || 0) >= 4.5 && (g.reviews || 0) >= 1000); }   // 멀어도 갈 만한 곳: 미슐랭·블루리본 / 우리 ★5 / 네이버 방문자·블로그 리뷰 1,000+ / 구글 4.5·1,000+
function mealPick(origin, when, used, ctx, radiusKm) {
  if (ctx.force) { const fp = placeById(ctx.force); if (fp) return { place: fp, score: 0, reasons: ['직접 선택'], km: haversine(withCoord(origin), withCoord(fp)) }; }
  const list = recommendFromDb({ ...ctx, origin: withCoord(origin), mode: 'plan', allowApprox: true }, 40).filter(x => !used.has(x.place.id) && !(ctx.skip || new Set()).has(x.place.id) && x.km != null && (hasCoord(x.place) ? (x.km <= radiusKm || (isFamous(x.place) && x.km <= Math.max(radiusKm * 3, 10))) : (x.km <= radiusKm + 2 && !!origin.si && siMatch(x.place.si, [origin.si]))));   // 반경 안만 · 유명 맛집만 반경×3까지 예외 · 좌표 없는 식당은 같은 시·군일 때만
  if (ctx.meal === 'dinner') for (let i = list.length - 1; i >= 0; i--) if (/양식|카페|브런치|피자|파스타/.test(cuisineOf(list[i].place).join() + (list[i].place.name || ''))) list.splice(i, 1);   // 저녁은 양식 제외 (점심은 OK)
  for (const x of list) if (x.km > radiusKm) x.reasons = [`유명 맛집 (${fmtKm(x.km)}km)`, ...x.reasons];
  if (ctx.toward && hasCoord(withCoord(ctx.toward))) { const o = withCoord(origin), tw = withCoord(ctx.toward), base0 = haversine(o, tw);   // 다음 장소 가는 길에 가까운 곳 우선
    list.sort((a, b) => { const da = haversine(o, withCoord(a.place)) + haversine(withCoord(a.place), tw) - base0, db = haversine(o, withCoord(b.place)) + haversine(withCoord(b.place), tw) - base0; return (da - db) * 3 - (a.score - b.score) * 0.2; }); }
  for (const x of list) {               // 영업시간 있는 곳은 그 시각에 열려 있어야
    const os = openState(x.place, when); if (os === 'closed' || os === 'dayoff' || os === 'break') continue;
    return x;
  }
  return null;
}
function candMeal(cfg, slot, near) {                            // 등록 식당이 없을 때: 근처 새 후보(카카오·구글)로 채움
  const c = cfg.candPick && cfg.candPick[slot]; if (!c) return null;
  return { kind: 'meal', slot, near, cand: c, place: c.name, note: [`${c.src || '카카오'} 추천`, catShort(c.category) || c.cuisine, c.google?.rating ? `구글 ★${c.google.rating} (${(c.google.reviews || 0).toLocaleString()})` : '', c.km != null ? fmtKm(c.km) + 'km' : ''].filter(Boolean).join(' · ') };
}
function routeCost(start, list, end) { let c = 0, p = start; for (const s of list) { c += leg(p, s).min; p = s; } if (end) c += leg(p, end).min; return c; }
function bestOrder(start, list, end) {                           // 동선 최단 순서 (6곳 이하 전수, 그 이상은 최근접)
  if (list.length <= 1) return list.slice();
  if (list.length > 6) { const rest = list.slice(), out = []; let p = start; while (rest.length) { rest.sort((a, b) => haversine(p, a) - haversine(p, b)); p = rest.shift(); out.push(p); } return out; }
  let best = list.slice(), bc = Infinity; const a = list.slice();
  const perm = l => { if (l === a.length) { const c = routeCost(start, a, end); if (c < bc) { bc = c; best = a.slice(); } return; } for (let i = l; i < a.length; i++) { [a[l], a[i]] = [a[i], a[l]]; perm(l + 1); [a[l], a[i]] = [a[i], a[l]]; } };
  perm(0); return best;
}
function bestSubset(start, cands, k, end) {                      // k곳 고르기: 출발→…→도착 이동시간이 가장 짧은 묶음
  if (cands.length <= k) return bestOrder(start, cands, end);
  let best = null, bc = Infinity, n = 0; const pick = [];
  const rec = i => { if (n > 400) return; if (pick.length === k) { n++; const o = bestOrder(start, pick, end); const c = routeCost(start, o, end); if (c < bc) { bc = c; best = o; } return; } for (let j = i; j < cands.length; j++) { pick.push(cands[j]); rec(j + 1); pick.pop(); } };
  rec(0); return best || bestOrder(start, cands.slice(0, k), end);
}
function buildPlan(cfg) {
  const home = cfg.base, lodge = cfg.lodge && hasCoord(cfg.lodge) && cfg.lodging === 'stay' ? cfg.lodge : null;   // 집 = 출발·귀가, 숙소 = 현지 기준점
  const base = lodge || home, ctx = { season: cfg.season, family: famProfile(), country: base.country, mode: 'plan', skip: new Set(cfg.skipMeals || []), allowApprox: true };
  const stayOf = sp => (cfg.stayOverride && cfg.stayOverride[sp.id]) || stayMin(sp);
  let pool = cfg.spots.map(withCoord).filter(hasCoord);
  const extra = (cfg.extra || []).map(withCoord).filter(hasCoord).filter(s => !pool.some(p => p.id === s.id));
  const stayTrip = cfg.lodging === 'stay' && !!lodge;
  let prevEnd = home;                                            // 숙소 미정 숙박: 전날 마지막 장소 근처에서 다음날 시작
  const dStart = di => di === 0 ? home : cfg.lodging === 'stay' ? (lodge || prevEnd) : base;
  const dEnd = di => di === cfg.days - 1 ? home : cfg.lodging === 'stay' ? (lodge || null) : base;
  const days = [], used = new Set(), autoIds = new Set();
  for (let di = 0; di < cfg.days; di++) {
    const lastDay = di === cfg.days - 1, stayMode = cfg.lodging === 'stay' && !lastDay;
    const date = addDays(cfg.start, di) || new Date();
    const at = m => { const d = new Date(date); d.setHours(0, m, 0, 0); return d; };
    const S0 = dStart(di), E0 = dEnd(di);
    const homeLeg = lastDay && lodge ? leg(lodge, home).min : 0;
    const dayEndMin = cfg.endMin - homeLeg;
    // ① 이 날 갈 곳 고르기 + 동선 순서
    let todays;
    const forced = cfg.dayOrders && cfg.dayOrders[di];
    if (forced) { todays = forced.map(id => pool.find(p => p.id === id) || extra.find(p => p.id === id)).filter(Boolean); }
    else {
      const bf = ((base.country !== 'KR' || cfg.lodging === 'stay') && cfg.breakfast && di > 0) ? 50 : 0;
      const avail = (stayMode ? 18 * 60 + 30 : dayEndMin) - cfg.startMin - bf;                 // 숙박일은 저녁(18시) 전, 귀가일은 복귀 시각까지
      const fits = l => { if (!l.length) return true; const o = bestOrder(S0, l, E0); return l.reduce((s, x) => s + stayOf(x), 0) + routeCost(S0, o, E0) + 75 <= avail; };
      let k = Math.min(cfg.maxSpots, pool.length > cfg.maxSpots * (cfg.days - di - 1) ? cfg.maxSpots : Math.ceil(pool.length / (cfg.days - di)), pool.length);
      todays = bestSubset(S0, pool, k, E0);
      /* 11/27 직접 고른 곳은 시간이 빠듯해도 빼지 않음 (전엔 1곳만 남던 원인) → 끝에 「⚠ 빠듯」 표시 */
      if (cfg.autoFill && todays.length < cfg.maxSpots && extra.length) {   // 하루 최대까지 같은 지역에서 동선상 가장 싸게 끼워 넣을 수 있는 곳 보충 (시간 허락하는 만큼)
        while (todays.length < cfg.maxSpots && extra.length) { let bi = -1, bc = Infinity; extra.forEach((e, i) => { const c = routeCost(S0, bestOrder(S0, [...todays, e], E0), E0); if (c < bc) { bc = c; bi = i; } }); if (bi < 0 || bc - routeCost(S0, todays, E0) > 90 || !fits([...todays, extra[bi]])) break; const e = extra.splice(bi, 1)[0]; autoIds.add(e.id); todays.push(e); }
        todays = bestOrder(S0, todays, E0);
      }
    }
    pool = pool.filter(p => !todays.includes(p));
    // ② 시간표 (오전 절반 → 점심 → 오후 → 저녁)
    const items = []; let cur = S0, t = cfg.startMin, km = 0, mv = 0, lunchDone = false;
    const push = (time, activity, place, ex = {}) => items.push({ time: hhmm(time), activity, place: place?.name || null, place_id: place?.id || null, ...ex });
    const move = (to, label) => { const L = leg(cur, to); t += L.min; km += L.km; mv += L.min; push(t, label || '이동 → ' + to.name, null, { kind: 'move', from: cur, to, km: L.km, min: L.min, note: `약 ${L.min}분 (${fmtKm(L.km)}km)` }); cur = to; };
    const hrs = m => `${Math.round(m / 60 * 10) / 10}h`;
    const lunch = (lt, near, toward) => { const m = mealPick(near, at(lt), used, { ...ctx, toward, meal: 'lunch', force: cfg.forceMeals && cfg.forceMeals[di + ':lunch'] }, cfg.mealKm || 3);
      if (m) { used.add(m.place.id); push(lt, '중식', m.place, { kind: 'meal', note: m.reasons.slice(0, 3).join(' · '), slot: di + ':lunch', near }); } else push(lt, '중식', null, candMeal(cfg, di + ':lunch', near) || { kind: 'meal', slot: di + ':lunch', near, note: '근처 식당 찾는 중…' });
      lunchDone = true; return lt + 75; };
    push(t, di > 0 && cfg.lodging === 'stay' ? '숙소 출발' : '출발', S0.id && S0 === home ? S0 : null, { kind: 'base', place: di > 0 && cfg.lodging === 'stay' && !lodge ? `전일 숙소 (${S0.name} 인근)` : S0.name });
    if ((base.country !== 'KR' || cfg.lodging === 'stay') && cfg.breakfast && di > 0) {   // 조식: 기본 숙소 조식, 「바꾸기」로 숙소 근처 식당 선택 가능
      const bs = di + ':breakfast', fp = cfg.forceMeals && cfg.forceMeals[bs] && placeById(cfg.forceMeals[bs]);
      if (fp) { used.add(fp.id); push(t, '조식', fp, { kind: 'meal', note: '직접 선택', slot: bs, near: S0, bf: true }); }
      else push(t, '조식', null, candMeal(cfg, bs, S0) || { kind: 'meal', note: '숙소 조식', slot: bs, near: S0, bf: true });
      t += 50; }
    if (!todays.length) push(t + 30, '자유 일정', null, { kind: 'spot', note: '선택한 휴양지 소진 — 추천에서 추가' });
    let lunchAfter = todays.length >= 2 ? Math.ceil(todays.length / 2) : 1;
    if (todays.length === 3) {                                    // 홀수(3곳): 무거운 1곳은 반나절 단독, 가벼운 2곳(서로 가까운)은 묶어서 반대편 반나절
      let hv = todays.reduce((m, s) => stayOf(s) > stayOf(m) ? s : m, todays[0]);
      if (!forced) {                                              // 단독 1곳 × 순서 4가지 모두 비교: 이동시간 + (단독이 가벼우면 벌점) + (묶은 2곳이 멀면 벌점)
        const mx = Math.max(...todays.map(stayOf)); let best = null, bc = Infinity;
        for (const h of todays) { const l = todays.filter(s => s !== h); const pen = (mx - stayOf(h)) / 60 * 20 + leg(l[0], l[1]).min * 0.5;
          for (const o of [[h, l[0], l[1]], [h, l[1], l[0]], [l[0], l[1], h], [l[1], l[0], h]]) { const c = routeCost(S0, o, E0) + pen; if (c < bc) { bc = c; best = o; hv = h; } } }
        todays = best; }
      lunchAfter = todays[0] === hv ? 1 : todays[2] === hv ? 2 : 2;
    }
    const n = todays.length;
    for (let i = 0; i < n; i++) {
      const spot = todays[i], stay = stayOf(spot), L = leg(cur, spot);
      if (!lastDay && t + L.min + stay > dayEndMin - 60 && items.some(x => x.kind === 'spot') && pool.length + todays.length - i <= cfg.maxSpots * (cfg.days - di - 1)) { pool.unshift(...todays.slice(i)); break; }   // 시간 초과 → 다음 날에 자리 있으면 넘김 (마지막 날은 그대로 두고 빠듯 표시)
      move(spot);
      if (!lunchDone && t >= 11 * 60 + 30 && (i >= lunchAfter || t >= 12 * 60 + 30 || t + stay > 13 * 60 + 30)) t = lunch(t, spot, todays[i + 1]);   // 도착이 늦거나 끝나면 점심이 너무 늦어질 때 → 먼저 점심
      const tag = autoIds.has(spot.id) ? ' · 자동 추천' : '';
      if (!lunchDone && t < 11 * 60 + 30 && t + stay > 14 * 60 + 30) {                 // 한 곳에 오래(점심 시간을 통째로 걸침): 체류 중 근처 점심
        push(t, spot.name, spot, { kind: 'spot', note: hrs(stay) + tag }); const tEnd = t + stay; lunch(12 * 60 + 15, spot); const last = items[items.length - 1]; last.note = ['체류 중 근처', last.note].filter(Boolean).join(' · '); t = tEnd + 60;
      } else { push(t, spot.name, spot, { kind: 'spot', note: hrs(stay) + tag }); t += stay; }
      if (!lunchDone && i + 1 >= lunchAfter && (i + 1 < n || t <= 14 * 60 + 30)) t = lunch(Math.max(t, 11 * 60 + 30), spot, todays[i + 1]);   // 오전 절반 끝 → 점심 (다음 장소 방향)
      if (cfg.rest && !items.some(x => x.kind === 'rest') && t >= 13 * 60 && t <= 15 * 60 + 30) { push(t, '숙소 휴식 · 낮잠', null, { kind: 'rest', note: '1.5h' }); t += 90; }
      used.add(spot.id);
    }
    if (!lunchDone && t <= 15 * 60 && items.some(x => x.kind === 'spot' && x.place_id)) t = lunch(Math.max(t, 11 * 60 + 30), cur);
    { const li = items.map(x => x.slot).lastIndexOf(di + ':lunch'), gap = Math.min(18 * 60, dayEndMin - 60) - t;   /* 11/08 점심 뒤 갈 곳 없이 저녁까지 2시간+ 비면: 근처 저장 휴양지로 채우고, 없으면 「추천 받기」 칸 */
      if (li >= 0 && !items.slice(li + 1).some(x => x.kind === 'spot') && gap >= 120 && !(cfg.noFill || {})[di]) {
        const ok = p => hasCoord(p) && !used.has(p.id) && !todays.includes(p) && !(cfg.dropped || []).includes(p.id);
        const pickFrom = list => list.filter(ok).map(p => ({ p, L: leg(cur, p) })).filter(x => x.L.min <= 50 && x.L.min + 60 <= gap).sort((a, b) => a.L.min - b.L.min)[0];
        const f = pickFrom(extra) || (lastDay ? pickFrom(pool) : null);
        if (f) { const st = Math.min(stayOf(f.p), gap - f.L.min - 10); move(f.p); push(t, f.p.name, f.p, { kind: 'spot', note: hrs(st) + ' · 오후 빈 시간 채움' }); t += st; used.add(f.p.id); autoIds.add(f.p.id); if (extra.includes(f.p)) extra.splice(extra.indexOf(f.p), 1); if (pool.includes(f.p)) pool = pool.filter(x => x !== f.p); }
        else push(t, '오후 자유 시간', null, { kind: 'spot', free: true, near: cur, note: `${Math.floor(gap / 60)}시간 비어요 · 「추천」으로 근처 장소 넣기` }); } }
    // ③ 저녁 · 숙소/귀가
    const goingHome = !stayMode && E0 === home && home.country === 'KR';               // 집으로 돌아가는 날: 집 앞에서 저녁 X
    const dt0 = Math.max(t, 18 * 60);
    const localDinnerOK = goingHome && cur !== home && dt0 + 80 + leg(cur, home).min <= cfg.endMin && leg(cur, home).min > 25;   // 복귀 시각 안에 현지에서 먹고 출발 가능할 때만
    const leaveEarly = (lastDay && lodge && homeLeg >= 120 && t <= 17 * 60 + 30) || (goingHome && !localDinnerOK);
    if (t < dayEndMin && !leaveEarly) {
      const farHome = E0 && cur !== E0 && leg(cur, E0).min >= 120;
      const dinnerNear = stayMode && lodge ? lodge : (goingHome || t >= 17 * 60 + 30 || stayMode || farHome || !E0) ? cur : E0;
      const dt = Math.max(t, 18 * 60);
      if (dinnerNear !== cur) move(dinnerNear, dinnerNear === lodge ? '이동 → 숙소 방향' : '이동 → 거점 방향');
      const m = mealPick(dinnerNear, at(dt), used, { ...ctx, meal: 'dinner', force: cfg.forceMeals && cfg.forceMeals[di + ':dinner'] }, cfg.mealKm || 3);
      if (m) { used.add(m.place.id); push(Math.max(t, dt), '석식', m.place, { kind: 'meal', note: m.reasons.slice(0, 3).join(' · '), slot: di + ':dinner', near: dinnerNear }); }
      else push(Math.max(t, dt), '석식', null, candMeal(cfg, di + ':dinner', dinnerNear) || { kind: 'meal', slot: di + ':dinner', near: dinnerNear, note: '근처 식당 찾는 중…' });
      t = Math.max(t, dt) + 80;
    }
    if (stayMode) {
      if (lodge) { if (cur !== lodge) move(lodge, '이동 → 숙소'); push(t, '숙소 체크인', null, { kind: 'base', place: lodge.name, note: lodge.approx ? '동네 기준 (대략)' : '' }); }
      else { push(t, '숙소 체크인', null, { kind: 'base', place: `숙소 미정 (${cur.name} 인근)`, note: '플래너에서 숙소 지정 가능' }); prevEnd = cur; }
    } else {
      if (cur !== E0) move(E0, E0 === home ? '이동 → 집' : '이동 → 거점');
      push(t, E0.country === 'KR' && E0.id === 'b_home' ? '귀가' : '숙소 복귀', E0, { kind: 'base', note: leaveEarly ? '저녁은 집에서 (복귀 시각 우선)' : '' });
    }
    days.push({ label: dayLabel(cfg.start, di), items, totalKm: Math.round(km), totalMin: mv, over: t > cfg.endMin, endT: t });
  }
  return { days, leftover: pool, lodge, home };
}

/* 화면 */
async function findAttractions(o, radiusM, country, season = $('#plf [name=season]')?.value || seasonNow(new Date())) {           // 근처 관광명소 (국내 카카오 AT4, 해외 구글)
  const known = new Set(S.db.places.map(p => p.name.replace(/\s/g, '')));
  let out = [];
  if (country === 'KR') {
    await loadKakao(); if (!window.kakao?.maps?.services) return [];
    const run = page => new Promise(res => new kakao.maps.services.Places().categorySearch('AT4', (data, st) => res(st === kakao.maps.services.Status.OK ? data : []), { location: new kakao.maps.LatLng(o.lat, o.lng), radius: Math.min(radiusM, 20000), sort: kakao.maps.services.SortBy.ACCURACY, page }));
    const p1 = await run(1); skelStep(1, 2); const data = [...p1, ...await run(2)]; skelStep(2, 2);
    out = data.map(d => ({ name: d.place_name, lat: +d.y, lng: +d.x, address: d.road_address_name || d.address_name, url: d.place_url, cat: (d.category_name || '').split('>').pop().trim(), km: d.distance ? d.distance / 1000 : haversine(o, { lat: +d.y, lng: +d.x }), src: '카카오' }));
  } else if (googleKey()) {
    const g = await googleNearby(o, ['tourist_attraction'], Math.min(radiusM, 50000), 'POPULARITY', 15);
    out = g.map(h => ({ ...h, cat: h.type, km: haversine(o, h), src: '구글' }));
  }
  return out.filter(h => !known.has(h.name.replace(/\s/g, '')) && !/(주차장|화장실|매표소|관리사무소)/.test(h.name) && !offSeason(h, season)).slice(0, 12);   // 계절 안 맞는 곳(겨울 수영장 등) 제외
}
function openPlanner(prefill = {}) {
  // 국내/해외 구분: 기본은 지금 거점 나라 (덕소면 국내) — 찾기 탭에서 마지막으로 본 지역을 따라가지 않음
  const homeB = S.db.bases.find(b => b.id === 'b_home') || S.db.bases.find(b => b.country === 'KR') || S.base;
  const zone = prefill.zone || (prefill.region ? ((regionCountry(prefill.region) || 'KR') === 'KR' ? 'KR' : 'OV') : ((S.base?.country || 'KR') === 'KR' ? 'KR' : 'OV'));
  const ovCities = S.db.meta.ovCities || [];                       // 해외 도시 직접 추가분 [{cc, name, lat, lng}] — db.json에 저장(가족 공유)
  const ovCountries = [...new Set([...S.db.places.filter(p => p.country && p.country !== 'KR').map(p => p.country), ...S.db.bases.filter(b => b.country !== 'KR').map(b => b.country), ...ovCities.map(c => c.cc), 'VN', 'TH', 'JP', 'GU', 'PH', 'TW', 'SG', 'MY', 'ID', 'AU', 'US'])];
  const cc = zone === 'KR' ? 'KR' : (prefill.country || (S.base?.country !== 'KR' ? S.base?.country : null) || (prefill.region && regionCountry(prefill.region)) || ovCountries[0]);
  const ovRegions = zone === 'KR' ? [] : [...regionsInDb().filter(([r]) => regionCountry(r) === cc).map(([r, n]) => ({ key: r, label: `${regionLabel(r)} (${n})` })), ...ovCities.filter(c => c.cc === cc).map(c => ({ key: 'c:' + c.name, label: c.name + ' (직접 추가)' }))];
  const region = zone === 'KR' ? 'domestic' : (prefill.region && ovRegions.some(r => r.key === prefill.region) ? prefill.region : ovRegions[0]?.key || 'c:');
  const custom = region.startsWith('c:') ? ovCities.find(c => c.cc === cc && 'c:' + c.name === region) : null;
  const base = zone === 'KR' ? (homeB || S.base) : (S.db.bases.find(b => b.default_for === region) || S.db.bases.find(b => b.country === cc) || (custom ? { id: 'c_' + custom.name, name: custom.name + ' 시내', lat: custom.lat, lng: custom.lng, country: cc, approx: true } : S.base));
  const season = prefill.season || seasonNow(new Date((prefill.start || today()) + 'T00:00:00'));
  const ctx = { origin: base, season, family: famProfile() };
  const notVisit = p => /(호텔|리조트|펜션|콘도|모텔|게스트하우스|초등학교|중학교)/.test(p.name) || ((/(특별시|광역시|시|군)$/.test(p.name.trim()) || /^(제주도|경주|강화도)$/.test(p.name.trim())) && p.name.trim().length <= 6 && !(p.tags || []).length);   /* 11/27 숙소·도시 이름은 갈 곳 후보에서 빼기 (평창 → 호텔이 일정에 들어가던 문제) */
  const allSpots = S.db.places.filter(p => p.type === 'spot' && p.region === region && approxCoord(p) && !notVisit(p)).map(s => ({ s, ...scoreSpot(withCoord(s), ctx), approx: !hasCoord(s) })).sort((a, b) => b.score - a.score);
  const isKR = cc === 'KR';
  const siCount = {}; S.db.places.filter(p => (isKR ? p.country === 'KR' : p.region === region) && p.type !== 'restaurant').forEach(p => { const k = areaKey(p) || '기타'; siCount[k] = (siCount[k] || 0) + 1; });   // 저장한 휴양지·우리 장소 수
  const areas = Object.entries(siCount).sort((a, b) => b[1] - a[1]);
  const area = prefill.area && (isKR || siCount[prefill.area]) ? prefill.area : 'all';     // 목적지 시·군 (예: 양평) — 국내는 저장 0곳이어도 선택 가능
  let lodge = prefill.lodge || null;                                                      // 숙소(동네·호텔·펜션) = 현지 기준점. 집 거점은 출발·귀가용
  const pendingCenter = !lodge && area !== 'all' && !areaCenter(area) && !prefill.noLodge;
  if (!lodge && custom && !prefill.noLodge) lodge = { name: `${custom.name} (동네 미정)`, lat: custom.lat, lng: custom.lng, country: cc, approx: true };
  if (!lodge && area !== 'all' && !prefill.noLodge) {   /* 11/27 큰 군(평창 등)은 군청 중심이 관광지와 멀어 0곳 → 저장한 그 지역 휴양지들의 가운데를 기준점으로 */
    const mine = allSpots.filter(x => areaKey(x.s) === area && hasCoord(x.s)).map(x => x.s), c = mine.length ? { lat: mine.reduce((a, p) => a + p.lat, 0) / mine.length, lng: mine.reduce((a, p) => a + p.lng, 0) / mine.length } : areaCenter(area);
    if (c) lodge = { name: `${area} (동네 미정)`, lat: c.lat, lng: c.lng, country: 'KR', approx: true, si: area }; }
  const radiusKm = prefill.radiusKm || 20;
  const anchor = lodge && hasCoord(lodge) ? lodge : null;
  const inArea = area === 'all' ? allSpots : allSpots.filter(x => areaKey(x.s) === area);
  const homeP = S.db.bases.find(b => b.id === 'b_home') || base;
  const awayTrip = anchor && homeP && hasCoord(homeP) && haversine(anchor, homeP) > 8;          // 집에서 떨어진 숙소 = 그 지역으로 떠나는 여행
  const local = x => !awayTrip || haversine(homeP, withCoord(x.s)) > x.km;                       // 집보다 숙소에 더 가까운 곳만 (집 앞 월문천·하남 제외)
  let spots = anchor ? allSpots.map(x => ({ ...x, km: haversine(anchor, withCoord(x.s)) })).filter(x => x.km <= radiusKm && local(x)).sort((a, b) => ((areaKey(a.s) === area ? 0 : 1) - (areaKey(b.s) === area ? 0 : 1)) || (a.km - b.km)) : inArea;   // 숙소 기준: 같은 시·군 → 가까운 순
  const noCoord = S.db.places.filter(p => p.type === 'spot' && p.region === region && !approxCoord(p)).length;
  const nApprox = spots.filter(x => x.approx).length;
  const wantN = (prefill.days || 1) * (prefill.maxSpots || 3);
  const autoLocal = anchor && spots.length < wantN && !prefill.spots;                           // 저장한 곳이 모자라면 현지 관광지를 자동으로 불러옴
  const preN = (prefill.days || 1) * (prefill.maxSpots || 3);
  const pre = prefill.spots ? new Set(prefill.spots) : new Set([...(prefill.with ? [prefill.with] : []), ...spots.filter(x => x.s.wish).map(x => x.s.id), ...spots.slice(0, preN).map(x => x.s.id)].slice(0, preN));   /* 11/27 하루 최대 × 일수만큼만 */   // 지역을 고르면 그 지역 상위 휴양지만 자동 선택
  openSheet(`<div class="sheet-head"><div><h2>여행 플래너</h2><div class="help">${zone === 'KR' ? '국내' : '해외 · ' + esc(COUNTRY_EN[cc] || cc)} · 출발 ${esc(base?.name || '없음')} · ${season}</div></div><button class="close" data-act="close">✕</button></div>
    <form class="form" id="plf">
      <div class="seg pl-zone"><button type="button" data-zone="KR" class="${zone === 'KR' ? 'on' : ''}">국내</button><button type="button" data-zone="OV" class="${zone === 'OV' ? 'on' : ''}">해외</button></div>
      ${zone === 'OV' ? `<div class="two"><label>나라<select name="cc" id="pl-cc">${ovCountries.map(c => `<option value="${c}"${c === cc ? ' selected' : ''}>${esc((G_COUNTRY_KO[c] || COUNTRY_EN[c] || c))}</option>`).join('')}</select></label>
        <label>도시·지역<select name="region" id="pl-region">${ovRegions.map(r => `<option value="${esc(r.key)}"${r.key === region ? ' selected' : ''}>${esc(r.label)}</option>`).join('') || '<option value="c:">도시를 추가하세요</option>'}</select></label></div>
        <div class="inline pl-addcity"><input id="pl-city" placeholder="새 도시 추가 (예: 다낭, 세부, 오사카)"><button type="button" data-act="addcity">＋ 추가</button></div>` : ''}
      <label>제목<input name="title" value="${esc(prefill.title || `${new Date().getFullYear()} ${area !== 'all' ? area : zone === 'KR' ? '국내' : (REGION_LABEL[region] || custom?.name || '')} 가족 여행`)}"></label>
      <div class="two"><label>${isKR ? '목적지 (시·군)' : '구역'}<select name="area" id="pl-area"><option value="all">${zone === 'KR' ? '국내' : esc(REGION_LABEL[region] || (custom ? custom.name : region))} 전체 (${allSpots.length})</option>${isKR ? `<optgroup label="저장한 곳 있는 지역">${areas.filter(([k]) => k !== '기타').map(([k, n]) => `<option value="${esc(k)}"${k === area ? ' selected' : ''}>${esc(k)} (${n})</option>`).join('')}</optgroup>${Object.entries(KR_AREAS).map(([g, l]) => `<optgroup label="${g}">${l.map(k => `<option value="${esc(k)}"${k === area && !siCount[k] ? ' selected' : ''}>${esc(k)}${siCount[k] ? ` (${siCount[k]})` : ''}</option>`).join('')}</optgroup>`).join('')}` : areas.map(([k, n]) => `<option value="${esc(k)}"${k === area ? ' selected' : ''}>${esc(k)} (${n})</option>`).join('')}</select></label>
        <label>숙소 반경<select name="radiusKm">${[10, 20, 30, 60].map(k => `<option value="${k}"${k === radiusKm ? ' selected' : ''}>${k}km</option>`).join('')}</select></label></div>
      <label>식당 반경 <small style="font-weight:400">(장소·숙소 기준 · 유명 맛집만 예외)</small><select name="mealKm">${[1, 3, 5, 10].map(k => `<option value="${k}"${k === (prefill.mealKm || 3) ? ' selected' : ''}>${k}km 안</option>`).join('')}</select></label>
      <div class="sec">숙소 (동네 또는 호텔·펜션) <span class="sec-note">이 위치 기준으로 근처 휴양지를 고릅니다</span></div>
      <div class="lodge-box"><div class="lodge-cur">${lodge ? `<button type="button" class="lodge-x" data-act="lodgeclear" title="숙소 선택 해제">✕</button><b>${esc(lodge.name)}</b>${lodge.approx ? '<span class="apx">대략</span>' : ''}<span class="cap">${lodge.address ? esc(lodge.address) : `${lodge.lat?.toFixed?.(3)}, ${lodge.lng?.toFixed?.(3)}`}</span>` : '<span class="cap">숙소 미정 — 아래에서 검색하거나 시·군을 고르면 동네 중심으로 잡습니다</span>'}</div>
        ${lodge && !lodge.approx && !lodge.baseId ? '<label class="check"><input name="saveLodge" type="checkbox" checked> 일정 저장 시 이 숙소를 거점 목록에도 저장 (다음 여행·근처 추천에 재사용)</label>' : ''}
        <div class="inline"><input id="lq" placeholder="동네명 또는 호텔·펜션명 (예: 남해 상주, 힐튼 남해)"><button type="button" class="primary" data-act="lsearch">검색</button></div><div class="hits" id="lhits" hidden></div>
        ${S.db.bases.filter(b => b.id !== 'b_home' && b.country === cc).length ? `<div class="chips" style="margin-top:6px">${S.db.bases.filter(b => b.id !== 'b_home' && b.country === cc).map(b => `<button type="button" class="chip" data-lodgebase="${b.id}">▣ ${esc(b.name)}</button>`).join('')}</div>` : ''}</div>
      <div class="three"><label>출발일<input name="start" type="date" value="${esc(prefill.start || today())}"></label><label>일수<input name="days" type="number" min="1" max="7" value="${prefill.days || 1}"></label><label>계절 <small style="font-weight:400">(출발일 기준 자동)</small><input name="season" value="${seasonNow(new Date((prefill.start || today()) + 'T00:00:00'))}" readonly style="background:var(--panel-2);color:var(--text-2)"></label></div>
      <div class="three"><label>출발<input name="startT" type="time" value="09:00"></label><label>복귀<input name="endT" type="time" value="20:00"></label><label>하루 최대<select name="maxSpots">${[1, 2, 3, 4].map(n => `<option value="${n}"${n === (prefill.maxSpots || 3) ? ' selected' : ''}>${n}곳</option>`).join('')}</select></label></div>
      <div class="two"><label>숙박<select name="lodging"><option value="return"${base?.country === 'KR' && base?.id === 'b_home' ? '' : ' selected'}>매일 거점 복귀</option><option value="stay"${base?.country === 'KR' && base?.id === 'b_home' ? ' selected' : ''}>${lodge ? `숙소(${esc(lodge.name.split(' (')[0])}) 숙박 · 마지막 날 귀가` : '현지 숙박 (마지막 날 복귀)'}</option></select></label><label class="check" style="align-self:end"><input name="breakfast" type="checkbox" checked> 숙소 조식 포함</label></div>
      ${famProfile().toddler ? '<label class="check"><input name="rest" type="checkbox" checked> 유아 낮잠 · 13:30–15:00 숙소 휴식 넣기</label>' : ''}
      <label class="check"><input name="autoFill" type="checkbox" ${prefill.autoFill ? 'checked' : ''}> 선택한 곳이 하루 최대보다 적으면 같은 지역 휴양지로 자동 채우기 <span class="cap">(채운 곳은 「자동 추천」 표시)</span></label>
      <div class="sec">휴양지 ${anchor ? `<span class="sec-note">숙소 ${radiusKm}km 안 ${spots.length}곳 · 상위 자동 선택 (빼거나 더할 수 있음)` : '<span class="sec-note">점수순 · ★ 가고싶다 우선 선택됨'}${nApprox ? ` · <span class="apx">대략</span> ${nApprox}곳은 시·군 중심으로 계산` : ''}${noCoord ? ` · 지역 불명 ${noCoord}곳 제외` : ''}</span></div>
      ${autoLocal ? `<div class="help" id="pl-autol">${esc(area !== 'all' ? area : '숙소')} 근처 관광지 불러오는 중…</div>` : ''}
      <div class="pick" id="pick">${spots.map(x => `<label class="pick-row"><input type="checkbox" value="${x.s.id}" ${pre.has(x.s.id) ? 'checked' : ''}><span class="pick-main"><b>${esc(x.s.name)}</b> <span class="mono reco-score">${x.score}</span>${x.approx ? '<span class="apx">대략</span>' : ''}<span class="sub">${[x.km != null ? `숙소에서 ${fmtKm(x.km)}km` : x.s.si, (x.s.seasons || []).join('·'), `${stayMin(x.s) / 60}h`].filter(Boolean).map(esc).join(' · ')}</span><span class="reasons">${x.reasons.slice(0, 3).map(r => `<span class="badge ${/비추|^-/.test(r) ? 'neg' : ''}">${esc(r)}</span>`).join('')}</span></span></label>`).join('') || '<div class="help">이 지역에 등록된 휴양지가 없습니다</div>'}</div>
      ${spots.length ? '' : `<div class="help" style="margin:4px 0">${anchor ? `숙소 ${radiusKm}km 안에 등록된 휴양지가 없어요` : '이 지역에 등록된 휴양지가 없어요'} — 아래에서 새 후보를 찾아 추가하세요</div>`}
      <div class="pl-new" id="pl-new"><button type="button" class="chip" data-act="findnew">＋ ${cc === 'KR' ? '카카오' : '구글'}에서 근처 관광지 새로 찾기</button><div id="pl-newl"></div></div>
      <div class="btns"><button class="primary" data-act="build">동선 생성</button><span class="help" style="align-self:center">선택 안 하면 추천 상위로 자동 구성</span></div>
    </form>
    <div id="plan-out"></div>`);
  const f = $('#plf'); let plan = null, cfg = null;
  if (autoLocal) (async () => {
    const hits = (await findAttractions(anchor, radiusKm * 1000, cc)).filter(h => !awayTrip || haversine(homeP, h) > haversine(anchor, h));
    const box = $('#pl-autol'); if (!$('#plf')) return;
    if (!hits.length) { if (box) box.textContent = window.kakao?.maps?.services ? '근처 관광지를 못 찾았어요 — 반경을 넓혀 보세요' : '카카오 지도 키가 연결되면 현지 관광지를 자동으로 채웁니다'; return; }
    S.tmpPlaces ||= new Map(); const need = Math.max(0, wantN - $$('#pick input:checked').length);
    const rows = hits.slice(0, 8).map((h, i) => { const id = 'tmp_' + h.name.replace(/\s/g, '').slice(0, 20); if (!S.tmpPlaces.has(id)) S.tmpPlaces.set(id, { id, type: 'spot', country: cc, region, name: h.name, lat: h.lat, lng: h.lng, address: h.address || null, si: area !== 'all' ? area : null, do: null, seasons: [], tags: [], rating: 0, visits: 0, visitLog: [], wish: false, naver: {}, kakao: h.url ? { url: h.url } : {}, src: h.src, tmp: true });
      return `<label class="pick-row"><input type="checkbox" value="${id}" ${i < need ? 'checked' : ''}><span class="pick-main"><b>${esc(h.name)}</b> <span class="bd" style="background:var(--kakao);color:var(--on-kakao)">${esc(h.src)} 추천</span><span class="sub">${esc([h.cat, '숙소에서 ' + fmtKm(haversine(anchor, h)) + 'km'].filter(Boolean).join(' · '))}</span></span></label>`; }).join('');
    if (box) box.outerHTML = `<div class="help">${esc(area !== 'all' ? area : '숙소')} 현지 관광지 ${Math.min(hits.length, 8)}곳 (저장 안 된 곳 · 일정 저장 시 휴양지로 추가)</div>`;
    $('#pick').insertAdjacentHTML('afterbegin', rows);
    const fd = $('#plf'); const want = Math.max(2, (+fd?.days?.value || 1) * (+fd?.maxSpots?.value || 3));
    const all = $$('#pick input'); const rank = i => { const p = placeById(i.value); return p?.tmp ? 1 : areaKey(p) === area ? 0 : 2; };
    all.slice().sort((a, b) => rank(a) - rank(b)).forEach((i, k) => { i.checked = k < want; });   // 같은 시·군 저장분 → 현지 관광지 → 그 외
  })();
  if (pendingCenter) { const lc = $('.lodge-cur'); if (lc) lc.innerHTML = `<span class="cap">${esc(area)} 위치 찾는 중…</span>`; geocodeArea(area).then(c => { if (c && $('#plf')) reopen($('#plf'), { area }); else if (lc) lc.innerHTML = '<span class="cap">지역 위치를 못 찾았어요 — 숙소를 직접 검색해 주세요</span>'; }); }
  f.addEventListener('submit', e => e.preventDefault());
  f.querySelector('[name=start]').addEventListener('change', e => { const sv = seasonNow(new Date(e.target.value + 'T00:00:00')); f.querySelector('[name=season]').value = sv; });   // 계절은 출발일로 자동
  const reopen = (f0, patch) => { const d = Object.fromEntries(new FormData(f0)); openPlanner({ ...prefill, spots: null, title: /^\d{4} .+ 가족 여행( 일정)?$/.test(d.title) ? '' : d.title, start: d.start, days: +d.days || 1, maxSpots: +d.maxSpots, radiusKm: +d.radiusKm || 20, mealKm: +d.mealKm || 3, area: d.area, lodge, zone, country: cc, region, ...patch }); };
  const bindArea = f0 => { f0.querySelector('[name=area]')?.addEventListener('change', e => reopen(f0, { area: e.target.value, lodge: null, noLodge: false }));
    f0.querySelector('#pl-cc')?.addEventListener('change', e => reopen(f0, { country: e.target.value, region: null, area: 'all', lodge: null, noLodge: false }));
    f0.querySelector('#pl-region')?.addEventListener('change', e => reopen(f0, { region: e.target.value, area: 'all', lodge: null, noLodge: false }));
    f0.querySelector('#lq')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); f0.querySelector('[data-act=lsearch]')?.click(); } });
    { let touched = !!prefill.spots; $('#pick')?.addEventListener('change', () => { touched = true; });   /* 11/27 하루 최대·일수 바꾸면 미리 체크도 그 수만큼 (직접 고른 뒤엔 그대로) */
      f0.addEventListener('change', e => { if (touched || !/^(maxSpots|days)$/.test(e.target.name)) return; const n = Math.max(1, (+f0.querySelector('[name=days]').value || 1) * (+f0.querySelector('[name=maxSpots]').value || 3)); $$('#pick input').forEach((i, j) => { i.checked = j < n; }); }); }
    f0.querySelector('[name=radiusKm]')?.addEventListener('change', e => reopen(f0, { radiusKm: +e.target.value }));
    f0.addEventListener('click', async e => { const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.zone) { if (b.dataset.zone !== zone) reopen(f0, { zone: b.dataset.zone, region: null, country: null, area: 'all', lodge: null, noLodge: false, title: '' }); return; }
      if (b.dataset.act === 'lodgeclear') { reopen(f0, { lodge: null, noLodge: true }); return; }
      if (b.dataset.act === 'addcity') { const q = $('#pl-city').value.trim(); if (!q) return toast('도시 이름을 입력하세요'); b.textContent = '찾는 중…';
        let hits = []; try { hits = await geoSearch(q, cc); if (!hits.length) hits = await osmSearch(q, cc); } catch {} b.textContent = '＋ 추가';
        if (!hits.length) return toast('위치를 못 찾았어요 — 영문 이름으로 시도해 보세요');
        const list = (S.db.meta.ovCities || []).filter(c => !(c.cc === cc && c.name === q)); list.push({ cc, name: q, lat: +hits[0].lat.toFixed(5), lng: +hits[0].lng.toFixed(5), at: today() }); S.db.meta.ovCities = list; markDirty();
        toast(`도시 추가: ${q}`); reopen(f0, { region: 'c:' + q, area: 'all', lodge: null }); return; }
      if (b.dataset.act === 'lsearch') { const q = $('#lq').value.trim(); if (!q) return toast('동네명이나 숙소 이름을 입력하세요'); b.textContent = '검색 중…'; let hits = []; try { hits = await geoSearch(q, cc, area !== 'all' ? area : ''); if (!hits.length && area !== 'all') hits = await osmSearch(`${area} ${q}`, cc); } catch (err) { toast('검색 실패: ' + err.message); } b.textContent = '검색'; showHits($('#lhits'), hits, h => { const ak = isKR ? (Object.values(KR_AREAS).flat().filter(k => (h.address || '').includes(k.replace(/^(경기|강원|경남) /, ''))).sort((a, b) => b.length - a.length)[0] || area) : area;
        reopen(f0, { area: ak, lodge: { name: h.name, lat: h.lat, lng: h.lng, address: h.address, country: cc, si: ak } }); }); }
      if (b.dataset.lodgebase) { const bb = S.db.bases.find(x => x.id === b.dataset.lodgebase); reopen(f0, { lodge: { name: bb.name, lat: bb.lat, lng: bb.lng, country: bb.country, baseId: bb.id } }); } }); };
  bindArea(f);
  let curDi = 0; const formHtml = $('#sheet-inner').innerHTML;
  const showForm = () => { const html = $('#sheet-inner').innerHTML; if (!$('#plf')) { $('#sheet-inner').innerHTML = formHtml; rebind(); } };
  const showDay = di => { curDi = di; $('#sheet-inner').innerHTML = `<div class="pl-sheet">${renderPlan(plan, cfg, di)}</div>`; drawPlanMap(plan, di); bindDrag(di); fillNear(); };
  const nearCache = S.nearCache ||= {}; const tried = new Set();
  const nearCands = async near => {                              // 근처 식당 후보 (위치별 캐시)
    const o = withCoord(near); if (!hasCoord(o)) return [];
    const k = o.lat.toFixed(3) + ',' + o.lng.toFixed(3); if (nearCache[k]) return nearCache[k];
    const ctx2 = { season: cfg.season, family: famProfile(), country: cfg.base.country, mode: 'plan' };
    let r = []; try { r = (cfg.base.country === 'KR' ? await recommendNearbyKakao(o, ctx2, (cfg.mealKm || 3) * 1000) : await recommendNearbyGoogle(o, ctx2, (cfg.mealKm || 3) * 1000)).map(x => ({ ...x.candidate, km: x.km, score: x.score, src: cfg.base.country === 'KR' ? '카카오' : '구글', cuisine: Array.isArray(x.candidate.cuisine) ? x.candidate.cuisine[0] : x.candidate.cuisine })); } catch {}
    if (cfg.base.country === 'KR' && googleKey()) { await Promise.all(r.map(gRate)); r.sort((a, b) => (b.score + rateBonus(b)) - (a.score + rateBonus(a))); }   // 구글 평점 높은·리뷰 많은 곳 위로
    return (nearCache[k] = r);
  };
  const fillNear = async () => {                                 // '찾는 중' 식사 칸을 근처 새 후보로 채우고 다시 그림
    const need = plan.days.flatMap(d => d.items).filter(it => it.kind === 'meal' && !it.bf && !/breakfast/.test(it.slot || '') && !it.place_id && !it.cand && it.slot && it.near && !tried.has(it.slot));   // 조식은 숙소 조식 기본 (자동 채우기 X)
    if (!need.length) return; need.forEach(it => tried.add(it.slot));
    cfg.candPick ||= {}; const usedNames = new Set(Object.values(cfg.candPick).map(c => c.name)); let got = 0;
    for (const it of need) { const list = await nearCands(it.near); const c = list.find(x => !usedNames.has(x.name) && mealOK(x, it.slot) && !(/dinner/.test(it.slot) && x.cuisine === '양식')); if (c) { cfg.candPick[it.slot] = c; usedNames.add(c.name); got++; } }
    if (got) { plan = buildPlan(cfg); showDay(curDi); }
    else { $$('.pl-row.meal .cap').forEach(el => { el.innerHTML = el.innerHTML.replace('근처 식당 찾는 중…', cfg.base.country === 'KR' ? (window.kakao?.maps?.services ? '근처 식당 없음 — 현지 선택' : '카카오 키 연결 시 근처 식당 추천') : '구글 키 연결 시 근처 식당 추천'); }); }
  };
  const bindDrag = di => {                                       // 휴양지 순서 끌어서 바꾸기 (≡)
    const list = $('.pl-list'); if (!list) return; let dragIdx = null;
    list.addEventListener('dragstart', e => { const r = e.target.closest('.pl-row[draggable]'); if (!r) return; dragIdx = +r.dataset.idx; e.dataTransfer.effectAllowed = 'move'; r.classList.add('dragging'); });
    list.addEventListener('dragover', e => { const r = e.target.closest('.pl-row[draggable]'); if (r) { e.preventDefault(); r.classList.add('over'); } });
    list.addEventListener('dragleave', e => { e.target.closest('.pl-row')?.classList.remove('over'); });
    list.addEventListener('drop', e => { const r = e.target.closest('.pl-row[draggable]'); if (!r || dragIdx == null) return; e.preventDefault(); const to = +r.dataset.idx; if (to === dragIdx) return;
      const ids = plan.days[di].items.filter(it => it.kind === 'spot' && it.place_id).map(it => it.place_id); const uniq = [...new Set(ids)];
      const from = plan.days[di].items[dragIdx].place_id, target = plan.days[di].items[to].place_id; const a = uniq.indexOf(from), bI = uniq.indexOf(target); if (a < 0 || bI < 0) return;
      uniq.splice(a, 1); uniq.splice(bI, 0, from); cfg.dayOrders[di] = uniq; plan = buildPlan(cfg); showDay(di); toast('순서 변경 · 시간 다시 계산'); });
  };
  let rebind = () => { const f2 = $('#plf'); if (!f2) return; bindArea(f2); f2.addEventListener('submit', e => e.preventDefault()); f2.querySelector('[name=start]').addEventListener('change', e => { f2.querySelector('[name=season]').value = seasonNow(new Date(e.target.value + 'T00:00:00')); }); };
  $('#sheet-inner').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'close') { closeSheet(); return; }
    if (b.dataset.go) { const di = curDi, back = $('.pl-sheet') ? () => showDay(di) : null; openDetail(b.dataset.go); S.returnTo = back; return; }   // 일정에서 상세 → 닫으면 일정으로
    if (b.dataset.act === 'findnew') {
      const o = anchor || (area !== 'all' && SI_CENTER[area] ? { lat: SI_CENTER[area][0], lng: SI_CENTER[area][1] } : null) || (base && hasCoord(base) ? base : null);
      const list = $('#pl-newl'); if (!o) { list.innerHTML = '<div class="help">숙소나 목적지를 먼저 정해주세요</div>'; return; }
      list.innerHTML = skelHtml('근처 관광지 찾는 중…', cc === 'KR' ? '카카오' : '구글', 0);
      const hits = await findAttractions(o, radiusKm * 1000, cc);
      S.plNew = hits;
      list.innerHTML = hits.length ? hits.map((h, i) => `<div class="rc-row nb"><div class="m"><b>${esc(h.name)}</b><p class="cap">${esc([h.cat, h.km != null ? (anchor ? '숙소에서 ' : '') + fmtKm(h.km) + 'km' : '', h.rating ? 'G' + h.rating : ''].filter(Boolean).join(' · '))}</p></div><button type="button" class="chip" data-addnew="${i}">+ 추가</button></div>`).join('')
        : `<div class="help">${cc === 'KR' ? (window.kakao?.maps?.services ? '반경 안 관광지 없음' : '카카오 지도 키가 연결돼야 찾을 수 있어요 (설정 › 카카오 JavaScript 키)') : (googleKey() ? '반경 안 관광지 없음' : '설정에서 구글 Places 키를 넣으면 찾을 수 있어요')}</div>`;
      return;
    }
    if (b.dataset.addnew != null) {                               // 새 후보 → 휴양지로 등록 + 선택
      const h = S.plNew?.[+b.dataset.addnew]; if (!h) return;
      let p = S.db.places.find(x => x.name.replace(/\s/g, '') === h.name.replace(/\s/g, ''));
      if (!p) { p = { id: uid(), type: 'spot', country: cc, region, name: h.name, lat: h.lat, lng: h.lng, address: h.address || null, si: area !== 'all' ? area : null, do: null, seasons: [], tags: [], rating: 0, visits: 0, visitLog: [], wish: false, naver: {}, kakao: h.src === '카카오' ? { url: h.url } : {}, google: h.src === '구글' ? { url: h.url, rating: h.rating, reviews: h.reviews } : undefined, src: h.src }; S.db.places.push(p); markDirty(); }
      if (!$(`#pick input[value="${p.id}"]`)) $('#pick').insertAdjacentHTML('afterbegin', `<label class="pick-row"><input type="checkbox" value="${p.id}" checked><span class="pick-main"><b>${esc(p.name)}</b> <span class="badge">새 후보</span><span class="sub">${esc([h.cat, h.km != null ? fmtKm(h.km) + 'km' : ''].filter(Boolean).join(' · '))}</span></span></label>`);
      else $(`#pick input[value="${p.id}"]`).checked = true;
      b.textContent = '추가됨 ✓'; b.disabled = true; return;
    }
    if (b.dataset.act === 'build') {
      const d = Object.fromEntries(new FormData($('#plf')));
      let ids = $$('#pick input:checked').map(i => i.value);
      if (!ids.length) {                                          // 미선택 → 추천 상위 자동 (없으면 새 후보 찾기)
        const want = Math.max(1, (+d.days || 1) * (+d.maxSpots || 3));
        const cand = $$('#pick input').map(i => placeById(i.value)).filter(Boolean).map(withCoord);
        const auto = []; if (cand.length) { let cur = cand[0]; auto.push(cur.id);                     // 1순위 + 그 근처(40km)부터 이어 붙임 → 하루에 서로 가까운 곳끼리
          while (auto.length < want) { const nx = cand.filter(p => !auto.includes(p.id) && hasCoord(p)).map(p => [haversine(cur, p), p]).sort((a, b) => a[0] - b[0])[0]; if (!nx || nx[0] > 40 * Math.max(1, (+d.days || 1) - 0.5)) break; auto.push(nx[1].id); cur = nx[1]; } }
        if (!auto.length) { toast('등록된 휴양지가 없어요 — 새 후보를 찾는 중'); $('#plf [data-act=findnew]')?.click(); return; }
        ids = auto; auto.forEach(id => { const cb = $(`#pick input[value="${id}"]`); if (cb) cb.checked = true; }); toast(`선택이 없어 추천 ${auto.length}곳으로 만들었어요`);
      }
      cfg = { title: d.title.trim(), start: d.start, days: +d.days || 1, season: d.season, base, startMin: toMin(d.startT) ?? 540, endMin: toMin(d.endT) ?? 1200, maxSpots: +d.maxSpots, hopKm: 40, breakfast: !!d.breakfast, rest: !!d.rest, lodging: (+d.days > 1 ? d.lodging : 'return'), spots: ids.map(placeById), autoFill: !!d.autoFill, saveLodge: !!d.saveLodge, mealKm: +d.mealKm || 3, area, lodge, radiusKm, extra: $$('#pick input').map(i => i.value).filter(id => !ids.includes(id)).map(placeById).filter(Boolean) };
      tried.clear(); cfg.dayOrders = prefill.dayOrders || {}; cfg.skipMeals = []; cfg.candPick = prefill.candPick || {}; cfg.stayOverride = prefill.stayOverride || {}; cfg.forceMeals = prefill.forceMeals || {}; plan = buildPlan(cfg); showDay(0);
    }
    if (b.dataset.act === 'plan-back') { showForm(); return; }
    if (b.dataset.act === 'jjsim' && plan) { simJJ({ title: '여행 계획 미리보기', back: 'plan', L: planStops(plan) }); return; }
    if (b.dataset.act === 'plan-prev') { const di = +b.dataset.di; if (di === 0) showForm(); else showDay(di - 1); return; }
    if (b.dataset.act === 'plan-next') { showDay(+b.dataset.di + 1); return; }
    if (b.dataset.act === 'replan') { const di = +b.dataset.di; delete cfg.dayOrders[di]; plan = buildPlan(cfg); showDay(di); return; }
    if (b.dataset.swap != null) {                               // 식사 바꾸기: 후보 3곳 중 고르기
      const idx = +b.dataset.swap, it = plan.days[curDi].items[idx]; const row = b.closest('.pl-row'); if (!it || !row) return;
      if (row.nextElementSibling?.classList.contains('pl-cands')) { row.nextElementSibling.remove(); return; }
      const near = it.near || (it.place_id && placeById(it.place_id)) || plan.days[curDi].items.slice(0, idx).reverse().map(x => x.to || (x.place_id && placeById(x.place_id))).find(x => x && hasCoord(withCoord(x)));   /* 위치 없는 칸은 직전 장소 기준 (집 기준 X) */ const ctx2 = { season: cfg.season, family: famProfile(), country: cfg.base.country, mode: 'plan', allowApprox: true, origin: near ? withCoord(near) : cfg.base };
      const cands = recommendFromDb(ctx2, 30).filter(x => x.place.id !== it.place_id && x.km != null && (x.km <= (cfg.mealKm || 3) * 1.5 || (isFamous(x.place) && x.km <= Math.max((cfg.mealKm || 3) * 3, 10)))).slice(0, 3);   // 식당 반경 안 위주
      row.insertAdjacentHTML('afterend', `<div class="pl-cands">${cands.map(x => `<button class="rc-row" data-pick-meal="${x.place.id}" data-slot="${esc(it.slot || '')}">${thumbHtml(x.place, 'tile')}<div class="m"><b>${esc(x.place.name)}</b><p class="cap">${esc([cuisineOf(x.place)[0], x.km != null ? (x.approx && x.km < 0.5 ? '같은 지역' : fmtKm(x.km) + 'km') : areaOf(x.place), x.reasons.filter(r => !/km$/.test(r))[0]].filter(Boolean).join(' · '))}</p></div></button>`).join('') || '<div class="help">근처 등록 식당 없음</div>'}<div class="pl-cnew"><span class="bd" style="background:var(--${cfg.base.country === 'KR' ? 'kakao' : 'google'});color:${cfg.base.country === 'KR' ? 'var(--on-kakao)' : '#fff'}">${cfg.base.country === 'KR' ? '카카오' : '구글'}</span> 근처 새 후보 불러오는 중…</div></div>`);
      const box = row.nextElementSibling; const list = near ? await nearCands(near) : []; S.swapCands = list.filter(c => c.name !== it.place && mealOK(c, it.slot)).slice(0, 5);
      const nb = box.querySelector('.pl-cnew'); if (nb) nb.outerHTML = S.swapCands.length ? S.swapCands.map((c, k) => `<div class="pl-ci"><button class="rc-row" data-pick-cand="${k}" data-slot="${esc(it.slot || '')}"><span class="tile" style="--cat:var(--cat-${CAT_VAR[c.cuisine] || 'etc'})">${esc(CAT_GLYPH[c.cuisine] || '·')}</span><div class="m"><b>${esc(c.name)} <span class="bd" style="background:var(--${c.src === '구글' ? 'google' : 'kakao'});color:${c.src === '구글' ? '#fff' : 'var(--on-kakao)'}">${esc(c.src)}</span></b><p class="cap">${c.google?.rating ? `<span class="g-rt">★${c.google.rating}</span> <span class="g-n">(${(c.google.reviews || 0).toLocaleString()})</span> · ` : ''}${esc([catShort(c.category) || c.cuisine, c.km != null ? fmtKm(c.km) + 'km' : ''].filter(Boolean).join(' · '))}</p></div></button>${c.url ? `<a class="c-map" href="${esc(c.url)}" target="_blank" rel="noopener" title="카카오맵에서 별점·리뷰 보기">카카오맵 ↗</a>` : ''}</div>`).join('') : `<div class="help">${cfg.base.country === 'KR' ? (window.kakao?.maps?.services ? '근처 새 후보 없음' : '카카오 키 연결 시 근처 식당 추천') : '구글 키 연결 시 근처 식당 추천'}</div>`;
      return; }
    if (b.dataset.spswap != null) {                               // 11/08 휴양지 바꾸기 · 빈 오후 추천: 저장한 휴양지(가까운 순) + 근처 새 관광지
      const idx = +b.dataset.spswap, day = plan.days[curDi], it = day.items[idx], row = b.closest('.pl-row'); if (!it || !row) return;
      if (row.nextElementSibling?.classList.contains('pl-cands')) { row.nextElementSibling.remove(); return; }
      const near = it.near || day.items.slice(0, idx).reverse().map(x => x.to || (x.place_id && placeById(x.place_id))).find(x => x && hasCoord(withCoord(x))) || cfg.base, o = withCoord(near);
      const inPlan = new Set(plan.days.flatMap(d => d.items).map(x => x.place_id).filter(Boolean));
      const saved = S.db.places.filter(p => p.type === 'spot' && (p.country || 'KR') === (cfg.base.country || 'KR') && !inPlan.has(p.id) && !(cfg.dropped || []).includes(p.id)).map(withCoord).filter(hasCoord).map(p => ({ p, km: haversine(o, p) })).filter(x => x.km <= Math.max(25, cfg.radiusKm || 0)).sort((a, b) => a.km - b.km).slice(0, 4);
      S.spSaved = saved.map(x => x.p);
      row.insertAdjacentHTML('afterend', `<div class="pl-cands"><p class="cap3" style="margin:4px 0">저장한 휴양지 · 가까운 순</p>${saved.map((x, k) => `<button class="rc-row" data-pick-spot="${k}" data-idx="${idx}">${thumbHtml(x.p, 'tile')}<div class="m"><b>${esc(x.p.name)}</b><p class="cap">${esc([kindLabel(x.p), fmtKm(x.km) + 'km', x.p.tags?.[0] ? '#' + x.p.tags[0] : ''].filter(Boolean).join(' · '))}</p></div></button>`).join('') || '<div class="help">근처 저장 휴양지 없음</div>'}<p class="cap3" style="margin:8px 0 4px">근처 새 관광지</p><div class="pl-snew"><div class="help">찾는 중…</div></div></div>`);
      const box = row.nextElementSibling; let hits = []; try { hits = await findAttractions(o, 20000, cfg.base.country || 'KR'); } catch {}
      hits = hits.filter(h => !inPlan.has('tmp_' + h.name.replace(/\s/g, '').slice(0, 20))).slice(0, 5); S.spNew = hits;
      const nb = box.querySelector('.pl-snew'); if (nb) nb.outerHTML = hits.length ? hits.map((h, k) => `<button class="rc-row" data-pick-nspot="${k}" data-idx="${idx}"><span class="tile" style="--cat:var(--cat-spot)">◎</span><div class="m"><b>${esc(h.name)} <span class="bd" style="background:var(--${h.src === '구글' ? 'google' : 'kakao'});color:${h.src === '구글' ? '#fff' : 'var(--on-kakao)'}">${esc(h.src || '')}</span></b><p class="cap">${esc([h.cat, h.km != null ? fmtKm(h.km) + 'km' : '', h.rating ? 'G' + h.rating : ''].filter(Boolean).join(' · '))}</p></div></button>`).join('') : `<div class="help">${(cfg.base.country || 'KR') === 'KR' ? (window.kakao?.maps?.services ? '근처 새 관광지 없음' : '카카오 지도 키 연결 시 근처 관광지 추천') : '구글 키 연결 시 근처 관광지 추천'}</div>`;
      return; }
    if (b.dataset.pickSpot != null || b.dataset.pickNspot != null) {
      let np; if (b.dataset.pickSpot != null) np = (S.spSaved || [])[+b.dataset.pickSpot];
      else { const h = (S.spNew || [])[+b.dataset.pickNspot]; if (!h) return; S.tmpPlaces ||= new Map(); const id = 'tmp_' + h.name.replace(/\s/g, '').slice(0, 20);
        if (!S.tmpPlaces.has(id)) S.tmpPlaces.set(id, { id, type: 'spot', country: cfg.base.country || 'KR', region: cfg.base.country === 'KR' ? 'domestic' : (cfg.area || 'c:'), name: h.name, lat: h.lat, lng: h.lng, address: h.address || null, si: cfg.area && cfg.area !== 'all' ? cfg.area : null, do: null, seasons: [], tags: [], rating: 0, visits: 0, visitLog: [], wish: false, naver: {}, kakao: h.url ? { url: h.url } : {}, src: h.src, tmp: true });
        np = S.tmpPlaces.get(id); }
      if (!np) return; const idx = +b.dataset.idx, day = plan.days[curDi], it = day.items[idx]; const ids = day.items.filter(x => x.kind === 'spot' && x.place_id).map(x => x.place_id);
      const old = it.place_id; if (old) { const k = ids.indexOf(old); if (k >= 0) ids[k] = np.id; cfg.dropped = [...new Set([...(cfg.dropped || []), old])]; cfg.spots = cfg.spots.filter(x => x.id !== old); cfg.extra = (cfg.extra || []).filter(x => x.id !== old); }   // 마음에 안 든 곳은 다른 날로도 안 넘어가게
      else ids.push(np.id);
      if (!cfg.spots.some(x => x.id === np.id)) cfg.spots = [...cfg.spots, np];
      cfg.dayOrders[curDi] = [...new Set(ids)]; plan = buildPlan(cfg); showDay(curDi); toast((old ? '휴양지 변경 · ' : '추가 · ') + np.name); return; }
    if (b.dataset.pickMeal) { cfg.forceMeals[b.dataset.slot] = b.dataset.pickMeal; if (cfg.candPick) delete cfg.candPick[b.dataset.slot]; plan = buildPlan(cfg); showDay(curDi); toast('식당 변경'); return; }
    if (b.dataset.pickCand != null) { const c = (S.swapCands || [])[+b.dataset.pickCand]; if (!c) return; cfg.candPick ||= {}; cfg.candPick[b.dataset.slot] = c; delete cfg.forceMeals[b.dataset.slot]; plan = buildPlan(cfg); showDay(curDi); toast('식당 변경 · ' + c.name); return; }
    if (b.dataset.stay) { const [id, delta] = b.dataset.stay.split(':'); const p = placeById(id); const cur = cfg.stayOverride[id] ?? stayMin(p); cfg.stayOverride[id] = Math.max(30, cur + +delta); plan = buildPlan(cfg); showDay(curDi); return; }
    if (b.dataset.act === 'refine' && plan) { b.disabled = true; b.textContent = '실경로 조회 중…'; refinePlanRoutes(plan).then(n => { showDay(curDi); toast(n ? `${n}개 구간 실경로 반영` : '실경로 조회 실패 — 키 확인'); }); return; }
    if (b.dataset.act === 'saveplan' && plan) {
      const t = prefill.tripId && S.db.trips.find(x => x.id === prefill.tripId) || { id: 'trip' + uid(''), title: cfg.title, city: cfg.area && cfg.area !== 'all' ? cfg.area : (REGION_LABEL[region] || custom?.name || region), country: base.country, year: +(cfg.start || today()).slice(0, 4), items: [], planned: true };
      t.title = cfg.title; t.year = +(cfg.start || today()).slice(0, 4); t.items = [];
      for (const day of plan.days) for (const it of day.items) if (it.kind !== 'move') t.items.push({ day: day.label, time: it.time, activity: it.activity, place: it.place, note: it.note || null, place_id: it.place_id || null });
        else t.items.push({ day: day.label, time: it.time, activity: it.activity, place: null, note: it.note, place_id: null });
      t.plan = { start: cfg.start, days: cfg.days, maxSpots: cfg.maxSpots, lodging: cfg.lodging, breakfast: cfg.breakfast, rest: cfg.rest, startMin: cfg.startMin, endMin: cfg.endMin, spots: cfg.spots.map(x => x.id), dayOrders: cfg.dayOrders, stayOverride: cfg.stayOverride, forceMeals: cfg.forceMeals, region, area: cfg.area, autoFill: cfg.autoFill, lodge: cfg.lodge, radiusKm: cfg.radiusKm, candPick: cfg.candPick || {}, mealKm: cfg.mealKm, zone, country: cc };   // 플래너로 다시 열기용
      for (const day of plan.days) for (const it of day.items) { const tp = it.place_id && S.tmpPlaces?.get(it.place_id); if (tp && !S.db.places.some(p => p.id === tp.id)) { const np = { ...tp }; delete np.tmp; S.db.places.push(np); } }   // 일정에 쓴 현지 관광지 → 휴양지로 등록
      if (cfg.saveLodge && cfg.lodge && !cfg.lodge.baseId && hasCoord(cfg.lodge)) {     // 숙소 → 거점 목록 (중복 좌표 200m 이내는 재사용)
        let lb = S.db.bases.find(x => hasCoord(x) && haversine(x, cfg.lodge) < 0.2);
        if (!lb) { lb = { id: uid('b'), name: cfg.lodge.name, country: cfg.lodge.country || 'KR', lat: cfg.lodge.lat, lng: cfg.lodge.lng, note: `숙소 · ${cfg.title}`, si: cfg.area !== 'all' ? cfg.area : null, address: cfg.lodge.address || null }; S.db.bases.push(lb); }
        cfg.lodge.baseId = lb.id; t.plan.lodge = cfg.lodge;
      }
      if (!S.db.trips.includes(t)) S.db.trips.push(t); markDirty(); closeSheet(); S.trip = t; S.tripDay = 0; showView('trips'); renderTrips(); toast(prefill.tripId ? '일정 수정 저장' : '일정 저장 — 여행 탭');
    }
  };
}
function renderPlan(plan, cfg, di = 0) {                        // 시안 08c: 자동 동선 · D{n} (지도 + 추천 순서 + 저장)
  const d = plan.days[di]; const n = plan.days.length;
  const stops = d.items.filter(it => it.kind !== 'move' && it.kind !== 'base');
  const colorOfIt = it => { const p = it.place_id && placeById(it.place_id); return it.kind === 'meal' ? (p ? catColor(p) : 'var(--cat-seafood)') : 'var(--cat-spot)'; };
  const tagsOf = it => { const p = it.place_id && placeById(it.place_id); return p?.tags?.length ? ' · #' + p.tags[0] : ''; };
  let k = 0;
  const rows = d.items.map((it, i) => {
    if (it.kind === 'move') return `<div class="pl-mv">차 ${it.min}분${it.km ? ` · ${fmtKm(it.km)}km` : ''}</div>`;
    if (it.kind === 'base') {                                    // 집·숙소도 일정 줄로 (시간 포함)
      const lodgeRow = /숙소/.test(it.activity); const home = /귀가|^출발$/.test(it.activity) && !lodgeRow;
      const late = /귀가|복귀/.test(it.activity) && toMin(it.time) > cfg.endMin;
      return `<div class="pl-row base"><span class="num rk" style="background:${lodgeRow ? 'var(--primary-2)' : 'var(--accent)'};color:${lodgeRow ? '#fff' : '#000'}">${lodgeRow ? '▣' : '⌂'}</span><div style="flex:1;min-width:0"><b>${esc(it.activity)} · ${esc(it.place || (home ? cfg.base.name : '숙소'))}</b><p class="cap">${esc(it.time)}${it.note ? ' · ' + esc(it.note) : ''}${late ? ` · <span style="color:var(--danger)">복귀 목표 ${hhmm(cfg.endMin)} 초과</span>` : /귀가|복귀/.test(it.activity) ? ` · 목표 ${hhmm(cfg.endMin)}` : ''}</p></div></div>`;
    }
    if (it.kind === 'rest') return `<div class="pl-row rest"><span class="num rk" style="background:var(--text-3)">☾</span><div style="flex:1"><b>${esc(it.activity)}</b><p class="cap">${esc(it.time)} · 1시간 30분</p></div></div>`;
    const isMeal = it.kind === 'meal'; if (!isMeal) k++; const p = it.place_id && placeById(it.place_id); const apx = p && !hasCoord(p) ? '<span class="apx">대략</span>' : '';
    const dur = it.note && /h$/.test(it.note) ? it.note.replace(/(\d+(?:\.\d+)?)h/, (m, h) => `${+h >= 1 ? Math.floor(+h) + '시간' : ''}${Math.round((+h % 1) * 60) ? ' ' + Math.round((+h % 1) * 60) + '분' : ''}`.trim()) : (isMeal ? '1시간 20분' : '');
    return `<div class="pl-row${isMeal ? ' meal' : ''}" data-idx="${i}" ${!isMeal && it.place_id ? 'draggable="true"' : ''}><span class="num rk${isMeal ? ' ml' : ''}" style="background:${colorOfIt(it)}">${isMeal ? '🍴' : k}</span><div style="flex:1;min-width:0"><b>${isMeal ? `${esc(it.activity)} · ${p ? `<button type="button" class="pl-go" data-go="${p.id}">${esc(p.name)}</button>` : it.cand ? (it.cand.url ? `<a class="pl-go" href="${esc(it.cand.url)}" target="_blank" rel="noopener">${esc(it.cand.name)} ↗</a>` : esc(it.cand.name)) : '자동 추천'}` : p ? `<button type="button" class="pl-go" data-go="${p.id}">${esc(it.activity)}</button>` : esc(it.activity)}${apx}</b><p class="cap">${esc(it.time)}${dur ? ' · ' + dur : ''}${isMeal ? (p ? ` · ${esc(cuisineOf(p)[0] || '')}${it.note ? ' · ' + esc((apx && /^0\.\dkm$|^0km$/.test(it.note.split(' · ')[0])) ? '같은 지역' : it.note.split(' · ')[0]) : ''}` : ' · ' + esc(it.note || '')) : esc(tagsOf(it))}</p></div>${isMeal ? `<button class="chip" data-swap="${i}">바꾸기</button>` : (it.place_id ? `<span class="stayctl"><button data-stay="${it.place_id}:-30">−</button><button data-stay="${it.place_id}:30">＋</button></span><button class="chip" data-spswap="${i}">바꾸기</button><span class="cap3 grip">≡</span>` : it.free ? `<button class="chip" data-spswap="${i}">추천</button>` : '')}</div>`;   /* 11/08 휴양지도 바꾸기(재추천) */
  }).join('');
  return `<div class="pl-hd"><button class="back" data-act="plan-back">‹</button><b>자동 동선 · D${di + 1}</b><span class="cap">${di + 1} / ${n}</span></div>
    <div class="pl-prog">${plan.days.map((x, i) => `<span class="${i <= di ? 'on' : ''}"></span>`).join('')}</div>
    <div class="pl-map" id="pl-map"><span class="pl-sum">총 ${d.totalKm}km · 이동 ${minText(d.totalMin)}${d.over ? ` · <b style="color:var(--danger)">⚠ 빠듯 · 복귀 예상 ${hhmm(d.endT)}</b>` : ''}</span></div>
    <div class="pl-list"><div class="pl-lh"><b>추천 순서 <span class="cap">${esc(d.label)}</span></b><button class="lnk" data-act="replan" data-di="${di}">↻ 다시 짜기</button></div><button class="jj-sim" data-act="jjsim">▶ 준준지도로 일정 미리보기</button>${rows}
      ${di === n - 1 && plan.leftover.length ? `<div class="help" style="margin-top:8px">못 넣은 곳: ${plan.leftover.map(s => esc(s.name)).join(', ')} — ${cfg.spots.length > cfg.maxSpots * cfg.days ? `하루 최대 ${cfg.maxSpots}곳 × ${cfg.days}일 = ${cfg.maxSpots * cfg.days}곳까지 · 하루 최대나 일수를 늘려 주세요` : '같은 날에 넣기엔 너무 멀어요 · 일수를 늘려 주세요'}</div>` : ''}
      ${cfg.base.country === 'KR' ? `<button class="chip" style="margin-top:10px" data-act="refine" ${kakaoRestKey() ? '' : 'disabled title="설정에서 카카오 REST 키 입력"'}>실경로로 시간 보정</button>` : ''}</div>
    <div class="pl-foot"><button class="btn-line" data-act="plan-prev" data-di="${di}">이전</button><button class="btn-pri" data-act="${di === n - 1 ? 'saveplan' : 'plan-next'}" data-di="${di}">${di === n - 1 ? '일정으로 저장' : `D${di + 1} 확인 · 다음`}</button></div>`;
}
function drawDetailMap(p, path) {                               // 상세 작은 지도 (시안 외 추가): 거점 → 장소, 실경로 있으면 경로선
  const el = $('#d-map'); if (!el || !window.L || !hasCoord(p)) return;
  if (S.dMap) { try { S.dMap.remove(); } catch {} S.dMap = null; }
  const b = baseFor(p); const m = L.map(el, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false });
  L.tileLayer(tileUrl(), { maxZoom: 18 }).addTo(m);
  const pts = [[p.lat, p.lng]];
  if (b && hasCoord(b) && haversine(b, p) < 600) {                // 너무 멀면(해외↔국내) 장소만
    pts.push([b.lat, b.lng]);
    L.polyline(path?.length ? path : [[b.lat, b.lng], [p.lat, p.lng]], { color: cssv('--primary', '#024968'), weight: path?.length ? 4 : 2.5, opacity: .85, dashArray: path?.length ? null : '6 6' }).addTo(m);
    L.marker([b.lat, b.lng], { icon: L.divIcon({ className: '', html: '<span class="pl-pin" style="background:var(--accent);color:#000">⌂</span>', iconSize: [26, 26], iconAnchor: [13, 13] }) }).addTo(m);
  }
  L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', html: `<span class="pl-pin" style="background:${catColor(p)}">${esc(catGlyph(p))}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }) }).addTo(m);
  if (pts.length > 1) m.fitBounds(pts, { padding: [26, 26], maxZoom: 14, animate: false }); else m.setView(pts[0], 14, { animate: false });
  S.dMap = m; setTimeout(() => { if (S.dMap === m && m._container?.isConnected) m.invalidateSize(false); }, 60);
  el.onclick = () => { closeSheet(); showView('map'); map.setView([p.lat, p.lng], 14); selectOnMap(p.id); };
}
function drawPlanMap(plan, di) {                                  // 동선 미니 지도 (Leaflet)
  const el = $('#pl-map'); if (!el || !window.L) return;
  const d = plan.days[di]; const pts = []; const marks = [];
  let k = 0;
  for (const it of d.items) { const p = it.kind === 'base' ? (it.place_id ? placeById(it.place_id) : null) : (it.place_id && placeById(it.place_id)); const c = p && approxCoord(p) ? approxCoord(p) : it.cand && hasCoord(it.cand) ? it.cand : it.kind === 'base' ? (plan.lodge && /숙소/.test(it.activity) ? plan.lodge : hasCoord(plan.home || S.base || {}) ? (plan.home || S.base) : null) : null; if (!c) continue; if (it.kind !== 'move') { pts.push([c.lat, c.lng]); if (it.kind !== 'base') { if (it.kind !== 'meal') k++; marks.push({ ll: [c.lat, c.lng], n: it.kind === 'meal' ? '🍴' : k, color: it.kind === 'meal' ? (p ? catColor(p) : it.cand ? `var(--cat-${CAT_VAR[it.cand.cuisine] || 'etc'})` : 'var(--cat-seafood)') : 'var(--cat-spot)' }); } else marks.push({ ll: [c.lat, c.lng], n: /숙소/.test(it.activity) ? '▣' : '⌂', color: /숙소/.test(it.activity) ? 'var(--primary-2)' : 'var(--pin)', base: !/숙소/.test(it.activity) }); } }
  if (S.plMap) { try { S.plMap.remove(); } catch {} S.plMap = null; }
  if (pts.length < 1) { el.insertAdjacentHTML('beforeend', '<div class="help" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">좌표 있는 일정이 없어 지도를 못 그립니다</div>'); return; }
  const m = L.map(el, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false });
  L.tileLayer(tileUrl(), { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
  const path = (S.planPaths && S.planPaths[di]) || pts;
  L.polyline(path, { color: cssv('--primary', '#024968'), weight: 4, lineCap: 'round' }).addTo(m);
  for (const mk of marks) L.marker(mk.ll, { icon: L.divIcon({ className: '', html: `<span class="pl-pin" style="background:${mk.color};${mk.base ? 'color:#000' : ''}">${mk.n}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }) }).addTo(m);
  m.fitBounds(pts, { padding: [28, 28], maxZoom: 13, animate: false }); S.plMap = m; setTimeout(() => { if (S.plMap === m && m._container?.isConnected) m.invalidateSize(false); }, 50);
}
/* ---------------- 실경로 (카카오모빌리티 REST) ----------------
 * 키는 이 기기 브라우저에만 저장 (공개 저장소 db.json에 넣지 않음). 결과는 30일 캐시.
 */
function kakaoRestKey() { return LS.get('kakaoRest', ''); }
function googleKey() { return LS.get('googleKey', ''); }
async function kakaoRoute(a, b, withPath = false) {
  const key = kakaoRestKey(); if (!key || !a || !b || a.lat == null || b.lat == null) return null;
  const ck = [a.lat, a.lng, b.lat, b.lng].map(x => (+x).toFixed(4)).join(',');
  const cache = LS.get('routes', {});
  if (!withPath && cache[ck] && Date.now() - cache[ck].t < 30 * 864e5) return cache[ck];
  try {
    const r = await fetch(`https://apis-navi.kakaomobility.com/v1/directions?origin=${a.lng},${a.lat}&destination=${b.lng},${b.lat}&priority=RECOMMEND`, { headers: { Authorization: 'KakaoAK ' + key } });
    if (!r.ok) return null;
    const j = await r.json(); const rt = j.routes?.[0];
    if (!rt || rt.result_code !== 0) return null;
    const out = { km: rt.summary.distance / 1000, min: Math.round(rt.summary.duration / 60), toll: rt.summary.fare?.toll || 0, t: Date.now() };
    cache[ck] = out;
    const keys = Object.keys(cache); if (keys.length > 400) keys.sort((x, y) => cache[x].t - cache[y].t).slice(0, 100).forEach(k => delete cache[k]);
    LS.set('routes', cache);
    if (withPath) { const pts = []; for (const s of rt.sections || []) for (const rd of s.roads || []) for (let i = 0; i < rd.vertexes.length; i += 2) pts.push([rd.vertexes[i + 1], rd.vertexes[i]]); return { ...out, path: pts }; }
    return out;
  } catch { return null; }
}
function drawRoute(path) {
  if (S.routeLine) { map.removeLayer(S.routeLine); S.routeLine = null; }
  if (path?.length) S.routeLine = L.polyline(path, { color: '#2f6f8f', weight: 5, opacity: .75 }).addTo(map);
}
/* 상세 거리 박스를 실경로로 교체 */
async function refineDetailRoute(p) {
  const b = baseFor(p); if (!b || !hasCoord(p) || p.country !== 'KR' || b.country !== 'KR' || !kakaoRestKey()) return;
  const r = await kakaoRoute(b, p, true); if (!r || S.sel !== p.id) return;
  const box = $('.distbox'); if (!box) return;
  box.children[1].innerHTML = `<small>도로</small><b>${fmtKm(r.km)}<small>km</small></b>`;
  box.children[2].innerHTML = `<small>소요</small><b class="t">${minText(r.min).replace(/(\d+)(시간|분)/g, '$1<small>$2</small>')}</b>`;
  box.classList.add('real'); const cap = box.nextElementSibling; if (cap?.classList.contains('dist-cap')) cap.textContent = `${b.name} 출발 · 카카오 실경로${r.toll ? ` · 통행료 ${r.toll.toLocaleString()}원` : ''}`;
  drawRoute(r.path); drawDetailMap(p, r.path);
}
/* 플래너 이동 구간 실경로 보정: 이후 일정 시각을 차이만큼 밀고 당김 */
async function refinePlanRoutes(plan) {
  let n = 0;
  for (const day of plan.days) {
    let delta = 0, km = 0, mv = 0;
    for (const it of day.items) {
      if (delta) { const m = toMin(it.time); if (m != null) it.time = hhmm(m + delta); }
      if (it.kind === 'move' && it.from && it.to) {
        const r = await kakaoRoute(it.from, it.to);
        if (r) { delta += r.min - it.min; it.min = r.min; it.km = r.km; it.note = `약 ${r.min}분 (${fmtKm(r.km)}km · 실경로${r.toll ? ` · 통행료 ${r.toll.toLocaleString()}원` : ''})`; n++; }
      }
      if (it.kind === 'move') { km += it.km || 0; mv += it.min || 0; }
    }
    day.totalKm = Math.round(km); day.totalMin = mv;
  }
  return n;
}

/* ---------------- 구글 Places (New) — 해외 검색·추천·주차 ----------------
 * 키: Google Cloud → Places API (New) 사용 설정 → API 키(HTTP 리퍼러 제한). 이 기기에만 저장.
 */
const G_MASK = 'places.id,places.displayName,places.location,places.rating,places.userRatingCount,places.formattedAddress,places.googleMapsUri,places.primaryType,places.primaryTypeDisplayName,places.regularOpeningHours.weekdayDescriptions';
async function gPlaces(path, body) {
  const key = googleKey(); if (!key) return null;
  const r = await fetch('https://places.googleapis.com/v1/places:' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': G_MASK }, body: JSON.stringify({ languageCode: 'ko', ...body }) });
  if (!r.ok) { const t = await r.text(); throw new Error('Google ' + r.status + ' ' + t.slice(0, 120)); }
  return (await r.json()).places || [];
}
function gHit(g, origin) {
  const lat = g.location?.latitude, lng = g.location?.longitude;
  return { name: g.displayName?.text || '', lat, lng, address: g.formattedAddress, url: g.googleMapsUri, rating: g.rating, reviews: g.userRatingCount, type: g.primaryTypeDisplayName?.text || g.primaryType || '', hours: g.regularOpeningHours?.weekdayDescriptions || null, src: '구글', dist: origin ? haversine(origin, { lat, lng }) * 1000 : null };
}
async function googleSearch(q, origin) {
  try { const res = await gPlaces('searchText', { textQuery: q, maxResultCount: 6, ...(origin ? { locationBias: { circle: { center: { latitude: origin.lat, longitude: origin.lng }, radius: 30000 } } } : {}) }); return (res || []).map(g => gHit(g)); }
  catch (e) { console.warn(e); return []; }
}
async function googleNearby(origin, types, radius, rank = 'POPULARITY', max = 20) {
  try { const res = await gPlaces('searchNearby', { includedTypes: types, maxResultCount: max, rankPreference: rank, locationRestriction: { circle: { center: { latitude: origin.lat, longitude: origin.lng }, radius } } }); return (res || []).map(g => gHit(g, origin)); }
  catch (e) { console.warn(e); toast('구글 검색 실패: ' + e.message.slice(0, 60), 3500); return []; }
}
const G_CUISINE = [[/korean/i, '한식'], [/seafood/i, '해산물'], [/vietnam|pho/i, '쌀국수'], [/barbecue|bbq/i, 'BBQ'], [/cafe|coffee/i, '카페'], [/japanese|sushi|ramen/i, '기타'], [/chinese/i, '기타']];
async function recommendNearbyGoogle(origin, ctx, radius = 3000) {
  if (!googleKey() || !origin || !hasCoord(origin)) return [];
  const known = new Set(S.db.places.map(p => p.google?.url).filter(Boolean));
  const knownNames = new Set(S.db.places.map(p => p.name.replace(/\s/g, '').toLowerCase()));
  const fam = ctx.family || famProfile();
  const hits = await googleNearby(origin, ['restaurant'], radius);
  return hits.filter(h => !known.has(h.url) && ![...knownNames].some(n => n.includes(h.name.replace(/\s/g, '').toLowerCase()))).map(h => {
    const km = h.dist / 1000; const [ds, dl] = distScore(km); let s = ds; const reasons = [dl, h.type].filter(Boolean);
    if (h.rating) { const v = Math.round((h.rating - 4) * 8); s += v; reasons.push(`G${h.rating}`); }
    if (h.reviews) { s += Math.round(Math.log10(h.reviews + 1) * 3); reasons.push(`리뷰 ${h.reviews.toLocaleString()}`); }
    if (fam.kids && /bar|pub|night/i.test(h.type)) s -= 15;
    if (SEASON_KW[ctx.season]?.test(h.name)) { s += 6; reasons.push(ctx.season + ' 제철'); }
    const cu = (G_CUISINE.find(([re]) => re.test(h.type)) || [null, '현지'])[1];
    return { candidate: { name: h.name, lat: h.lat, lng: h.lng, address: h.address, url: h.url, cuisine: cu, category: h.type, google: { rating: h.rating, reviews: h.reviews, url: h.url } }, score: s, reasons, km };
  }).sort((a, b) => b.score - a.score).slice(0, 8);
}

/* ---------------- 공유 링크 ----------------
 * #p-<장소id> / #t-<여행id> — 받은 사람은 토큰 없이 읽기 전용으로 열림
 */
function shareUrl(kind, id) { return location.origin + location.pathname + '#' + kind + '-' + id; }
async function shareLink(kind, id, title) {
  const url = shareUrl(kind, id), text = `[준준 TRIP] ${title}`;
  if (navigator.share) { try { await navigator.share({ title: text, text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('링크 복사됨 — 카톡에 붙여넣기'); }
  catch { prompt('링크 복사', url); }
}
function handleHash() {
  if (location.hash === '#newbiz') { history.replaceState(null, '', location.pathname + location.search); showView('trips'); openTripForm('biz'); return; }   /* 12/27 준준지도 「아빠의 출장」 → 출장 추가 */
  const m = /^#([ptj])-(.+)$/.exec(location.hash || ''); if (!m) return;
  if (m[1] === 'j') { showView('journal'); return; }
  if (m[1] === 'p' && placeById(m[2])) { const p = placeById(m[2]); if (p.region !== S.region) { S.region = p.region; renderRegionChips(); renderTagChips(); renderList(); } openDetail(m[2]); }
  if (m[1] === 't') { const t = S.db.trips.find(x => x.id === m[2]); if (t) { S.trip = t; S.tripDay = 0; showView('trips'); renderTrips(); focusTrip(); } }
}
function isRO() { return !S.token && !OFFLINE; }
function applyReadOnly() { document.body.classList.toggle('ro', isRO()); }
function roBanner() { return isRO() ? `<div class="ro-banner"><b>⚠</b><div><b>읽기 전용</b> · 기록·저장이 꺼져 있어요</div><button data-act="ro-token">토큰 넣기</button></div>` : ''; }   // 시안 11d
function goToken() { closeSheet(); closeMenu(); showView('settings'); openKeySheet('gh'); }

/* ---------------- 엑셀 내보내기 (원본 양식) ---------------- */
function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/exceljs.min.js'; s.onload = res; s.onerror = () => rej(new Error('ExcelJS 로드 실패')); document.head.appendChild(s); });
}
const XL = {
  font: { name: '맑은 고딕', size: 10 },
  hdrFill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDEBF7' } },
  tripFill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEECE1' } },
  thin: { style: 'thin', color: { argb: 'FFBFBFBF' } }, med: { style: 'medium' },
};
function xlHeader(ws, cells, fill) {
  for (const [addr, v] of cells) { const c = ws.getCell(addr); c.value = v; c.font = { ...XL.font, bold: true }; c.fill = fill; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = { top: XL.med, bottom: XL.med, left: XL.thin, right: XL.thin }; }
}
function xlBody(ws, fromRow, toRow, fromCol, toCol, centerCols = []) {
  for (let r = fromRow; r <= toRow; r++) for (let c = fromCol; c <= toCol; c++) {
    const cell = ws.getCell(r, c); cell.font = XL.font; cell.border = { top: XL.thin, bottom: XL.thin, left: XL.thin, right: XL.thin };
    cell.alignment = { vertical: 'middle', wrapText: true, horizontal: centerCols.includes(c) ? 'center' : undefined };
  }
}
function sheetName(name, used) { let n = name.replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31).trim(); let k = 2; while (used.has(n)) n = name.slice(0, 28) + ' ' + k++; used.add(n); return n; }

function xlOverall(wb, used) {
  const ws = wb.addWorksheet(sheetName('Overall', used), { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.columns = [0.9, 9.6, 9, 9, 17.9, 12.1, 13.2, 5.6, 5.6, 5.6, 5.6, 14.8, 14.8, 14.8, 14.8, 14.8, 27.9, 25.1, 20, 9].map(w => ({ width: w }));
  ws.getCell('B1').value = '■ 계절별 가족 휴양지LIST'; ws.getCell('B1').font = { ...XL.font, size: 14, bold: true };
  ['B3:B4', 'C3:D3', 'E3:E4', 'F3:F4', 'G3:G4', 'H3:K3', 'L3:P3', 'Q3:Q4', 'R3:R4', 'S3:S4', 'T3:T4'].forEach(m => ws.mergeCells(m));
  xlHeader(ws, [['B3', '추천도'], ['C3', '지역'], ['C4', '도'], ['D4', '시, 군'], ['E3', '여행지'], ['F3', '거리\nFrom Home'], ['G3', '추천숙박'], ['H3', '추천 계절'], ['H4', '봄'], ['I4', '여름'], ['J4', '가을'], ['K4', '겨울'],
    ['L3', '추천 식당'], ['L4', '한식'], ['M4', '중식'], ['N4', '일식'], ['O4', '양식'], ['P4', '그 외'], ['Q3', '여행지 설명'], ['R3', '장점'], ['S3', '단점'], ['T3', '방문이력']], XL.hdrFill);
  ws.getRow(3).height = 20; ws.getRow(4).height = 18;
  const home = S.db.bases.find(b => b.id === 'b_home');
  const spots = S.db.places.filter(p => p.type === 'spot' && p.country === 'KR');
  let r = 5;
  for (const s of spots) {
    const rests = S.db.places.filter(x => x.type === 'restaurant' && x.spot_id === s.id);
    const by = cu => rests.filter(x => (cuisineOf(x)[0] || '기타') === cu).map(x => x.name).join('\n') || null;
    const dist = s.dist_home_km ?? (home && hasCoord(s) ? Math.round(haversine(home, s) * 1.3) : null);
    const row = ws.getRow(r);
    row.values = [null, s.rating ? starsTxt(s.rating) + ` ${s.rating}` : '-', s.do === '서울' ? null : s.do, s.si, s.name, dist, s.lodging || '-',
      ...['봄', '여름', '가을', '겨울'].map(x => (s.seasons || []).includes(x) ? 'O' : null),
      by('한식'), by('중식'), by('일식'), by('양식'), [by('기타'), s.note].filter(Boolean).join('\n') || null, s.desc, s.pros, s.cons, s.visits || 0];
    r++;
  }
  xlBody(ws, 5, r - 1, 2, 20, [2, 3, 4, 6, 7, 8, 9, 10, 11, 20]);
  for (let i = 5; i < r; i++) ws.getCell(i, 2).font = { ...XL.font, color: { argb: 'FFC00000' } };
}
function xlRegion(wb, used, region) {
  const list = S.db.places.filter(p => p.region === region && p.type === 'restaurant'); if (!list.length) return;
  const label = regionLabel(region), base = S.db.bases.find(b => b.default_for === region);
  const ws = wb.addWorksheet(sheetName(label + ' 식당', used), { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.columns = [0.5, 5.2, 23.9, 4.2, 4.2, 4.2, 4.2, 4.2, 4.2, 4.2, 52.7, 7.9, 7.9, 4.2, 4.2, 4.2, 32.5, 27.1].map(w => ({ width: w }));
  ws.getCell('A1').value = `■ ${label} 구역별 식당 분류표`; ws.getCell('A1').font = { ...XL.font, size: 11, bold: true };
  ['B3:B4', 'C3:C4', 'D3:D4', 'E3:J3', 'K3:K4', 'L3:M3', 'N3:P3', 'Q3:Q4', 'R3:R4'].forEach(m => ws.mergeCells(m));
  const cats = ['현지', '해산물', '쌀국수', 'BBQ', '한식', '기타'];
  xlHeader(ws, [['B3', '지역'], ['C3', '상호명'], ['D3', 'A/C'], ['E3', '분  류'], ...cats.map((c, i) => [String.fromCharCode(69 + i) + '4', c]), ['K3', '주  소'], ['L3', `숙소 기준(${base ? base.name.split(' ')[0] : '-'})`], ['L4', '거리'], ['M4', '소요'], ['N3', '지급방법'], ['N4', '현금'], ['O4', '카드'], ['P4', '이체'], ['Q3', '시그니처 메뉴'], ['R3', '비고']], XL.hdrFill);
  let r = 5;
  for (const p of list) {
    const d = base && hasCoord(p) ? roadEst(haversine(base, p), p.country) : null;
    const cu = cuisineOf(p);
    ws.getRow(r).values = [null, p.zone || p.si || '', p.name, p.ac ? 'O' : null, ...cats.map(c => cu.includes(c) ? 'O' : null), p.address,
      p.dist_base_km ?? (d ? Math.round(d.road * 10) / 10 : null), p.time_base_min ?? (d ? d.min : null),
      ...['현금', '카드', '이체'].map(x => (p.pay || []).includes(x) ? 'O' : null), p.signature, [p.note, p.google?.rating ? `G${p.google.rating}` : ''].filter(Boolean).join(' · ') || null];
    r++;
  }
  xlBody(ws, 5, r - 1, 2, 18, [2, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16]);
}
function xlTrip(wb, used, t) {
  const first = (t.items.find(i => i.day)?.day || '').match(/(\d+)\/(\d+)/);
  const nm = `${String(t.year).slice(-2)}.${first ? first[1] : ''} ${t.city}`;
  const ws = wb.addWorksheet(sheetName(nm, used));
  ws.columns = [1, 9, 8.6, 36, 37.5, 47.5].map(w => ({ width: w }));
  ws.mergeCells('B1:F1'); ws.getCell('B1').value = t.title; ws.getCell('B1').font = { ...XL.font, size: 16, bold: true };
  xlHeader(ws, [['B3', '일 자'], ['C3', '시 간'], ['D3', '일 정'], ['E3', '장 소'], ['F3', '비 고']], XL.tripFill);
  let r = 4, dayStart = 4, cur = null;
  for (const it of t.items) {
    if (it.day !== cur) { if (cur != null && r - 1 > dayStart) ws.mergeCells(dayStart, 2, r - 1, 2); cur = it.day; dayStart = r; ws.getCell(r, 2).value = (it.day || '').replace(' ', '\n'); }
    ws.getCell(r, 3).value = it.time || null; ws.getCell(r, 4).value = it.activity || null; ws.getCell(r, 5).value = it.place || null; ws.getCell(r, 6).value = it.note || null;
    r++;
  }
  if (r - 1 > dayStart) ws.mergeCells(dayStart, 2, r - 1, 2);
  xlBody(ws, 4, r - 1, 2, 6, [2, 3]);
}
async function exportXlsx(opts = {}) {
  toast('엑셀 생성 중…');
  try {
    await loadExcelJS();
    const wb = new ExcelJS.Workbook(); wb.creator = '준준 TRIP'; const used = new Set();
    if (opts.trip) xlTrip(wb, used, opts.trip);
    else {
      xlOverall(wb, used);
      for (const [r] of regionsInDb()) if (r !== 'domestic') xlRegion(wb, used, r);
      for (const t of S.db.trips.slice().sort((a, b) => a.year - b.year)) xlTrip(wb, used, t);
    }
    const buf = await wb.xlsx.writeBuffer();
    const d = new Date(), ymd = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    const name = opts.trip ? `${ymd}_${opts.trip.title}.xlsx` : `${ymd}_준준TRIP_가족휴양지LIST.xlsx`;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = name.replace(/[\\/:*?"<>|]/g, '_');
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('엑셀 저장: ' + a.download, 3000);
  } catch (e) { console.error(e); toast('엑셀 실패: ' + e.message, 4000); }
}


/* ---------------- 대략 좌표 (시·군·구 중심) — 좌표 수집 전 플래너·거리 추정용 ---------------- */
const SI_CENTER = {
  '서울': [37.5665, 126.978], '송파': [37.5145, 127.106], '강동': [37.5301, 127.124], '성동': [37.5634, 127.037], '마포': [37.5663, 126.902], '종로': [37.573, 126.979], '중랑': [37.6063, 127.093], '광진': [37.5385, 127.082], '강남': [37.5172, 127.047], '동대문': [37.5744, 127.04], '성북': [37.5894, 127.017], '동작': [37.5124, 126.94], '구로': [37.4954, 126.887], '용산': [37.5326, 126.99],
  '남양주': [37.636, 127.216], '포천': [37.895, 127.2], '용인': [37.241, 127.178], '안성': [37.008, 127.28], '성남': [37.42, 127.127], '가평': [37.831, 127.51], '파주': [37.76, 126.78], '인천': [37.456, 126.705], '수원': [37.263, 127.029], '이천': [37.272, 127.435], '과천': [37.429, 126.988], '화성': [37.199, 126.831], '하남': [37.539, 127.215], '광주': [37.429, 127.255], '양주': [37.785, 127.046], '의왕': [37.345, 126.968], '구리': [37.594, 127.13], '평택': [36.992, 127.113], '여주': [37.298, 127.637], '강화': [37.747, 126.488], '제물포': [37.47, 126.65],
  '속초': [38.207, 128.592], '평창': [37.37, 128.39], '강릉': [37.752, 128.876], '추천': [37.881, 127.73], '춘천': [37.881, 127.73], '홍천': [37.697, 127.889], '양양': [38.075, 128.619], '고성': [38.38, 128.468], '삼척': [37.45, 129.165],
  '서산': [36.785, 126.45], '부여': [36.276, 126.91], '서천': [36.08, 126.69], '제천': [37.132, 128.191], '사천': [35.004, 128.064], '남해': [34.838, 127.892], '문경': [36.586, 128.187], '청도': [35.647, 128.734], '순천': [34.95, 127.487],
  '제주': [33.499, 126.531], '대구': [35.871, 128.601], '수성': [35.858, 128.63], '동구': [35.887, 128.636], '중구': [35.87, 128.606], '부산': [35.18, 129.075], '남구': [35.136, 129.084], '서구': [35.098, 129.024], '사하': [35.104, 128.975], '동래': [35.205, 129.084], '수영': [35.145, 129.113], '대전': [36.35, 127.385],
};
const KR_AREAS = {                                             // 국내 목적지 (시·군 단위, 광역시는 하나로)
  '광역시': ['서울', '인천', '강화', '옹진', '부산', '대구', '군위', '광주', '대전', '울산', '세종'],
  '경기': ['가평', '고양', '과천', '경기 광주', '구리', '군포', '김포', '남양주', '동두천', '부천', '성남', '수원', '시흥', '안산', '안성', '안양', '양주', '양평', '여주', '연천', '오산', '용인', '의왕', '의정부', '이천', '파주', '평택', '포천', '하남', '화성', '광명'],
  '강원': ['강릉', '강원 고성', '동해', '삼척', '속초', '양구', '양양', '영월', '원주', '인제', '정선', '철원', '춘천', '태백', '평창', '홍천', '화천', '횡성'],
  '충북': ['괴산', '단양', '보은', '영동', '옥천', '음성', '제천', '증평', '진천', '청주', '충주'],
  '충남': ['계룡', '공주', '금산', '논산', '당진', '보령', '부여', '서산', '서천', '아산', '예산', '천안', '청양', '태안', '홍성'],
  '전북': ['고창', '군산', '김제', '남원', '무주', '부안', '순창', '완주', '익산', '임실', '장수', '전주', '정읍', '진안'],
  '전남': ['강진', '고흥', '곡성', '광양', '구례', '나주', '담양', '목포', '무안', '보성', '순천', '신안', '여수', '영광', '영암', '완도', '장성', '장흥', '진도', '함평', '해남', '화순'],
  '경북': ['경산', '경주', '고령', '구미', '김천', '문경', '봉화', '상주', '성주', '안동', '영덕', '영양', '영주', '영천', '예천', '울릉', '울진', '의성', '청도', '청송', '칠곡', '포항'],
  '경남': ['거제', '거창', '경남 고성', '김해', '남해', '밀양', '사천', '산청', '양산', '의령', '진주', '창녕', '창원', '통영', '하동', '함안', '함양', '합천'],
  '제주': ['제주', '서귀포'],
};
const AREA_CENTER = { '광주': [35.160, 126.851], '경기 광주': [37.429, 127.255], '강원 고성': [38.380, 128.468], '경남 고성': [34.973, 128.322], '양평': [37.492, 127.488], '서귀포': [33.254, 126.560] };
function doShort(d) { d = d || ''; const M = [[/^서울/, '서울'], [/^부산/, '부산'], [/^대구/, '대구'], [/^인천/, '인천'], [/^광주/, '광주'], [/^대전/, '대전'], [/^울산/, '울산'], [/^세종/, '세종'], [/^제주/, '제주'], [/^경기/, '경기'], [/^강원/, '강원'], [/^충(청)?북/, '충북'], [/^충(청)?남/, '충남'], [/^전(라)?북|^전북/, '전북'], [/^전(라)?남/, '전남'], [/^경(상)?북/, '경북'], [/^경(상)?남/, '경남']]; for (const [r, k] of M) if (r.test(d)) return k; return ''; }
function areaKey(p) {                                           // 장소 → 목적지 키 (서울 강남구→서울, 경기 광주시→'경기 광주', 강화군→강화)
  if (!p || p.country !== 'KR') return normSi(p?.si || p?.zone || '') || '';
  const ds = doShort(p.do); const s = normSi((p.si || '').replace(/구$/, m => m)) || '';
  if (['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종'].includes(ds)) return ['강화', '옹진', '군위'].includes(s) ? s : ds;
  if (/구$/.test(s) && !ds) return '서울';
  if (s === '광주' && ds === '경기') return '경기 광주'; if (s === '고성') return ds === '경남' ? '경남 고성' : '강원 고성';
  if (s === '제주' || s === '서귀포') return s;
  return s || ds;
}
function areaCenter(key) { const c = AREA_CENTER[key] || SI_CENTER[key] || (LS.get('areaCenter', {})[key]); return c ? { lat: c[0], lng: c[1] } : null; }
async function geocodeArea(key) {                               // 목적지 중심 좌표 (없으면 카카오 주소검색 → OSM), 기기에 캐시
  const grp = Object.entries(KR_AREAS).find(([, l]) => l.includes(key))?.[0] || '';
  const name = key.replace(/^(경기|강원|경남) /, ''); const pre = grp === '광역시' ? '' : (key.includes(' ') ? key.split(' ')[0] : grp) + ' ';
  let hit = null;
  try { await loadKakao(true); if (window.kakao?.maps?.services?.Geocoder) { const g = new kakao.maps.services.Geocoder(); for (const q of [`${pre}${name}군`, `${pre}${name}시`, `${pre}${name}`]) { hit = await new Promise(res => g.addressSearch(q, (d, st) => res(st === kakao.maps.services.Status.OK && d[0] ? { lat: +d[0].y, lng: +d[0].x } : null))); if (hit) break; } } } catch {}
  if (!hit) { const o = await osmSearch(`${pre}${name}`, 'KR'); if (o[0]) hit = { lat: o[0].lat, lng: o[0].lng }; }
  if (hit) { const c = LS.get('areaCenter', {}); c[key] = [hit.lat, hit.lng]; LS.set('areaCenter', c); }
  return hit;
}
function approxCoord(p) {                                    // 실제 좌표 없으면 시·군·구 중심 (approx:true)
  if (hasCoord(p)) return { lat: p.lat, lng: p.lng, approx: false };
  const keys = [p.si, p.zone, p.do].filter(Boolean).map(x => x.replace(/(특별|광역)?(시|군|구)$/, '').trim());
  for (const k of keys) { if (SI_CENTER[k]) return { lat: SI_CENTER[k][0], lng: SI_CENTER[k][1], approx: true }; }
  if (p.country !== 'KR' && S.db.bases.find(b => b.country === p.country)) { const b = S.db.bases.find(b => b.country === p.country); return { lat: b.lat, lng: b.lng, approx: true }; }
  return null;
}
function withCoord(p) { if (hasCoord(p)) return p; const c = approxCoord(p); return c ? Object.assign(Object.create(p), { lat: c.lat, lng: c.lng, approx: true }) : p; }   // 원본은 안 건드리고 좌표만 덧씌운 뷰

/* ---------------- 에셋·사진 ---------------- */
// 오프라인 단일 HTML에서는 bundle.py가 assets/·photos/base/ 를 window.EMBED_ASSETS(경로→dataURI)로 넣어줌
function asset(path) { return (window.EMBED_ASSETS || {})[path] || path; }
function photoUrl(path) {
  if (!path) return null;
  if (/^(data:|https?:|blob:)/.test(path)) return path;
  if (path.startsWith('local:')) return LS.get('photos', {})[path] || null;          // 이 기기에만 저장된 사진
  const e = (window.EMBED_ASSETS || {})[path]; if (e) return e;
  if (OFFLINE) return null;                                   // 오프라인 파일엔 내장된 사진만
  return path.startsWith('photos/') ? rawUrl(path) : path;
}
// 사진 우선순위: 가족 사진(방문기록) → 기본 사진(관광공사·해외 대표) → 없음(정보 카드)
function familyPhotoRaw(p) { const v = (p.visitLog || []).slice().reverse().find(x => x.photo); return v ? v.photo : null; }
function familyPhoto(p) { return photoUrl(p.coverPhoto) || (familyPhotoRaw(p) ? photoUrl(familyPhotoRaw(p)) : null); }   /* 11/07 장소 대표 사진(coverPhoto) 우선 */
function imgOf(p) { return familyPhoto(p) || photoUrl(p.basePhoto?.path) || null; }
function imgCredit(p) { return !familyPhoto(p) && p.basePhoto ? (p.basePhoto.source || '한국관광공사') : ''; }
const CAT_VAR = { '한식': 'korean', '중식': 'chinese', '일식': 'japanese', '양식': 'western', '카페': 'cafe', '현지': 'local', '해산물': 'seafood', '쌀국수': 'pho', 'BBQ': 'bbq', '기타': 'etc' };
const CAT_GLYPH = { '한식': '한', '중식': '중', '일식': '일', '양식': '양', '카페': '카', '현지': '현', '해산물': '해', '쌀국수': '쌀', 'BBQ': 'B', '기타': '·' };
function catOf(p) { return isMine(p) ? 'mine' : p.type === 'spot' ? 'spot' : (CAT_VAR[cuisineOf(p)[0]] || 'etc'); }
function catColor(p) { return `var(--cat-${catOf(p)})`; }
function catGlyph(p) { return isMine(p) ? '⌂' : p.type === 'spot' ? '휴' : (CAT_GLYPH[cuisineOf(p)[0]] || '·'); }
// 목록 썸네일: 가족/기본 사진 → 음식 종류 색 + 종류 글자 (이름 첫 글자 표지 금지)
function thumbHtml(p, cls = 'thumb-c') {
  const img = imgOf(p);
  return `<span class="${cls}" style="--cat:${catColor(p)}">${img ? `<img src="${img}" alt="" loading="lazy">` : esc(catGlyph(p))}</span>`;
}
// (구) 그라데이션 표지 — 상세·목록 ②단계 교체 전까지 유지
const ART = {
  '한식': ['#b91c1c', '#f97316'], '중식': ['#c2410c', '#fbbf24'], '일식': ['#6d28d9', '#c084fc'], '양식': ['#1d4ed8', '#60a5fa'], '카페': ['#78350f', '#d6a77a'],
  '현지': ['#be123c', '#fb7185'], '해산물': ['#0e7490', '#67e8f9'], '쌀국수': ['#ca8a04', '#fde68a'], 'BBQ': ['#7c2d12', '#fb923c'], '기타': ['#475569', '#94a3b8'],
  spot: ['#0f766e', '#5eead4'], 물놀이: ['#0369a1', '#7dd3fc'], 놀이시설: ['#db2777', '#f9a8d4'], '역사·문화': ['#7c3aed', '#c4b5fd'], 동물: ['#15803d', '#86efac'], 눈썰매: ['#1e40af', '#bfdbfe'],
};
function photoOf(p) { return imgOf(p); }
function artOf(p) {
  let key = p.type === 'spot' ? ((p.tags || []).find(t => ART[t]) || 'spot') : (cuisineOf(p)[0] || '기타');
  const [a, b] = ART[key] || ART['기타'];
  const angle = ((p.name.charCodeAt(0) * 37) % 360);
  return { bg: `linear-gradient(${angle}deg, ${a}, ${b})`, glyph: catGlyph(p), photo: imgOf(p) };
}
function artHtml(p, cls = 'art', extra = '') {
  const a = artOf(p);
  return `<div class="${cls}" style="background:${a.bg}">${a.photo ? `<img src="${a.photo}" alt="" loading="lazy">` : `<span class="glyph">${esc(a.glyph)}</span>`}${extra}</div>`;
}
const TRIP_COVER = { '다낭': 'danang', '평창': 'pyeongchang', '괌': 'guam', '방콕': 'bangkok', '나트랑': 'nhatrang' };
const COUNTRY_EN = { KR: 'KOREA', VN: 'VIETNAM', TH: 'THAILAND', GU: 'GUAM', JP: 'JAPAN', US: 'USA' };
function tripCoverStyle(t) {
  { const ph = (t.coverPhoto && photoUrl(t.coverPhoto)) || (t.photos || []).map(x => photoUrl(x.path)).find(Boolean) || ((t.items || []).length ? null : tripAllPhotos(t).map(x => photoUrl(x.path))[0]); if (ph) return `background-image:url('${ph}')`; }   // 여행 사진 첫 장이 표지
  const key = Object.keys(TRIP_COVER).find(k => (t.city || '').includes(k));
  if (key) return `background-image:url('${asset('assets/trip-cover-' + TRIP_COVER[key] + '.jpg')}')`;
  const hues = { KR: ['#0f766e', '#2dd4bf'], VN: ['#be123c', '#fb923c'], TH: ['#7c3aed', '#f0abfc'], GU: ['#0369a1', '#38bdf8'], JP: ['#b91c1c', '#fda4af'] };
  const [a, b] = hues[t.country] || ['#334155', '#94a3b8'];
  return `background-image:linear-gradient(160deg, ${a}, ${b})`;
}
function tripArt(t) { return tripCoverStyle(t).replace('background-image:', ''); }

/* ---------------- 홈 — 확정 시안 01(폰)·W1(PC) 마크업 그대로 ---------------- */
const SEASON_COPY = { '봄': ['봄나들이', '꽃 피는 계절, 가까운 개울과 공원부터'], '여름': ['여름 물놀이', '시원한 계곡과 바다, 그리고 냉면'], '가을': ['가을 식도락', '제철 먹거리를 찾아 떠나는 짧은 여행'], '겨울': ['겨울 온기', '눈썰매와 뜨끈한 국물 한 그릇'] };
const SEASON_EN = { '봄': 'spring', '여름': 'summer', '가을': 'autumn', '겨울': 'winter' };
const ICO = {
  cube: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg>',   /* 12/12 3D 지도 */
  gear: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/></svg>',   /* 11/08 설정 */
  search: '<svg class="i" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>',
  bell: '<svg class="i" viewBox="0 0 24 24"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path><path d="M10 21h4"></path></svg>',
  eat: '<svg class="i" viewBox="0 0 24 24"><path d="M4 11h16a8 8 0 0 1-16 0Z"></path><path d="M8 7c0-2 2-2 2-4M13 7c0-2 2-2 2-4"></path></svg>',
  plan: '<svg class="i" viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"></rect><path d="M4 10h16M9 3v4M15 3v4M12 13v4M10 15h4"></path></svg>',
  map: '<svg class="i" viewBox="0 0 24 24"><path d="m9 4-5 2v14l5-2 6 2 5-2V4l-5 2-6-2Z"></path><path d="M9 4v14M15 6v14"></path></svg>',
  star: '<svg class="i" viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"></path></svg>',
  loc: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v4M12 18v4M2 12h4M18 12h4"></path></svg>',
  palette: '<svg class="i" viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.9 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8Z"></path><circle cx="7.5" cy="11" r="1.2"></circle><circle cx="10" cy="7" r="1.2"></circle><circle cx="15" cy="7.5" r="1.2"></circle></svg>',
  moon: '<svg class="i" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"></path></svg>',
  sun: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></svg>',
  image: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"></rect><circle cx="8.5" cy="10" r="1.6"></circle><path d="m21 16-5-5-8 8"></path></svg>',
};
// 거점 기준 거리·소요 (카카오 경로 캐시 → 도로 추정 → 엑셀 집 기준 거리)
function distInfo(p) {
  const base = baseFor(p); if (!base) return null;
  if (!hasCoord(p)) return base.id === 'b_home' && p.dist_home_km != null ? { km: p.dist_home_km, min: Math.round(p.dist_home_km / 55 * 60) + 5, real: false } : null;
  const ck = [base.lat, base.lng, p.lat, p.lng].map(x => (+x).toFixed(4)).join(','); const rt = LS.get('routes', {})[ck];
  if (rt && rt.km != null) return { km: rt.km, min: rt.min, real: true };
  const d = haversine(base, p);
  if (base.country && p.country && base.country !== p.country && d > 300) return { km: Math.round(d), min: Math.round(d / 800 * 60 + 150), real: false, fly: true };   // 다른 나라: 비행 (직선 + 공항 시간 대략)
  const e = roadEst(d, p.country); return e ? { km: e.road, min: e.min, real: false } : null;
}
function minText(m) { return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60 ? m % 60 + '분' : ''}`.trim() : `${m}분`; }
function baseShort(p) { return ((p ? baseFor(p) : S.base)?.name || '거점').replace(/^집\s*\((.*)\)$/, '$1').replace(/\s*\(.*\)/, ''); }
function distText(p) { const d = distInfo(p); return d ? `${baseShort(p)}에서 ${fmtKm(d.km)}km · ${d.fly ? '비행 약' : '차로'} ${minText(d.min)}` : '위치 없음'; }
function catDot(p) { return isMine(p) ? '우리 장소' + ((p.tags || [])[0] ? ' · ' + p.tags[0] : '') : p.type === 'spot' ? '휴양지' + ((p.tags || [])[0] ? ' · ' + p.tags[0] : '') : cuisineOf(p).join(' · ') || '식당'; }
function starsTxt(n) { n = Math.round((+n || 0) * 2) / 2; if (!n) return ''; const f = Math.floor(n), h = n - f >= .5; return '★'.repeat(f) + (h ? '½' : '') + '☆'.repeat(5 - f - (h ? 1 : 0)); }
function homeData() {
  const season = seasonHome(), base = S.base, ctx = { origin: base, season, family: famProfile() };
  const spots = S.db.places.filter(p => p.type === 'spot'), rests = S.db.places.filter(p => p.type === 'restaurant');
  const scored = spots.map(s => ({ s, ...scoreSpot(s, ctx) })).sort((a, b) => b.score - a.score);
  const withPhoto = scored.filter(x => imgOf(x.s));                           // 사진 없는 곳은 큰 카드·캐러셀에 올리지 않음
  const feats = (withPhoto.length ? withPhoto : scored).slice(0, 3);
  S.heroIdx = Math.min(S.heroIdx || 0, Math.max(feats.length - 1, 0));
  const logs = S.db.places.flatMap(p => (p.visitLog || []).map(v => ({ p, v }))).sort((a, b) => (b.v.date || '').localeCompare(a.v.date || ''));
  const visited = S.db.places.filter(p => p.visits > 0).sort((a, b) => (b.visits || 0) - (a.visits || 0));
  const wish = S.db.places.filter(p => p.wish);
  const trips = S.db.trips.filter(t => !isBiz(t) || !tripDone(t)).sort((a, b) => b.year - a.year);   /* 12/27 다녀온 출장은 홈에서 뺌(여행 탭·발자취에 따로) */
  const totalVisits = S.db.places.reduce((n, p) => n + (p.visits || 0), 0);
  const fam = S.db.meta.family || {};
  const famName = (fam.names || []).length ? coreFamily().join('·') + '이네' : '우리 가족';
  const ym = new Date(); const ymText = `${ym.getFullYear()}.${String(ym.getMonth() + 1).padStart(2, '0')}`;
  const nearRest = p => rests.filter(r => r.spot_id === p.id || (hasCoord(r) && hasCoord(p) && haversine(r, p) <= 5) || (!hasCoord(r) && r.si && r.si === p.si)).length;
  const why = x => [...x.reasons.filter(r => !/km$/.test(r)).slice(0, 1), ...(x.s.tags || []).slice(0, 3).map(t => '#' + t)].slice(0, 4);
  const nSaved = rests.filter(r => r.naver?.saved).length;
  return { season, base, spots, rests, scored, feats, logs, visited, wish, trips, totalVisits, famName, ymText, nearRest, why, nSaved, title: SEASON_COPY[season][0] };
}
const tripSub = t => { const d = [...new Set(t.items.map(i => i.day))].length; let hotel = t.items.find(i => /호텔|리조트|숙소|체크인/.test(i.activity || '') || /호텔|리조트|resort|hotel/i.test(i.place || ''))?.place || ''; hotel = hotel.split(/\s{2,}|\(|,/)[0].trim(); if (hotel.length > 22) hotel = hotel.slice(0, 22) + '…'; return [hotel, d ? d + '일' : null].filter(Boolean).join(' · ') || `${t.items.length}개 일정`; };
const tripCity = t => (t.city || '').replace(/\s*\(.*\)/, '');
/* 11/05 표지 큰 글씨: 일정 없는 간편 여행은 제목(앞 연도 뺀 것) · 일정 있는 여행은 도시 */
/* 11/05 표지 이름: 직접 쓴 표지 이름(t.cover) → 간편 해외 여행은 자동(기록 도시 1곳 → 도시, 30km 넘게 떨어진 곳 2곳↑ → 나라) → 간편 여행 제목 → 도시 */
function tripCities(t) {   /* 기록 장소를 30km 묶음으로 → [{name, en, p}] (첫 방문 순) */
  const out = []; for (const { p } of tripVisits(t).sort((a, b) => (a.v.date || '').localeCompare(b.v.date || ''))) {
    if (out.some(c => c.p === p || (hasCoord(p) && hasCoord(c.p) && haversine(p, c.p) < 30))) continue;
    const nm = niceName(p.si || p.name); out.push({ name: nm, en: enName(nm, p.country || t.country), p }); }
  return out;
}
function tripAuto(t) { if ((t.items || []).length || t.country === 'KR') return null; const cs = tripCities(t); if (!cs.length) return null;
  const ccs = [...new Set(cs.map(c => c.p.country || t.country))]; if (ccs.length > 1) { const ks = [...new Set(ccs.map(contOf))]; const one = ks.length === 1 && ks[0] ? CONT[ks[0]] : null; return { name: one ? one[0] : '세계 여행', en: one ? one[1] : 'World Tour', sub: ccs.map(c => regionEn(c)).join(' · '), many: true, multi: true }; }
  return cs.length > 1 ? { name: ccKo(t.country), en: regionEn(t.country), sub: cs.map(c => c.en).join(' · '), many: true } : { name: cs[0].name, en: cs[0].en, sub: '' }; }
const tripName = t => t.cover || tripAuto(t)?.name || (!(t.items || []).length && t.title ? (t.title.replace(/^\s*\d{4}\s*/, '').trim() || tripCity(t)) : tripCity(t));
function collectionsHtml(d, pc) {
  const byCc = new Map(); for (const p of S.db.places) { const c = p.country || 'KR'; const o = byCc.get(c) || { n: 0, regs: new Set() }; o.n++; o.regs.add(p.region); byCc.set(c, o); }   /* 11/07 컬렉션 = 나라 기준 (나트랑 → 베트남) */
  const regions = [...byCc.entries()].sort((a, b) => (a[0] === 'KR' ? -1 : b[0] === 'KR' ? 1 : b[1].n - a[1].n));
  const items = [...regions.map(([c, o]) => ({ act: `data-region="${c === 'KR' ? 'domestic' : o.regs.size === 1 ? [...o.regs][0] : 'cc:' + c}"`, label: c === 'KR' ? '국내' : ccKo(c) || c, n: o.n, bg: c === 'KR' ? 'var(--primary)' : 'var(--primary-2)' })),
    ...['한식', '중식'].map(c => ({ act: `data-cuisine="${c}"`, label: c, n: d.rests.filter(p => cuisineOf(p).includes(c)).length, bg: `var(--cat-${CAT_VAR[c]})` })).filter(x => x.n)];
  const unv = S.db.places.filter(p => !p.visits).length;
  if (pc) return items.slice(0, 4).map(x => `<button ${x.act} style="background:${x.bg}"><b>${esc(x.label)}</b><span class="disp">${x.n}</span></button>`).join('') + `<button data-act="explore-unvisited" style="background:rgba(255,188,0,.9);color:#000"><b>미방문</b><span class="disp">${unv}</span></button>`;
  return items.slice(0, 4).map(x => `<button ${x.act} style="background:${x.bg}"><b>${esc(x.label)}</b><span class="mono">${x.n}곳</span></button>`).join('') + `<button class="wide" data-act="explore-unvisited"><b>아직 안 가본 곳</b><span class="mono">${unv}곳 →</span></button>`;
}
function renderHomePhone(d) {
  const feat = d.feats[S.heroIdx]; const fp = feat?.s; const img = fp && imgOf(fp); const di = fp && distInfo(fp);
  const logCard = ({ p, v }) => { const im = (v.photo && photoUrl(v.photo)) || imgOf(p); return `<button class="log-card" data-go="${p.id}" style="--cat:${catColor(p)}"><div class="bar"></div>${im ? `<div class="lc-img"><img src="${im}" alt=""></div>` : ''}<div class="in"><div class="lh"><span class="mono">${esc((v.date || '').replace(/-/g, '.'))}</span><span class="st">${starsTxt(v.rating)}</span></div><b>${esc(p.name)}</b>${v.memo ? `<q>${esc(v.memo)}</q>` : ''}</div></button>`; };
  const visitCard = p => { const im = imgOf(p); return `<button class="log-card" data-go="${p.id}" style="--cat:${catColor(p)}"><div class="bar"></div>${im ? `<div class="lc-img"><img src="${im}" alt=""></div>` : ''}<div class="in"><div class="lh"><span class="mono">방문 ${p.visits}회</span><span class="st">${starsTxt(ratingOf(p))}</span></div><b>${esc(p.name)}</b><q>${esc(p.pros || p.desc || areaOf(p))}</q></div></button>`; };
  const recoCard = x => { const p = x.s, im = imgOf(p), dd = distInfo(p);
    return `<button class="reco-card" data-go="${p.id}"><div class="rc${im ? ' ph' : ''}" style="${im ? `background-image:url('${im}')` : ''}">${im ? `<span class="ss ph-ss">${esc(x.reasons.find(r => !/km$/.test(r)) || d.season)}</span>` : `<span class="ss">${esc(d.season)}</span><div><b class="km">${dd ? fmtKm(dd.km) : '—'}<small>km</small></b><p class="min">${dd ? `${esc(baseShort())}에서 ${minText(dd.min)}` : '위치 없음'}</p></div><span class="why">${esc((p.tags || []).slice(0, 2).join(' · ') || x.reasons[1] || '')}</span>`}${p.visits ? `<img class="stamp" src="${asset('assets/mark-stamp.png')}" alt="">` : ''}</div><b>${esc(p.name)}</b><p class="sub">${dd ? fmtKm(dd.km) + 'km' : esc(areaOf(p))} · ${(p.tags || []).slice(0, 2).map(t => '#' + esc(t)).join(' ')}</p></button>`; };
  const wishRow = p => { const st = openState(p), ol = st && OPEN_LABEL[st]; const dd = distInfo(p);
    return `<button class="wish-row" data-go="${p.id}">${thumbHtml(p, 'tile')}<div style="flex:1;min-width:0"><b>${esc(p.name)}</b><p>${esc(kindLabel(p))} · ${esc(areaOf(p))}${dd ? ` <span class="mono">· ${fmtKm(dd.km)}km</span>` : ''}</p></div>${ol ? `<span class="chip op-${ol[1]}">${ol[0]}</span>` : (p.hours?.open ? `<span class="chip op-off">${esc(p.hours.open)} 오픈</span>` : '')}</button>`; };
  const tripCover = t => `<button class="trip-cover" data-trip="${t.id}" style="${tripCoverStyle(t)}"><span class="yr">${t.year} · ${COUNTRY_EN[t.country] || t.country}</span><span class="city">${esc(tripName(t))}</span><span class="sub">${esc(tripSub(t))}</span>${t.country !== 'KR' ? `<img class="globe" src="${asset('assets/mark-globe.png')}" alt="">` : `<img class="stamp" src="${asset('assets/mark-stamp.png')}" alt="">`}</button>`;
  return `
    <div class="ph-hero" style="background-image:linear-gradient(color-mix(in srgb,var(--hero) 72%,transparent),color-mix(in srgb,var(--hero) 82%,transparent)),url('${heroSrc(d.season)}');background-size:cover;background-position:center"><div class="dots"></div><div class="sun"></div>
      <div class="ph-top"><img src="${asset('assets/mark-faces.png')}" alt="" style="width:76px"><img src="${asset('assets/wordmark-white.png')}" alt="준준 TRIP" style="width:118px;margin-left:-2px"><span style="flex:1"></span><div class="ph-tools"><button data-act="tone" title="색 테마 · 글씨체">${ICO.palette}</button><button data-act="theme" title="다크모드">${isDark() ? ICO.sun : ICO.moon}</button><button data-act="heropick" title="배경 바꾸기">${ICO.image}</button><button data-view="settings" title="설정">${ICO.gear}</button></div></div>
      <div class="ph-copy"><div class="kicker">${SEASON_EN[d.season]} · ${d.ymText} · ${esc(baseShort())} 기준</div>
        <h1>${esc(d.title)},<br>어디로 갈까?</h1>
        <p class="sub">${esc(d.famName)} 휴양지 ${d.spots.length}곳, 맛집 ${d.rests.length}곳</p>
        <form class="ph-search" id="hero-search">${ICO.search}<input id="hq" type="search" placeholder="휴양지 · 식당 · 메뉴 검색" autocomplete="off"></form>
        ${rtCard('ph')}${plCard('ph')}
        <div class="ph-quick"><button class="gold" data-act="today"><i>${ICO.eat}</i>오늘 뭐 먹지</button><button data-act="planner"><i>${ICO.plan}</i>여행 만들기</button><button data-act="explore"><i>${ICO.map}</i>지도로 찾기</button><button data-act="map3d"><i>${ICO.cube}</i>준준지도</button><button data-act="wish"><i>${ICO.star}</i>가고싶다</button></div>
      </div></div>
    ${fp ? `<div class="ph-feat"><div class="tile${img ? ' ph' : ' info'}" style="${img ? `background:linear-gradient(0deg,rgba(0,0,0,.35),rgba(0,0,0,0) 50%),url('${img}') center/cover` : ''}">${!img ? `<div class="km">${di ? fmtKm(di.km) + '<small>km</small>' : '—'}</div><div class="sub">${di ? `${esc(baseShort())}에서 ${minText(di.min)}` : '위치 없음'}</div>` : ''}<span class="rank">이번 계절 ${S.heroIdx + 1}순위</span><span class="where">${fp.type === 'spot' ? '휴양지' : esc(cuisineOf(fp)[0] || '식당')} · ${esc(areaOf(fp))}</span></div>
      <div class="body"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><div><h2>${esc(fp.name)}</h2><p class="meta">${esc(distText(fp))}</p></div><button class="wish${fp.wish ? ' on' : ''}" data-wish="${fp.id}">${ICO.star}</button></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:14px">${d.why(feat).map((w, i) => `<span class="chip ${i === 0 && !w.startsWith('#') ? 'season' : 'tag'}">${esc(w)}</span>`).join('')}${ratingOf(fp) ? `<span class="chip tag">★ ${ratingOf(fp)}.0</span>` : ''}</div>
        <button class="cta" data-reco="${fp.id}">근처 식당 추천 <span class="mono">${d.nearRest(fp)}</span> →</button></div></div>` : ''}
    ${roBanner()}<div class="ph-stats"><div><b>${d.spots.length}</b><small>휴양지</small></div><div><b>${d.rests.length}</b><small>식당</small></div><div><b class="gold">${d.totalVisits}</b><small>방문 기록</small></div><div><b>${d.trips.length}</b><small>여행</small></div></div>
    <div class="sec"><div class="sh"><h3><span class="serif" style="font-weight:800">우리 가족</span> 기록</h3><button class="lnk" data-act="explore-visited">전체 ${d.logs.length || d.visited.length}</button></div>
      <div class="hs">${d.logs.length ? d.logs.slice(0, 10).map(logCard).join('') : d.visited.slice(0, 10).map(visitCard).join('') || '<div class="help" style="padding:0 20px">아직 기록이 없습니다. 상세 화면에서 "+ 기록 추가"로 남겨보세요.</div>'}</div></div>
    <div class="sec"><div class="sh"><h3>이번 계절 추천</h3><button class="lnk" data-act="planner">${esc(d.season)} ${d.scored.filter(x => x.score > 0).length}</button></div>
      <div class="hs">${d.scored.slice(0, 10).map(recoCard).join('')}</div></div>
    ${d.wish.length ? `<div class="sec"><div class="sh"><h3><span style="color:var(--accent)">★</span> 가고싶다</h3><button class="lnk" data-act="wish">${d.wish.length}곳</button></div><div class="wish-list">${d.wish.slice(0, 4).map(wishRow).join('')}</div></div>` : ''}
    <div class="sec"><div class="sh"><h3>여행 일정</h3><button class="lnk rw" data-act="planner">+ 새 여행</button></div><div class="hs">${d.trips.map(tripCover).join('')}</div></div>
    <div class="sec"><div class="sh"><h3>컬렉션</h3></div><div class="collect">${collectionsHtml(d, false)}</div></div>
    <div class="ph-foot"><img src="${asset('assets/logo-main.png')}" alt="준준 TRIP"><p>${esc(d.famName === '우리 가족' ? '함께 쌓는 우리 가족 여행 기록' : d.famName.replace('이네', '이와') + ' 함께 쌓는 우리 가족 여행 기록')}</p></div>
    <div style="height:30px"></div>`;
}
function renderHomePC(d) {
  const n = d.feats.length, i = S.heroIdx; const feat = d.feats[i]; const fp = feat?.s;
  const dcard = (x, k) => { const p = x.s, im = imgOf(p), dd = distInfo(p); const inner = im ? `<div class="img" style="background-image:url('${im}')"></div>` : `<div class="img info"><div class="km">${dd ? fmtKm(dd.km) + '<small>km</small>' : '—'}</div><div class="min">${dd ? `${esc(baseShort())}에서 ${minText(dd.min)}` : '위치 없음'}</div></div>`;
    if (k === 0) return `<div class="pc-feat"><div class="dcard" data-go="${p.id}"><div class="plate"></div>${inner}<div class="cap" data-capgo="${p.id}" title="${esc(p.name)} 자세히">${esc(p.name)}</div></div>${im ? `<span class="tagl">${familyPhoto(p) ? '우리 가족 사진' : '기본 사진 · 관광공사'}</span><span class="tagrs">${S.token || OFFLINE ? `<button class="tagp" data-posu="${esc(im)}" title="사진 보이는 위치">⌖</button>` : ''}<button class="tagr" data-go="${p.id}">내 사진으로 바꾸기</button></span>` : ''}</div>`;
    return `<div class="pc-next" style="left:${1000 + (k - 1) * 293}px;animation-delay:${k * 80}ms"><button class="dcard sm" data-act="feat-go" data-k="${k}">${inner}<div class="cap" data-capgo="${p.id}" title="${esc(p.name)} 자세히">${esc(p.name)}</div></button></div>`; };
  const logCard = ({ p, v }, big) => big ? `<button class="pc-log big" data-go="${p.id}" style="--cat:${catColor(p)}"><div class="h"><span class="cat">${esc(catDot(p))}</span>${esc(areaOf(p))} · 최근 기록</div>${(v.photo && photoUrl(v.photo)) || imgOf(p) ? `<div class="lc-img big" style="margin-top:14px"><img src="${(v.photo && photoUrl(v.photo)) || imgOf(p)}" alt=""></div>` : ''}<q>${esc(v.memo || p.name)}</q>${p.pros || p.signature ? `<p class="memo">${esc(p.pros || p.signature)}</p>` : ''}<div class="f"><div><b>${esc(p.name)}</b><p class="mono">${esc((v.date || '').replace(/-/g, '.'))} · <span class="st">★${v.rating || ''}</span> · ${p.visits}회</p></div><img class="stamp" src="${asset('assets/mark-stamp.png')}" alt=""></div><span class="add rw">+ 사진 추가</span></button>`
    : `<button class="pc-log" data-go="${p.id}" style="--cat:${catColor(p)}"><div class="h"><i></i>${esc(catDot(p))}<span class="st">${starsTxt(v.rating)}</span></div>${(v.photo && photoUrl(v.photo)) || imgOf(p) ? `<div class="lc-img"><img src="${(v.photo && photoUrl(v.photo)) || imgOf(p)}" alt=""></div>` : ''}<q>${esc(v.memo || areaOf(p))}</q><div class="f"><b>${esc(p.name)}</b><span class="mono">${esc((v.date || '').slice(5).replace('-', '.'))}</span></div></button>`;
  const visitCard = (p, big) => `<button class="pc-log${big ? ' big' : ''}" data-go="${p.id}" style="--cat:${catColor(p)}"><div class="h">${big ? `<span class="cat">${esc(catDot(p))}</span>` : `<i></i>${esc(catDot(p))}`}<span class="st">${starsTxt(ratingOf(p))}</span></div>${imgOf(p) ? `<div class="lc-img${big ? ' big' : ''}"${big ? ' style="margin-top:14px"' : ''}><img src="${imgOf(p)}" alt=""></div>` : ''}<q>${esc(p.pros || p.desc || p.signature || areaOf(p))}</q><div class="f"><b>${esc(p.name)}</b><span class="mono">방문 ${p.visits}회</span></div></button>`;
  const logsHtml = d.logs.length ? d.logs.slice(0, 5).map((l, k) => logCard(l, k === 0)).join('') : d.visited.slice(0, 5).map((p, k) => visitCard(p, k === 0)).join('');
  const wishRow = p => { const st = openState(p), ol = st && OPEN_LABEL[st]; const dd = distInfo(p);
    return `<button class="row" data-go="${p.id}">${thumbHtml(p, 'tile')}<div style="flex:1"><b>${esc(p.name)}</b><p>${esc(kindLabel(p))} · ${esc(areaOf(p))}${dd ? ` · ${fmtKm(dd.km)}km` : ''}</p></div>${ol ? `<span class="chip op-${ol[1]}">${ol[0]}</span>` : (p.tags?.[0] ? `<span class="chip op-off">#${esc(p.tags[0])}</span>` : '')}</button>`; };
  const trip = t => `<button class="pc-trip" data-trip="${t.id}"><div class="plate"></div><div class="photo" style="${tripCoverStyle(t)}"><div class="txt"><span class="mono">${t.year} · ${t.country === 'KR' ? '국내' : COUNTRY_EN[t.country] || t.country}</span><div class="disp">${esc(tripName(t))}</div><p>${esc(tripSub(t))}</p></div>${t.country !== 'KR' ? `<img class="globe" src="${asset('assets/mark-globe.png')}" alt="">` : `<img class="stamp" src="${asset('assets/mark-stamp.png')}" alt="">`}</div></button>`;
  return `
    <div class="pc-hero-wrap" style="background-image:linear-gradient(color-mix(in srgb,var(--hero) 78%,transparent),color-mix(in srgb,var(--hero) 78%,transparent)),url('${heroSrc(d.season)}');background-size:cover;background-position:center"><div class="pc-hero" id="pc-hero">
      <div class="bg" style="background-image:linear-gradient(90deg,color-mix(in srgb,var(--hero) 82%,transparent) 0%,color-mix(in srgb,var(--hero) 55%,transparent) 40%,color-mix(in srgb,var(--hero) 0%,transparent) 62%),linear-gradient(180deg,color-mix(in srgb,var(--hero) 55%,transparent),color-mix(in srgb,var(--hero) 0%,transparent) 30%),linear-gradient(0deg,color-mix(in srgb,var(--hero) 60%,transparent),color-mix(in srgb,var(--hero) 0%,transparent) 45%),url('${heroSrc(d.season)}')"></div>
      <div class="note"><span>${esc(d.season)} 배경 · 계절마다 자동 교체</span><button class="hero-pick" data-act="heropick">🖼 배경 바꾸기</button></div>
      <nav class="pc-nav"><div class="links">${['home', 'explore', 'nav', 'trips', 'food', 'journal', 'map3d'].map((v, k) => `<button data-view="${v}" class="${v === 'home' ? 'on' : ''}">${['홈', '찾기', '길찾기', '여행', '음식', '발자취', '준준지도'][k]}</button>`).join('')}</div></nav>
      <div class="pc-logo"><img src="${asset('assets/mark-faces.png')}" alt="" style="width:70px"><img src="${asset('assets/wordmark-white.png')}" alt="준준 TRIP" style="width:112px"></div>
      <div class="pc-right"><button class="theme-tg" data-act="tone" title="색 테마 · 글씨체">${ICO.palette}</button><button class="theme-tg" data-act="theme" title="다크모드 켜기/끄기">${isDark() ? ICO.sun : ICO.moon}</button><button class="theme-tg" data-view="settings" title="설정">${ICO.gear}</button><button data-act="base"><span class="g">⌂</span> 거점: ${esc(S.base?.name || '없음')} ▾</button><button data-act="settings">가족 ${(S.db.meta.family?.adults || 0) + (S.db.meta.family?.kids || []).length + (S.db.meta.family?.seniors || 0) || '설정'}</button></div>
      <div class="pc-copy"><div class="kicker">${SEASON_EN[d.season]} · ${d.ymText} · 우리 가족 식도락</div>
        <h1>${esc(d.title)},<br>어디로 갈까?</h1>
        ${fp ? `<p class="body"><span class="nm"><span class="lbl">이번 계절 ${i + 1}순위</span>${esc(fp.name)}</span>${esc(areaOf(fp))} · ${esc(distText(fp))}<span class="why">${d.why(feat).map(w => `<span>${esc(w)}</span>`).join('')}</span></p><div class="cta"><button class="wt-btn" data-reco="${fp.id}">근처 식당 ${d.nearRest(fp)}곳</button></div>` : ''}
      </div>
      <form class="pc-search" id="hero-search">${ICO.search}<input id="hq" type="search" placeholder="휴양지 · 식당 · 메뉴 검색" autocomplete="off"><button class="wt-btn">검색</button></form>
      ${rtCard('pc')}
      <div class="pc-quick"><button class="gold" data-act="today">오늘 뭐 먹지</button><button type="button" data-plq>🧠 상식 퀴즈</button><button data-act="planner">여행 만들기</button><button data-act="explore">지도로 찾기</button><button data-act="map3d">준준지도</button><button data-act="wish">★ 가고싶다</button></div>
      ${n > 1 ? `<div class="pc-count">${String(i + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}</div><div class="pc-arrows"><button class="prev" data-act="feat-prev"><span style="background-image:url('${asset('assets/wt-arrow.png')}')"></span></button><button data-act="feat-next"><span style="background-image:url('${asset('assets/wt-arrow.png')}')"></span></button></div>` : ''}
      ${d.feats.slice(0, 2).map((x, k) => dcard(d.feats[(i + k) % n], k)).join('')}
    </div></div>
    <div class="pc-body">${roBanner()}${plCard('pc')}
      <div class="pc-grid"><div><div class="sh"><h3>우리 가족 기록</h3><span>방문 사진 · 날짜 · 별점 · 한줄평</span><button class="lnk" data-act="explore-visited">전체 ${d.logs.length || d.visited.length} →</button></div>
        <div class="pc-logs">${logsHtml || '<div class="help">아직 기록이 없습니다.</div>'}</div></div>
        <div class="pc-side"><div class="pc-stat4"><div><b>${d.spots.length}</b><small>휴양지</small></div><div><b>${d.rests.length}</b><small>식당${d.nSaved ? ' · N저장 ' + d.nSaved : ''}</small></div><div><b class="gold">${d.totalVisits}</b><small>방문 기록</small></div><div><b>${d.trips.length}</b><small>여행</small></div></div>
          <div class="pc-wish"><div class="h"><b><span class="g">★</span> 가고싶다</b><button class="lnk" data-act="wish">${d.wish.length}곳 →</button></div>${d.wish.slice(0, 4).map(wishRow).join('') || '<p class="help">상세 화면의 ★로 담아두세요.</p>'}</div></div></div>
      <div style="padding-top:40px"><div class="sh"><h3>여행 일정</h3><span>지구 = 해외 · 스탬프 = 다녀옴</span><button class="lnk rw" data-act="planner">+ 새 여행 만들기</button></div>
        <div class="pc-trips">${d.trips.slice(0, 5).map(trip).join('')}${d.trips.length < 5 ? `<button class="pc-trip plus rw" data-act="planner"><div class="photo">+ 새 여행</div></button>` : ''}</div></div>
      <div style="padding-top:44px"><div class="sh"><h3>컬렉션</h3></div><div class="pc-collect">${collectionsHtml(d, true)}</div></div>
      <div class="pc-foot"><img src="${asset('assets/logo-header.png')}" alt="준준 TRIP"><p>${esc(d.famName === '우리 가족' ? '함께 쌓는 우리 가족 여행 기록' : d.famName.replace('이네', '이와') + ' 함께 쌓는 우리 가족 여행 기록')}</p><span class="sp"></span><span>엑셀 · JSON 내보내기는 설정에서 · 갱신 ${esc(S.db.meta.updated || '')}</span></div>
    </div>`;
}
function fitPcHero() {
  const phone = window.innerWidth <= 860; const sc = phone ? 1 : Math.min(1, document.documentElement.clientWidth / 1440);
  $('#top').style.zoom = sc;                                   // 상단바도 히어로와 같은 배율 → 로고·메뉴 위치 동일
  const h = $('#pc-hero'); if (!h) return; h.style.zoom = sc; h.parentElement.style.height = Math.round(819 * sc) + 'px';
  const hx = Math.max(0, (document.documentElement.clientWidth - 1440 * sc) / 2);   // 상단바와 같은 기준(문서 폭)으로 가운데 → 홈 스크롤바 유무와 무관하게 메뉴 위치 동일
  h.style.marginLeft = (hx / sc) + 'px';
}
/* ---------------- 홈 계절 배경 고르기 (기본 1 + 추천 5 + 내 사진) — 가족 공유(db.json meta.hero) ---------------- */
const HERO_PRESETS = {   // Unsplash 무료 사진 (Unsplash License · 출처 표기 불필요) — 링크로 불러옴
  봄: ['1617413758222-c1703dfdc9bc', '1712320957190-463df569c9e7', '1560255058-d6d3e2af1f93', '1485186337913-a42c84d7ffcc', '1617541101297-1391249475e2'],
  여름: ['1626184386440-7560f291719f', '1720443410740-10ad29462a00', '1702039805789-bacef0302dd4', '1552480794-0d1e1095d113', '1720443408759-d7e3e393e625'],
  가을: ['1700306730557-e62129da6092', '1541928787372-6e5088530c93', '1568456774218-ca9ea97e6c9c', '1700064160470-efe6b77333c8', '1655197084804-dce267199977'],
  겨울: ['1703476072024-97eadd3a9d29', '1734852143323-7dfd484cdeab', '1610251965193-4e15a0e39625', '1708566305701-b74043eada3d', '1637073758540-f2aaec39e9c3'],
};
const unsplash = (id, w = 2400) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=80`;
function heroDefault(season) { return asset('assets/hero-' + SEASON_EN[season] + '.jpg'); }
function heroSrc(season) {
  const v = (S.db.meta.hero || {})[season]; if (!v) return heroDefault(season);
  if (/^u:/.test(v)) return unsplash(v.slice(2), window.innerWidth > 860 ? 2400 : 1200);
  return photoUrl(v) || heroDefault(season);
}
function openHeroPicker(season0) {
  let season = season0 || seasonHome();
  const draw = () => {
    const cur = (S.db.meta.hero || {})[season] || '', mine = ((S.db.meta.heroCustom || {})[season] || []);
    const tile = (val, src, label) => `<button class="hp-t${cur === val ? ' on' : ''}" data-hv="${esc(val)}" style="background-image:url('${src}')"><span>${esc(label)}</span>${cur === val ? '<i>✓ 사용 중</i>' : ''}</button>`;
    openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">닫기</button><b>홈 배경 사진</b><span></span></div><div class="vf-scroll" style="padding:16px">
      <div class="jr-tabs" style="margin-bottom:12px">${['봄', '여름', '가을', '겨울'].map(x => `<button class="${x === season ? 'on' : ''}" data-hs="${x}">${x}</button>`).join('')}</div>
      <p class="cap3">고른 사진은 가족 모두에게 같이 보입니다 · 계절이 바뀌면 그 계절 사진으로 자동 교체</p>
      <div class="hp-grid">${tile('', heroDefault(season), '기본')}${HERO_PRESETS[season].map((id, i) => tile('u:' + id, unsplash(id, 600), `추천 ${i + 1}`)).join('')}${mine.map((p, i) => tile(p, photoUrl(p), `내 사진 ${i + 1}`)).join('')}
        <button class="hp-t add rw" data-act="hpup"><b>＋</b><span>내 사진 올리기</span></button></div>
      <input type="file" id="hp-file" accept="image/*" hidden>
      <p class="cap3" style="margin-top:12px">추천 사진: <a href="https://unsplash.com/license" target="_blank" rel="noopener">Unsplash 무료 라이선스</a> · 가로 사진이 잘 어울립니다 (내 사진은 2400px로 줄여 저장)</p></div></div>`);
    $('#hp-file').onchange = async e => { const f = e.target.files[0]; if (!f) return; toast('사진 올리는 중…');
      try { const b64 = await resizeImage(f, 2400); let path = null;
        if (S.token && !OFFLINE) { try { path = await ghPutFile(`photos/hero/${SEASON_EN[season]}_${Date.now().toString(36)}.jpg`, b64, `jjtrip: hero ${season}`); } catch (err) { toast('업로드 실패 — 이 기기에만 저장: ' + err.message, 3500); } }
        if (!path) { const local = LS.get('photos', {}); path = `local:hero:${Date.now().toString(36)}`; local[path] = 'data:image/jpeg;base64,' + b64; LS.set('photos', local); }
        S.db.meta.heroCustom ||= {}; (S.db.meta.heroCustom[season] ||= []).push(path); S.db.meta.hero ||= {}; S.db.meta.hero[season] = path; markDirty(); toast('배경으로 지정'); renderHome(); draw();
      } catch (err) { toast('올리기 실패: ' + err.message, 3500); } };
    $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'back') return closeSheet();
      if (b.dataset.hs) { season = b.dataset.hs; return draw(); }
      if (b.dataset.act === 'hpup') return isRO() ? goToken() : $('#hp-file').click();
      if (b.dataset.hv != null) { if (isRO()) return goToken(); S.db.meta.hero ||= {}; if (b.dataset.hv) S.db.meta.hero[season] = b.dataset.hv; else delete S.db.meta.hero[season]; markDirty(); renderHome(); draw(); toast(`${season} 배경 변경`); }
    };
  };
  draw();
}
function renderHome() {
  const el = $('#view-home'); if (!el) return;
  const d = homeData(); const phone = window.innerWidth <= 860; S.homeMode = phone ? 'phone' : 'pc';
  el.innerHTML = phone ? renderHomePhone(d) : renderHomePC(d);
  fitPcHero(); seasonFx(el.querySelector(phone ? '.ph-hero' : '.pc-hero-wrap'), d.season);
  $('#hero-search').onsubmit = e => { e.preventDefault(); S.q = $('#hq').value.trim(); $$('#q, #q-pc, #q-hdr').forEach(x => { if (x) x.value = S.q; }); S.region = 'all'; renderRegionChips(); renderTagChips(); showView('explore'); renderList(); fitToVisible(); if (S.q) setTimeout(() => $('#list [data-act=newplace]')?.click(), 60); };   /* 11/07 홈 검색 = 찾기 검색과 같게 (엔터 = 우리 기록 + 국내·전 세계 새로 찾기) */
  el.onclick = e => {
    const cg = e.target.closest('[data-capgo]'); if (cg) return openDetail(cg.dataset.capgo);   /* 11/07 카드 아래 이름 = 그 장소 자세히 (사진은 넘기기 그대로) */
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.view) return navTo(b.dataset.view);
    if (b.dataset.act === 'heropick') return openHeroPicker(d.season);
    if (b.dataset.wish) { const p = placeById(b.dataset.wish); p.wish = !p.wish; markDirty(); renderHome(); return; }
    if (b.dataset.go) return openDetail(b.dataset.go);
    if (b.dataset.reco) return openRecommend(placeById(b.dataset.reco));
    if (b.dataset.trip) { S.trip = S.db.trips.find(t => t.id === b.dataset.trip); S.tripDay = 0; showView('trips'); const t0 = S.trip; loadGeo().then(() => t0 && S.trip === t0 && tripTitle(t0)); return; }   /* 11/07 홈에서 열 때도 여행 이름 효과 */
    if (b.dataset.region) { S.region = b.dataset.region; S.scope = 'all'; S.flags.clear(); S.tags.clear(); LS.set('region', S.region); renderRegionChips(); renderTagChips(); const base = S.db.bases.find(x => x.default_for === S.region); if (base) setBase(base.id, true); renderList(); showView('explore'); fitToVisible(); return; }
    if (b.dataset.cuisine) { S.region = 'domestic'; S.scope = 'restaurant'; $$('#f-scope button').forEach(x => x.classList.toggle('on', x.dataset.v === 'restaurant')); S.q = b.dataset.cuisine; $('#q').value = S.q; renderRegionChips(); renderTagChips(); renderList(); showView('explore'); return; }
    const act = b.dataset.act; const n = d.feats.length;
    if (act === 'feat-prev' || act === 'feat-next') { S.heroIdx = (S.heroIdx + (act === 'feat-next' ? 1 : n - 1)) % n; renderHome(); return; }
    if (act === 'feat-go') { S.heroIdx = (S.heroIdx + +b.dataset.k) % n; renderHome(); return; }
    if (act === 'base') { e.stopPropagation(); baseMenu(b); return; }
    if (act === 'tone') { openTonePicker(); return; }
    if (act === 'theme') { LS.set('theme', isDark() ? 'light' : 'dark'); applyTheme(); renderHome(); return; }   // 홈에서 바로 다크/라이트 전환
    if (act === 'settings') showView('settings');
    if (act === 'map3d') { open3D('b'); return; }   // 12/12 3D 지도 → 덕소 우리 동네부터
    if (act === 'today') todayPick();
    if (act === 'planner') openPlanner();
    if (act === 'explore') { showView('explore'); fitToVisible(); }
    if (act === 'trips') { S.trip = null; showView('trips'); }
    if (act === 'explore-visited') return showView('journal');
    if (act === 'wish' || act === 'explore-unvisited') {
      S.flags.clear(); if (act === 'wish') S.flags.add('wish'); if (act === 'explore-unvisited') S.flags.add('unvisited');
      $$('#f-season button').forEach(x => x.classList.toggle('on', S.flags.has(x.dataset.v)));
      S.sort = act === 'explore-visited' ? 'rating' : S.sort; renderList(); showView('explore');
    }
  };
}

/* ---------------- 폰 바텀시트 ---------------- */
function initSheetDrag() {
  const panel = $('#panel'), grip = $('#grip'); if (!grip) return;
  const states = ['peek', '', 'full']; let idx = 1, sy = 0, sh = 0, dragging = false;
  const fab = $('#fab'); const place = () => { if (!fab) return; const pr = panel.getBoundingClientRect(), mr = $('#main').getBoundingClientRect(); fab.style.top = Math.max(80, pr.top - mr.top - 112) + 'px'; fab.style.opacity = pr.height > mr.height * .8 ? 0 : 1; };
  const apply = () => { panel.classList.remove('peek', 'full'); if (states[idx]) panel.classList.add(states[idx]); panel.style.height = ''; setTimeout(() => { map.invalidateSize(); place(); }, 290); };
  grip.addEventListener('pointerdown', e => { dragging = true; sy = e.clientY; sh = panel.getBoundingClientRect().height; grip.setPointerCapture(e.pointerId); panel.style.transition = 'none'; });
  grip.addEventListener('pointermove', e => { if (!dragging) return; const h = Math.max(90, Math.min(window.innerHeight * .92, sh + (sy - e.clientY))); panel.style.height = h + 'px'; place(); });
  grip.addEventListener('pointerup', e => { if (!dragging) return; dragging = false; panel.style.transition = ''; const h = panel.getBoundingClientRect().height, H = window.innerHeight; idx = h < H * .28 ? 0 : h > H * .7 ? 2 : 1; apply(); });
  grip.addEventListener('click', () => { idx = idx === 0 ? 1 : idx === 1 ? 2 : 0; apply(); });
  panel.setSheet = s => { idx = states.indexOf(s); if (idx < 0) idx = 1; apply(); }; place();
}

/* ---------------- 추가/수정 폼 ---------------- */
function openPlaceForm(p) {
  const isNew = !p || !placeById(p.id);
  p = p || { id: uid(), type: 'restaurant', country: S.region === 'domestic' || S.region === 'all' ? 'KR' : regionCountry(S.region), region: S.region === 'all' ? 'domestic' : /^cc:/.test(S.region) ? (S.db.places.find(x => x.country === S.region.slice(3))?.region || 'domestic') : S.region, name: '', cuisine: [], seasons: [], rating: 0, visits: 0, naver: {}, kakao: {} };
  const spots = S.db.places.filter(x => x.type === 'spot');
  const CU = p.country === 'KR' ? ['한식', '중식', '일식', '양식', '기타'] : ['현지', '해산물', '쌀국수', 'BBQ', '한식', '카페', '기타'];
  openSheet(`
    <div class="sheet-head"><h2>${isNew ? '장소 추가' : '수정'}</h2><button class="close" data-act="close">✕</button></div>
    <form class="form" id="pf">
      ${isNew ? '' : '<label class="pf-name">이름 <small style="color:var(--text-3)">(화면에 보이는 이름 · 한글/영문 자유)</small><input name="name" value="' + esc(p.name) + '" required></label>'}
      <div class="inline"><label>${isNew ? '장소 검색 (카카오·OSM)' : '위치 다시 찾기 <small style="color:var(--text-3)">(이름은 안 바뀜 · 좌표만)</small>'}<input id="pq" value="${isNew ? esc(p.name || '') : ''}" placeholder="${isNew ? '상호명 + 지역' : '예: ' + esc(p.address || p.name)}"></label><button type="button" class="primary" data-act="psearch">검색</button></div>
      <div class="hits" id="phits" hidden></div>
      ${isNew ? '<div class="pf-picked" id="pf-picked" hidden></div><label class="pf-name">이름 <small style="color:var(--text-3)">(검색 결과를 고르면 자동 · 비워 두면 첫 번째 결과로)</small><input name="name" value="" placeholder="검색 결과를 누르면 채워져요"></label>' : ''}
      <div class="two">
        <label>유형<select name="type"><option value="restaurant"${p.type === 'restaurant' ? ' selected' : ''}>식당</option><option value="spot"${p.type === 'spot' ? ' selected' : ''}>휴양지</option><option value="mine"${isMine(p) ? ' selected' : ''}>우리 장소 (본가 등)</option></select></label>
        <label>지역 그룹<input name="region" list="regions" value="${esc(p.region)}"><datalist id="regions">${regionsInDb().map(([r]) => `<option value="${r}">${regionLabel(r)}</option>`).join('')}</datalist></label>
      </div>
      <div class="three">
        <label>국가<select name="country">${countryOptions(p.country || 'KR')}</select></label>
        <label>위도<input name="lat" value="${p.lat ?? ''}" inputmode="decimal"></label>
        <label>경도<input name="lng" value="${p.lng ?? ''}" inputmode="decimal"></label>
      </div>
      <label>주소<input name="address" value="${esc(p.address || '')}"></label>
      <div class="two">
        <label>도<input name="do" value="${esc(p.do || '')}"></label>
        <label>시·군·구역<input name="si" value="${esc(p.si || p.zone || '')}"></label>
      </div>
      <label>별점 (0~5 · 0.5 단위)<input name="rating" type="number" min="0" max="5" step="0.5" value="${p.rating || 0}"></label>
      <label>종류 <div class="chips small" id="cu">${CU.map(c => `<button type="button" data-c="${c}" class="${cuisineOf(p).includes(c) ? 'on' : ''}">${c}</button>`).join('')}</div></label>
      <label>추천 계절 <div class="chips small" id="se">${['봄', '여름', '가을', '겨울'].map(c => `<button type="button" data-c="${c}" class="${(p.seasons || []).includes(c) ? 'on' : ''}">${c}</button>`).join('')}</div></label>
      <label>연계 휴양지<select name="spot_id"><option value="">없음</option>${spots.map(s => `<option value="${s.id}"${p.spot_id === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      <label>시그니처 메뉴<input name="signature" value="${esc(p.signature || '')}"></label>
      <label>설명<textarea name="desc">${esc(p.desc || '')}</textarea></label>
      <div class="two"><label>장점<input name="pros" value="${esc(p.pros || '')}"></label><label>단점<input name="cons" value="${esc(p.cons || '')}"></label></div>
      <label>비고<input name="note" value="${esc(p.note || '')}"></label>
      <div class="two"><label>카카오 링크<input name="kakao_url" value="${esc(p.kakao?.url || '')}"></label><label>전화<input name="phone" value="${esc(p.kakao?.phone || '')}"></label></div>
      <div class="btns"><button type="submit" class="primary">${isNew ? '추가' : '저장'}</button><button type="button" data-act="close">취소</button></div>
    </form>`);
  const f = $('#pf');
  f.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.c) { b.classList.toggle('on'); return; }
    if (b.dataset.act === 'close') closeSheet();
    if (b.dataset.act === 'psearch') {
      b.textContent = '…';
      await loadGeo(); const hits = await geoSearch($('#pq').value.trim() || f.address.value.trim() || f.name.value, f.country.value, f.si.value, isNew);
      b.textContent = '검색';
      f._hits = hits; f._picked = null;
      showHits($('#phits'), hits, h => { f._picked = h; const pk = $('#pf-picked'); if (pk) { pk.hidden = false; pk.innerHTML = `✓ <b>${esc(h.name)}</b> <span>${esc(h.address || '')}</span>`; } if (!f.name.value.trim() || f.name.value.trim() === $('#pq').value.trim()) f.name.value = h.name; f.lat.value = h.lat;   /* 검색어(italy firenze) 대신 실제 장소 이름(Firenze) */ f.lng.value = h.lng; const c2 = ccAt(h.lat, h.lng); if (c2 && c2 !== f.country.value && f.country.querySelector(`option[value="${c2}"]`)) { f.country.value = c2; toast(`나라 자동: ${G_COUNTRY_KO[c2] || regionEn(c2)}`); } if (h.address) f.address.value = h.address; if (h.phone) f.phone.value = h.phone; if (isNew && f.type && !isMine(p)) { const ty = h.src === '카카오' ? (/^(FD6|CE7)$/.test(h.gc || '') ? 'restaurant' : 'spot') : /(시|군|구|도|섬|읍|면|해변|해수욕장|공원|산|호텔|리조트)$/.test(String(h.name || '').trim()) ? 'spot' : f.type.value; if (f.type.value !== ty) { f.type.value = ty; toast(ty === 'spot' ? '유형 자동: 휴양지' : '유형 자동: 식당'); } }   /* 11/08 카카오 분류로 식당/휴양지 자동 */ if (h.src === '구글') f._google = { rating: h.rating, reviews: h.reviews, url: h.url }; else if (h.url) f.kakao_url.value = h.url; }, isNew ? sp => { closeSheet(); openDetail(sp.id); toast(`이미 저장된 곳 · 「${sp.name}」`); } : null);
    }
  });
  $('#pq').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); f.querySelector('[data-act=psearch]').click(); } });   /* 11/05 검색칸 엔터 = 검색 (저장 X) */
  f.addEventListener('submit', e => {
    e.preventDefault();
    if (!f.name.value.trim()) {   /* 11/05 이름 비었으면: 고른 결과 → 첫 번째 결과 → 검색어 */
      const h = f._picked || (f._hits || [])[0];
      if (h) $('#phits').querySelector(`[data-i="${(f._hits || []).indexOf(h)}"]`)?.click();
      if (!f.name.value.trim()) f.name.value = $('#pq').value.trim();
      if (!f.name.value.trim()) { toast('장소를 검색하거나 이름을 넣어주세요'); f.name.focus(); return; }
    }
    const d = Object.fromEntries(new FormData(f));
    const prevSpot = p.spot_id;
    Object.assign(p, { type: d.type, region: (d.country !== 'KR' && (!d.region.trim() || d.region.trim() === 'domestic')) ? ((d.si || '').trim().toLowerCase().replace(/\s+/g, '') || regionEn(d.country).toLowerCase()) : (d.region.trim() || 'domestic'), name: niceName(d.name), country: d.country, address: d.address.trim() || null,
      do: d.do.trim() || null, si: d.si.trim() || null, rating: Math.min(5, Math.max(0, Math.round((+d.rating || 0) * 2) / 2)), signature: d.signature.trim() || null, desc: d.desc.trim() || null,
      pros: d.pros.trim() || null, cons: d.cons.trim() || null, note: d.note.trim() || null, spot_id: d.spot_id || null,
      lat: d.lat ? +d.lat : null, lng: d.lng ? +d.lng : null,
      cuisine: $$('#cu button.on').map(b => b.dataset.c), seasons: $$('#se button.on').map(b => b.dataset.c),
      kakao: { ...(p.kakao || {}), url: d.kakao_url.trim() || null, phone: d.phone.trim() || null } });
    if (f._google) p.google = f._google;
    if (p.country !== 'KR' && p.si) { p.zone = p.si; }
    if (p.type === 'restaurant' && p.cuisine.length === 1 && p.country === 'KR') p.cuisine = p.cuisine[0];
    const sp = p.spot_id && placeById(p.spot_id); p.spot_name = sp ? sp.name : null;
    if (prevSpot !== p.spot_id) { const old = prevSpot && placeById(prevSpot); if (old?.restaurants) old.restaurants = old.restaurants.filter(x => x !== p.id); if (sp) { sp.restaurants ||= []; if (!sp.restaurants.includes(p.id)) sp.restaurants.push(p.id); } }
    if (isNew) S.db.places.push(p);
    if (isNew && S.region !== 'all' && S.region !== p.region) { S.region = 'all'; LS.set('region', 'all'); }   // 새로 넣은 곳이 지금 지역 필터에 가려지지 않게
    if (isNew) { S.q = ''; $$('#q, #q-hdr, #q-pc').forEach(i => { if (i) i.value = ''; }); }
    if (isNew && S.radius) { const dk = distInfo(p)?.km; if (dk != null && dk > S.radius) { S.radius = null; LS.set('radius', null); } }
    markDirty(); renderRegionChips(); renderTagChips(); renderList(); closeSheet();
    if (isNew && hasCoord(p)) { try { map.setView([p.lat, p.lng], 12); } catch {} }
    if (isNew && p.type === 'spot' && hasCoord(p) && !distInfo(p)?.fly) {   /* 거점 없는 먼 나라(신혼여행지 등)는 근처 식당 추천 생략 */ toast('추가됨 — 근처 식당 추천'); openRecommend(p); } else { openDetail(p.id); toast(isNew ? '추가됨' : '저장됨'); }
  });
}
function savedMatch(h) {                                           // 11/07 새 검색 결과가 이미 저장된 장소인지 (150m 안 · 이름 겹침)
  if (!hasCoord(h)) return null; const nk = x => String(x || '').replace(/\s|\(.*?\)/g, '').toLowerCase(), a = nk(h.name);
  return S.db.places.find(p => hasCoord(p) && haversine(p, h) < .15 && (nk(p.name).includes(a.slice(0, 4)) || a.includes(nk(p.name).slice(0, 4)))) || null;
}
function showHits(el, hits, pick, openSaved) {
  if (!hits.length) { el.hidden = false; el.innerHTML = '<button type="button" disabled>검색 결과 없음</button>'; return; }
  el.hidden = false; const sv = hits.map(h => openSaved ? savedMatch(h) : null);
  el.innerHTML = hits.map((h, i) => `<button type="button" data-i="${i}"${sv[i] ? ' class="saved"' : ''}>${esc(h.name)}${sv[i] ? ' <em class="sv">저장됨 ✓ 열기</em>' : ''}<small>${esc(h.address || '')} · ${h.src}</small></button>`).join('');
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; const i = +b.dataset.i, h = hits[i]; if (sv[i]) { el.hidden = true; return openSaved(sv[i]); } pick(h); el.hidden = true; toast(`「${h.name}」 선택 · 이름·주소·좌표 입력됨`); };
}

/* ---------------- 지오코딩 ---------------- */
function loadKakao(quiet) {
  const key = LS.get('kakaoJsMine', '') || S.db.meta.kakaoKey; if (!key || S.kakaoReady || window.kakao) return Promise.resolve(!!window.kakao);
  return new Promise(res => {
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;
    s.onload = () => kakao.maps.load(() => { S.kakaoReady = true; res(true); });
    s.onerror = () => { if (!quiet) toast('카카오 SDK 로드 실패 — 키·도메인 등록 확인'); res(false); };
    document.head.appendChild(s);
  });
}
function kakaoSearch(q) {
  return new Promise(res => {
    if (!window.kakao?.maps?.services) return res([]);
    new kakao.maps.services.Places().keywordSearch(q, (data, status) => {
      if (status !== kakao.maps.services.Status.OK) return res([]);
      res(data.slice(0, 6).map(d => ({ name: d.place_name, lat: +d.y, lng: +d.x, address: d.road_address_name || d.address_name, phone: d.phone, url: d.place_url, gc: d.category_group_code || '', src: '카카오' })));   /* 11/08 gc: FD6 음식점 · CE7 카페 */
    });
  });
}
async function osmSearch(q, cc) {
  try {
    const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=ko,en&q=${encodeURIComponent(q)}${cc && cc !== 'OTHER' ? '&countrycodes=' + (cc === 'GU' ? 'gu' : cc.toLowerCase()) : ''}`;
    const r = await fetch(u); if (!r.ok) return [];
    return (await r.json()).map(d => ({ name: d.name || d.display_name.split(',')[0], lat: +d.lat, lng: +d.lon, address: d.display_name, src: 'OSM' }));
  } catch { return []; }
}
async function geoSearch(q, country, area, wide) {
  q = (q || '').trim(); if (!q) return [];
  if (country === 'KR') {
    await loadKakao();
    let hits = await kakaoSearch(area ? `${area} ${q}` : q);
    if (!hits.length && area) hits = await kakaoSearch(q);
    if (wide) {   /* 11/07 새 장소: 국내(카카오) + 전 세계 같이 — 한글로 친 해외 장소(콜로세움 등)도 한 번에 */
      const w = await geoSearch(q, 'OTHER');
      const near = (a, b) => Math.abs(a.lat - b.lat) < .002 && Math.abs(a.lng - b.lng) < .002;
      const add = w.filter(x => !hits.some(h => near(h, x))).map(x => ({ ...x, src: '🌍 ' + x.src }));
      return [...hits.slice(0, 6), ...add.slice(0, 6)];
    }
    if (!hits.length) hits = await osmSearch(q, 'KR');
    if (!hits.length && /[A-Za-z]{3,}/.test(q)) return geoSearch(q, 'OTHER');   // 영문 입력(예: italy firenze)이면 해외로 다시
    return hits;
  }
  const cc = country && country !== 'OTHER' ? country : '';
  if (googleKey()) { const g = await googleSearch(cc ? `${q} ${regionEn(cc)}` : q, null); if (g.length) return g; }   // 해외: 거점(덕소) 주변으로 좁히지 않음
  let r = await osmSearch(q, cc); if (!r.length && cc) r = await osmSearch(q, ''); return r;
}
const KO_RGN = (() => { try { return new Intl.DisplayNames(['ko'], { type: 'region' }); } catch { return null; } })();
function ccKo(cc) { return G_COUNTRY_KO[cc] || (S.geoWorld?.features.find(f => f.properties.cc === cc) || {}).properties?.n || (() => { try { const n = KO_RGN?.of(cc); return n && n !== cc ? n : null; } catch { return null; } })() || regionEn(cc); }   /* 11/07 지도 안 불러와도 한글 나라 이름 */
function ccAt(lat, lng) { if (lat == null || !S.geoWorld) return ''; const f = S.geoWorld.features.find(f => geoHit(f.geometry, +lng, +lat)); return f ? f.properties.cc : ''; }
function countryOptions(sel) {                                     // 나라 선택 (자주 + 전체 가나다)
  const all = (S.geoWorld?.features || []).map(f => [f.properties.cc, f.properties.n]).filter(([c]) => c && c.length === 2); for (const c of ['NR', 'CK', 'MH', 'PW', 'FM', 'KI', 'TV', 'WS', 'TO', 'NU', 'TK', 'FJ', 'SB', 'VU', 'PG', 'PF', 'NC', 'SG', 'HK', 'MT', 'MU', 'SC', 'CV', 'GH', 'EC']) if (!all.some(x => x[0] === c)) all.push([c, ccKo(c)]);   /* 12/27 출장 섬나라 */
  all.sort((a, b) => a[1].localeCompare(b[1], 'ko'));
  const top = ['KR', 'VN', 'TH', 'GU', 'JP', 'AU', 'US'], ko = c => G_COUNTRY_KO[c] || (all.find(x => x[0] === c) || [])[1] || ccKo(c);
  if (sel && !top.includes(sel) && !all.some(x => x[0] === sel)) top.push(sel);
  return `<optgroup label="자주">${top.map(c => `<option value="${c}"${c === sel ? ' selected' : ''}>${esc(ko(c))}</option>`).join('')}</optgroup>${all.length ? `<optgroup label="전체 (가나다)">${all.filter(([c]) => !top.includes(c)).map(([c, n]) => `<option value="${c}"${c === sel ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>` : ''}<option value="OTHER"${sel === 'OTHER' ? ' selected' : ''}>기타</option>`;
}
async function geocodePlace(p) {
  const name = p.name.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  let hits = [];
  if (p.country === 'KR') hits = await geoSearch(name, 'KR', p.si || (p.spot_id && placeById(p.spot_id)?.si) || '');
  else { if (googleKey()) hits = await googleSearch(`${name} ${p.address || p.zone || ''}`.trim(), S.db.bases.find(b => b.country === p.country) || S.base); if (!hits.length && p.address) hits = await osmSearch(p.address, p.country); if (!hits.length) hits = await osmSearch(name.split(' ').slice(-2).join(' ') + ' ' + (p.zone === '깜란' ? 'Cam Ranh' : 'Nha Trang'), p.country); }
  if (!hits.length) return null;
  const h = hits[0];
  p.lat = h.lat; p.lng = h.lng; p.address ||= h.address; if (h.src === '구글') p.google = { rating: h.rating, reviews: h.reviews, url: h.url }; else if (h.url) p.kakao = { ...(p.kakao || {}), url: h.url, phone: h.phone || p.kakao?.phone }; p.geo_src = h.src; p.geo_auto = true;
  return h.name;
}
async function geocodeAll(btn, bar) {
  const todo = S.db.places.filter(p => !hasCoord(p));
  if (!todo.length) return toast('좌표 없는 장소 없음');
  if (todo.some(p => p.country === 'KR') && !S.db.meta.kakaoKey) toast('국내 장소는 카카오 키가 있어야 정확합니다 (OSM 대체 시도)', 3500);
  btn.disabled = true; let n = 0, ok = 0;
  for (const p of todo) {
    const r = await geocodePlace(p); if (r) ok++;
    n++; bar.style.width = (n / todo.length * 100) + '%'; btn.textContent = `좌표 수집 ${n}/${todo.length}`;
    if (p.country !== 'KR') await new Promise(r => setTimeout(r, 1100));   // Nominatim 1req/s
  }
  btn.disabled = false; btn.textContent = '좌표 일괄 수집'; markDirty(); renderList(); toast(`완료: ${ok}/${todo.length} 좌표 확보`); renderSettings();
}

/* ---------------- 여행 ---------------- */
function tripDates(t) {                                       // 일자 라벨("10/21 (월)") + 연도 → 날짜 범위
  const days = [...new Set(t.items.map(i => i.day).filter(Boolean))];
  const ds = days.map(d => { const m = d.match(/(\d{1,2})\/(\d{1,2})/); return m ? new Date(t.year, +m[1] - 1, +m[2]) : null; }).filter(Boolean);
  if (!ds.length) { if (t.start) { const a = new Date(t.start + 'T00:00:00'), z = new Date((t.end || t.start) + 'T00:00:00'); return { days, start: a, end: z, nights: Math.round((z - a) / 864e5) }; } return { days, start: null, end: null, nights: 0 }; }   // 간단 기록(start·end)
  const start = ds[0], end = ds[ds.length - 1]; const nights = Math.round((end - start) / 864e5);
  return { days, start, end, nights };
}
const md = d => d ? `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}` : '';
function dday(t) { const { start } = tripDates(t); if (!start) return null; const n = Math.round((start - new Date(new Date().toDateString())) / 864e5); return n; }
function tripRestCount(t) { return t.items.filter(i => i.place_id ? placeById(i.place_id)?.type === 'restaurant' : /식|점심|저녁|중식|석식|조식|카페|맛집/.test(i.activity || '')).length; }
function renderTrips() {
  const el = $('#trips');
  if (!S.trip) {                                                 // 08a 여행 목록
    const trips = S.db.trips.slice().sort((a, b) => (dday(b) ?? -9999) - (dday(a) ?? -9999) || b.year - a.year);
    const up = trips.find(t => (dday(t) ?? -1) >= 0) || trips[0];
    const bizL = trips.filter(t => t !== up && isBiz(t)), rest = trips.filter(t => t !== up && !isBiz(t)), bizN = new Set(S.db.trips.filter(isBiz).map(t => t.grp || t.id)).size;   /* 12/27 출장은 아래 따로 모음 */
    const cover = t => { const { start, end, nights } = tripDates(t); const dd = dday(t);
      return `<button class="tp-big" data-id="${t.id}" style="${tripCoverStyle(t)}"><span class="num k">${dd != null && dd >= 0 ? `D-${dd}` : t.year} · ${t.country === 'KR' ? '국내' : COUNTRY_EN[t.country] || regionEn(t.country).toUpperCase()}${isBiz(t) ? ' · 💼 아빠의 출장' : ''}</span><span class="serif city">${esc(tripName(t))}</span><span class="sub">${t.ym ? ymTxt(t) : start ? `${t.year}.${md(start)} – ${md(end)} · ${nights}박 ${nights + 1}일` : `${t.items.length}개 일정`}</span>
        <span class="pills"><span>일정 ${t.items.length}</span><span>식당 ${tripRestCount(t)}</span></span>${t.country !== 'KR' ? `<img class="globe" src="${asset('assets/mark-globe.png')}" alt="">` : `<img class="stamp" src="${asset('assets/mark-stamp-white.png')}" alt="">`}</button>`; };
    const small = t => `<button class="tp-sm" data-id="${t.id}" style="${tripCoverStyle(t)}"><span class="num k">${t.year}${t.country === 'KR' ? ' · 국내' : ''}${isBiz(t) ? ' · 💼 출장' : ''}</span><span class="serif city">${esc(tripName(t))}</span>${(dday(t) ?? -1) < 0 ? `<img class="stamp" src="${asset('assets/mark-stamp-white.png')}" alt="">` : `<img class="globe" src="${asset('assets/mark-globe.png')}" alt="">`}</button>`;
    el.innerHTML = `<div class="tp-hd"><b>여행</b><button class="chip on rw" data-act="planner" style="height:36px">+ 새 여행</button></div>
      <div class="tp-list">${up ? cover(up) : '<div class="help">아직 여행이 없습니다.</div>'}<div class="tp-grid">${rest.map(small).join('')}</div>${bizL.length ? `<details class="tp-biz"${S.bizOpen ? ' open' : ''}><summary>💼 아빠의 출장 <b>${bizN}번</b></summary><div class="tp-bizl">${bizL.map(t => `<button data-id="${t.id}"><span>${esc(t.ym ? ymTxt(t) : t.start ? t.start.slice(0, 7).replace('-', '.') : String(t.year))}</span><b>${esc(tripName(t))}</b><small>${esc(ccKo(t.country))}</small></button>`).join('')}</div></details>` : ''}
      <div class="btns" style="margin:4px 0 0"><button class="rw" data-act="newtrip">＋ 지난 여행 간단 추가</button><button class="rw" data-act="newbiz">＋ 💼 출장 추가</button><button data-act="xlsxall">엑셀 내보내기</button><button class="rw" data-act="importtrip" title="준준 안내서 HTML · 여행 JSON">⇪ 일정 파일 가져오기</button><input type="file" id="ti-file" accept=".html,.htm,.json" hidden></div><p class="cap3 ti-hint">안내서 HTML이나 여행 JSON 파일을 이 화면에 끌어다 놓아도 추가됩니다</p></div>`;
    $('#ti-file').onchange = e => { importTripFile(e.target.files[0]); e.target.value = ''; };
    el.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.id) { S.trip = S.db.trips.find(t => t.id === b.dataset.id); S.tripDay = 0; renderTrips(); focusTrip(); loadGeo().then(() => S.trip && tripTitle(S.trip)); } if (b.dataset.act === 'newtrip') openTripForm(); if (b.dataset.act === 'newbiz') openTripForm('biz'); if (b.dataset.act === 'planner') openPlanner(); if (b.dataset.act === 'xlsxall') exportXlsx(); if (b.dataset.act === 'importtrip') $('#ti-file').click(); };
    return;
  }
  const t = S.trip, { days, start, end } = tripDates(t);              // 08b 타임라인
  const day = days[S.tripDay] || days[0];
  const items = t.items.filter(i => i.day === day);
  const region = tripRegion(t);
  const base = S.db.bases.find(b => b.default_for === region);
  const kindOf = it => { const p = it.place_id && placeById(it.place_id); if (p) return p.type === 'spot' ? ['spot', 'var(--cat-spot)'] : ['meal', catColor(p)]; if (/출발|귀가|복귀|숙소|체크인|체크아웃|공항|이동/.test(it.activity || '')) return ['base', 'var(--pin)']; if (/식|점심|저녁|중식|석식|조식|카페|맛집/.test(it.activity || '')) return ['meal', 'var(--cat-local)']; return ['spot', 'var(--cat-spot)']; };
  let prevPlace = base;
  const rows = items.map((it, i) => {
    const isBase = /출발|귀가|복귀|숙소|체크인|체크아웃|공항/.test(it.activity || '');
    const m = it.place_id ? placeById(it.place_id) : (it.place && !isBase && matchPlace(it.place));
    if (/^이동/.test(it.activity || '')) return `<span class="num cap3">${esc(it.time || '')}</span><div class="mv"><span></span></div><div class="mvt">차 ${esc(it.note || '')}</div>`;
    const [kind, color] = kindOf(it);
    let legTxt = '';
    if (m && hasCoord(m) && prevPlace && hasCoord(prevPlace) && prevPlace !== m) { const L = leg(prevPlace, m); legTxt = `<span class="num cap3"></span><div class="mv"><span></span></div><div class="mvt">차 ${L.min}분 · ${fmtKm(L.km)}km</div>`; }
    if (m && hasCoord(m)) prevPlace = m;
    const os = m && openState(m), ol = os && OPEN_LABEL[os];
    const card = `<div class="tl-card${kind === 'meal' ? ' meal' : ''}"><div style="flex:1;min-width:0"><b>${esc(it.activity || it.place || '')}</b><p class="cap">${esc([m ? (m.type === 'spot' ? '휴양지' : cuisineOf(m)[0]) : '', it.place && it.place !== it.activity ? it.place : '', it.note].filter(Boolean).join(' · '))}</p>${m && m.tags?.length ? `<div class="tags">${m.tags.slice(0, 2).map(x => `<span class="chip soft">#${esc(x)}</span>`).join('')}</div>` : ''}</div>${ol ? `<span class="num ${ol[1]}">${ol[0]}</span>` : ''}<button class="lnk rw" data-edititem="${t.items.indexOf(it)}" title="수정">✎</button>${m ? `<button class="lnk" data-go="${m.id}">›</button>` : (it.place && !isBase && !/미정/.test(it.place) ? `<button class="lnk rw" data-addplace="${t.items.indexOf(it)}">＋등록</button>` : '')}</div>`;
    return legTxt + `<span class="num cap">${esc(it.time || '')}</span><div class="dotcol"><span class="dot" style="background:${color};box-shadow:0 0 0 1px ${color}"></span>${i < items.length - 1 ? '<span class="line"></span>' : ''}</div><div class="cardcol">${card}</div>`;
  }).join('');
  el.innerHTML = `
    <div class="tp-hero" style="${tripCoverStyle(t)}"><div class="tp-top"><button class="back" data-act="back">‹</button><div style="display:flex;gap:6px"><button class="pill" data-act="tshare">↗</button>${/url\(/.test(tripCoverStyle(t)) && !/trip-cover-/.test(tripCoverStyle(t)) ? '<button class="pill rw pill-pos" data-act="tpos" title="표지 보이는 위치">⌖</button>' : ''}<button class="pill rw" data-act="edit-trip">편집</button></div></div>
      <div class="tp-title"><span class="serif">${esc(tripName(t))}</span><span class="num">${t.ym ? ymTxt(t) : start ? `${md(start)}–${md(end)}` : t.year}${base ? ` · 거점 ${esc(base.name.replace(/\s*\(.*\)/, ''))}` : ''}</span></div></div>
    <div class="daytabs">${days.map((d, i) => { const m2 = d.match(/(\d{1,2})\/(\d{1,2})/); return `<button data-day="${i}" class="${i === S.tripDay ? 'on' : ''}">D${i + 1}<b class="num">${m2 ? `${m2[1].padStart(2, '0')}.${m2[2].padStart(2, '0')}` : esc(d)}</b></button>`; }).join('')}</div>
    ${tripPhotosHtml(t)}
    <div class="tl-wrap"${!(t.items || []).length ? ' style="display:none"' : ''}><div class="legend"><span class="chip"><i style="background:var(--cat-spot)"></i>휴양지</span><span class="chip"><i style="background:var(--cat-seafood)"></i>식사</span><span class="chip"><i class="dash"></i>이동</span></div>
      <div class="tl2">${rows || '<div class="help">이 날 일정이 없습니다.</div>'}</div></div>
    <div class="tp-acts">${tripStops(t).length > 1 ? '<button class="jj-sim" data-act="jjsim">▶ 준준지도로 따라가 보기</button>' : ''}<button class="rw" data-act="tphoto">📷 사진 추가</button>${t.plan ? '<button class="rw" data-act="replan">플래너로 다시 열기</button>' : ''}<button data-act="region">${regionLabel(region)} 식당 보기</button><button data-act="txlsx">엑셀</button><button data-act="journal">여행기</button><button data-act="guide">안내서 만들기</button><button class="rw danger" data-act="deltrip">여행 삭제</button></div>
    <button class="fab-add rw" data-act="additem">+ 일정 추가</button>`;
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'back') { S.trip = null; renderTrips(); }
    if (b.dataset.act === 'jjsim') { simJJ({ title: tripName(t), back: 'trip', T: t }); return; }
    if (b.dataset.act === 'region') { S.region = region; S.scope = 'all'; renderRegionChips(); renderList(); showView('explore'); fitToVisible(); }
    if (b.dataset.day != null) { S.tripDay = +b.dataset.day; renderTrips(); }
    if (b.dataset.go) openDetail(b.dataset.go);
    if (b.dataset.addplace != null) { const it = t.items[b.dataset.addplace]; openPlaceForm({ id: uid(), type: 'restaurant', country: t.country, region, name: it.place, cuisine: [], seasons: [], rating: 0, visits: 0, naver: {}, kakao: {}, note: it.activity }); }
    if (b.dataset.act === 'additem') openItemForm(t);
    if (b.dataset.act === 'tphoto') return isRO() ? goToken() : openTripPhotos(t);
    if (b.dataset.tpost) { showView('journal'); openTripPost(t, { page: true }); window.scrollTo?.(0, 0); $('#view-journal')?.scrollTo?.(0, 0); return; }   /* 11/08 발자취 글 보기와 같은 화면 */
    if (b.dataset.tpsb != null) { LS.set('tpSb', b.dataset.tpsb === '1'); return renderTrips(); }
    if (b.dataset.tplb != null) { const ps = tripAllPhotos(t); return openLightbox(ps.map(x => photoUrl(x.path)), +b.dataset.tplb, `${tripName(t)} ${t.year || ''}`, { raws: ps.map(x => x.path), dates: ps.map(x => x.date), covers: [{ label: '여행 표지', now: () => t.coverPhoto, set: path => { t.coverPhoto = path; markDirty(); renderTrips(); toast('여행 표지로 지정했어요'); } }], delLabel: '여행에서 빼기', del: k => { const ph = ps[k].path; if (!(t.photos || []).some(x => x.path === ph)) { toast('장소 기록 사진이에요 — 그 장소의 방문 기록에서 빼주세요', 3500); return false; } t.photos = t.photos.filter(x => x.path !== ph); if (t.coverPhoto === ph) delete t.coverPhoto; ps.splice(k, 1); markDirty(); renderTrips(); } }); }
    if (b.dataset.act === 'tpos') return openPosEditor((tripCoverStyle(t).match(/url\('([^']+)'\)/) || [])[1]);   /* 11/07 */
    if (b.dataset.act === 'edit-trip') openTripEdit(t);
    if (b.dataset.act === 'tshare') shareLink('t', t.id, t.title);
    if (b.dataset.act === 'txlsx') exportXlsx({ trip: t });
    if (b.dataset.act === 'guide') openGuideMenu(t);
    if (b.dataset.act === 'journal') openJournal({ tripId: t.id });
    if (b.dataset.act === 'deltrip') { if (b.dataset.c) { trashPut('trip', t); S.db.trips = S.db.trips.filter(x => x !== t); markDirty(); S.trip = null; renderTrips(); toast('여행 삭제 — 설정 › 휴지통에서 30일 안에 복원 가능'); } else { b.dataset.c = 1; b.textContent = '정말 삭제? (한 번 더)'; setTimeout(() => { if (b.isConnected) { delete b.dataset.c; b.textContent = '여행 삭제'; } }, 4000); } return; }
    if (b.dataset.act === 'replan') openPlanner({ tripId: t.id, title: t.title, region: t.plan.region, start: t.plan.start, days: t.plan.days, maxSpots: t.plan.maxSpots, spots: t.plan.spots, dayOrders: t.plan.dayOrders, stayOverride: t.plan.stayOverride, forceMeals: t.plan.forceMeals, area: t.plan.area, autoFill: t.plan.autoFill, lodge: t.plan.lodge, radiusKm: t.plan.radiusKm, candPick: t.plan.candPick, mealKm: t.plan.mealKm, zone: t.plan.zone, country: t.plan.country });
    if (b.dataset.edititem != null) openItemEdit(t, +b.dataset.edititem);
  };
}
function openItemEdit(t, idx) {                                  // 타임라인 항목 시간·내용 수정·삭제
  const it = t.items[idx]; if (!it) return;
  openSheet(`<div class="sheet-head"><h2>일정 수정</h2><button class="close" data-act="close">✕</button></div>
    <form class="form" id="ief"><div class="two"><label>일자<input name="day" value="${esc(it.day || '')}"></label><label>시간<input name="time" value="${esc(it.time || '')}" placeholder="12:30"></label></div>
    <label>내용<input name="activity" value="${esc(it.activity || '')}" required></label><label>장소<input name="place" value="${esc(it.place || '')}"></label><label>비고<input name="note" value="${esc(it.note || '')}"></label>
    <div class="btns"><button class="primary">저장</button><button type="button" class="danger" data-act="del">삭제</button></div></form>`);
  const f = $('#ief');
  f.addEventListener('submit', e => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); Object.assign(it, { day: d.day.trim(), time: d.time.trim(), activity: d.activity.trim(), place: d.place.trim() || null, note: d.note.trim() || null }); t.items.sort((a, b) => (a.day || '').localeCompare(b.day || '') || (a.time || '').localeCompare(b.time || '')); markDirty(); closeSheet(); renderTrips(); });
  f.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.act === 'close') closeSheet(); if (b.dataset.act === 'del') { t.items.splice(idx, 1); markDirty(); closeSheet(); renderTrips(); } });
}
function openTripEdit(t) {
  openSheet(`<div class="sheet-head"><h2>여행 편집</h2><button class="close" data-act="close">✕</button></div>
    <form class="form" id="tef"><label>제목<input name="title" value="${esc(t.title)}" required></label>
    ${t.items.length ? '' : `<label>표지 이름 <small style="color:var(--text-3)">(비우면 자동: ${esc(tripAuto({ ...t, cover: null })?.name || '제목')} — 도시 1곳 → 도시 · 여러 도시 → 나라 · 여러 나라 → 대륙)</small><input name="cover" value="${esc(t.cover || '')}" placeholder="자동"></label><div class="two"><label>시작일<input name="start" type="date" value="${esc(t.start || '')}"></label><label>마지막 날<input name="end" type="date" value="${esc(t.end || '')}"></label></div>`}<label>여행 종류 <small style="color:var(--text-3)">(자동 = 해외에 아빠 혼자면 출장)</small><select name="kind"><option value=""${!t.kind ? ' selected' : ''}>자동</option><option value="fam"${t.kind === 'fam' ? ' selected' : ''}>👨‍👩‍👦‍👦 가족 여행</option><option value="biz"${t.kind === 'biz' ? ' selected' : ''}>💼 아빠 출장</option></select></label><label>영문 제목 <small style="color:var(--text-3)">(여행 열 때 크게 나오는 글자 · 비우면 자동: ${esc((t.cover ? null : tripAuto(t))?.en || enName(t.cover || tripCity(t), t.country) || '')})</small><input name="en" value="${esc(t.en || '')}" placeholder="자동" autocomplete="off"></label><div class="three"><label>도시${t.items.length ? ' <small style="color:var(--text-3)">(표지 큰 글씨)</small>' : ''}<input name="city" value="${esc(t.city)}" required></label><label>국가<input name="country" value="${esc(t.country)}"></label><label>연도<input name="year" type="number" value="${t.year}"></label></div>
    ${t.country && t.country !== 'KR' ? `<div class="via-f"><label>✈ 갈 때 경유 <small>(비우면 직항 · 예: 암스테르담 · IST)</small><input name="via" list="ap-list" autocomplete="off" value="${esc(viaTxt(t.via))}" placeholder="직항"></label>
    <label>✈ 올 때 경유 <small>(비우면 갈 때와 같음 · 직항이면 '직항')</small><input name="viaBack" list="ap-list" autocomplete="off" value="${esc(t.viaBack ? (t.viaBack.length ? viaTxt(t.viaBack) : '직항') : '')}" placeholder="갈 때와 같음"></label>${apDatalist()}</div>` : ''}
    <div class="sec">일정 ${t.items.length}개 <span class="sec-note">✕로 삭제</span></div>
    <div class="sublist">${t.items.map((it, i) => `<button type="button" data-del="${i}"><span class="mono" style="color:var(--text-2)">${esc(it.day || '')} ${esc(it.time || '')}</span><span style="flex:1;text-align:left;margin-left:8px">${esc(it.activity || '')}${it.place ? ' · ' + esc(it.place) : ''}</span><span>✕</span></button>`).join('')}</div>
    <div class="btns"><button class="primary">저장</button><button type="button" class="danger" data-act="deltrip">여행 삭제</button></div></form>`);
  const f = $('#tef');
  f.addEventListener('submit', e => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); t.title = niceName(d.title); t.city = niceName(d.city); t.country = d.country.trim().toUpperCase(); t.year = +d.year; if ('via' in d) { const a = viaParse(d.via), b = viaParse(d.viaBack); if (a.ok.length) t.via = a.ok; else delete t.via; if (d.viaBack.trim()) t.viaBack = b.ok; else delete t.viaBack; const bad = [...a.bad, ...b.bad]; if (bad.length) setTimeout(() => toast(`모르는 공항: ${bad.join(', ')} — 공항 코드(예: IST)로 넣어주세요`, 4000), 300); }   /* 11/07 경유 */ if (!t.items.length) { t.cover = niceName(d.cover || '') || null; if ('en' in d) { const e = (d.en || '').trim(); if (e) t.en = e; else delete t.en; } if ('kind' in d) { if (d.kind) t.kind = d.kind; else delete t.kind; }   /* 11/07 여행 종류 */   /* 11/07 영문 제목 직접 */ if (d.start) { if (t.ym && (d.start !== t.start || (d.end && d.end !== t.end))) delete t.ym;   /* 정확한 날짜를 넣으면 */ t.start = d.start; t.end = d.end && d.end >= d.start ? d.end : d.start; t.year = +d.start.slice(0, 4); } } markDirty(); closeSheet(); renderTrips(); });
  f.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.act === 'close') closeSheet(); if (b.dataset.del != null) { t.items.splice(+b.dataset.del, 1); markDirty(); openTripEdit(t); } if (b.dataset.act === 'deltrip') { if (b.dataset.c) { trashPut('trip', t); S.db.trips = S.db.trips.filter(x => x !== t); markDirty(); closeSheet(); S.trip = null; renderTrips(); } else { b.dataset.c = 1; b.textContent = '정말 삭제? (다시 클릭)'; } } });
}
// 안내서 스킬(trip-guide-html)용 JSON 내보내기
function guideData(t) {                                          // trip-guide-html v2 입력 스키마(2-1절)
  const region = t.plan?.region || tripRegion(t);
  const lodge = t.plan?.lodge && hasCoord(t.plan.lodge) ? t.plan.lodge : null;
  const base = lodge || S.db.bases.find(b => b.default_for === region) || baseFor({ country: t.country, region }) || S.base;
  const ids = new Set(t.items.map(i => i.place_id).filter(Boolean));
  const inTrip = S.db.places.filter(p => ids.has(p.id));
  for (const p of inTrip) if (p.type === 'spot') for (const r of S.db.places) if (r.spot_id === p.id) ids.add(r.id);   // 일정 휴양지의 연계 식당
  const anchors = [...inTrip.filter(hasCoord), ...(base && hasCoord(base) ? [base] : [])];
  const near = p => hasCoord(p) && anchors.some(a => haversine(a, p) <= 15);       // 일정·숙소 15km 안 등록 장소
  const pool = S.db.places.filter(p => ids.has(p.id) || (p.country === t.country && (t.country !== 'KR' ? p.region === region : near(p))));
  const abs = u => { if (!u) return null; if (/^(data:|https?:)/.test(u)) return u; try { return new URL(u, location.href).href; } catch { return u; } };
  const places = pool.map(p => { const d = base && hasCoord(base) && hasCoord(p) ? haversine(base, p) : null; const e = d != null ? roadEst(d, p.country) : null;
    return { id: p.id, type: p.type === 'mine' ? 'spot' : p.type, country: p.country, name: p.name, lat: p.lat ?? null, lng: p.lng ?? null, addr: p.address || '', tags: p.tags || [], hours: p.hours || null, parking: p.parking || null,
      google: p.google || {}, naver: p.naver || {}, kakao: p.kakao || {}, photo: abs(familyPhoto(p)), basePhoto: p.basePhoto ? { ...p.basePhoto, path: abs(photoUrl(p.basePhoto.path)) } : null,
      visitLog: (p.visitLog || []).map(v => ({ ...v, photo: abs(v.photo && photoUrl(v.photo)), photos: (v.photos || []).map(x => abs(photoUrl(x))) })),
      cuisine: cuisineOf(p).join(', ') || undefined, signature: p.signature || undefined, area: areaOf(p) || undefined, km: e ? Math.round(e.road * 10) / 10 : null, min: e ? e.min : null, q: [p.name, p.si || p.zone].filter(Boolean).join(' ') }; });
  const { start, end } = tripDates(t); const iso = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : undefined;
  const trip = { id: t.id, title: t.title, city: tripCity(t), country: t.country, year: t.year, planned: !!t.planned, start: t.plan?.start || iso(start), end: iso(end), travelers: familyNames(), interests: t.interests || [],
    items: t.items.map(i => ({ day: i.day, time: i.time, activity: i.activity, place: i.place, note: i.note || null, place_id: i.place_id || null })) };
  const out = { trip, places, base: base ? { name: base.name, lat: base.lat, lng: base.lng, addr: base.address || base.note || '' } : null, family: { ...(S.db.meta.family || {}) }, mode: t.country === 'KR' ? 'domestic' : 'overseas' };
  return { out, base, trip, places };
}
/* ---------------- 간이 안내서 (앱에서 바로 HTML · trip-guide-html v2 템플릿, 조사 섹션 없이) ---------------- */
const G_MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const G_COUNTRY_KO = { AU: '호주', VN: '베트남', JP: '일본', TH: '태국', US: '미국', GU: '괌', KR: '한국' };
async function toDataUri(src, side = 1600, q = 0.82) {          // 사진 → data URI (크면 축소)
  if (!src) return ''; if (src.startsWith('data:') && src.length < 400000) return src;
  try {
    const r = await fetch(src); if (!r.ok) return ''; const blob = await r.blob();
    const bmp = await createImageBitmap(blob); const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    if (k === 1 && blob.size < 450000) return await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  } catch { return ''; }
}
async function textOf(path, embedKey) { if (window[embedKey]) return window[embedKey]; const r = await fetch(path); if (!r.ok) throw new Error(path + ' ' + r.status); return r.text(); }
async function buildGuideHtml(t, onStep = () => {}) {
  const { out } = guideData(t); const trip = out.trip, base = out.base || {}, OV = out.mode === 'overseas';
  const hoursText = h => !h ? '' : typeof h === 'string' ? h : h.text || [h.open && h.close ? `${h.open}–${h.close}` : '', (h.closed || []).length ? `휴무 ${h.closed.join('·')}` : ''].filter(Boolean).join(' · ');
  const hasLL = p => typeof p.lat === 'number' && typeof p.lng === 'number';
  // 사진: 가족 사진 → 관광공사 → (여행 표지 · 계절 사진)
  const coverKey = Object.keys(TRIP_COVER).find(k => (trip.city || '').includes(k));
  onStep('표지 사진');
  const heroImg = await toDataUri(asset(coverKey ? `assets/trip-cover-${TRIP_COVER[coverKey]}.jpg` : `assets/hero-${SEASON_EN[seasonNow(trip.start ? new Date(trip.start + 'T00:00:00') : new Date())]}.jpg`), 2560, 0.84);
  const P = {}; const byName = {};
  const itemIds = new Set(trip.items.map(i => i.place_id).filter(Boolean));
  let n = 0; const total = out.places.filter(p => p.type !== 'restaurant').length;
  for (const p of out.places) {
    let photo = '', credit = '';
    if (p.type !== 'restaurant' || itemIds.has(p.id)) {             // 식당 사진은 일정에 있는 곳만 (용량)
      if (p.type !== 'restaurant') onStep(`사진 ${++n}/${total}`);
      if (p.photo) { photo = await toDataUri(p.photo); credit = photo ? '가족 사진' : ''; }
      if (!photo && p.basePhoto?.path) { photo = await toDataUri(p.basePhoto.path); credit = photo ? '한국관광공사' : ''; }
    }
    const q = { ...p, _photo: photo, _credit: credit }; P[p.id] = q; byName[p.name] = q;
  }
  // 일정
  const order = [], days = {}; for (const it of trip.items) { const lab = it.day || 'Day 1'; if (!days[lab]) { days[lab] = []; order.push(lab); } days[lab].push(it); }
  const itin = [], dayPhotos = [], appear = {};
  order.forEach((lab, di) => { const evs = [], route = []; let photo = '';
    for (const it of days[lab]) { const p = it.place_id ? P[it.place_id] : byName[it.place || ''];
      const desc = [it.place && !(it.activity || '').includes(it.place) ? it.place : '', it.note || ''].filter(Boolean).join(' · ');
      const visited = !!(p && (p.visitLog || []).length); evs.push(visited ? [it.time || '', it.activity || '', desc, true] : [it.time || '', it.activity || '', desc]);
      if (p) { appear[p.id] ||= `DAY ${di + 1} · ${lab}`; if (!route.includes(p.name)) route.push(p.name); photo ||= p._photo; } }
    itin.push({ title: evs.filter(e => e[1] && !/^(출발|귀가|숙소|이동)/.test(e[1])).slice(0, 2).map(e => e[1]).join(' · ') || evs.slice(0, 2).map(e => e[1]).join(' · '), level: '', events: evs, route: base.name && route.length ? [base.name, ...route, base.name] : route, notes: '' });
    dayPhotos.push(photo || heroImg); });
  const start = trip.start || '', end = trip.end || start;
  // 목적지
  const guide = Object.values(P).filter(p => p.type !== 'restaurant' && (itemIds.has(p.id) || !OV)).map(p => ({ tab: p.name.split(' · ')[0].slice(0, 14), name: p.name, en: '', when: appear[p.id] || (p.tags || []).join(' · '),
    dest: p.name + (p.addr ? ' ' + p.addr : ''), lat: hasLL(p) ? p.lat : null, lng: hasLL(p) ? p.lng : null, img: p._photo || heroImg,
    intro: [p.signature, p.addr, p._credit ? `사진 ${p._credit}` : ''].filter(Boolean), facts: [p.hours ? { k: '영업', v: hoursText(p.hours) } : null, !OV && p.parking?.type ? { k: '주차', v: p.parking.type } : null, (p.tags || []).length ? { k: '태그', v: p.tags.map(x => '#' + x).join(' ') } : null].filter(Boolean),
    how: [], see: [], tip: (p.visitLog || []).slice(-1).map(v => v.memo ? `우리 기록: “${v.memo}”` : '')[0] || '', booking: [], bookingNote: '' }));
  // 식당
  const rest = Object.values(P).filter(p => p.type === 'restaurant').map(p => { const km = p.km ?? (hasLL(p) && base.lat != null ? Math.round(haversine(base, p) * 10) / 10 : null);
    return [p.area || trip.city || '', p.name, p.name, p.cuisine ? p.cuisine.split(', ') : ['기타'], p.signature || '', p.addr || '', km, p.min ?? (km != null ? Math.round(km * 3 + 3) : null), (p.tags || []).join(' · '), p.q || p.name, hasLL(p) ? p.lat : null, hasLL(p) ? p.lng : null]; });
  const rcats = [...new Set(rest.flatMap(r => r[3]))].sort();
  const parking = OV ? [] : Object.values(P).filter(p => p.parking?.type).map(p => ({ k: p.name, v: [p.parking.type, p.parking.fee].filter(Boolean).join(' · ') || '주차 정보', sub: [p.parking.crowd, p.parking.note, (p.parking.lots || []).map(l => typeof l === 'string' ? l : l.name).join(' / ')].filter(Boolean).join(' · ') }));
  // 표지·브랜드
  onStep('로고·글꼴');
  const d2 = s => { const d = s ? new Date(s + 'T00:00:00') : null; return d && !isNaN(d) ? d : null; }; const sd = d2(start), ed = d2(end);
  const hrange = sd && ed ? `${String(sd.getDate()).padStart(2, '0')} ${G_MON[sd.getMonth()]} — ${String(ed.getDate()).padStart(2, '0')} ${G_MON[ed.getMonth()]} ${ed.getFullYear()}` : '';
  const FLIGHT = /\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?\d{2,4}\b/;
  const tt = trip.items.filter(it => it.time && FLIGHT.test(`${it.activity || ''} ${it.note || ''}`)).slice(0, 8).map(it => ({ k: it.activity, v: it.time, d: it.day }));
  const nights = sd && ed ? Math.max(0, Math.round((ed - sd) / 864e5)) : 0;
  const who = [trip.travelers?.length ? `${trip.travelers.length}명 (${trip.travelers.join(' + ')})` : '', sd && ed ? `${trip.city} ${nights}박` : '', base.name || ''].filter(Boolean).join(' · ');
  const brand = { logo: await toDataUri(asset('assets/logo-header.png'), 600), globe: OV ? await toDataUri(asset('assets/mark-globe.png'), 600) : '', stamp: await toDataUri(asset('assets/mark-stamp.png'), 600) }; brand.noStamp = !brand.stamp;
  const img = {}; for (const k of ['hero', 'prepare', 'phrases', 'missions', 'info', 'restaurants', 'tickets', 'docs']) img[k] = heroImg || dayPhotos[0] || '';
  const pages = [['Home', 0], ['Before You Go', 3], ['Itinerary', 1]]; if (guide.length) pages.push(['Destinations', 2]); if (rest.length) pages.push(['Restaurants', 7]); pages.push(['Info', 6]);
  const view = { brand, img, heroRange: hrange, heroCity: trip.city || '', heroTagline: trip.title || '', heroDesc: '', heroFoot: who, timetable: tt,
    planLabel: '계획 기준', transitFoot: '요금·소요시간은 대략값 · 지도 버튼은 인터넷 연결 필요', hasTransit: false, gMapLabel: '숙소에서 길찾기 ↗', eatNote: '영업시간·위치는 방문 전 지도 앱에서 재확인',
    prepareSub: '날씨·준비물은 출발 전 확인', hasBio: false, bioEn: '', bioTitle: '', bioNote: '', budgetSub: '현지 지출 기준', budgetNote: '', principles: [], principlesSub: '이번 일정의 기준',
    phrasesTitle: '', phrasesSub: '', missionTitle: '여행 미션', missionSub: '여행하면서 하나씩 체크',
    transfers: base.name ? [{ k: '숙소', title: base.name, lines: [base.addr].filter(Boolean), note: '', link: '', linkLabel: '' }] : [], transfersSub: '이동은 편하게, 예약은 명확하게',
    hasPay: false, payTitle: '', paySub: '', payNote: '', hasParking: !!parking.length, parkingNote: '주차 요금·혼잡도는 방문 전 지도 앱에서 재확인', sosNote: '휴대폰에 저장 + 종이로 한 장 출력해 가방에 보관',
    hasOps: false, opsTitle: '운영 확인', opsText: '', opsLinks: [], foodTitle: 'Local Food', foodSub: '꼭 먹어 볼 음식', foodNote: '맛집 위치는 Restaurants 탭 참고',
    restTitle: '구역별 식당 정리 · 일정이 바뀌어도 근처에서 고르기', restSub: '상호·주소 옆 복사 버튼 → 지도·택시 앱에 붙여넣기', distHead: '숙소에서', restFoot: '영업시간·위치는 방문 전 지도 앱에서 재확인',
    ticketGroups: [], ticketsSub: '', docLead: '', visaEn: '', visaTitle: '', visaSource: '', returnTitle: '귀국', hasVisa: false, hasArrival: false, hasPax: false, hasDecl: false, hasReturn: false, hasRefs: false,
    footCity: trip.city || '', footRange: (start ? start.replace(/-/g, '.') + '–' + (end || '').slice(5).replace(/-/g, '.') : '') + (trip.title ? ' · ' + trip.title : ''), footCredits: '사진: 우리 가족 · 한국관광공사 · 준준 TRIP' };
  const TRIP = { id: trip.id || 'trip', mode: out.mode, start, end, itin, labels: order, dayPhotos, tasks: [], tasksDone: [], pack: [], missions: [], facts: [], bio: [], budget: [],
    fx: OV ? { cur: '', rate: 1 } : { cur: '', rate: 1 }, contacts: [], rest, rcats, hotel: base.name || '', guide, guideFood: {}, phrases: [], transit: {}, infoTabs: [{ key: 'move', label: '이동 · 숙소' }, { key: 'sos', label: '비상 연락' }],
    extras: [], pay: [], parking, food: [], football: { title: '', lead: '', intro: '', labels: {}, record: [], history: [], clubs: [], players: [], legends: [], korea: [], recordNote: '', playersNote: '' },
    arrivalCard: [], travelers: [], declarations: [], refs: [], returnInfo: [], eta: { summary: '', tips: '', steps: [] }, docNote: '', pages, view };
  onStep('템플릿');
  let html = await textOf('guide/template.html', 'EMBED_GUIDE_TPL'); const tokens = await textOf('tokens.css', 'EMBED_TOKENS').catch(() => '');
  html = html.replace('__TRIP_DATA__', () => JSON.stringify(TRIP).replace(/<\//g, '<\\/')).replace('__TITLE__', () => (trip.title || trip.city || '여행 안내서').replace(/</g, '')).replace('/*__TOKENS_OVERRIDE__*/', () => tokens);
  return { html, fname: `${today().replace(/-/g, '.')}_${(trip.city || 'Trip').replace(/[\\/:*?"<>|\s]+/g, '_')}_Travel_Offline_간이.html` };
}
async function exportGuideHtml(t, btn) {
  const lab = btn?.textContent; const step = s => { if (btn) btn.textContent = `만드는 중… ${s}`; };
  if (btn) btn.disabled = true;
  try { const { html, fname } = await buildGuideHtml(t, step); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })); a.download = fname; document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 4000); toast(`간이 안내서 저장: ${fname} (${(html.length / 1e6).toFixed(1)}MB)`, 3500); }
  catch (err) { toast('안내서 만들기 실패: ' + err.message, 4000); }
  if (btn) { btn.disabled = false; btn.textContent = lab; }
}
function openGuideMenu(t) {                                      // 안내서: 간이(앱에서 바로 HTML) / 완성본(클로드 + 스킬)
  openSheet(`<div class="ks-sheet"><div class="hd"><button class="back" data-act="close">‹</button><div style="flex:1"><p class="cap3">${esc(tripCity(t))} · 오프라인 HTML</p><b>안내서 만들기</b></div></div>
    <div class="ks-body">
      <div class="grp" style="margin:0"><div style="flex-direction:column;align-items:stretch;gap:8px"><span><b>간이 안내서 · 바로 받기</b><p class="cap3">일정 · 목적지 · 식당 · 주차 · 우리 기록 · 사진(가족 → 관광공사 → 여행 표지). 인터넷 없이 열림. 준비물·현지 정보 같은 조사 내용은 없음</p></span><button class="btn pri" data-act="ghtml">HTML 바로 받기</button></div>
        <div style="flex-direction:column;align-items:stretch;gap:8px"><span><b>완성본 · 클로드에게 맡기기</b><p class="cap3">간이 내용 + 준비물·날씨·교통·현지 정보·관심사 탭까지 조사해서 시드니 안내서 수준으로. JSON 받아 클로드 대화에 첨부</p></span><button class="btn line" data-act="gjson">JSON + 요청문 받기</button></div></div>
    </div></div>`);
  $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.act === 'close') closeSheet(); if (b.dataset.act === 'ghtml') exportGuideHtml(t, b); if (b.dataset.act === 'gjson') exportGuideJson(t); };
}
function exportGuideJson(t) {                                    // 안내서용 JSON (클로드 + trip-guide-html 스킬로 완성본)
  const { out, base, trip, places } = guideData(t);
  const fname = `${today().replace(/-/g, '.')}_${tripCity(t)}_guide.json`;
  const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname; a.click();
  const prompt = `첨부한 ${fname}로 trip-guide-html 스킬을 써서 ${tripCity(t)} 오프라인 여행 안내서를 만들어줘.\n- 모드: ${out.mode === 'domestic' ? '국내' : '해외'} / 기간: ${trip.start || '?'} ~ ${trip.end || '?'} / 숙소: ${base?.name || '미정'}\n- guide 블록은 출처 있는 정보만, 없는 값은 지어내지 말 것\n- 여권·예약번호는 넣지 말 것\n- 결과 HTML 하나로 (사진·폰트 내장)`;
  openSheet(`<div class="ks-sheet"><div class="hd"><button class="back" data-act="close">‹</button><div style="flex:1"><p class="cap3">trip-guide-html v2</p><b>안내서 만들기</b></div></div>
    <div class="ks-body">
      <div class="grp" style="margin:0"><div><span style="flex:1">내보낸 파일<p class="cap3">${esc(fname)}</p></span><span class="ok">다운로드됨</span></div><div><span style="flex:1">포함<p class="cap3">일정 ${trip.items.length}줄 · 장소 ${places.length}곳 · 방문 기록 ${places.reduce((n, p) => n + p.visitLog.length, 0)} · 사진 ${places.filter(p => p.photo || p.basePhoto).length}</p></span></div><div><span style="flex:1">기준 숙소<p class="cap3">${esc(base?.name || '없음')}</p></span></div></div>
      <p class="cap">① 받은 JSON을 클로드 대화에 첨부 → ② 아래 요청문 복사해 붙여넣기 → ③ 결과 HTML을 폰에 저장 (인터넷 없이 열림)</p>
      <pre class="ks-code" id="gp" style="white-space:pre-wrap">${esc(prompt)}</pre>
      <button class="btn pri" data-act="copy">요청문 복사</button>
    </div></div>`);
  $('#sheet-inner').onclick = async e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.act === 'close') closeSheet();
    if (b.dataset.act === 'copy') { try { await navigator.clipboard.writeText(prompt); b.textContent = '복사됨 ✓'; } catch { toast('복사 실패 — 길게 눌러 직접 복사'); } } };
}
function tripRegion(t) { if (t.plan?.region) return t.plan.region; if (t.country === 'KR') return 'domestic'; return { '나트랑': 'nhatrang', '다낭': 'danang', '방콕': 'bangkok', '괌': 'guam' }[tripCity(t)] || (t.city || '').toLowerCase(); }
function matchPlace(name) {
  const n = name.toLowerCase().replace(/\s+/g, '');
  return S.db.places.find(p => { const pn = p.name.toLowerCase().replace(/\s+/g, ''); return pn.includes(n) || n.includes(pn.split('(')[0]) || p.name.split(' ').some(w => w.length > 2 && n.includes(w.toLowerCase())); });
}
function focusTrip() {
  const region = tripRegion(S.trip);
  const pts = S.db.places.filter(p => p.region === region && hasCoord(p)).map(p => [p.lat, p.lng]);
  const base = S.db.bases.find(b => b.default_for === region); if (base) setBase(base.id, true);
  if (S.db.places.some(p => p.region === region)) { S.region = region; LS.set('region', region); renderRegionChips(); renderList(); }
  if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 13 }); else if (base) map.setView([base.lat, base.lng], 11);
}
/* ---------------- 지난 여행 간단 기록 (기간·동네·사진만) + 여행 사진 ---------------- */
/* ---------------- 기록 ↔ 여행 묶기 (기간이 있는 기록 → 간편 여행) ---------------- */
const isoD = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null;
const ymTxt = t => t.ym && t.start ? `${t.start.slice(0, 4)}.${t.start.slice(5, 7)}` : '';   /* 12/27 날짜 모르고 연·월만 아는 여행 */
const grpOf = t => t.grp ? S.db.trips.filter(x => x.grp === t.grp).sort((a, b) => (a.seq || 0) - (b.seq || 0)) : [t];   /* 12/27 한 번에 여러 나라를 돈 출장 */
const grpPrev = t => { const g = grpOf(t), i = g.indexOf(t); return i > 0 && g[i - 1].lat != null ? g[i - 1] : null; };
const grpLast = t => { const g = grpOf(t); return g[g.length - 1] === t; };
function tripRange(t) { const { start, end } = tripDates(t); return start ? [isoD(start), isoD(end || start)] : null; }
const dAdd = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return isoD(d); };
/* 11/05 대륙: 같은 기간 여러 나라 → 표지에 대륙 (이탈리아+스위스 → 유럽) */
const CONT = { EU: ['유럽', 'Europe', 'IT FR ES PT DE CH AT NL BE LU GB IE IS NO SE FI DK PL CZ SK HU SI HR BA RS ME MK AL GR BG RO MT MC SM VA LI EE LV LT UA BY MD CY AD XK'], SEA: ['동남아시아', 'Southeast Asia', 'VN TH LA KH MM MY SG ID PH BN TL'], EA: ['동아시아', 'East Asia', 'JP CN TW HK MO MN KR KP'], SA: ['남아시아', 'South Asia', 'IN NP LK BD BT MV PK'], CAS: ['중앙아시아', 'Central Asia', 'KZ UZ KG TJ TM AF'], ME: ['중동', 'Middle East', 'AE QA SA OM KW BH IL PS JO LB SY TR IR IQ YE GE AM AZ'], NA: ['북미', 'North America', 'US CA'], LA: ['중남미', 'Latin America', 'MX GT BZ HN SV NI CR PA CU JM DO HT PR BS BB TT BR AR CL PE BO CO EC VE UY PY GY SR'], OC: ['오세아니아', 'Oceania', 'AU NZ FJ PG GU MP PW PF NC WS TO VU SB FM MH KI NR TV CK NU TK PF WF AS'], AF: ['아프리카', 'Africa', 'GH NG KE TZ ZA EG MA TN DZ LY ET UG RW SN CI CM ZM ZW MZ MG NA BW AO CD CG GA ML NE BF TD SD SS SO DJ ER MW LS SZ MU SC CV GM GN GW SL LR TG BJ MR CF GQ ST KM'] };
const CC_CONT = Object.fromEntries(Object.entries(CONT).flatMap(([k, [, , l]]) => l.split(' ').map(c => [c, k])));
const contOf = cc => CC_CONT[cc] || null;
const sameTripArea = (a, b) => a === b || (a !== 'KR' && b !== 'KR' && !!contOf(a) && contOf(a) === contOf(b));   /* 같은 나라 또는 같은 대륙(해외) */
function tripFor(country, a, z, slack = 2, ex = null) {   /* 11/05 1~2일 오타까지 묶음 · ex = 빼고 찾을 여행 id */      // 같은 나라(대륙) · 날짜가 겹치는 여행
  return S.db.trips.find(t => { if (t.ym || t.id === ex || !sameTripArea(t.country, country)) return false; const r = tripRange(t); return r && !(dAdd(r[1], slack) < a || dAdd(r[0], -slack) > z); });
}
function tripOthers(t, v) { return S.db.places.flatMap(p => (p.visitLog || []).filter(x => x !== v && x.id !== v.id && x.trip === t.id)); }   /* 이 기록 말고 그 여행에 묶인 기록 */
function tieVisitTrip(p, v) {   /* 기록을 여행에 연결 (없으면 간편 여행 생성) → 여행 · 11/06 날짜를 바꿔 다시 저장하면 맞는 여행으로 옮기고 빈 자동 여행은 지움 */
  if (!v.date) return null; const a = v.date, z = v.dateEnd && v.dateEnd > a ? v.dateEnd : a, cc = p.country || 'KR';
  const cur = v.trip && S.db.trips.find(x => x.id === v.trip), simple = t => !(t.items || []).length;
  const fits = t => { const others = tripOthers(t, v); if (!simple(t)) { const r = tripRange(t); return r && !(dAdd(r[1], 2) < a || dAdd(r[0], -2) > z); }
    if (!others.length) return false;   /* 이 기록 혼자인 자동 여행 → 다른 여행 먼저 찾기 */
    const ds = others.flatMap(x => [x.date, x.dateEnd || x.date]).filter(Boolean).sort(), r = [t.start && !t.auto ? t.start : ds[0], t.end && !t.auto ? t.end : ds[ds.length - 1]];
    return !(dAdd(r[1], 2) < a || dAdd(r[0], -2) > z); };
  let t = cur && fits(cur) ? cur : tripFor(cc, a, z, 2, cur?.id);
  if (!t && cur && simple(cur) && !tripOthers(cur, v).length) t = cur;   /* 혼자인 자동 여행은 날짜만 따라가게 */
  if (t) { if (simple(t)) { const solo = !tripOthers(t, v).length;
      if (solo) { t.start = a; t.end = z; if (t.auto) { const city = niceName(p.si || p.zone || p.name); t.title = `${a.slice(0, 4)} ${city}`; t.city = city; } }
      else { if (!t.start || a < t.start) t.start = a; if (!t.end || z > t.end) t.end = z; }
      t.year = +t.start.slice(0, 4); } }
  else { const city = niceName(p.si || p.zone || p.name); t = { id: 'trip' + uid(''), title: `${a.slice(0, 4)} ${city}`, city, country: cc, year: +a.slice(0, 4), start: a, end: z, items: [], auto: true, ...(hasCoord(p) ? { lat: p.lat, lng: p.lng } : {}) }; S.db.trips.push(t); }
  v.trip = t.id;
  if (cur && cur !== t && cur.auto && simple(cur) && !tripOthers(cur, v).length) { S.db.trips = S.db.trips.filter(x => x !== cur); }   /* 비게 된 자동 여행 정리 */
  return t;
}
function tripVisits(t) {                                            // 여행 기간·나라에 해당하는 기록들
  const r = t.ym ? null : tripRange(t), sl = t.country === 'KR' ? 0 : 2; return S.db.places.flatMap(p => (p.visitLog || []).filter(v => v.trip === t.id || (r && v.date && !(v.trip && v.trip !== t.id && S.db.trips.some(x => x.id === v.trip)) && sameTripArea(p.country || 'KR', t.country) && (v.dateEnd && v.dateEnd > v.date ? v.dateEnd : v.date) >= dAdd(r[0], -sl) && v.date <= dAdd(r[1], sl) && (t.country !== 'KR' || v.trip === t.id || (t.items || []).some(i => i.place_id === p.id)))).map(v => ({ p, v })));
}
function tripAllPhotos(t) {                                         // 여행 사진 + 그 여행 기록 사진 (복사 없이 모아 보기)
  const seen = new Set(), out = [];
  for (const x of t.photos || []) if (!seen.has(x.path)) { seen.add(x.path); out.push({ path: x.path, date: x.date }); }
  for (const { v } of tripVisits(t)) for (const ph of visitRaw(v)) if (!seen.has(ph)) { seen.add(ph); out.push({ path: ph, date: v.date }); }
  return out.filter(x => photoUrl(x.path)).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
}
/* 11/05 영문 소문자 이름 → 첫 글자 대문자 (firenze → Firenze). 대문자 섞였거나 한글 있으면 그대로 */
function niceName(x) { const v = (x || '').trim(); if (!v || !/[a-z]/.test(v) || /[A-Z\u3131-\uD79D]/.test(v)) return v; return v.replace(/(^|[\s\-'(/])([a-zà-ÿ])/g, (m, a, c) => a + c.toUpperCase()); }
function fixNames1() {   /* 1회: 이미 저장된 소문자 이름 정리 (meta.nameFix1) */
  if (S.db.meta.nameFix1) return 0; let n = 0; const f = (o, k) => { if (o && typeof o[k] === 'string') { const v = niceName(o[k]); if (v !== o[k]) { o[k] = v; n++; } } };
  S.db.places.forEach(p => { f(p, 'name'); f(p, 'si'); }); S.db.trips.forEach(t => { f(t, 'title'); f(t, 'city'); }); (S.db.lived || []).forEach(l => f(l, 'name')); S.db.bases.forEach(b => f(b, 'name'));
  S.db.meta.nameFix1 = today(); return n;
}
function autoTripsFromVisits() {                                    // 1회: 여행이 없는 해외 기록 → 나라별·4일 간격으로 묶어 간편 여행 생성
  if (S.db.meta.autoTrip1) return 0; let n = 0;
  const loose = S.db.places.filter(p => p.country && p.country !== 'KR').flatMap(p => (p.visitLog || []).filter(v => v.date && !v.trip && !tripFor(p.country, v.date, v.dateEnd || v.date)).map(v => ({ p, v })));
  const by = {}; for (const e of loose) (by[e.p.country] ||= []).push(e);
  for (const list of Object.values(by)) { list.sort((a, b) => a.v.date.localeCompare(b.v.date)); let grp = [];
    const flush = () => { if (!grp.length) return; const first = grp[0], t = tieVisitTrip(first.p, { ...first.v, dateEnd: grp[grp.length - 1].v.dateEnd || grp[grp.length - 1].v.date }); grp.forEach(e => { e.v.trip = t.id; }); first.v.trip = t.id; n++; grp = []; };
    for (const e of list) { const last = grp[grp.length - 1]; if (last && dAdd(last.v.dateEnd || last.v.date, 4) < e.v.date) flush(); grp.push(e); } flush(); }
  S.db.meta.autoTrip1 = today(); return n;
}
async function readPhotos(files) {                                  // 파일 → { b64, url, date(EXIF/파일 날짜) }
  const out = []; for (const f of [...files]) { try { const ex = exifDate(await f.slice(0, 256 * 1024).arrayBuffer()); const b64 = await resizeImage(f); const lm = f.lastModified ? new Date(f.lastModified) : null;
    out.push({ b64, url: 'data:image/jpeg;base64,' + b64, date: ex || (lm ? lm.toISOString().slice(0, 10) : null) }); } catch { toast('사진을 읽지 못했습니다'); } } return out;
}
async function uploadPhotos(list, dir, opt = {}) {                  // → [{ path, date, who }] · opt: { who:[], toGrowth, memo, onStep, dirOf } · 여러 장도 커밋 1번
  const res = []; S.db.growth ||= []; const ts = Date.now().toString(36);
  const files = list.map((x, i) => ({ path: `photos/${opt.dirOf ? opt.dirOf(x) : dir}/${x.date || today()}_${ts}_${i}.jpg`, b64: x.b64 }));
  let ok = false; let n = 0; files.forEach(f => { f.onStep = () => opt.onStep?.(++n, files.length); });
  if (S.token && !OFFLINE && files.length) { try { await ghPutFiles(files, `jjtrip: photo ×${files.length} (${dir})`); ok = true; } catch (err) { toast('사진 업로드 실패 — 이 기기에만 저장: ' + err.message, 3500); } }
  for (const [i, x] of list.entries()) { let path = ok ? files[i].path : null;
    if (!path) { const local = LS.get('photos', {}); path = `local:${dir.replace(/\//g, ':')}:${ts}${i}`; local[path] = x.url; try { LS.set('photos', local); } catch { toast('이 기기 저장 공간 부족 — 사진 생략'); continue; } }
    res.push({ path, date: x.date || null, who: opt.who || [] });
    if (opt.toGrowth && (opt.who || []).length) S.db.growth.push({ id: uid('g'), who: opt.who, date: x.date || null, photo: path, memo: opt.memo || null }); }
  return res;
}
function photoPickerHtml(id, cover) {                                // 사진 고르기 + 누구 + 성장 앨범 체크 (공통 조각) · 11/07 cover = ★로 표지 고르기
  return `${cover ? `<p class="cap3" style="margin:0 0 6px">${esc(cover)}</p>` : ''}<div class="lv-phs" id="${id}-phs"></div><button type="button" class="btn-line" data-pp="${id}" style="width:100%;margin-top:8px">＋ 사진 고르기</button><input type="file" id="${id}-file" accept="image/*" multiple hidden>
    <div class="lv-gr"><span class="cap3">함께 간 사람 · 사진에 나온 사람 (선택)</span><div class="chips" id="${id}-who">${familyNames().map(n => `<button type="button" class="chip" data-ppw="${esc(n)}">${esc(n)}</button>`).join('')}</div>
    <label class="ti-chk"><input type="checkbox" id="${id}-gr" checked> 고른 사람의 🌱 성장 앨범에도 넣기</label></div>`;
}
function bindPhotoPicker(id) {                                       // → { list, who:Set, draw }
  const st = { list: [], who: new Set(), coverI: null };
  st.draw = () => { $(`#${id}-phs`).innerHTML = st.list.map((x, i) => `<div class="lv-ph new" style="background-image:url('${x.url}')"><small>${esc((x.date || '').replace(/-/g, '.'))}</small><button type="button" data-pprm="${i}">✕</button>${st.cover ? (st.coverI === i ? '<span class="cv">★ 표지</span>' : `<button type="button" class="cvset" data-ppcv="${i}" title="표지로">★</button>`) : ''}</div>`).join(''); };
  $(`#${id}-file`).onchange = async e => { $(`#${id}-phs`).dataset.busy = '사진 읽는 중…'; st.list.push(...await readPhotos(e.target.files)); if (st.autoCover && st.coverI == null && st.list.length) st.coverI = 0; delete $(`#${id}-phs`).dataset.busy; st.draw(); e.target.value = ''; };
  st.click = b => { if (b.dataset.pp === id) { $(`#${id}-file`).click(); return true; } if (b.dataset.ppw) { st.who.has(b.dataset.ppw) ? st.who.delete(b.dataset.ppw) : st.who.add(b.dataset.ppw); b.classList.toggle('on'); return true; } if (b.dataset.pprm != null) { const k = +b.dataset.pprm; st.list.splice(k, 1); if (st.coverI === k) st.coverI = st.autoCover && st.list.length ? 0 : null; else if (st.coverI > k) st.coverI--; st.draw(); return true; } if (b.dataset.ppcv != null) { st.coverI = +b.dataset.ppcv; st.draw(); return true; } return false; };
  return st;
}
async function openTripForm(kind0) {                                // 여행 추가: 간단 기록 (옛날 여행은 일정 없이 기간·동네·사진만) · 11/07 kind0 'biz' = 출장 빠른 추가
  await loadGeo(); const loc = {}; let kind = kind0 === 'biz' ? 'biz' : '';
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">취소</button><b>${kind ? '💼 출장 추가' : '여행 추가'}</b><button class="lnk pri" data-act="tfsave">저장</button></div><div class="vf-scroll" style="padding:16px">
    <div class="seg tf-kind"><button type="button" data-tfk=""${kind ? '' : ' class="on"'}>가족 여행</button><button type="button" data-tfk="biz"${kind ? ' class="on"' : ''}>💼 아빠 출장</button></div>
    <p class="cap3" id="tf-help">${kind ? '나라·도시·기간만 넣으면 끝 (사진·메모는 선택) · 출장 배지·지도 항로에 바로 반영' : '일정 정리가 없는 옛날 여행도 기간·동네·사진만으로 남길 수 있어요 (일정은 나중에 추가 가능) · 앞으로 갈 날짜면 예정 여행'}</p>
    <div class="ti-f" style="margin-top:8px"><label>제목 <small class="cap3">비우면 자동</small></label><input id="tf-title" placeholder="${kind ? '예: 2019 출장 · 마주로' : '예: 2010 신혼여행 · 피렌체'}"></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px"><div class="ti-f"><label>나라</label><select id="tf-cc">${countryOptions(kind ? (S.db.trips.slice().reverse().find(isBiz)?.country || 'JP') : 'KR')}</select></div><div class="ti-f"><label>도시·동네</label><input id="tf-city" placeholder="예: 피렌체 · 강릉 경포"></div></div>
    <div style="display:flex;gap:8px;margin-top:8px"><button type="button" class="btn-line" data-act="tffind" style="flex:none;padding:0 14px">📍 위치 찾기</button><p class="cap3" id="tf-pos" style="margin:auto 0">지도에 표시할 위치 (선택)</p></div><div id="tf-hits" class="lv-hits"></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px"><div class="ti-f"><label>시작일</label><input id="tf-s" type="date"></div><div class="ti-f"><label>마지막 날</label><input id="tf-e" type="date"></div></div>
    <div class="vsec" style="margin-top:14px"><h4>사진 <span class="cap3">촬영일 자동 · 장수 제한 없음</span></h4>${photoPickerHtml('tfp', '★ 누른 사진 = 여행 표지 (안 고르면 첫 장)')}</div>
    <div class="vsec"><h4>한 줄 메모 <span class="cap3">선택</span></h4><input id="tf-memo" class="vmemo" style="min-height:0;height:40px" placeholder="예: 비 오던 두오모 앞"></div></div>
    <div class="vf-foot"><button class="btn-pri" data-act="tfsave">여행 저장</button></div></div>`);
  const pp = bindPhotoPicker('tfp'); pp.cover = true; pp.autoCover = true;
  $('#sheet-inner').onclick = async e => { const b = e.target.closest('button'); if (!b) return; if (pp.click(b)) return; const act = b.dataset.act;
    if (act === 'back') return closeSheet();
    if (b.dataset.tfk != null) { kind = b.dataset.tfk; $$('[data-tfk]').forEach(x => x.classList.toggle('on', x === b)); $('.vf-sheet .hd b').textContent = kind ? '💼 출장 추가' : '여행 추가'; return; }
    if (act === 'tffind') { const q = $('#tf-city').value.trim(); if (!q) return toast('도시·동네를 먼저 입력하세요'); const box = $('#tf-hits'); box.innerHTML = '<div class="help">찾는 중…</div>'; const hits = await addrSearch(q, $('#tf-cc').value); S.tfHits = hits;
      box.innerHTML = hits.length ? hits.slice(0, 5).map((x, i) => `<button class="lv-hit" data-tfh="${i}"><b>${esc(x.name)}</b><small>${esc(x.address || '')}</small></button>`).join('') : '<div class="help">못 찾았어요 — 위치 없이 저장해도 됩니다 (지도엔 나라 가운데 표시)</div>'; return; }
    if (b.dataset.tfh != null) { const x = S.tfHits[+b.dataset.tfh]; Object.assign(loc, { lat: x.lat, lng: x.lng }); const c2 = ccAt(x.lat, x.lng); if (c2 && $('#tf-cc').querySelector(`option[value="${c2}"]`)) $('#tf-cc').value = c2; $('#tf-pos').textContent = `위치: ${x.name}`; $$('.lv-hit').forEach(y => y.classList.toggle('on', y === b)); return; }
    if (act === 'tfsave') {
      const city = niceName($('#tf-city').value), s0 = $('#tf-s').value, e0 = $('#tf-e').value || s0; if (!city) return toast('도시·동네를 입력하세요'); if (!s0) return toast('시작일을 넣어주세요 (대략이라도)');
      $$('[data-act=tfsave]').forEach(x => { x.disabled = true; });
      const t = { id: 'trip' + uid(''), title: niceName($('#tf-title').value) || `${s0.slice(0, 4)} ${kind ? '출장 · ' : ''}${city}`, city, country: $('#tf-cc').value, ...(kind ? { kind } : {}), year: +s0.slice(0, 4), start: s0, end: e0 < s0 ? s0 : e0, memo: $('#tf-memo').value.trim() || null, items: [], ...(loc.lat != null ? loc : {}) };
      t.photos = await uploadPhotos(pp.list, `trips/${t.id}`, { who: [...pp.who], toGrowth: $('#tfp-gr').checked, memo: t.title, onStep: (i, n) => { $('.vf-foot .btn-pri').textContent = `사진 올리는 중 ${i}/${n}`; } }); if (pp.coverI != null && t.photos[pp.coverI]) t.coverPhoto = t.photos[pp.coverI].path;   /* 11/07 */
      S.db.trips.push(t); markDirty(); closeSheet(); S.trip = t; S.tripDay = 0; showView('trips'); renderTrips(); tripTitle(t); toast(kind ? '💼 출장 저장' : '여행 저장');
    }
  };
}
function openTripPhotos(t) {                                         // 여행에 사진 추가
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">취소</button><b>${esc(tripName(t))} 사진 추가</b><button class="lnk pri" data-act="tpsave">저장</button></div><div class="vf-scroll" style="padding:16px">${photoPickerHtml('tpp', '★ 누르면 그 사진이 여행 표지 (안 누르면 지금 표지 그대로)')}</div>
    <div class="vf-foot"><button class="btn-pri" data-act="tpsave">사진 저장</button></div></div>`);
  const pp = bindPhotoPicker('tpp'); pp.cover = true;
  $('#sheet-inner').onclick = async e => { const b = e.target.closest('button'); if (!b) return; if (pp.click(b)) return;
    if (b.dataset.act === 'back') { closeSheet(); return; }
    if (b.dataset.act === 'tpsave') { if (!pp.list.length) return toast('사진을 골라주세요'); $$('[data-act=tpsave]').forEach(x => { x.disabled = true; });
      { const r = tripRange(t); if (r) pp.list.forEach(x => { if (!x.date || x.date < dAdd(r[0], -3) || x.date > dAdd(r[1], 3)) x.date = r[0]; }); }   /* 11/07 찍은 날짜 없는 사진(올린 날) → 여행 첫날 */
      const add = await uploadPhotos(pp.list, `trips/${t.id}`, { who: [...pp.who], toGrowth: $('#tpp-gr').checked, memo: t.title || tripCity(t), onStep: (i, n) => { $('.vf-foot .btn-pri').textContent = `사진 올리는 중 ${i}/${n}`; } }); if (pp.coverI != null && add[pp.coverI]) t.coverPhoto = add[pp.coverI].path;   /* 11/07 */ { const t2 = S.db.trips.find(x => x.id === t.id); if (t2) t = t2; }   /* 11/07 */
      t.photos = [...(t.photos || []), ...add].sort((a, c) => (a.date || '').localeCompare(c.date || '')); markDirty(); closeSheet(); renderTrips(); toast(`사진 ${add.length}장 추가`); }
  };
}
function tpSb() { return LS.get('tpSb', true) !== false; }
function tripScrap(t, ps, vs) {   /* 11/06 여행 사진 스크랩북 — 표지 한 장(여행에 직접 올린 사진) + 장소(기록)별 한 장 */
  const idx = new Map(ps.map((x, i) => [x.path, i])), ROT = [-3, 2.5, -1.5, 3.5, -2.5, 1.5, -3.5, 2];
  const pol = (path, k, cap) => idx.has(path) ? `<button class="sb-pol" data-tplb="${idx.get(path)}" style="--r:${ROT[k % 8]}deg"><span class="tape"></span><img src="${photoUrl(path)}" alt="" loading="lazy"><small class="hand">${esc(cap || '')}</small></button>` : '';
  const dd = d => (d || '').slice(5).replace('-', '.'), au = tripAuto(t);
  const { start, end } = tripDates(t), dts = t.ym ? ymTxt(t) : start ? `${start.getFullYear()}.${String(start.getMonth() + 1).padStart(2, '0')}.${String(start.getDate()).padStart(2, '0')}${end && +end !== +start ? ' — ' + String(end.getMonth() + 1).padStart(2, '0') + '.' + String(end.getDate()).padStart(2, '0') : ''}` : (t.year || '');
  const own = (t.photos || []).filter(x => idx.has(x.path));
  const cover = `<article class="sb-page tsb-cover"><div class="sb-top"><span class="sb-date num">${esc(dts)}</span><img class="sb-stamp" src="${asset('assets/mark-stamp.png')}" alt=""></div>
    <h2 class="sb-title hand">${esc(tripName(t))}</h2><p class="sb-sub">${esc(t.country === 'KR' ? (t.title || '') : [au?.many ? au.sub : enName(tripCity(t), t.country), ccKo(t.country)].filter(Boolean).join(' · '))}</p>
    ${t.memo ? `<p class="sb-memo hand">“${esc(t.memo)}”</p>` : ''}${own.length ? `<div class="sb-photos ${own.length <= 4 ? 'n' + own.length : 'many'}">${own.map((x, k) => pol(x.path, k, dd(x.date))).join('')}</div>` : ''}</article>`;
  const groups = new Map(); for (const e of [...vs].sort((a, b) => (a.v.date || '').localeCompare(b.v.date || ''))) { if (!groups.has(e.p.id)) groups.set(e.p.id, { p: e.p, list: [] }); groups.get(e.p.id).list.push(e.v); }
  const pages = [...groups.values()].map(({ p, list }) => { const phs = list.flatMap(v => visitRaw(v).map(path => ({ path, d: v.date }))).filter(x => idx.has(x.path)); const rt = list.map(v => +v.rating || 0).filter(Boolean), r = rt.length ? Math.round(rt.reduce((a, b) => a + b, 0) / rt.length * 2) / 2 : 0;
    const who = [...new Set(list.flatMap(v => v.who || []))], memos = list.map(v => v.memo).filter(Boolean);
    return `<article class="sb-page"><div class="sb-top"><span class="sb-date num">${esc(list.map(v => dd(v.date)).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' · '))}</span></div>
      <h2 class="sb-title hand">${esc(p.name)}</h2><p class="sb-sub">${esc([kindLabel(p), areaOf(p)].filter(Boolean).join(' · '))}${r ? ` · <span class="st">${starHtml(r, 0)}</span>` : ''}</p>
      ${phs.length ? `<div class="sb-photos ${phs.length <= 4 ? 'n' + phs.length : 'many'}">${phs.map((x, k) => pol(x.path, k, k === 0 || x.d !== phs[k - 1].d ? dd(x.d) : '')).join('')}</div>` : ''}
      ${memos.map(m => `<p class="sb-memo hand">“${esc(m)}”</p>`).join('')}${who.length ? `<div class="sb-foot">${who.map(n => `<span class="sb-sticker hand">${esc(n)}</span>`).join('')}<button class="sb-go" data-go="${p.id}">장소 보기 ›</button></div>` : `<div class="sb-foot"><button class="sb-go" data-go="${p.id}">장소 보기 ›</button></div>`}</article>`; });
  return `<div class="tsb">${cover}${pages.join('')}</div>`;
}
function tripPhotosHtml(t) {
  const ps = tripAllPhotos(t), noItems = !(t.items || []).length, vs = tripVisits(t);
  if (!ps.length && !noItems) return '';
  return `<div class="tp-gal">${noItems ? `<div class="tp-simple"><b>${esc(t.title || tripCity(t))}</b><p class="cap">${esc([t.ym ? ymTxt(t) : t.start ? t.start.replace(/-/g, '.') + (t.end && t.end !== t.start ? ' — ' + t.end.slice(5).replace('-', '.') : '') : t.year, tripCity(t), ccKo(t.country)].filter((x, i, a) => x && a.indexOf(x) === i).join(' · '))}</p>${t.memo ? `<p class="serif tp-memo">“${esc(t.memo)}”</p>` : ''}</div>` : ''}
    ${ps.length ? `<div class="seg tp-view"><button data-tpsb="0" class="${tpSb() ? '' : 'on'}">▦ 모아보기</button><button data-tpsb="1" class="${tpSb() ? 'on' : ''}">📒 스크랩북</button>${ps.length ? `<button data-tpost="${t.id}">💬 인스타${socOf('t:' + t.id).filter(c => c.k === 'c').length ? ' ' + socOf('t:' + t.id).filter(c => c.k === 'c').length : ''}</button>` : ''}</div>` + (tpSb() ? tripScrap(t, ps, vs) : `<div class="tp-ph">${ps.map((x, i) => `<button data-tplb="${i}" style="background-image:url('${photoUrl(x.path)}')"><small>${esc((x.date || '').slice(5).replace('-', '.'))}</small></button>`).join('')}</div>`) : '<div class="help">사진이 아직 없어요 — 아래 「📷 사진 추가」</div>'}
    ${vs.length ? `<div class="tp-vis"><span class="cap3">이 여행의 기록 ${vs.length}</span>${vs.sort((a, b) => (a.v.date || '').localeCompare(b.v.date || '')).map(({ p, v }) => `<button class="chip" data-go="${p.id}">${esc(p.name)} <small>${esc((v.date || '').slice(5).replace('-', '.'))}</small></button>`).join('')}</div>` : ''}</div>`;
}
function openItemForm(t) {
  const days = [...new Set(t.items.map(i => i.day).filter(Boolean))];
  openSheet(`<div class="sheet-head"><h2>일정 추가</h2><button class="close" data-act="close">✕</button></div>
    <form class="form" id="if"><div class="two"><label>일자<input name="day" list="days" value="${esc(days[S.tripDay] || '')}" placeholder="6/28 (토)"><datalist id="days">${days.map(d => `<option value="${esc(d)}">`).join('')}</datalist></label><label>시간<input name="time" placeholder="12:30"></label></div>
    <label>내용<input name="activity" required placeholder="중식"></label><label>장소<input name="place" placeholder="안토이 Ăn Thôi"></label><label>비고<input name="note"></label>
    <div class="btns"><button class="primary">추가</button></div></form>`);
  $('#if').addEventListener('submit', e => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); t.items.push({ day: d.day.trim(), time: d.time.trim(), activity: d.activity.trim(), place: d.place.trim() || null, note: d.note.trim() || null }); markDirty(); closeSheet(); renderTrips(); });
  $('#if').addEventListener('click', e => { if (e.target.dataset.act === 'close') closeSheet(); });
}

/* 12/25 준준지도 설정(지도 화면의 ⚙ 설정과 같은 저장 칸 ft3dPlay) */
const jjMapAll = () => { try { return JSON.parse(localStorage.getItem('ft3dPlay') || '{}'); } catch (e) { return {}; } };
const jjMapOpt = (k, d) => jjMapAll()[k] ?? d;
const jjMapSet = (k, v) => { try { localStorage.setItem('ft3dPlay', JSON.stringify({ ...jjMapAll(), [k]: v })); } catch (e) { } };
/* ---------------- 설정 ---------------- */
/* ---------------- 설정 (시안 09) ---------------- */
const FAM_COLORS = ['#2f6fdb', '#e2557f', '#2e9d5b', '#f08a1c', '#8a4fd1', '#0f9ba8', '#c43c3c', '#8c7a2b', '#d45aa8', '#3d5a80', '#5b8c2a', '#b5651d'];   /* 11/06 테마와 상관없는 고정 색 — 지도 항로(혼자 간 여행)와 같은 색으로 바로 구분 */
function maskKey(k) { k = (k || '').trim(); if (!k) return ''; return k.length > 10 ? k.slice(0, 4) + '••••' + k.slice(-4) : '••••'; }
function themePref() { return LS.get('theme', 'auto'); }
/* 11/04 색 테마 (data-tone) — 기기별 저장, PC·폰 공통. [id, 이름, 진한바탕, 보조, 강조] */
const TONES = [['sea', '딥씨 (기본)', '#0e3a4b', '#288d9d', '#ffbc00'], ['lagoon', '라군', '#0b4a52', '#22a3a8', '#ffd166'], ['ocean', '오션 블루', '#0f2f5c', '#3d86d6', '#ffc94a'], ['forest', '포레스트', '#1f3d2b', '#4f9a6a', '#e8b83a'], ['sage', '세이지', '#3a4a3c', '#86a68a', '#e9c46a'], ['sunset', '선셋', '#4a1f2b', '#d0605e', '#ffb36b'], ['blossom', '벚꽃', '#5a2541', '#e07aa3', '#ffd27a'], ['tangerine', '귤', '#5a2c12', '#e8833a', '#ffd166'], ['midnight', '미드나잇', '#232046', '#7a6fd0', '#ffcf5a'], ['lavender', '라벤더', '#3b2d55', '#a58bd6', '#ffd98a'], ['mocha', '모카', '#3b2a20', '#a87a5a', '#f2d08a'], ['charcoal', '차콜', '#22262b', '#6b7a88', '#ffbc00']];
/* 11/05 글씨체 세트 — [id, 이름, 본문/제목, 불러올 CSS(선택 시에만)] */
const GF = 'https://fonts.googleapis.com/css2?display=swap&family=';
const FONTS = [['base', '기본', 'Pretendard / Gmarket Sans', ''], ['round', '둥글게', '나눔스퀘어라운드 / 주아', ['https://cdn.jsdelivr.net/npm/@kfonts/nanum-square-round@0.2.0/index.css', GF + 'Jua']], ['suit', '단정', 'SUIT', ['https://cdn.jsdelivr.net/npm/@sun-typeface/suit@2.0.5/fonts/variable/woff2/SUIT-Variable.css']], ['classic', '클래식', '고운돋움 / 나눔명조', [GF + 'Gowun+Dodum&family=Nanum+Myeongjo:wght@400;700;800']], ['bold', '또박또박', 'Noto Sans KR / 배민 도현', [GF + 'Do+Hyeon']], ['story', '감성', '고운바탕', [GF + 'Gowun+Batang:wght@400;700']]];
const FZ = [['s', '작게'], ['m', '보통'], ['l', '크게'], ['xl', '아주 크게']];
function myFonts() { return S.db?.meta?.fonts || []; }   /* 11/05 내 글꼴 (가족 공유): {id, name, family, src: 'gf:이름' | 'fonts/파일', use: both|head|body} */
function fontPref() { const f = LS.get('font', 'base'); return FONTS.some(x => x[0] === f) || myFonts().some(x => 'c:' + x.id === f) ? f : 'base'; }
const FONT_LOCAL = {};   /* 방금 올린 파일: 배포 전에도 바로 보이게 (이 기기·이번 접속만) */
function loadMyFont(c) {
  if (!c || document.querySelector(`[data-myfont="${c.id}"]`)) return;
  if (c.src.startsWith('gf:')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = GF + encodeURIComponent(c.src.slice(3)).replace(/%20/g, '+'); l.dataset.myfont = c.id; document.head.appendChild(l); return; }
  const url = FONT_LOCAL[c.id] || (c.src.startsWith('local:') ? LS.get('fonts', {})[c.src] : (/^https?:/.test(c.src) ? c.src : rawUrl(c.src))); if (!url) return;
  const st = document.createElement('style'); st.dataset.myfont = c.id; st.textContent = `@font-face{font-family:"${c.family}";src:url("${url}");font-display:swap;font-weight:100 900;}`; document.head.appendChild(st);
}
function myFontStack(c) { return `"${c.family}","Pretendard Variable","Noto Sans KR",sans-serif`; }
function mapstPref() { return LS.get('mapst', 'clean') === 'osm' ? 'osm' : 'clean'; }   /* 11/06 찾기 지도: clean = 밝고 차분 + 테마색 / osm = 원래 지도 */
function fzPref() { const f = LS.get('fz', 'm'); return FZ.some(x => x[0] === f) ? f : 'm'; }
function loadFontCss(id) { const f = FONTS.find(x => x[0] === id); (f?.[3] || []).forEach(u => { if (document.querySelector(`link[data-fcss="${u}"]`)) return; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = u; l.dataset.fcss = u; document.head.appendChild(l); }); }
function openFontAdd() {
  let mode = 'gf', file = null;
  const draw = () => {
    openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">취소</button><b>글꼴 추가</b><button class="lnk pri" data-act="fosave">저장</button></div><div class="vf-scroll" style="padding:16px">
      <div class="jr-tabs" style="margin-bottom:12px"><button class="${mode === 'gf' ? 'on' : ''}" data-fm="gf">구글 폰트 이름</button><button class="${mode === 'file' ? 'on' : ''}" data-fm="file">글꼴 파일</button></div>
      ${mode === 'gf' ? `<div class="ti-f"><label>구글 폰트 이름 (영문 그대로)</label><input id="fo-gf" placeholder="예: Black Han Sans · Sunflower · Hi Melody · Dongle"></div>
        <p class="cap3">fonts.google.com 에서 언어 Korean으로 찾은 이름 그대로 · <a href="https://fonts.google.com/?subset=korean" target="_blank" rel="noopener">구글 폰트 열기</a></p>`
      : `<div class="ti-f"><label>글꼴 파일 (.woff2 · .woff · .ttf · .otf, 8MB 이하)</label><label class="fo-pick"><input id="fo-file" type="file" accept=".woff2,.woff,.ttf,.otf" hidden><span class="fo-pick-b">📁 파일 고르기</span><span class="fo-pick-n" id="fo-fname">선택한 파일 없음</span></label></div>
        <p class="cap3">예: <a href="https://noonnu.cc" target="_blank" rel="noopener">눈누</a>에서 상업적 이용 무료 글꼴 받기 · 가능하면 .woff2 (가장 작음) · 저장소 photos 옆 fonts/ 폴더에 저장</p>`}
      <div class="ti-f"><label>이름 (목록에 보일 이름)</label><input id="fo-name" placeholder="예: 검은고딕"></div>
      <div class="ti-f"><label>어디에 쓸까요</label><div class="seg tn-th fo-use">${[['both', '본문·제목'], ['head', '제목만'], ['body', '본문만']].map(([v, n], i) => `<button data-use="${v}" class="${i ? '' : 'on'}">${n}</button>`).join('')}</div></div>
      <p class="cap3" style="margin-top:8px">추가한 글꼴은 가족 모두의 글씨체 목록에 보입니다 · 고르는 건 기기마다 따로</p>
      <div id="fo-prev" class="fo-prev">가을 식도락, 어디로 갈까? 2026.11.05 Firenze</div></div></div>`);
    const fi = $('#fo-file'); if (fi) fi.onchange = () => { file = fi.files[0] || null; $('#fo-fname').textContent = file ? `${file.name} · ${(file.size / 1048576).toFixed(1)}MB` : '선택한 파일 없음'; $('#fo-fname').classList.toggle('on', !!file); if (file && !$('#fo-name').value) $('#fo-name').value = file.name.replace(/\.[^.]+$/, ''); if (file) file.arrayBuffer().then(buf => { const fam = 'jjprev' + Date.now(); new FontFace(fam, buf).load().then(ff => { document.fonts.add(ff); $('#fo-prev').style.fontFamily = `"${fam}"`; }).catch(() => toast('이 파일은 글꼴로 읽을 수 없어요')); }); };
    const gi = $('#fo-gf'); if (gi) gi.onchange = () => { const n = gi.value.trim(); if (!n) return; if (!$('#fo-name').value) $('#fo-name').value = n; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = GF + encodeURIComponent(n).replace(/%20/g, '+'); document.head.appendChild(l); $('#fo-prev').style.fontFamily = `"${n}"`; };
    $('#sheet-inner').onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'back') return openTonePicker();
      if (b.dataset.fm) { mode = b.dataset.fm; file = null; return draw(); }
      if (b.dataset.use) { $$('.fo-use button').forEach(x => x.classList.toggle('on', x === b)); return; }
      if (b.dataset.act !== 'fosave') return;
      const use = $('.fo-use button.on')?.dataset.use || 'both', id = uid('f'); let c;
      if (mode === 'gf') { const n = $('#fo-gf').value.trim().replace(/\s+/g, ' '); if (!n) return toast('구글 폰트 이름을 넣어주세요'); c = { id, name: $('#fo-name').value.trim() || n, family: n, src: 'gf:' + n, use }; }
      else {
        if (!file) return toast('글꼴 파일을 골라주세요'); if (file.size > 8 * 1024 * 1024) return toast('8MB 이하 파일만 가능해요');
        const ext = (file.name.match(/\.(woff2|woff|ttf|otf)$/i) || [, 'woff2'])[1].toLowerCase(), buf = await file.arrayBuffer();
        let bin = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 32768) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); const b64 = btoa(bin);
        const fam = 'jjfont-' + id, mime = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' }[ext];
        c = { id, name: $('#fo-name').value.trim() || file.name.replace(/\.[^.]+$/, ''), family: fam, src: '', use };
        b.disabled = true; b.textContent = '올리는 중…';
        if (S.token && !OFFLINE) { try { await ghPutFiles([{ path: `fonts/${id}.${ext}`, b64 }], `jjtrip: font ${c.name}`); c.src = `fonts/${id}.${ext}`; } catch (err) { toast('업로드 실패 — 이 기기에만 저장: ' + err.message, 3500); } }
        if (!c.src) { if (file.size > 3 * 1024 * 1024) { b.disabled = false; b.textContent = '저장'; return toast('토큰 없는 기기는 3MB 이하 파일만 저장 가능해요'); } const lf = LS.get('fonts', {}); c.src = 'local:font:' + id; lf[c.src] = `data:${mime};base64,${b64}`; LS.set('fonts', lf); }
        FONT_LOCAL[id] = URL.createObjectURL(new Blob([buf], { type: mime }));
      }
      S.db.meta.fonts = [...myFonts(), c]; LS.set('font', 'c:' + id); markDirty(); applyTheme(); S.homeStale = true; toast(`「${c.name}」 글꼴 추가 · 바로 적용`); openTonePicker();
    };
  };
  draw();
}
function tonePref() { const t = LS.get('tone', 'sea'); return TONES.some(x => x[0] === t) ? t : 'sea'; }
function cssv(n, d) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d; }
function openTonePicker() {
  const cur = tonePref(), th = themePref();
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-close>닫기</button><b>색 테마 · 글씨체</b><span></span></div><div class="vf-scroll" style="padding:16px">
    <div class="tn-grid">${TONES.map(([id, nm, a, b, c]) => `<button class="tn${id === cur ? ' on' : ''}" data-tone="${id}"><span class="tn-sw" style="background:linear-gradient(135deg,${a} 0 55%,${b} 55% 82%,${c} 82%)"></span><span>${nm}</span></button>`).join('')}</div>
    <div class="gt" style="margin-top:14px">밝기</div><div class="seg tn-th">${[['auto', '시스템'], ['light', '라이트'], ['dark', '다크']].map(([v, n]) => `<button data-th="${v}" class="${th === v ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="gt" style="margin-top:18px">글씨체</div><div class="fo-grid">${FONTS.map(([id, nm, sub]) => `<button class="fo${id === fontPref() ? ' on' : ''}" data-fo="${id}"><b data-fo-prev="${id}">${nm} 가나다 Aa</b><span>${sub}</span></button>`).join('')}${myFonts().map(c => `<button class="fo${'c:' + c.id === fontPref() ? ' on' : ''}" data-fo="c:${c.id}"><b style="font-family:${esc(myFontStack(c))}">${esc(c.name)} 가나다 Aa</b><span>내 글꼴 · ${{ both: '본문·제목', head: '제목만', body: '본문만' }[c.use || 'both']}</span><i class="fo-x rw" data-fodel="${c.id}" title="지우기">✕</i></button>`).join('')}<button class="fo fo-add rw" data-foadd="1"><b>＋ 글꼴 추가</b><span>구글 폰트 이름 · 글꼴 파일</span></button></div>
    <div class="gt" style="margin-top:14px">글자 크기</div><div class="seg tn-th">${FZ.map(([v, n]) => `<button data-fz="${v}" class="${fzPref() === v ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="gt" style="margin-top:14px">찾기 지도</div><div class="seg tn-th">${[['clean', '밝고 깔끔하게'], ['osm', '원래 지도']].map(([v, n]) => `<button data-mst="${v}" class="${mapstPref() === v ? 'on' : ''}">${n}</button>`).join('')}</div>
    <p class="cap3" style="margin-top:10px">기기마다 따로 저장 · 지도·지구본 색도 함께 바뀜 · 손글씨·장소 타이틀 글씨는 그대로</p></div></div>`);
  FONTS.forEach(f => loadFontCss(f[0])); myFonts().forEach(loadMyFont);   /* 미리보기용: 창을 열 때만 불러옴 */
  $('#sheet-inner').onclick = e => {
    if (!$('#sheet-inner .tn-grid')) return;   /* 다른 시트로 바뀐 뒤엔 무시 */
    if (e.target.closest('[data-close]')) return closeSheet();
    const fadd = e.target.closest('[data-foadd]'); if (fadd) return openFontAdd();
    const fdel = e.target.closest('[data-fodel]'); if (fdel) { e.stopPropagation(); const c = myFonts().find(x => x.id === fdel.dataset.fodel); if (!c || !confirm(`「${c.name}」 글꼴을 목록에서 지울까요?`)) return; S.db.meta.fonts = myFonts().filter(x => x !== c); if (fontPref() === 'c:' + c.id) LS.set('font', 'base'); markDirty(); applyTheme(); return openTonePicker(); }
    const t = e.target.closest('button.tn[data-tone]'), m = e.target.closest('.tn-th button[data-th]'), fo = e.target.closest('button.fo[data-fo]'), fz = e.target.closest('.tn-th button[data-fz]'), ms = e.target.closest('.tn-th button[data-mst]'); if (!t && !m && !fo && !fz && !ms) return;   /* html에도 data-tone·data-font 있음 → 버튼만 */
    if (t) LS.set('tone', t.dataset.tone); if (m) LS.set('theme', m.dataset.th); if (fo) LS.set('font', fo.dataset.fo); if (fz) LS.set('fz', fz.dataset.fz); if (ms) LS.set('mapst', ms.dataset.mst);
    const sy = $('#sheet-inner .vf-scroll')?.scrollTop || 0; applyTheme(); S.homeStale = true; openTonePicker(); const sc = $('#sheet-inner .vf-scroll'); if (sc) sc.scrollTop = sy; if (!$('#settings')?.hidden) renderSettings();
    try { if (S.view === 'home') renderHome(); } catch {}
  };
}
function applyTheme() { const t = themePref(), tn = tonePref(); if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; if (tn === 'sea') delete document.documentElement.dataset.tone; else document.documentElement.dataset.tone = tn; const fo = fontPref(), fz = fzPref(), de = document.documentElement.dataset, rs = document.documentElement.style; rs.removeProperty('--font-body'); rs.removeProperty('--font-head'); if (fo === 'base') delete de.font; else if (fo.startsWith('c:')) { const c = myFonts().find(x => 'c:' + x.id === fo); de.font = 'custom'; loadMyFont(c); if (c.use !== 'head') rs.setProperty('--font-body', myFontStack(c)); if (c.use !== 'body') rs.setProperty('--font-head', myFontStack(c)); } else { de.font = fo; loadFontCss(fo); } if (fz === 'm') delete de.fz; else de.fz = fz; de.mapst = mapstPref(); document.body.classList.toggle('dark-tiles', isDark()); const m = $('meta[name=theme-color]'); if (m) m.content = (t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)) ? '#0f1a1e' : '#ffffff'; }
function seasonPref() { return LS.get('season', 'auto'); }
function seasonHome() { const s = seasonPref(); return s === 'auto' ? seasonNow() : s; }
const KEY_DEFS = {                                         // 키 입력 화면(행 탭): 입력칸 + 붙여넣기 + 연결 확인
  gh: { title: 'GitHub 토큰', cap: '가족 데이터 저장 · 없으면 읽기 전용', get: () => S.token, set: v => { S.token = v; LS.set('token', v); S.sha = null; }, ph: 'github_pat_…', scope: '이 기기',
    extra: () => `<label class="ks-field"><span class="cap">저장소 (owner/repo)</span><input id="ks-repo" value="${esc(S.repo)}" placeholder="${CFG.repo}"></label>`,
    before: () => { S.repo = ($('#ks-repo')?.value || '').trim() || CFG.repo; LS.set('repo', S.repo); },
    test: async () => { S.sha = null; await load(); return S.sha ? `연결됨 · ${S.repo} · 갱신 ${S.db.meta.updated || ''}` : null; },
    after: () => { boot(true); applyReadOnly(); },
    help: 'GitHub › Settings › Developer settings › Fine-grained tokens · 저장소 foodtrip · Contents: Read and write · 만료 1년' },
  kakaojs: { title: '카카오 JavaScript 키', cap: '지도 표시 · 장소 검색', get: () => LS.get('kakaoJsMine', ''), set: v => { LS.set('kakaoJsMine', v); S.kakaoReady = false; }, ph: 'JavaScript 키', scope: '이 기기 (비우면 공용 키 사용)',
    extra: () => `<label class="ks-field"><span class="cap">공용 키 (앱 전체 · 저장소에 기록)</span><input id="ks-shared" value="${esc(S.db.meta.kakaoKey || '')}" placeholder="앱 소유자만 입력"></label>`,
    before: () => { const v = ($('#ks-shared')?.value || '').trim(); if (v !== (S.db.meta.kakaoKey || '')) { S.db.meta.kakaoKey = v; markDirty(); } },
    test: async () => { const ok = await loadKakao(); const hits = ok ? await kakaoSearch('남양주 팔당수산') : []; return hits.length ? `OK — ${hits[0].name}` : null; },
    help: 'developers.kakao.com › 내 애플리케이션 › 앱 키 › JavaScript 키 · 플랫폼 Web에 이 사이트 도메인 등록 · 카카오맵 활성화' },
  krest: { title: '카카오 REST 키', cap: '길찾기 · 주변 후보 검색', get: kakaoRestKey, set: v => LS.set('kakaoRest', v), ph: 'REST API 키', scope: '이 기기',
    test: async () => { const r = await kakaoRoute({ lat: 37.5872, lng: 127.2132 }, { lat: 37.5480, lng: 127.0746 }); return r ? `OK — 집→어린이대공원 ${fmtKm(r.km)}km · ${fmtMin(r.min)}` : null; },
    help: '같은 카카오 앱의 REST API 키 · 카카오모빌리티 길찾기 사용 설정 ON' },
  google: { title: '구글 Places 키', cap: '해외 장소 검색 · 평점 · 주변 식당', get: googleKey, set: v => LS.set('googleKey', v), ph: 'AIza…', scope: '이 기기',
    test: async () => { const g = await googleNearby({ lat: 12.2388, lng: 109.1967 }, ['restaurant'], 1500, 'POPULARITY', 3); return g.length ? `OK — ${g[0].name} (G${g[0].rating ?? '-'})` : null; },
    help: 'Google Cloud › Places API (New) 사용 › API 키 (HTTP 리퍼러 제한 권장) · 월 무료 사용량 내 과금 0' },
};
function openKeySheet(kind) {
  const K = KEY_DEFS[kind]; const cur = K.get() || '';
  openSheet(`<div class="ks-sheet">
    <div class="hd"><button class="back" data-act="back">‹</button><div style="flex:1;min-width:0"><p class="cap3">${esc(K.cap)}</p><b>${esc(K.title)}</b></div></div>
    <div class="ks-body">
      ${K.extra ? K.extra() : ''}
      <label class="ks-field"><span class="cap">${esc(K.title)} <span class="cap3">· ${esc(K.scope)}</span></span><input id="ks-key" type="password" value="${esc(cur)}" placeholder="${esc(K.ph)}" autocomplete="off" spellcheck="false"></label>
      <div class="ks-row"><button class="btn line" data-act="paste">붙여넣기</button><button class="btn line" data-act="test">연결 확인</button></div>
      <button class="btn pri" data-act="save">저장</button>
      <div class="ks-status" id="ks-status">${cur ? `저장됨 · <span class="num">${esc(maskKey(cur))}</span>` : '미입력'}</div>
      <p class="cap ks-help">${esc(K.help)}<br>키는 이 기기 브라우저에만 저장 · JSON 내보내기에 포함 안 함${cur ? ' · 비우고 저장하면 삭제' : ''}</p>
    </div></div>`);
  const sheet = $('#sheet-inner'), st = () => $('#ks-status'), input = () => $('#ks-key');
  sheet.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return; const act = b.dataset.act;
    if (act === 'back') { closeSheet(); renderSettings(); return; }
    if (act === 'paste') { try { const t = (await navigator.clipboard.readText()).trim(); if (t) { input().value = t; st().textContent = '붙여넣음 — 「연결 확인」 또는 「저장」'; } else toast('클립보드가 비어 있음'); } catch { toast('클립보드 읽기 권한 없음 — 직접 입력'); } return; }
    if (act === 'test' || act === 'save') {
      const v = input().value.trim(); K.before?.(); K.set(v);
      if (act === 'save') { st().innerHTML = v ? `저장됨 · <span class="num">${esc(maskKey(v))}</span>` : '삭제됨 (미입력)'; toast(v ? `${K.title} 저장 (${K.scope.split(' ')[0]})` : `${K.title} 삭제`); if (K.after) await K.after(); renderSettings(); return; }
      if (!v) { st().textContent = '키를 먼저 입력'; return; }
      st().textContent = '연결 확인 중…';
      try { const r = await K.test(); st().innerHTML = r ? `<span class="ok">${esc(r)}</span>` : '<span class="no" style="color:var(--danger)">실패 — 키·도메인·권한 확인</span>'; if (r && K.after) await K.after(); }
      catch (err) { st().innerHTML = `<span style="color:var(--danger)">실패 — ${esc(err.message)}</span>`; }
    }
  };
}
function openFamilyEdit() {
  const f = S.db.meta.family || {};
  openSheet(`<div class="ks-sheet">
    <div class="hd"><button class="back" data-act="back">‹</button><div style="flex:1"><p class="cap3">추천·방문 기록의 기준</p><b>가족 프로필</b></div></div>
    <form class="ks-body" id="fam-form">
      <label class="ks-field"><span class="cap">가족 이름 (쉼표로 구분 · 순서대로 표시 · 앞쪽이 우리 가족, 최대 30명)</span><input name="names" value="${esc(familyNames().join(', '))}" placeholder="아빠, 엄마, 하준, 이준"></label>
      <div class="three">
        <label class="ks-field"><span class="cap">성인</span><input name="adults" type="number" min="0" value="${f.adults ?? 2}"></label>
        <label class="ks-field"><span class="cap">아이 나이</span><input name="kids" value="${esc((f.kids || []).join(', '))}" placeholder="9, 6"></label>
        <label class="ks-field"><span class="cap">어르신</span><input name="seniors" type="number" min="0" value="${f.seniors ?? 0}"></label></div>
      <label class="check"><input name="spicyOK" type="checkbox" ${f.spicyOK ? 'checked' : ''}> 매운 음식 OK</label>
      <label class="ks-field"><span class="cap">메모</span><input name="notes" value="${esc(f.notes || '')}" placeholder="예: 막내 해산물 알러지 없음, 좌식 선호"></label>
      <button type="submit" class="btn pri rw">저장</button>
    </form></div>`);
  const form = $('#fam-form');
  form.onsubmit = e => { e.preventDefault(); const d = Object.fromEntries(new FormData(form));
    S.db.meta.family = { ...f, names: [...new Set(d.names.split(/[,，、\n]+/).map(s => s.trim()).filter(Boolean))].slice(0, 30),   /* 11/05 8명 → 30명, 쉼표로만 구분(「큰 이모」 OK) */ adults: +d.adults || 0, kids: d.kids.split(/[,\s]+/).map(Number).filter(n => n > 0 && n < 20), seniors: +d.seniors || 0, spicyOK: !!d.spicyOK, notes: d.notes.trim() };
    markDirty(); closeSheet(); toast('가족 프로필 저장'); renderSettings(); S.homeStale = true; };
  $('#sheet-inner').onclick = e => { if (e.target.closest('[data-act=back]')) { closeSheet(); renderSettings(); } };
}
function openTourApiInfo() {
  const spots = S.db.places.filter(p => p.type === 'spot'), withPhoto = spots.filter(p => p.basePhoto).length, noCoord = S.db.places.filter(p => !hasCoord(p)).length;
  openSheet(`<div class="ks-sheet">
    <div class="hd"><button class="back" data-act="back">‹</button><div style="flex:1"><p class="cap3">대표사진 · 좌표</p><b>한국관광공사 TourAPI</b></div></div>
    <div class="ks-body">
      <div class="grp" style="margin:0"><div><span style="flex:1">대표사진<p class="cap3">휴양지 기준 · photos/base</p></span><span class="num cap">${withPhoto}/${spots.length}</span></div><div><span style="flex:1">좌표 없는 장소<p class="cap3">국내는 카카오·TourAPI, 해외는 구글·OSM</p></span><span class="num cap">${noCoord}곳</span></div></div>
      <p class="cap ks-help">TourAPI 키는 앱에 넣지 않고 PC 명령줄에서만 사용 (사진·좌표 수집 후 저장소에 반영). PowerShell:</p>
      <pre class="ks-code">py tools\\tourapi_photos.py --key "서비스키"\npy tools\\tourapi_coords.py --key "서비스키"</pre>
      <div class="progress"><i id="geo-bar"></i></div>
      <button class="btn line rw" data-act="geoall">앱에서 좌표 일괄 수집 (카카오·OSM)</button>
    </div></div>`);
  $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.act === 'back') { closeSheet(); renderSettings(); } if (b.dataset.act === 'geoall') geocodeAll(b, $('#geo-bar')); };
}
function openTrash() {
  const T = S.db.trash || [];
  openSheet(`<div class="ks-sheet"><div class="hd"><button class="back" data-act="back">‹</button><div style="flex:1"><p class="cap3">30일 뒤 자동 비움</p><b>휴지통 ${T.length}</b></div></div>
    <div class="ks-body">${T.length ? `<div class="grp" style="margin:0">${T.slice().reverse().map(e => `<div><span style="flex:1"><b>${esc(e.name || e.id)}</b><p class="cap3">${{ place: '장소', trip: '여행', base: '거점' }[e.kind] || e.kind} · 삭제 ${esc(e.at || '')}</p></span><button class="st-edit rw" data-restore="${e.id}">복원</button></div>`).join('')}</div><button class="btn line rw" data-act="empty">휴지통 비우기</button>` : '<p class="cap" style="text-align:center;padding:30px 0">비어 있음</p>'}</div></div>`);
  $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'back') { closeSheet(); renderSettings(); }
    if (b.dataset.restore) { const r = trashRestore(b.dataset.restore); toast(r ? `복원: ${r.name}` : '복원 실패'); renderList(); openTrash(); }
    if (b.dataset.act === 'empty') { if (b.dataset.c) { S.db.trash = []; markDirty(); openTrash(); } else { b.dataset.c = 1; b.textContent = '정말 비우기? (다시 탭)'; } } };
}
function photoCount() { return S.db.places.reduce((n, p) => n + (p.visitLog || []).reduce((m, v) => m + visitPhotos(v).length, 0), 0); }
async function repoUsage() {                                     // GitHub 저장소 용량 (KB, 이력 포함) — 공개 저장소라 토큰 없이 조회
  if (OFFLINE) return null; const c = LS.get('repoUsage', null); if (c && Date.now() - c.t < 6 * 3600e3) return c;
  try { const r = await fetch('https://api.github.com/repos/' + (S.repo || CFG.repo)); if (!r.ok) return c; const j = await r.json(); const u = { mb: (j.size || 0) / 1024, t: Date.now() }; LS.set('repoUsage', u); return u; } catch { return c; }
}
function renderSettings() {
  const el = $('#settings');
  const fam = familyNames(), f = S.db.meta.family || {};
  const spots = S.db.places.filter(p => p.type === 'spot'), withPhoto = spots.filter(p => p.basePhoto).length;
  const kkJs = LS.get('kakaoJsMine', '') || S.db.meta.kakaoKey;
  const st = (on, onTxt = '연결됨', offTxt = '미입력') => on ? `<span class="ok">${onTxt}</span>` : `<span class="no">${offTxt}</span>`;
  const themeTxt = { auto: '시스템 따라', light: '라이트', dark: '다크' }[themePref()];
  const seasonTxt = seasonPref() === 'auto' ? `자동 · ${seasonNow()}` : seasonPref();
  const baseIco = b => b.country === 'KR' && /집/.test(b.name) ? '<span style="color:var(--pin);font-weight:900">⌂</span>' : '<span style="color:var(--primary-2);font-weight:900">▣</span>';
  const baseSub = b => (b.country === 'KR' ? '국내' : (REGION_LABEL[Object.keys(REGION_LABEL).find(r => regionCountry(r) === b.country)] || b.country)) + (b.default_for ? ' 기본' : '') + (b.note ? ' · ' + b.note : '');
  el.innerHTML = `
    <div class="st-hd"><b>설정</b>${S.token ? '<span class="ok">GitHub 연결됨</span>' : OFFLINE ? '<span class="cap3">오프라인 파일</span>' : '<span class="no" style="color:var(--warning)">읽기 전용</span>'}</div>
    <div class="gt">가족 프로필</div>
    <div class="grp"><button class="st-fam" data-act="family">${fam.map((n, i) => `<span class="fc" style="background:${FAM_COLORS[i % FAM_COLORS.length]}">${esc(n)}</span>`).join('')}<span class="cap st-more">${f.kids?.length ? `아이 ${f.kids.join('·')}세 · ` : ''}편집 ›</span></button></div>
    <div class="gt">거점</div>
    <div class="grp">${S.db.bases.map(b => `<button data-base="${b.id}">${baseIco(b)}<span class="st-name">${esc(b.name)}<span class="cap3"> · ${esc(baseSub(b))}</span></span>${S.base?.id === b.id ? '<span class="ok">사용 중</span>' : ''}<span class="st-edit rw" data-bedit="${b.id}">수정</span></button>`).join('')}<button class="st-add rw" data-act="baseadd">+ 거점 추가</button></div>
    <div class="gt">도움말</div>
    <div class="grp"><button data-act="phclean" class="rw"><span style="flex:1;text-align:left">🧹 안 쓰는 사진 정리<p class="cap3">기록·앨범 어디에도 없는 사진 찾아서 지우기 (지우기 전 목록 확인)</p></span><span class="cap3">›</span></button><button data-act="howto"><span style="flex:1;text-align:left">📖 사진·검색 쓰는 법<p class="cap3">대표 사진 · 성장 앨범 넣기 · 새 장소 찾기 — 한 장으로</p></span><span class="cap3">›</span></button></div>
    <div class="gt">사진 · API 키</div>
    <div class="grp">
      <button data-key="tourapi"><span style="flex:1;text-align:left">한국관광공사 TourAPI<p class="cap3">대표사진 ${withPhoto}/${spots.length} · 키는 PC에서만</p></span>${st(withPhoto > 0, '수집됨', '미수집')}</button>
      <button data-key="kakaojs"><span style="flex:1;text-align:left">카카오 JavaScript 키<p class="cap3">지도 표시 · 장소 검색${LS.get('kakaoJsMine', '') ? ' · 개인 키' : S.db.meta.kakaoKey ? ' · 공용 키' : ''}</p></span>${st(!!kkJs, S.kakaoReady ? '연결됨' : '키 있음')}</button>
      <button data-key="krest"><span style="flex:1;text-align:left">카카오 REST 키<p class="cap3">길찾기 · 주변 후보 검색</p></span>${st(!!kakaoRestKey())}</button>
      <button data-key="gh"><span style="flex:1;text-align:left">GitHub 토큰<p class="cap3">가족 데이터 저장 · 없으면 읽기 전용</p></span>${st(!!S.token, S.sha ? '연결됨' : '확인 필요')}</button>
      <button data-key="google"><span style="flex:1;text-align:left">구글 Places 키<p class="cap3">해외 장소 검색 · 평점</p></span>${st(!!googleKey())}</button>
      <button data-act="season"><span style="flex:1;text-align:left">계절 메인 배경</span><span class="cap">${esc(seasonTxt)} ›</span></button><button data-act="heropick"><span style="flex:1;text-align:left">배경 사진 고르기<p class="cap3">계절별 기본 + 추천 5장 + 내 사진</p></span><span class="cap">${Object.keys(S.db.meta.hero || {}).length ? '변경됨' : '기본'} ›</span></button></div>
    <div class="gt">데이터</div>
    <div class="grp">
      <button data-act="xlsx"><span style="flex:1;text-align:left">엑셀로 내보내기<p class="cap3">원본 양식 · 장소 ${S.db.places.length} · 여행 ${S.db.trips.length}</p></span><span class="cap num">.xlsx</span></button>
      <button data-act="export"><span style="flex:1;text-align:left">JSON 백업</span><span class="cap num">.json</span></button>
      <label class="st-import"><span style="flex:1;text-align:left">JSON 불러오기<p class="cap3">백업 파일로 전체 교체</p></span><span class="cap num">.json</span><input type="file" id="s-import" accept=".json" hidden></label>
      <button data-act="tone"><span style="flex:1;text-align:left">색 테마 · 글씨체<p class="cap3">${esc(TONES.find(x => x[0] === tonePref())[1])} · 밝기 ${themeTxt} · 글씨 ${esc(FONTS.find(x => x[0] === fontPref())[1])} · 크기 ${esc(FZ.find(x => x[0] === fzPref())[1])}</p></span><span class="tn-mini">${TONES.slice(0, 6).map(x => `<i style="background:${x[2]}"></i>`).join('')}</span><span class="cap">›</span></button><button data-act="theme"><span style="flex:1;text-align:left">다크모드</span><span class="cap">${themeTxt} ›</span></button>
    </div>
    <div class="gt">준준지도</div>
    <div class="grp">${[['wxOn', '지금 날씨 표시', '지도 오른쪽 위에 보고 있는 지역의 기온', true], ['wxFx', '비·눈 하늘 효과', '실제로 비나 눈이 오면 지도에도 내림 · 폰에서는 느려질 수 있음', false]].map(([k, n, t, d]) => `<button data-act="jjwx" data-k="${k}"><span style="flex:1;text-align:left">${n}<p class="cap3">${t} · 이 기기만</p></span><span class="tgl${jjMapOpt(k, d) ? ' on' : ''}" aria-hidden="true"><i></i></span></button>`).join('')}</div>
    <div class="gt">소리 · 준준트립</div>
    <div class="grp">
      <button data-act="bgm"><span style="flex:1;text-align:left">배경 음악<p class="cap3">Sunny Highway · Sunny Morning Adventure 번갈아 · 성장 앨범은 Family Memory · 이 기기만</p></span><span class="tgl${bgmOn() ? ' on' : ''}" aria-hidden="true"><i></i></span></button>
      <div class="st-sl"><span>음악 크기</span><input type="range" min="0" max="100" step="5" value="${bgmVol()}" id="st-bgmv" aria-label="음악 크기"><b id="st-bgmv-n">${bgmVol()}</b></div>
      <div class="st-sl"><span>효과음</span><input type="range" min="0" max="100" step="5" value="${sfxVol()}" id="st-sfxv" aria-label="효과음 크기"><b id="st-sfxv-n">${sfxVol() || '끔'}</b></div>
      <button data-act="jjchar"><span style="flex:1;text-align:left">▶ 준준트립 · 누가 달릴까?<p class="cap3">국내 지도 버튼 누르면 이 친구가 길 따라 이동</p></span><span class="cap">${esc((JJ_CHARS.find(c => c[0] === jjChar()) || JJ_CHARS[0])[1])}${/^car/.test(jjChar()) ? ' · ' + esc(jjCarColor()[1]) : ''} ›</span></button>
      <button data-act="gmclear"><span style="flex:1;text-align:left">🎮 놀이 기록 지우기<p class="cap3">발자취 › 놀이 최고점 · 이 기기만 · 사람별 또는 전체</p></span><span class="cap">${Object.values(LS.get('gmBest', {})).reduce((n, o) => n + Object.keys(o || {}).length, 0)}개 ›</span></button>
      <button data-act="jjjeju"><span style="flex:1;text-align:left">제주 가는 길<p class="cap3">배 = 목포·완도·녹동항 · 비행기 = 김포공항 출발</p></span><span class="cap">${jjJeju() === 'plane' ? '✈ 비행기' : '⛴ 배'} ›</span></button>
    </div>
    <div class="gt">저장</div>
    <div class="grp">
      <button data-act="usage"><span style="flex:1;text-align:left">저장 공간<p class="cap3" id="st-usage">사진 ${photoCount()}장 · 저장소 용량 확인 중…</p></span><span class="cap num" id="st-usage-v">/ 1GB</span></button>
      <button data-act="trash"><span style="flex:1;text-align:left">휴지통<p class="cap3">삭제한 장소·여행 30일 보관 · 복원 가능</p></span><span class="cap num">${(S.db.trash || []).length}</span></button>
      <button data-act="naver"><span style="flex:1;text-align:left">네이버 전국 맛집 지도<p class="cap3">MY플레이스 리스트 링크 · 상세의 N저장✔ 연동</p></span><span class="cap">${S.db.meta.naverListUrl ? '열기 ›' : '미입력'}</span></button>
      ${OFFLINE ? '' : `<button data-act="reload"><span style="flex:1;text-align:left">다시 불러오기<p class="cap3">갱신 ${esc(S.db.meta.updated || '')}</p></span><span class="cap">↻</span></button>`}</div>
    <p class="cap3 st-foot">준준 TRIP · 키는 기기 브라우저에만 저장 · 데이터는 GitHub <span class="num">${esc(S.repo)}</span></p>`;
  { const bv = $('#st-bgmv'), sv = $('#st-sfxv');   /* 11/08 소리 크기 */
    bv?.addEventListener('input', () => { LS.set('bgmVol', +bv.value); $('#st-bgmv-n').textContent = bv.value; if (BGM.a && !BGM.a.paused) BGM.a.volume = +bv.value / 100 * .6; else bgmPlay(); });
    sv?.addEventListener('input', () => { LS.set('sfxVol', +sv.value); $('#st-sfxv-n').textContent = +sv.value || '끔'; });
    sv?.addEventListener('change', () => sfx('send')); }
  repoUsage().then(u => { const a = $('#st-usage'), b = $('#st-usage-v'); if (!a) return; if (!u) { a.textContent = `사진 ${photoCount()}장 · 저장소 용량 확인 실패 (잠시 후 다시)`; return; } const pct = u.mb / 1024 * 100; a.textContent = `사진 ${photoCount()}장 · 저장소 ${u.mb.toFixed(0)}MB (이력 포함) · GitHub 권장 1GB`; b.textContent = `${pct.toFixed(1)}%`; if (pct > 80) { b.style.color = 'var(--danger)'; a.textContent += ' · 정리 필요'; } });
  el.onclick = async e => {
    const edit = e.target.closest('[data-bedit]'); if (edit) { e.stopPropagation(); openBaseForm(S.db.bases.find(x => x.id === edit.dataset.bedit)); return; }
    const b = e.target.closest('button'); if (!b) return; const act = b.dataset.act;
    if (b.dataset.key) { b.dataset.key === 'tourapi' ? openTourApiInfo() : openKeySheet(b.dataset.key); return; }
    if (b.dataset.base) { setBase(b.dataset.base); renderSettings(); return; }
    if (act === 'family') openFamilyEdit();
    if (act === 'howto') openHowto();   /* 11/07 */
    if (act === 'phclean') openPhotoClean();
    if (act === 'baseadd') openBaseForm();
    if (act === 'heropick') return openHeroPicker();
    if (act === 'tone') return openTonePicker();
    if (act === 'season') pickMenu(b, [['auto', `자동 (지금은 ${seasonNow()})`, seasonPref() === 'auto'], ...['봄', '여름', '가을', '겨울'].map(x => [x, x, seasonPref() === x])], v => { LS.set('season', v); S.homeStale = true; renderSettings(); });
    if (act === 'trash') openTrash();
    if (act === 'jjwx') { const k = b.dataset.k; jjMapSet(k, !jjMapOpt(k, k === 'wxOn')); return renderSettings(); }   /* 12/25 준준지도 날씨 */
    if (act === 'bgm') { LS.set('bgmOn', !bgmOn()); bgmOn() ? bgmPlay() : bgmPause(); return renderSettings(); }   /* 11/08 */
    if (act === 'jjjeju' || act === 'jjchar') return openJjPicker();
    if (act === 'gmclear') { const all = LS.get('gmBest', {}), who = [...new Set(Object.values(all).flatMap(o => Object.keys(o || {})))]; if (!who.length) return toast('지울 놀이 기록이 없어요');   /* 11/08 */
      return pickMenu(b, [['*', '모든 사람 기록 지우기', false], ...who.map(w => [w, w + ' 기록만 지우기', false])], v => { if (!confirm(v === '*' ? '모든 놀이 기록을 지울까요?' : `${v} 놀이 기록을 지울까요?`)) return; if (v === '*') LS.set('gmBest', {}); else { for (const g in all) delete all[g][v]; LS.set('gmBest', all); } toast('놀이 기록을 지웠어요'); renderSettings(); }); }   /* 11/08 그림 보며 고르기 */
    if (act === 'theme') pickMenu(b, [['auto', '시스템 따라', themePref() === 'auto'], ['light', '라이트', themePref() === 'light'], ['dark', '다크', themePref() === 'dark']], v => { LS.set('theme', v); applyTheme(); renderSettings(); });
    if (act === 'naver') { const v = prompt('네이버 MY플레이스 리스트 링크', S.db.meta.naverListUrl || ''); if (v == null) return; if (v.trim() && v.trim() === (S.db.meta.naverListUrl || '')) { window.open(v.trim(), '_blank', 'noopener'); return; } S.db.meta.naverListUrl = v.trim(); markDirty(); renderSettings(); }
    if (act === 'reload') { S.sha = null; await load(); boot(true); toast('다시 불러옴'); }
    if (act === 'xlsx') exportXlsx();
    if (act === 'export') { const blob = new Blob([JSON.stringify(S.db, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `foodtrip_${S.db.meta.updated || 'db'}.json`; a.click(); }
  };
  $('#s-import').onchange = async e => { const file = e.target.files[0]; if (!file) return; try { const j = JSON.parse(await file.text()); if (!j.places) throw new Error('형식 오류'); if (!confirm(`현재 데이터를 백업 파일(장소 ${j.places.length})로 교체할까요?`)) return; S.db = migrate(j); markDirty(); boot(true); toast('가져오기 완료'); } catch (err) { toast('가져오기 실패: ' + err.message); } };
}

/* ---------------- 우리 가족 기록 (블로그형 피드 · 시안 외 추가) ---------------- */
function visitPhotos(v) { return (v.photos && v.photos.length ? v.photos : v.photo ? [v.photo] : []).map(photoUrl).filter(Boolean); }
function storyHtml(t) { return String(t || '').split(/\n{2,}/).map(par => `<p>${esc(par).replace(/\n/g, '<br>')}</p>`).join(''); }
/* 11/05 여행기 초안 (오프라인 · AI 없이) — 기록 재료로 일기체 글 조립. n = 다시 쓰기 횟수(문장 틀 바꿈) */
function josa(w, a, b) { const c = (w || '').trim().slice(-1); if (/[가-힣]/.test(c)) return w + (((c.charCodeAt(0) - 0xAC00) % 28) ? a : b); if (/[0-9]/.test(c)) return w + ('013678'.includes(c) ? a : b); if (/[lmnr]$/i.test(c)) return w + a; return w + b; }
function draftStory(p, v, n = 0) {
  const seed = [...(v.id || p.id || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0) + n * 7;
  const pick = (arr, k = 0) => arr[(seed + k * 3) % arr.length];
  const d = v.date ? new Date(v.date + 'T00:00') : null, M = d ? d.getMonth() + 1 : null;
  const season = M ? (M <= 2 || M === 12 ? '겨울' : M <= 5 ? '봄' : M <= 8 ? '여름' : '가을') : '';
  const when = d ? `${M}월 ${d.getDate()}일 ${'일월화수목금토'[d.getDay()]}요일` : '어느 날';
  const fam = familyNames(), who = (v.who || []).filter(Boolean), F = S.db.meta.family || {};
  const core = coreFamily();
  const allCore = core.length && core.every(x => who.includes(x)), extra = who.filter(x => !core.includes(x));
  const whoTxt = allCore ? (extra.length ? `가족 모두, ${extra.join(', ')}` : '가족 모두') : who.length ? who.join(', ') : '';
  const nm = p.name, spot = p.type === 'spot', area = areaOf(p) || (p.country && p.country !== 'KR' ? ccKo(p.country) : '');
  const meal = v.meal && !spot ? v.meal : '', di = distInfo(p), r = +v.rating || 0;
  const menu = (v.menu || []).map(x => typeof x === 'string' ? x : x.name).filter(Boolean);
  const ps = [];
  /* ① 도입 */
  const ADULT = /(아빠|엄마|남편|아내|와이프|이모|이모부|고모|고모부|삼촌|숙모|외숙모|큰엄마|큰아빠|작은엄마|작은아빠|할머니|할아버지|어머니|아버지|장모|장인)$/;
  const kids = who.some(x => !ADULT.test(x) && fam.includes(x)), two = who.length === 2 && !kids && who.every(x => core.includes(x));
  const whoP = whoTxt ? (whoTxt.startsWith('가족 모두') ? (extra.length ? `${josa(whoTxt, '과', '와')} 함께` : '가족 모두 함께') : two ? `${who.join(', ')} 둘이서` : `${josa(whoTxt, '과', '와')} 함께`) : '';
  ps.push([
    pick([`${when}${season ? `, ${season} 기운이 완연한 날` : ''}.`, `${season ? season + '날, ' : ''}${when}.`, `${when}의 기록.`]),
    [whoP, area ? `${area}에 있는` : '', `${spot ? josa(nm, '을', '를') + ' 찾았다.' : josa(nm, '에', '에') + (meal ? ` ${meal}을 먹으러 갔다.` : ' 다녀왔다.')}`].filter(Boolean).join(' ').replace(/에에 /, '에 '),
    di ? (di.fly ? `집에서 비행기로 한참 날아가야 닿는 곳이다.` : pick([`${S.base?.name ? josa(S.base.name.replace(/\s*\(.*\)/, ''), '에서', '에서') : '집에서'} ${fmtKm(di.km)}km, 차로 ${di.min >= 60 ? Math.floor(di.min / 60) + '시간 ' + (di.min % 60 ? di.min % 60 + '분' : '') : di.min + '분'} 남짓 걸렸다.`, `가는 길은 ${fmtKm(di.km)}km 정도${di.min < 40 ? ', 생각보다 금방이었다' : di.min > 120 ? ', 꽤 먼 길이었다' : ''}.`], 1).replace(/에서에서/, '에서').replace(/ +남짓/, ' 남짓')) : ''].filter(Boolean).join(' '));
  /* ② 본문 */
  const body = [];
  if (menu.length) body.push(pick([`우리가 고른 건 ${menu.join(', ')}.`, `${josa(menu.join(', '), '을', '를')} 시켰다.`, `이날의 메뉴는 ${menu.join(', ')}.`], 2));
  const feel = spot ? { 5: ['다들 아쉬워서 쉽게 발이 안 떨어졌다.', kids ? '아이들이 제일 신나 했던 곳으로 꼽을 만했다.' : '오래도록 마음에 남을 풍경이었다.', '시간 가는 줄 모르고 보냈다.'], 4: ['기대만큼 즐거운 시간이었다.', '한 번쯤 다시 와도 좋겠다는 이야기가 나왔다.'], 3: ['무난하게 쉬어 가기 좋았다.', '특별하진 않아도 편하게 둘러봤다.'], 2: ['솔직히 기대보다는 아쉬웠다.', '다음엔 다른 곳을 찾아보기로 했다.'] }
    : { 5: ['하나같이 맛있어서 다음에 또 오자는 말이 절로 나왔다.', '접시가 금방 비었다. 우리 가족 단골 후보.', '오래 기억에 남을 맛이었다.'], 4: ['전체적으로 만족스러운 한 끼였다.', '맛도 분위기도 괜찮았다.'], 3: ['무난한 한 끼였다.', '그럭저럭 괜찮았다.'], 2: ['아쉬운 점이 더 많았다.', '다시 찾을 것 같지는 않다.'] };
  if (p.desc && p.desc.length < 120) body.push(/[다요]\.?$/.test(p.desc.trim()) ? `참고로 ${josa(nm, '은', '는')} ${p.desc.trim().replace(/\.?$/, '.')}` : `이곳의 포인트는 ${p.desc.trim().replace(/\.$/, '')}.`);
  if (r) body.push(pick(feel[Math.max(2, Math.min(5, Math.round(r)))], 3) + ` 우리 별점은 ${r}점.`);
  if (v.memo) body.push(pick([`그날의 한 줄을 남기자면 — "${v.memo}"`, `기억해 두고 싶은 장면: ${v.memo.replace(/[.!?~]*$/, '')}.`, `"${v.memo}" 이 말이 이날을 다 설명해 준다.`], 4));
  if (body.length) ps.push(body.join(' '));
  /* ③ 마무리 */
  const ph = visitPhotos(v).length;
  ps.push([ph ? pick([`사진 ${ph}장에 그날을 담아 두었다.`, `남은 사진 ${ph}장을 보니 그때가 또 생각난다.`], 5) : '',
    pick(r >= 4 ? ['다음에 또 오자.', `${season ? season + '이 다시 오면 ' : '다음에 '}또 와야지.`, '좋은 하루였다.'] : r && r <= 2 ? ['그래도 함께라서 즐거운 하루였다.', '이것도 다 추억.'] : ['오늘도 무사히, 즐거운 하루.', '그렇게 하루가 지나갔다.'], 6)].filter(Boolean).join(' '));
  return ps.join('\n\n');
}
async function copyStoryKit(list, trip) {                         // 여행기 본문 재료 → 클로드에 붙여 블로그 글쓰기 스킬로 다듬기 (준준트립 기록용)
  list = (list || []).filter(Boolean); if (!list.length) return toast('기록이 없습니다');
  const leg = p => { const b = baseFor ? baseFor(p) : S.base; return b && hasCoord(b) && hasCoord(p) ? `${b.name}에서 약 ${fmtKm(haversine(b, p))}km` : ''; };
  const lines = list.slice().sort((a, b) => (a.v.date || '').localeCompare(b.v.date || '')).map(({ p, v }) => [
    `■ ${v.date || '날짜 미상'}${v.meal ? ' ' + v.meal : ''} · ${p.name} (${[kindLabel(p), areaOf(p)].filter(Boolean).join(' · ')})`,
    p.address ? `- 주소: ${p.address}` : '', leg(p) ? `- 거리: ${leg(p)}` : '',
    v.rating ? `- 우리 별점: ${v.rating}/5` : '', (v.who || []).length ? `- 함께 간 사람: ${v.who.join(', ')}` : '',
    (v.menu || []).length ? `- 먹은 메뉴: ${v.menu.map(x => typeof x === 'string' ? x : x.name).join(', ')}` : '',
    v.memo ? `- 한줄평: ${v.memo}` : '', p.desc ? `- 장소 메모: ${p.desc}` : '', visitPhotos(v).length ? `- 사진 ${visitPhotos(v).length}장` : '',
    v.story ? `- 지금 적어둔 본문:\n${v.story}` : ''].filter(Boolean).join('\n')).join('\n\n');
  const txt = `블로그 글쓰기 스킬(naver-blog-writer)의 문장 다듬기로, 아래 기록을 우리 가족 여행 앱 「준준 TRIP」에 넣을 여행기 본문으로 써줘.
- 용도: 가족끼리 보는 기록 (외부 블로그 게시 X)
- 톤: 가족 여행기, 따뜻하고 담백하게 · 존댓말 X(일기체)
- 길이: 기록 1개당 500~800자 · 문단은 빈 줄로 구분
- 제외: 검색 노출용 키워드 반복·해시태그·소제목 남발·광고 문구·사실이 아닌 내용 지어내기
- 사진은 넣지 말 것 (앱에 이미 있음)
- 결과: 기록별로 「■ 날짜 · 장소」 아래 본문만 출력 → 앱의 「여행기 본문」 칸에 붙여넣을 예정
${trip ? `\n[여행] ${tripCity(trip)} ${trip.year || ''}\n` : ''}
${lines}`;
  try { await navigator.clipboard.writeText(txt); toast(`여행기 재료 ${list.length}건 복사 · 클로드 대화에 붙여넣으세요`, 3500); }
  catch { const w = document.createElement('textarea'); w.value = txt; document.body.appendChild(w); w.select(); try { document.execCommand('copy'); toast('여행기 재료 복사'); } catch { prompt('아래를 복사하세요', txt); } w.remove(); }
}
const jrTabs = on => `<div class="jr-tabs"><button class="${on === 'album' ? 'on' : ''}" data-jtab="album">📷 앨범</button><button class="${on === 'growth' ? 'on' : ''}" data-jtab="growth">🌱 성장 앨범</button><button class="${on === 'game' ? 'on' : ''}" data-jtab="game">🎮 놀이</button></div>`;
function openGrowth(opts) {
  const who = opts.gwho || ''; S.gwho = who; const box = opts.page ? $('#journal') : null; grIncApply(who);   /* 11/07 포함 체크한 여행의 새 사진 */
  const n = growthEnts(who).length;
  const html = `<div class="jr-sheet"><div class="hd">${opts.page ? '' : '<button class="back" data-act="back">‹</button>'}<div style="flex:1;min-width:0"><p class="cap3">사진 ${n} · 연도순</p><b>${who ? esc(who) + ' 성장 앨범' : '우리 가족 성장 앨범'}</b></div>${jrTabs('growth')}</div><div class="jr-feed gr-feed">${growthHtml(who)}</div></div>`;
  if (box) box.innerHTML = html; else openSheet(html);
  (box || $('#sheet-inner')).onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.jtab) return openJournal({ page: opts.page, growth: b.dataset.jtab === 'growth', games: b.dataset.jtab === 'game', gwho: who });
    if (b.dataset.act === 'back') return closeSheet();
    if (b.dataset.grwho != null) return openGrowth({ ...opts, gwho: b.dataset.grwho });
    if (b.dataset.act === 'grup') return isRO() ? goToken() : openGrowthUpload(who);
    if (b.dataset.grlv) { const l = (S.db.lived || []).find(x => x.id === b.dataset.grlv); if (l) return openLivedForm(l); }
    if (b.dataset.grv != null) { LS.set('grSb', b.dataset.grv === '1'); return openGrowth({ ...opts, gwho: who }); }
    if (b.dataset.act === 'grplay') return growthPickYear(who);   /* 11/07 시작 연도 고르기 */
    if (b.dataset.act === 'grfilter') return openGrowthFilter(who, () => openGrowth({ ...opts, gwho: who }));   /* 11/07 연도·여행 체크 */
    if (b.dataset.act === 'grmusic') return openGrowthMusic(() => openGrowth({ page: true, gwho: who }));
    if (b.dataset.act === 'grbirth') return isRO() ? goToken() : openGrowthBirth();
    if (b.dataset.gr) { const list = growthEnts(who), k = list.findIndex(g => g.id === b.dataset.gr);
      const sc = g0 => { const a = socOf('g:' + g0.id); return `♡ ${a.filter(x => x.k === 'l').length} · 💬 ${a.filter(x => x.k === 'c').length}`; }, back = () => openGrowth({ page: true, gwho: who });   /* 11/07 공통 버튼 줄 */
      openLightbox(list.map(g => photoUrl(g.photo)), k, who || '성장 앨범', { raws: list.map(g => g.photo), dates: list.map(g => g.date), growth: false,
        extra: [{ label: j => sc(list[j]), click: j => { $('#lb')?.remove(); openGrowthPost(list[j], back); } }, ...(isRO() ? [] : [{ label: () => '✎ 편집', click: j => { $('#lb')?.remove(); openGrowthEdit(list[j], back); } }])],
        delLabel: '앨범에서 빼기', del: j => { const g = list[j]; S.db.growth = (S.db.growth || []).filter(x => x.id !== g.id); list.splice(j, 1); markDirty(); setTimeout(back, 0); } });
      return; }
  };
}
/* ---------------- 11/06 댓글 · 좋아요 (인스타 보기·성장 앨범) ----------------
 * S.db.social = [{id, t: 'v:<방문id>' | 'g:<성장id>', k: 'c'(댓글) | 'l'(좋아요), who, text, at}] — 따로 저장해서 두 사람이 동시에 써도 안 지워짐
 * 좋아요 id = l_<대상>_<사람> (같은 사람이 두 번 눌러도 하나) · 「누가」는 가족 이름 중 선택(기기마다 기억)
 */
function socMe() { const f = familyNames(), m = LS.get('me', ''); return f.includes(m) ? m : (f[0] || '나'); }
function socOf(t) { return (S.db.social || []).filter(x => x.t === t); }
function relTime(at) { const d = (Date.now() - at) / 1000; if (d < 60) return '방금'; if (d < 3600) return `${Math.floor(d / 60)}분 전`; if (d < 86400) return `${Math.floor(d / 3600)}시간 전`; if (d < 86400 * 7) return `${Math.floor(d / 86400)}일 전`; const x = new Date(at); return `${x.getFullYear()}.${String(x.getMonth() + 1).padStart(2, '0')}.${String(x.getDate()).padStart(2, '0')}`; }
const SOC_OPEN = new Set();   /* 댓글 모두 보기 · 좋아요 목록 펼침 (이번 접속만) */
function socialHtml(t) {
  if (!t || /:(undefined|null)?$/.test(t)) return '';
  const all = socOf(t), likes = all.filter(x => x.k === 'l').sort((a, b) => a.at - b.at), cs = all.filter(x => x.k === 'c').sort((a, b) => a.at - b.at), me = socMe(), liked = likes.some(x => x.who === me);
  const showAll = SOC_OPEN.has('c' + t), lv = SOC_OPEN.has('l' + t), shown = showAll ? cs : cs.slice(-2);
  const likeTxt = !likes.length ? '' : likes.length === 1 ? `<b>${esc(likes[0].who)}</b>님이 좋아합니다` : `<b>${esc(likes[0].who)}</b>님 <b>외 ${likes.length - 1}명</b>이 좋아합니다`;
  return `<div class="soc" data-soct="${esc(t)}"><div class="soc-bar"><button class="soc-like rw${liked ? ' on' : ''}" data-slike="1" title="좋아요">${liked ? '♥' : '♡'}</button><button class="soc-cbtn" data-sfocus="1" title="댓글">💬</button>${cs.length ? `<span class="soc-n">${cs.length}</span>` : ''}</div>
    ${likeTxt ? `<button class="soc-likes" data-slist="1">${likeTxt}</button>` : ''}
    ${lv && likes.length ? `<div class="soc-likers">${likes.map(x => `<span class="soc-av" style="background:${famColor(x.who)}">${esc(x.who.slice(0, 2))}</span><b>${esc(x.who)}</b>`).join('')}</div>` : ''}
    ${cs.length > 2 && !showAll ? `<button class="soc-more" data-smore="1">댓글 ${cs.length}개 모두 보기</button>` : ''}
    ${shown.map(c => `<p class="soc-c"><b>${esc(c.who)}</b> ${esc(c.text)} <small>${relTime(c.at)}</small><button class="soc-del rw" data-sdel="${esc(c.id)}" title="지우기">✕</button></p>`).join('')}
    <form class="soc-f rw"><button type="button" class="soc-me" data-smepick="1" style="background:${famColor(me)}" title="누가 쓰나요">${esc(me.slice(0, 2))}</button><input name="t" placeholder="${esc(me)}(으)로 댓글 달기…" maxlength="300" autocomplete="off"><button type="submit" class="soc-post">게시</button></form>
    ${SOC_OPEN.has('m' + t) ? `<div class="soc-mes">${familyNames().map(n => `<button type="button" class="chip${n === me ? ' on' : ''}" data-smeset="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}</div>`;
}
function famColor(n) { const f = familyNames(), i = Math.max(0, f.indexOf(n)); return FAM_COLORS[i % FAM_COLORS.length]; }
function socRedraw(box) { const t = box.dataset.soct; box.outerHTML = socialHtml(t); }
function socialClick(e) {   /* 처리했으면 true */
  const box = e.target.closest('.soc[data-soct]'); if (!box) return false; const b = e.target.closest('button'); if (!b) return true; const t = box.dataset.soct;
  if (b.type === 'submit' && b.closest('form')) return false;   /* 게시 버튼만 폼 제출로 */
  if (b.closest('.rw') && isRO()) return false;   /* 토큰 없음 → 기존 안내로 */
  if (b.dataset.slike) { const me = socMe(), id = `l_${t}_${me}`; S.db.social ||= []; const i = S.db.social.findIndex(x => x.id === id); if (i >= 0) S.db.social.splice(i, 1); else S.db.social.push({ id, t, k: 'l', who: me, at: Date.now() }); markDirty(); socRedraw(box); return true; }
  if (b.dataset.slist) { SOC_OPEN.has('l' + t) ? SOC_OPEN.delete('l' + t) : SOC_OPEN.add('l' + t); socRedraw(box); return true; }
  if (b.dataset.smore) { SOC_OPEN.add('c' + t); socRedraw(box); return true; }
  if (b.dataset.sfocus) { box.querySelector('.soc-f input')?.focus(); return true; }
  if (b.dataset.smepick) { SOC_OPEN.has('m' + t) ? SOC_OPEN.delete('m' + t) : SOC_OPEN.add('m' + t); const v = box.querySelector('.soc-f input')?.value; socRedraw(box); const nb = document.querySelector(`.soc[data-soct="${CSS.escape(t)}"] .soc-f input`); if (nb && v) nb.value = v; return true; }
  if (b.dataset.smeset) { LS.set('me', b.dataset.smeset); SOC_OPEN.delete('m' + t); const v = box.querySelector('.soc-f input')?.value; document.querySelectorAll('.soc[data-soct]').forEach(socRedraw); const nb = document.querySelector(`.soc[data-soct="${CSS.escape(t)}"] .soc-f input`); if (nb) { nb.value = v || ''; nb.focus(); } return true; }
  if (b.dataset.sdel) { const c = (S.db.social || []).find(x => x.id === b.dataset.sdel); if (!c || !confirm(`${c.who}님의 댓글을 지울까요?`)) return true; S.db.social = S.db.social.filter(x => x !== c); markDirty(); socRedraw(box); return true; }
  return true;
}
document.addEventListener('submit', e => { const f = e.target.closest?.('.soc-f'); if (!f) return; e.preventDefault(); if (isRO()) return goToken();
  const box = f.closest('.soc[data-soct]'), txt = f.t.value.trim(); if (!txt) return; S.db.social ||= []; S.db.social.push({ id: uid('c'), t: box.dataset.soct, k: 'c', who: socMe(), text: txt, at: Date.now() }); markDirty(); SOC_OPEN.add('c' + box.dataset.soct); const t = box.dataset.soct; socRedraw(box); document.querySelector(`.soc[data-soct="${CSS.escape(t)}"] .soc-f input`)?.focus(); });
document.addEventListener('click', e => { if (e.target.closest('.soc[data-soct]') && socialClick(e)) { e.stopPropagation(); e.preventDefault(); } }, true);   /* 다른 화면 클릭 처리보다 먼저 */
function openGrowthPost(g, done) {   /* 성장 앨범 사진 한 장 — 인스타식 글 보기 + 좋아요·댓글 */
  const by = (S.db.meta.family || {}).birthYear || {}, ages = (g.who || []).map(n => growthAge(n, g.date) ? `${n} ${growthAge(n, g.date)}` : n).join(' · ');
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">‹ 앨범</button><b>성장 앨범</b><button class="lnk rw" data-act="gpedit">편집</button></div><div class="vf-scroll gpost">
    <img class="gpost-ph" src="${photoUrl(g.photo)}" alt="">
    <div style="padding:12px 16px 20px"><p class="jr-meta"><span class="num">${esc((g.date || '날짜 없음').replace(/-/g, '.'))}</span>${g.memo ? ' · ' + esc(g.memo) : ''}</p>${ages ? `<p class="jr-who">${(g.who || []).map(n => `<span>${esc(growthAge(n, g.date) ? n + ' ' + growthAge(n, g.date) : n)}</span>`).join('')}</p>` : ''}
    ${socialHtml('g:' + g.id)}</div></div></div>`);
  $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.act === 'back') { closeSheet(); return done?.(); } if (b.dataset.act === 'gpedit') return openGrowthEdit(g, done); };
}

/* ---------------- 11/08 글 보기 = C(지금 모양 + 길 표시) + B 탑승권 ---------------- */
function bpHome() { const hb = (S.db.bases || []).find(b => b.id === 'b_home') || (S.db.bases || [])[0] || { name: '집', lat: 37.5872, lng: 127.2132 }; const k = (hb.name.match(/\(([^)]+)\)/) || [])[1] || hb.name; return { ko: hb.name, en: (enName(k, 'KR') || 'HOME').toUpperCase(), lat: hb.lat, lng: hb.lng }; }
function bpKm(lat, lng) { const h = bpHome(); return typeof lat === 'number' && typeof h.lat === 'number' ? Math.round(haversine(h, { lat, lng })) : null; }
function bpCode(nm, cc) { const e = (enName(nm, cc) || '').replace(/[^A-Za-z0-9 ]/g, '').trim().toUpperCase(), k = (nm || '').trim(); return e ? (e.length > 12 ? e.slice(0, 11) + '…' : e) : (k.length > 7 ? k.slice(0, 6) + '…' : k || '—'); }   // 영문 없으면 한글 그대로
function tripKm(t) { const c = tripVisits(t).map(e => e.p).find(x => typeof x.lat === 'number') || S.db.places.find(x => x.country === t.country && typeof x.lat === 'number' && (!tripCity(t) || (x.name + (x.address || '')).includes(tripCity(t)))) || S.db.places.find(x => x.country === t.country && typeof x.lat === 'number'); return c ? bpKm(c.lat, c.lng) : null; }
function bpHtml(o) {   // o: { to, toCode, toSub, date, meal, km, rate, memo, who[], extra }
  const h = bpHome(), cell = (k, v, cls = '') => `<div><span>${k}</span><b class="${cls}">${v}</b></div>`;
  return `<div class="bp"><div class="bp-hd"><img src="${asset('assets/mark-faces.png')}" alt=""><b>JUNJUN TRIP · BOARDING PASS</b></div>
    <div class="bp-rt"><div><span>FROM</span><b class="num">${esc(h.en)}</b><small>${esc(h.ko)}</small></div><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M2 12h16M14 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg><div class="to"><span>TO</span><b class="num">${esc(o.toCode)}</b><small>${esc(o.toSub || o.to)}</small></div></div>
    <div class="bp-cells">${cell('DATE', esc(o.date || '—'))}${cell(o.extraK || 'MEAL', esc(o.meal || '—'))}${cell('KM', o.km != null ? o.km.toLocaleString() : '—')}${cell('RATE', o.rate ? '★' + o.rate : '—', 'rt')}</div>
    <div class="bp-tear"><i></i><i></i>${o.memo ? `<p class="hand">“${esc(o.memo)}”</p>` : ''}${(o.who || []).length ? `<div class="bp-who">${o.who.map(n => `<span style="--c:${famHex(n)}">${esc(n)}</span>`).join('')}</div>` : ''}</div></div>`;
}
function routeStrip(to, km) { return `<div class="jr-route"><span>${esc(bpHome().ko.replace(/^집\s*\(|\)$/g, ''))}</span><i><img src="${asset('assets/mark-faces.png')}" alt=""></i><b>${esc(to)}${km != null ? ' ' + km.toLocaleString() + 'km' : ''}</b></div>`; }
function openTripPost(t, opts = {}) {   /* 11/08 여행 사진 — 기존 인스타 글 보기(발자취 글 상세)와 같은 모양 + 좋아요·댓글 (social t:'t:<여행id>') */
  const own = (t.photos || []).filter(x => x.path), ps = own.length ? [...own, ...tripAllPhotos(t).filter(x => !own.some(o => o.path === x.path))] : tripAllPhotos(t), r = tripRange(t);   /* 11/08 여행 사진 없어도 그 여행 기록 사진으로 인스타 */
  const who = [...new Set([...own.flatMap(x => x.who || []), ...tripVisits(t).flatMap(e => e.v.who || [])])];
  const cv = Math.max(0, ps.findIndex(x => x.path === t.coverPhoto)), list = cv ? [ps[cv], ...ps.filter((_, i) => i !== cv)] : ps, urls = list.map(x => photoUrl(x.path));
  const dow = d => { const x = new Date(d + 'T00:00:00'); return isNaN(x) ? '' : ` (${DAYS[x.getDay()]})`; }, ov = t.country && t.country !== 'KR';
  const page = !!opts.page, box = page ? $('#journal') : null;
  const sb = LS.get('tpPostSb', false) === true, aps = tripAllPhotos(t), avs = tripVisits(t);
  const tvids = avs.flatMap(e => e.v.videos || []);   /* 12/05 그 여행 기록의 동영상 */   /* 11/08 여행 글 보기도 인스타 ↔ 스크랩북 */
  const html = `<div class="jr-sheet${sb ? '' : ' post'}"><div class="hd"><button class="back" data-act="back">‹</button><div style="flex:1;min-width:0"><p class="cap3">여행 · 사진 ${list.length}</p><b>${ov ? '✈ ' : ''}${esc(tripName(t))}</b></div><div class="sb-tg"><button class="${sb ? '' : 'on'}" data-tps="0">▦ 인스타</button><button class="${sb ? 'on' : ''}" data-tps="1">✎ 스크랩북</button></div><button class="chip" data-act="tpgo">여행 화면</button></div>
    <div class="jr-feed">${sb ? `<div class="tp-gal tpo-sb">${aps.length ? tripScrap(t, aps, avs) : '<div class="help">사진이 아직 없어요</div>'}</div>${socialHtml('t:' + t.id)}` : `<article class="jr-card">
      <div class="jr-body"><button class="jr-place" data-act="tpgo">${urls[0] ? `<span class="tile"><img src="${urls[0]}" alt=""></span>` : ''}<span><b>${ov ? '✈ ' : ''}${esc(tripName(t))}</b><small>${esc(['여행', [tripCity(t), ov ? ccKo(t.country) : ''].filter(Boolean).join(' · ')].filter(Boolean).join(' · '))}</small></span><i>›</i></button>
        ${bpHtml({ to: tripName(t), toCode: bpCode(tripCity(t) || tripName(t), t.country), toSub: [tripName(t), ov ? ccKo(t.country) : ''].filter(Boolean).join(' · '), date: t.ym ? ymTxt(t) : r ? r[0].slice(2).replace(/-/g, '.') + (r[1] !== r[0] ? '~' + r[1].slice(5).replace('-', '.') : '') : String(t.year || ''), extraK: 'PHOTO', meal: list.length + '장', km: tripKm(t), memo: t.memo, who })}${socialHtml('t:' + t.id)}</div>
      ${urls.length || tvids.length ? `<div class="jr-phs">${routeStrip(tripName(t), tripKm(t))}${urls.length + tvids.length > 1 ? '<button class="jr-nav pv" data-pn="-1" title="이전 사진">‹</button><button class="jr-nav nx" data-pn="1" title="다음 사진">›</button>' : ''}${urls.map((u, k) => `<button class="jr-ph${k === 0 ? ' on' : ''}" data-k="${k}"><img src="${u}" alt="" loading="lazy">${k === 0 ? `<img class="stamp" src="${asset('assets/mark-stamp-white.png')}" alt="">` : ''}${urls.length + tvids.length > 1 ? `<span class="n">${k + 1}/${urls.length + tvids.length}</span>` : ''}</button>`).join('')}${vidSlides(tvids, urls.length, urls.length + tvids.length)}</div>` : ''}</article>`}</div></div>`;
  page ? (box.innerHTML = html) : openSheet(html);
  const root = page ? box : $('#sheet-inner');
  root.onclick = e => { const b = e.target.closest('button'); if (!b || b.closest('.soc')) return;
    if (b.dataset.act === 'back') { if (page) { openJournal({ page: true }); $('#view-journal')?.scrollTo?.(0, 0); } else { closeSheet(); opts.done?.(); } return; }
    if (b.dataset.act === 'tpgo') { if (!page) closeSheet(); S.trip = t; S.tripDay = 0; return showView('trips'); }
    if (b.dataset.tps != null) { LS.set('tpPostSb', b.dataset.tps === '1'); return openTripPost(t, opts); }
    if (b.dataset.tplb != null) return openLightbox(aps.map(x => photoUrl(x.path)), +b.dataset.tplb, `${tripName(t)} ${t.year || ''}`, { raws: aps.map(x => x.path), dates: aps.map(x => x.date) });
    if (b.dataset.pn) { b.parentElement.querySelectorAll('video').forEach(x => x.pause()); const phs = [...b.parentElement.querySelectorAll('.jr-ph')], k = phs.findIndex(x => x.classList.contains('on')); phs[k]?.classList.remove('on'); phs[(k + +b.dataset.pn + phs.length) % phs.length].classList.add('on'); return; }
    if (b.dataset.k != null) return openLightbox(urls, +b.dataset.k, `${tripName(t)} ${t.year || ''}`, { raws: list.map(x => x.path), dates: list.map(x => x.date) }); };
}

/* ---------------- 11/08 🎮 준준 놀이터 — 우리 사진·장소로 하는 미니게임 4종 (점수는 이 기기에 · 사람별 최고점) ----------------
 * 여기 어디게? (사진 → 장소 4지선다) · 지도 콕! (장소 이름 → 국내 지도에 찍기, 거리 점수) · 사진 짝 맞추기 · 여행 빙고 (시·도 4×4)
 */
const GM_LIST = [   /* 11/08 빙고 뺌 (ZED: 게임이 아님) · 그림 + 설명 카드 1열 */
  ['where', '여기 어디게?', '우리 가족 사진 한 장이 나와요. 어디서 찍은 사진인지 4개 중에서 골라요.', ['10문제 · 맞히면 100점', '연속으로 맞히면 🔥 보너스', '틀리면 정답과 날짜를 알려 줘요']],
  ['pin', '지도 콕!', '우리가 다녀온 장소 이름이 나와요. 지도에서 그 장소가 있는 시·도를 콕 눌러요.', ['5문제 · 시·도 맞히면 100점', '가까이 찍을수록 보너스 점수', '지도에 시·도 이름이 보여요']],
  ['pair', '사진 짝 맞추기', '카드를 두 장씩 뒤집어 같은 우리 사진을 찾아요. 적게 뒤집을수록 잘한 거예요.', ['6쌍 · 8쌍 · 10쌍 고르기', '다 찾으면 걸린 시간도 보여 줘요', '기록 = 가장 적게 뒤집은 횟수']]];
const GM_ART = {
  where: '<svg viewBox="0 0 160 120" aria-hidden="true"><rect x="22" y="14" width="96" height="84" rx="6" fill="#fff" stroke="#3a2414" stroke-width="3" transform="rotate(-6 70 56)"/><rect x="30" y="22" width="80" height="56" rx="3" fill="#8fd0e8" transform="rotate(-6 70 56)"/><path d="M34 74l22-22 14 14 10-10 26 22z" fill="#5fb36b" transform="rotate(-6 70 56)"/><circle cx="92" cy="36" r="7" fill="#ffd166" transform="rotate(-6 70 56)"/><circle cx="122" cy="72" r="26" fill="#ff8a3d" stroke="#3a2414" stroke-width="3"/><text x="122" y="84" text-anchor="middle" font-size="34" font-weight="900" fill="#fff" font-family="sans-serif">?</text></svg>',
  pin: '<svg viewBox="0 0 160 120" aria-hidden="true"><path d="M62 10c10 4 14 12 22 14s14 10 12 20 6 16 2 26-14 12-10 22-8 18-20 16-14-10-24-8-12-10-6-20-4-16 0-26 4-20 10-28 6-18 14-16z" fill="#cfe3d2" stroke="#3a2414" stroke-width="3"/><path d="M58 40l12 6 10-4M50 62l18 2 14 8M54 84l16-4" fill="none" stroke="#fff" stroke-width="2.4"/><g transform="translate(96 30)"><path d="M18 0C8 0 0 8 0 18c0 13 18 32 18 32s18-19 18-32C36 8 28 0 18 0z" fill="#e8833a" stroke="#3a2414" stroke-width="3"/><circle cx="18" cy="18" r="7" fill="#fff"/></g><path d="M100 96c8-6 18-6 26 0" fill="none" stroke="#e8833a" stroke-width="3" stroke-dasharray="4 5"/></svg>',
  pair: '<svg viewBox="0 0 160 120" aria-hidden="true"><rect x="16" y="22" width="52" height="72" rx="8" fill="#0f4c5c" stroke="#3a2414" stroke-width="3" transform="rotate(-10 42 58)"/><circle cx="42" cy="58" r="12" fill="#ffd166" transform="rotate(-10 42 58)"/><rect x="56" y="18" width="52" height="72" rx="8" fill="#fff" stroke="#3a2414" stroke-width="3"/><rect x="62" y="24" width="40" height="44" rx="4" fill="#8fd0e8"/><path d="M62 68l14-14 10 8 16-16v22z" fill="#5fb36b"/><rect x="96" y="26" width="52" height="72" rx="8" fill="#fff" stroke="#3a2414" stroke-width="3" transform="rotate(10 122 62)"/><rect x="102" y="32" width="40" height="44" rx="4" fill="#8fd0e8" transform="rotate(10 122 62)"/><path d="M102 76l14-14 10 8 16-16v22z" fill="#5fb36b" transform="rotate(10 122 62)"/><path d="M86 104l6 6 12-14" fill="none" stroke="#2e9d5b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
const gmRand = a => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
function gmWho() { const f = familyNames(), w = LS.get('gmWho', ''); return f.includes(w) ? w : (f.includes('하준') ? '하준' : f[0] || '나'); }
function gmBest(g, who = gmWho()) { return (LS.get('gmBest', {})[g] || {})[who] ?? null; }
function gmSave(g, score, lowerBetter) { const all = LS.get('gmBest', {}), w = gmWho(), cur = (all[g] ||= {})[w]; const better = cur == null || (lowerBetter ? score < cur : score > cur); if (better) { all[g][w] = score; LS.set('gmBest', all); } return better; }
function gmPhotos() {                                                 // 사진 문제 재료: { url, name, date, kind, id }
  const out = [];
  for (const p of S.db.places) for (const v of p.visitLog || []) for (const u of visitPhotos(v)) out.push({ url: u, name: p.name, date: v.date || '', id: 'p:' + p.id, kind: p.type });
  for (const t of S.db.trips) for (const x of t.photos || []) { const u = photoUrl(x.path); if (u) out.push({ url: u, name: tripName(t), date: x.date || '', id: 't:' + t.id, kind: 'trip' }); }
  return out;
}
function openGames(opts = {}) {
  const page = !!opts.page, box = page ? $('#journal') : null, g = opts.game || '';
  const head = `<div class="jr-sheet gm"><div class="hd">${page ? '' : '<button class="back" data-act="back">‹</button>'}<div style="flex:1;min-width:0"><p class="cap3">우리 사진·장소로 하는 놀이</p><b>준준 놀이터</b></div>${jrTabs('game')}</div>`;
  const who = gmWho(), fam = familyNames();
  const whoBar = `<div class="gm-who"><span class="cap3">누가 할까?</span>${fam.map(n => `<button type="button" class="${n === who ? 'on' : ''}" data-gmwho="${esc(n)}" style="--c:${famHex(n)}">${esc(n)}</button>`).join('')}</div>`;
  const menu = `<div class="gm-feed">${whoBar}<div class="gm-list">${GM_LIST.map(([k, n, d, how]) => { const b = gmBest(k); return `<button type="button" class="gm-card" data-gm="${k}"><span class="gm-art">${GM_ART[k]}</span><span class="gm-txt"><b>${n}</b><span>${d}</span><ul>${how.map(h => `<li>${h}</li>`).join('')}</ul><small>${b == null ? '아직 기록 없음' : `${esc(who)} 최고 ${k === 'pair' ? b + '번 뒤집기' : b + '점'}`}</small><em>시작하기 ›</em></span></button>`; }).join('')}</div></div>`;
  (page ? (h => { box.innerHTML = h; }) : openSheet)(head + (g ? '<div class="gm-feed" id="gm-area"></div>' : menu) + '</div>');
  const root = page ? box : $('#sheet-inner');
  root.onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.jtab) return openJournal({ page, growth: b.dataset.jtab === 'growth', games: b.dataset.jtab === 'game' });
    if (b.dataset.act === 'back') return closeSheet();
    if (b.dataset.gmwho) { LS.set('gmWho', b.dataset.gmwho); return openGames(opts); }
    if (b.dataset.gm) return openGames({ ...opts, game: b.dataset.gm });
    if (b.dataset.gmback != null) { S.gmStop?.(); return openGames({ page }); } };
  if (!g) return;
  const area = $('#gm-area'), back = `<button type="button" class="gm-back" data-gmback>‹ 놀이 목록</button>`;
  ({ where: gmWhere, pin: gmPin, pair: gmPair })[g]?.(area, back, () => openGames({ ...opts }));
}
function gmEnd(area, back, title, score, unit, best, again, extra = '') {
  sfx('badge'); if (best) confettiFx();
  area.innerHTML = `${back}<div class="gm-end"><img src="${asset('assets/mark-faces.png')}" alt=""><b>${esc(title)}</b><p class="gm-score num">${score}<small>${unit}</small></p><p class="cap3">${best ? `🎉 ${esc(gmWho())} 새 최고 기록!` : `${esc(gmWho())} 최고 ${gmBest(again.g)}${unit}`}</p>${extra}<button type="button" class="btn-pri" id="gm-again">한 번 더</button></div>`;
  $('#gm-again').onclick = again.fn;
}
function gmWhere(area, back, again) {                                 // 📍 여기 어디게?
  const all = gmPhotos(), names = [...new Set(all.map(x => x.name))]; if (names.length < 4) { area.innerHTML = back + '<div class="help">사진 있는 장소가 4곳 이상 있어야 해요</div>'; return; }
  const qs = gmRand(names).slice(0, 10).map(n => { const ph = gmRand(all.filter(x => x.name === n))[0], wrong = gmRand(names.filter(x => x !== n)).slice(0, 3); return { ...ph, opts: gmRand([n, ...wrong]) }; });
  let i = 0, score = 0, streak = 0;
  const draw = () => { const q = qs[i];
    area.innerHTML = `${back}<div class="gm-q"><div class="gm-top"><span class="num">${i + 1} / ${qs.length}</span><b class="num">${score}점</b>${streak > 1 ? `<span class="gm-streak">🔥 ${streak}연속</span>` : ''}</div>
      <div class="gm-ph" style="background-image:url('${q.url}')"></div><p class="gm-ask">여기 어디게?</p><div class="gm-opts">${q.opts.map((o, k) => `<button type="button" data-ans="${k}">${esc(o)}</button>`).join('')}</div><p class="gm-hint cap3" id="gm-hint"></p></div>`;
    area.querySelectorAll('[data-ans]').forEach(btn => btn.onclick = () => { if (area.dataset.lock) return; area.dataset.lock = 1; const ok = q.opts[+btn.dataset.ans] === q.name;
      area.querySelectorAll('[data-ans]').forEach(x => { if (q.opts[+x.dataset.ans] === q.name) x.classList.add('ok'); else if (x === btn) x.classList.add('no'); });
      if (ok) { streak++; score += 100 + Math.min(streak - 1, 5) * 20; sfx('arrive'); } else { streak = 0; sfx('stamp'); }
      $('#gm-hint').textContent = `${ok ? '딩동댕! ' : '아쉬워요 · '}${q.name}${q.date ? ' · ' + q.date.replace(/-/g, '.') : ''}`;
      setTimeout(() => { delete area.dataset.lock; i++; if (i < qs.length) draw(); else gmEnd(area, back, '여기 어디게? 끝!', score, '점', gmSave('where', score), { g: 'where', fn: again }); }, ok ? 1100 : 1900); }); };
  draw();
}
function gmPin(area, back, again) {                                   // 🗺 지도 콕! — 시·도 이름 보이는 지도에서 그 장소가 있는 시·도 누르기 (11/08 ZED: 정확한 위치는 아무도 못 찍음)
  const ok = p => (p.country || 'KR') === 'KR' && typeof p.lat === 'number' && ((p.visits || 0) > 0 || (p.visitLog || []).length);
  if (!window.L) { area.innerHTML = back + '<div class="help">지도를 불러오지 못했어요</div>'; return; }
  let map = null, i = 0, score = 0, qs = [];
  S.gmStop = () => { try { map?.remove(); } catch {} };
  const draw = async () => { if (!qs.length) { await loadGeo(); const byDo = {}; for (const p of gmRand(S.db.places.filter(ok))) { const k = doKey(p); if (k && !byDo[k]) byDo[k] = p; } qs = gmRand(Object.values(byDo)).slice(0, 5);   // 문제마다 다른 시·도
      if (qs.length < 3) { area.innerHTML = back + '<div class="help">다녀온 국내 장소가 3개 시·도 이상 있어야 해요</div>'; return; } }
    const q = qs[i], ans = doKey(q), ph = (q.visitLog || []).flatMap(v => visitPhotos(v))[0];
    area.innerHTML = `${back}<div class="gm-q"><div class="gm-top"><span class="num">${i + 1} / ${qs.length}</span><b class="num">${score}점</b></div>
      <div class="gm-pinq">${ph ? `<span class="gm-pinph" style="background-image:url('${ph}')"></span>` : ''}<div><p class="gm-ask" style="margin:0">「${esc(q.name)}」 어느 시·도에 있게?</p><p class="cap3">지도에서 시·도를 눌러요 · 가까이 누를수록 보너스</p></div></div>
      <div class="gm-map" id="gm-map"></div><div class="gm-pinbar"><span class="cap3" id="gm-hint">시·도를 눌러 보세요</span><button type="button" class="btn-pri" id="gm-go" style="display:none">다음 ›</button></div></div>`;
    try { map?.remove(); } catch {}
    map = L.map('gm-map', { zoomControl: true, attributionControl: false, zoomSnap: .25, minZoom: 5.5, maxZoom: 10 });
    let done = false; const lays = {};
    const kr = L.geoJSON(S.geoKr, { style: () => ({ color: '#ffffff', weight: 1.4, fillColor: '#cfe3d2', fillOpacity: 1 }),
      onEachFeature: (f, ly) => { lays[f.properties.k] = ly; ly.bindTooltip(f.properties.k, { permanent: true, direction: 'center', className: 'gm-dolbl' });
        ly.on('mouseover', () => { if (!done) ly.setStyle({ fillColor: '#ffd98a' }); }); ly.on('mouseout', () => { if (!done) ly.setStyle({ fillColor: '#cfe3d2' }); });
        ly.on('click', e => { if (done) return; done = true; const pick = f.properties.k, right = pick === ans, km = haversine({ lat: e.latlng.lat, lng: e.latlng.lng }, q), bonus = right ? Math.max(0, Math.round(50 * (1 - km / 60))) : 0, pt = (right ? 100 : 0) + bonus;
          score += pt; ly.setStyle({ fillColor: right ? '#8fd19e' : '#f4a3a3' }); if (!right) lays[ans]?.setStyle({ fillColor: '#8fd19e' });
          L.marker(e.latlng, { icon: L.divIcon({ className: 'gm-mk', html: `<img src="${asset('assets/mark-faces.png')}" alt="">`, iconSize: [40, 28], iconAnchor: [20, 26] }) }).addTo(map);
          L.circleMarker([q.lat, q.lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#e8833a', fillOpacity: 1 }).addTo(map).bindTooltip(q.name, { permanent: true, direction: 'top', offset: [0, -8] });
          sfx(right ? 'arrive' : 'stamp');
          $('#gm-hint').innerHTML = right ? `<b>딩동댕! ${esc(ans)}</b> · +${pt}점${bonus ? ` (가까움 보너스 ${bonus})` : ''}` : `아쉬워요 · 정답은 <b>${esc(ans)}</b>`;
          const go = $('#gm-go'); go.style.display = ''; go.textContent = i + 1 < qs.length ? '다음 ›' : '결과 보기';
          go.onclick = () => { i++; if (i < qs.length) draw(); else { S.gmStop(); gmEnd(area, back, '지도 콕! 끝!', score, '점', gmSave('pin', score), { g: 'pin', fn: again }); } }; }); } }).addTo(map);
    map.fitBounds(kr.getBounds(), { padding: [8, 8] });
  };
  draw();
}
function gmPair(area, back, again, n0) {                              // 🃏 사진 짝 맞추기
  const n = n0 || LS.get('gmPairN', 6), pics = gmRand([...new Set(gmPhotos().map(x => x.url))]).slice(0, n);
  if (pics.length < 4) { area.innerHTML = back + '<div class="help">사진이 4장 이상 있어야 해요</div>'; return; }
  const cards = gmRand([...pics, ...pics].map((u, k) => ({ u, k })));
  let open = [], done = 0, moves = 0, t0 = Date.now();
  area.innerHTML = `${back}<div class="gm-q"><div class="gm-top"><span>뒤집기 <b class="num" id="gm-mv">0</b>번</span><div class="seg gm-lv">${[6, 8, 10].map(k => `<button type="button" data-lv="${k}" class="${k === pics.length ? 'on' : ''}">${k}쌍</button>`).join('')}</div></div>
    <div class="gm-pair c${pics.length}">${cards.map((c, j) => `<button type="button" class="gm-cd" data-cd="${j}" aria-label="카드 ${j + 1}"><span class="bk"><img src="${asset('assets/mark-faces.png')}" alt=""></span><span class="fr" style="background-image:url('${c.u}')"></span></button>`).join('')}</div></div>`;
  area.querySelectorAll('[data-lv]').forEach(b => b.onclick = () => { LS.set('gmPairN', +b.dataset.lv); gmPair(area, back, again, +b.dataset.lv); });
  area.querySelectorAll('[data-cd]').forEach(b => b.onclick = () => { if (b.classList.contains('up') || open.length >= 2) return; b.classList.add('up'); sfx('tap'); open.push(b);
    if (open.length < 2) return; moves++; $('#gm-mv').textContent = moves; const [a, c] = open, same = cards[+a.dataset.cd].u === cards[+c.dataset.cd].u;
    setTimeout(() => { if (same) { a.classList.add('done'); c.classList.add('done'); done++; sfx('like'); if (done === pics.length) { const sec = Math.round((Date.now() - t0) / 1000); gmEnd(area, back, '짝 맞추기 성공!', moves, '번', gmSave('pair', moves, true), { g: 'pair', fn: again }, `<p class="cap3">${pics.length}쌍 · ${sec}초</p>`); } }
      else { a.classList.remove('up'); c.classList.remove('up'); } open = []; }, same ? 350 : 850); });
}
function openGrowthEdit(g, done) {   /* 11/06 성장 앨범 사진 편집: 날짜 · 사진 속 사람 · 메모 · 앨범에서 빼기 */
  const who = new Set(g.who || []), by = (S.db.meta.family || {}).birthYear || {};
  const warn = () => { const y = +($('#ge-date')?.value || '').slice(0, 4); const bad = [...who].filter(n => by[n] && y && y < by[n]); $('#ge-warn').textContent = bad.length ? `⚠ ${bad.join('·')}는 ${y}년에 아직 안 태어났어요 — 날짜를 확인해 주세요` : ''; };
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">취소</button><b>성장 앨범 사진</b><button class="lnk pri" data-act="gesave">저장</button></div><div class="vf-scroll" style="padding:16px">
    <div class="ge-ph" style="background-image:url('${photoUrl(g.photo)}')"></div>
    <div class="ti-f"><label>찍은 날짜</label><input type="date" id="ge-date" value="${esc(g.date || '')}" max="${today()}"></div><p class="cap3" id="ge-warn" style="color:var(--warning);min-height:16px"></p>
    <div class="ti-f"><label>사진 속 사람</label><div class="chips" id="ge-who">${familyNames().map(n => `<button type="button" class="chip${who.has(n) ? ' on' : ''}" data-gw="${esc(n)}">${esc(n)}${by[n] ? ` <small>${by[n]}</small>` : ''}</button>`).join('')}</div></div>
    <div class="ti-f"><label>메모</label><input id="ge-memo" value="${esc(g.memo || '')}" placeholder="예: 하준이 돌잔치"></div>
    <button class="btn-line" data-act="gedel" style="margin-top:18px;width:100%;color:var(--danger)">이 사진 성장 앨범에서 빼기 <span class="cap3">(원본 사진은 남음)</span></button></div></div>`);
  warn(); $('#ge-date').oninput = warn;
  $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'back') { closeSheet(); return done?.(); }
    if (b.dataset.gw) { who.has(b.dataset.gw) ? who.delete(b.dataset.gw) : who.add(b.dataset.gw); b.classList.toggle('on'); return warn(); }
    if (b.dataset.act === 'gedel') { if (!b.dataset.c) { b.dataset.c = 1; b.innerHTML = '정말 뺄까요? 한 번 더 누르면 빠져요'; return; } S.db.growth = (S.db.growth || []).filter(x => x.id !== g.id); markDirty(); closeSheet(); toast('성장 앨범에서 뺐어요'); return done?.(); }
    if (b.dataset.act === 'gesave') { if (!who.size) return toast('사진 속 사람을 한 명 이상 골라주세요'); g.date = $('#ge-date').value || null; g.who = [...who]; g.memo = $('#ge-memo').value.trim() || null; markDirty(); closeSheet(); toast('저장했어요'); return done?.(); } };
}
function openJournal(opts = {}) {
  if (opts.growth) return openGrowth(opts);
  if (opts.games) return openGames(opts);   /* 11/08 🎮 놀이 */
  const kind = opts.kind || 'all', who = opts.who || '';
  const t = opts.tripId && S.db.trips.find(x => x.id === opts.tripId);
  let ents = S.db.places.flatMap(p => (p.visitLog || []).map(v => ({ p, v })));
  if (opts.placeId) ents = ents.filter(e => e.p.id === opts.placeId);
  const food = !!opts.food, gen = !opts.placeId && !opts.tripId;   /* 11/08 음식 탭 = 식당 기록만 · 발자취 = 식당 빼고 */
  const isFood = e => e.p.type === 'restaurant' && !(e.v.dateEnd && e.v.dateEnd > (e.v.date || ''));   /* 11/08 여러 날(여행) 기록은 식당이어도 발자취로 */
  if (gen) ents = ents.filter(e => food ? isFood(e) : !isFood(e));
  if (t) { const ids = new Set(t.items.map(i => i.place_id).filter(Boolean)); const { start, end } = tripDates(t);
    const iso = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null; const a = iso(start), z = iso(end);
    ents = ents.filter(e => (a && z ? e.v.date >= a && e.v.date <= z : true) && (ids.has(e.p.id) || (a && z && e.p.region === (t.plan?.region || tripRegion(t))))); }
  if (kind !== 'all') ents = ents.filter(e => e.p.type === kind);
  if (who) ents = ents.filter(e => (e.v.who || []).includes(who));
  ents.sort((a, b) => (b.v.date || '').localeCompare(a.v.date || ''));
  const allEnts = ents;
  if (opts.post) ents = ents.filter(e => (e.v.id || '') === opts.post);   // 앨범에서 고른 글 하나
  const album = !opts.placeId && !opts.post;                             // 기록 첫 화면 = 앨범(사진 격자)
  const nPh = ents.reduce((n, e) => n + visitPhotos(e.v).length, 0);
  const nVd = ents.reduce((n, e) => n + (e.v.videos || []).length, 0);
  const title = opts.post && ents[0] ? ents[0].p.name : opts.placeId ? placeById(opts.placeId)?.name + ' 기록' : t ? `${tripName(t)} 여행기` : opts.food ? '우리 가족 맛집' : '우리 가족 기록';
  const dow = d => { const x = new Date(d + 'T00:00:00'); return isNaN(x) ? '' : ` (${DAYS[x.getDay()]})`; };
  let lastM = '';
  const cards = ents.map((e, i) => { const { p, v } = e; const ph = visitPhotos(v), vids = v.videos || []; const m = (v.date || '').slice(0, 7);
    const head = m !== lastM ? `<h3 class="jr-month">${m ? `${m.slice(0, 4)}년 ${+m.slice(5, 7)}월` : '날짜 없음'}</h3>` : ''; lastM = m;
    return `${head}<article class="jr-card">
      <div class="jr-body"><button class="jr-place" data-go="${p.id}">${thumbHtml(p, 'tile')}<span><b>${esc(p.name)}</b><small>${esc([kindLabel(p), areaOf(p)].filter(Boolean).join(' · '))}</small></span><i>›</i></button>
        <button class="jr-edit rw" data-edit="${i}" title="기록 편집">편집</button>
        ${opts.post ? bpHtml({ to: p.name, toCode: bpCode(p.name, p.country), toSub: [p.name, areaOf(p)].filter(Boolean).join(' · '), date: (v.date || '').slice(2).replace(/-/g, '.') + dow(v.date), meal: v.meal, km: bpKm(p.lat, p.lng), rate: v.rating, memo: v.memo, who: v.who }) : `<p class="jr-meta"><span class="num">${esc((v.date || '').replace(/-/g, '.'))}</span>${esc(dow(v.date))}${v.meal ? ' · ' + esc(v.meal) : ''}${v.rating ? ` · <span class="st">${starHtml(v.rating)}</span> <span class="num">${v.rating}</span>` : ''}</p>
        ${v.memo ? `<p class="jr-memo serif">“${esc(v.memo)}”</p>` : ''}`}
        ${v.story ? `<div class="jr-story">${storyHtml(v.story)}</div>` : ''}
        ${(v.menu || []).length ? `<p class="jr-menu">${v.menu.map(x => `<span>${esc(typeof x === 'string' ? x : x.name || '')}</span>`).join('')}</p>` : ''}
        ${(v.who || []).length && !opts.post ? `<p class="jr-who">${v.who.map(n => `<span>${esc(n)}</span>`).join('')}</p>` : ''}${v.id ? socialHtml('v:' + v.id) : ''}</div>${ph.length || vids.length ? `<div class="jr-phs">${opts.post ? routeStrip(p.name, bpKm(p.lat, p.lng)) : ''}${opts.post && ph.length + vids.length > 1 ? '<button class="jr-nav pv" data-pn="-1" title="이전 사진">‹</button><button class="jr-nav nx" data-pn="1" title="다음 사진">›</button>' : ''}${ph.map((u, k) => `<button class="jr-ph${k === 0 ? ' on' : ''}" data-lb="${i}" data-k="${k}"><img src="${u}" alt="" loading="lazy">${k === 0 ? `<img class="stamp" src="${asset('assets/mark-stamp-white.png')}" alt="">` : ''}${ph.length + vids.length > 1 ? `<span class="n">${k + 1}/${ph.length + vids.length}</span>` : ''}</button>`).join('')}${vidSlides(vids, ph.length, ph.length + vids.length)}</div>` : ''}</article>`; }).join('');   // 어디·언제 먼저, 사진은 아래
  const sb = !album && ents.length > 0 && !!(opts.sb ?? LS.get('jrSb', false)), pg = Math.max(0, Math.min(opts.pg || 0, ents.length - 1));   // 스크랩북 보기 (쪽 넘김)
  const SB_ROT = [-3, 2.5, -1.5, 3.5, -2.5, 1.5, -3.5, 2];
  const sbPage = (e, i) => { const { p, v } = e, ph = visitPhotos(v), n = ph.length;
    return `<article class="sb-page"><div class="sb-top"><span class="sb-date num">${esc((v.date || '').replace(/-/g, '.'))}${esc(dow(v.date))}${v.meal ? ' · ' + esc(v.meal) : ''}</span><img class="sb-stamp" src="${asset('assets/mark-stamp.png')}" alt=""></div>
      <h2 class="sb-title hand">${esc(p.name)}</h2><p class="sb-sub">${esc([kindLabel(p), areaOf(p)].filter(Boolean).join(' · '))}${v.rating ? ` · <span class="st">${starHtml(v.rating, 0)}</span>` : ''}</p>
      ${n ? `<div class="sb-photos ${n <= 4 ? 'n' + n : 'many'}">${ph.map((u, k) => `<button class="sb-pol" data-lb="${i}" data-k="${k}" style="--r:${SB_ROT[k % 8]}deg"><span class="tape"></span><img src="${u}" alt="" loading="lazy"><small class="hand">${k === 0 ? esc((v.date || '').slice(5).replace('-', '.')) : ''}</small></button>`).join('')}</div>` : ''}
      ${v.memo ? `<p class="sb-memo hand">“${esc(v.memo)}”</p>` : ''}${v.story ? `<div class="sb-story">${storyHtml(v.story)}</div>` : ''}
      ${(v.menu || []).length || (v.who || []).length ? `<div class="sb-foot">${(v.menu || []).map(x => `<span class="sb-ticket">${esc(typeof x === 'string' ? x : x.name || '')}</span>`).join('')}${(v.who || []).map(nm => `<span class="sb-sticker hand">${esc(nm)}</span>`).join('')}</div>` : ''}
      <button class="sb-edit rw" data-edit="${i}">편집</button></article>`; };
  const sbHtml = sb ? `${sbPage(ents[pg], pg).replace('<article class="sb-page">', `<article class="sb-page${opts.turn ? ' turn-' + opts.turn : ''}">`)}${ents.length > 1 ? `<div class="sb-nav"><button data-sbpg="${pg - 1}" ${pg ? '' : 'disabled'}>‹ 이전 쪽</button><span class="num">${pg + 1} / ${ents.length}</span><button data-sbpg="${pg + 1}" ${pg < ents.length - 1 ? '' : 'disabled'}>다음 쪽 ›</button></div>` : ''}` : '';
  const hasMedia = e => visitPhotos(e.v).length || (e.v.videos || []).length, withPh = album ? ents.filter(hasMedia) : [], noPh = album ? ents.filter(e => !hasMedia(e)) : [];   /* 12/05 동영상만 있어도 앨범 칸 */
  const tpT = album && kind === 'all' && !food ? S.db.trips.filter(x => (x.photos || []).length && (!who || x.photos.some(y => (y.who || []).includes(who)))).map(x => ({ d: tripRange(x)?.[0] || String(x.year || ''), html: `<button class="jr-tile tt" data-tpost="${x.id}" style="background-image:url('${photoUrl(x.coverPhoto || x.photos[0].path)}')"><span class="ov"><b>${x.country && x.country !== 'KR' ? '✈ ' : ''}${esc(tripName(x))}</b><small>${esc((tripRange(x)?.[0] || String(x.year || '')).replace(/-/g, '.'))} · ${x.photos.length}장${socOf('t:' + x.id).filter(c => c.k === 'c').length ? ' · 💬' + socOf('t:' + x.id).filter(c => c.k === 'c').length : ''}</small></span><i>${x.photos.length > 1 ? '❐' : ''}</i></button>` })) : [];   /* 11/08 여행 사진도 앨범에 (누르면 인스타식 + 댓글) */
  const tiles = [...withPh.map(e => { const ph = visitPhotos(e.v), nv = (e.v.videos || []).length, bg = ph[0] || photoUrl(e.v.videos[0].poster); return { d: e.v.date || '', html: `<button class="jr-tile" data-post="${esc(e.v.id || '')}" style="background-image:url('${bg}')"><span class="ov"><b>${esc(e.p.name)}</b><small>${esc((e.v.date || '').replace(/-/g, '.'))}${ph.length ? ` · ${ph.length}장` : ''}${nv ? ` · 🎬${nv}` : ''}</small></span>${nv ? '<i>▶</i>' : ph.length > 1 ? '<i>❐</i>' : ''}</button>` }; }), ...tpT].sort((a, b) => b.d.localeCompare(a.d));
  const grid = tiles.length ? `<div class="jr-grid">${tiles.map(x => x.html).join('')}</div>` : '';
  const noPhHtml = noPh.length ? `<h3 class="jr-month">사진 없는 기록 <small>${noPh.length}</small></h3><div class="jr-nolog">${noPh.map(e => `<div class="row-nl">${thumbHtml(e.p, 'tile')}<button class="jr-place" data-post="${esc(e.v.id || '')}"><span><b>${esc(e.p.name)}</b><small>${esc([(e.v.date || '').replace(/-/g, '.'), e.v.memo ? '“' + e.v.memo + '”' : ''].filter(Boolean).join(' · '))}</small></span></button></div>`).join('')}</div>` : '';
  const chip = (k, label, on) => `<button class="chip${on ? ' on' : ''}" ${k}>${label}</button>`;
  const noLog = opts.placeId || t || who ? [] : S.db.places.filter(p => (p.visits || 0) > 0 && !(p.visitLog || []).length && (food ? p.type === 'restaurant' : p.type !== 'restaurant') && (kind === 'all' || p.type === kind)).sort((a, b) => (b.visits || 0) - (a.visits || 0));   // 다녀왔지만 아직 글·사진 없는 곳
  const noLogHtml = noLog.length ? `<h3 class="jr-month">다녀온 곳 · 아직 기록 없음 <small>${noLog.length}</small></h3><div class="jr-nolog">${noLog.map(p => `<div class="row-nl">${thumbHtml(p, 'tile')}<button class="jr-place" data-go="${p.id}"><span><b>${esc(p.name)}</b><small>${esc([kindLabel(p), areaOf(p), `방문 ${p.visits}회`].join(' · '))}</small></span></button><button class="chip rw" data-addlog="${p.id}">+ 기록</button></div>`).join('')}</div>` : '';
  const box = opts.page ? $(food ? '#food' : '#journal') : null, VJ = food ? '#view-food' : '#view-journal';
  (opts.page ? (h => { box.innerHTML = h; }) : openSheet)(`<div class="jr-sheet${opts.post ? ' post' : ''}"><div class="hd">${opts.page && !opts.post ? '' : '<button class="back" data-act="back">‹</button>'}<div style="flex:1;min-width:0"><p class="cap3">방문 ${ents.length} · 사진 ${nPh}${nVd ? ` · 영상 ${nVd}` : ''}</p><b>${esc(title)}</b></div>${album && opts.page && !food ? jrTabs('album') : ''}${album ? '' : `<div class="sb-tg"><button class="${sb ? '' : 'on'}" data-sbset="0">▦ 인스타</button><button class="${sb ? 'on' : ''}" data-sbset="1">✎ 스크랩북</button></div>`}${t || opts.placeId ? '' : `<button class="chip" data-act="share">공유</button>`}${!album && ents.length ? `<button class="chip" data-act="storykit" title="클로드에 붙일 여행기 재료 복사">✎ 여행기 글 만들기</button>` : ''}</div>
    ${opts.placeId || opts.post ? '' : `<div class="jr-chips">${food ? '' : `${chip('data-kind="all"', '전체', kind === 'all')}${chip('data-kind="spot"', '휴양지', kind === 'spot')}${chip('data-kind="mine"', '우리 장소', kind === 'mine')}<span class="sep"></span>`}${familyNames().map(n => chip(`data-who="${esc(n)}"`, esc(n), who === n)).join('')}</div>`}
    <div class="jr-feed">${album && opts.page && !food ? '<section class="tm-card" id="tm-card"><div class="help">여행 지도 불러오는 중…</div></section>' : ''}${album ? grid + noPhHtml : sb ? sbHtml : cards}${album ? noLogHtml : ''}${(album ? grid || noPhHtml : cards) || noLogHtml ? '' : `<div class="empty11"><img src="${asset('assets/mark-stamp.png')}" alt=""><b>아직 기록이 없어요</b><p class="cap">장소 상세 › 「다녀왔어요 · 기록 남기기」로 사진과 한줄평을 남기면 여기에 쌓입니다</p></div>`}</div></div>`);
  if (album && opts.page && !food) drawTravelCard();
  (box || $('#sheet-inner')).onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pn) { b.parentElement.querySelectorAll('video').forEach(x => x.pause()); const phs = [...b.parentElement.querySelectorAll('.jr-ph')], k = phs.findIndex(x => x.classList.contains('on')); phs[k]?.classList.remove('on'); phs[(k + +b.dataset.pn + phs.length) % phs.length].classList.add('on'); return; }   // PC 글 상세 사진 넘김
    if (b.dataset.jtab) return openJournal({ page: opts.page, growth: b.dataset.jtab === 'growth', games: b.dataset.jtab === 'game', gwho: S.gwho || '' });
    if (b.dataset.sbset != null) { const on = b.dataset.sbset === '1'; LS.set('jrSb', on); return openJournal({ ...opts, sb: on, pg: 0 }); }
    if (b.dataset.sbpg != null) { openJournal({ ...opts, sb: true, pg: +b.dataset.sbpg, turn: +b.dataset.sbpg > pg ? 'n' : 'p' }); (opts.page ? $(VJ) : $('#sheet-inner'))?.scrollTo?.(0, 0); return; }
    if (b.dataset.act === 'storykit') return copyStoryKit(sb ? [ents[pg]] : ents, t);
    if (b.dataset.act === 'back') { if (opts.post) return openJournal({ ...opts, post: null }); opts.placeId ? openDetail(opts.placeId) : closeSheet(); return; }
    if (b.dataset.tpost) { const tt = S.db.trips.find(x => x.id === b.dataset.tpost); if (tt) { openTripPost(tt, { page: opts.page, done: () => openJournal(opts) }); (opts.page ? $(VJ) : $('#sheet-inner'))?.scrollTo?.(0, 0); } return; }
    if (b.dataset.post) { const r = (box || $('#sheet-inner')); openJournal({ ...opts, post: b.dataset.post }); (opts.page ? $(VJ) : $('#sheet-inner'))?.scrollTo?.(0, 0); return; }
    if (b.dataset.kind) return openJournal({ ...opts, kind: b.dataset.kind });
    if (b.dataset.who != null) return openJournal({ ...opts, who: who === b.dataset.who ? '' : b.dataset.who });
    if (b.dataset.go) return openDetail(b.dataset.go);
    if (b.dataset.addlog) return openVisitForm(placeById(b.dataset.addlog));
    if (b.dataset.lb != null) { const en = ents[+b.dataset.lb]; return openLightbox(visitPhotos(en.v), +(b.dataset.k || 0), `${en.p.name} · ${(en.v.date || '').replace(/-/g, '.')}`, visitLbMeta(en.p, en.v)); }
    if (b.dataset.edit != null) { const en = ents[+b.dataset.edit]; return openVisitForm(en.p, en.v, () => { if (opts.page) { closeSheet(); openJournal(opts); } else openJournal(opts); }); }
    if (b.dataset.act === 'share') shareLink('j', 'all', '우리 가족 기록');
  };
}
/* ---------------- 다녀온 곳 지도 · 통계 · 배지 (기록 탭 위쪽, Polarsteps 참고) ----------------
 * 경계: data/geo-world.json (Natural Earth 1:110m via world-atlas, ISC) · data/geo-kr.json (통계청 2013 시·도, southkorea-maps)
 * 모두 기존 데이터(여행 나라·장소 좌표·방문 기록·가고싶다)로 자동 계산 — 따로 입력할 것 없음
 */
const DO_KEYS = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
function doKey(p) {                                               // 장소 → 17개 시·도 짧은 이름
  const d = (p.do || p.address || '').replace(/\s/g, '');
  const pairs = [['충청북', '충북'], ['충북', '충북'], ['충청남', '충남'], ['충남', '충남'], ['전라북', '전북'], ['전북', '전북'], ['전라남', '전남'], ['전남', '전남'], ['경상북', '경북'], ['경북', '경북'], ['경상남', '경남'], ['경남', '경남'], ['경기', '경기'], ['강원', '강원'], ['제주', '제주'], ['서울', '서울'], ['부산', '부산'], ['대구', '대구'], ['인천', '인천'], ['광주광역', '광주'], ['대전', '대전'], ['울산', '울산'], ['세종', '세종']];
  for (const [k, v] of pairs) if (d.startsWith(k)) return v;
  if (d === '광주') return '광주';
  if (hasCoord(p) && S.geoKr) { for (const f of S.geoKr.features) if (geoHit(f.geometry, p.lng, p.lat)) return f.properties.k; }
  return null;
}
function geoHit(g, x, y) {                                        // 점이 폴리곤 안에 있는지 (ray casting)
  const inRing = r => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const poly = p => inRing(p[0]) && !p.slice(1).some(inRing);
  return g.type === 'Polygon' ? poly(g.coordinates) : g.coordinates.some(poly);
}
async function loadGeo() {
  if (S.geoWorld && S.geoKr) return true;
  try { const get = (f, k) => textOf('data/' + f, k).catch(() => textOf(f, k));   // data/ 폴더 우선, 루트에 올라가 있어도 동작
    const [w, k] = await Promise.all([get('geo-world.json', 'EMBED_GEO_WORLD'), get('geo-kr.json', 'EMBED_GEO_KR')]); S.geoWorld = JSON.parse(w); S.geoKr = JSON.parse(k); return true; } catch (e) { console.warn(e); return false; }
}
const OV_PIN = { GU: [13.45, 144.78], SG: [1.35, 103.82], HK: [22.32, 114.17], MO: [22.2, 113.55], MP: [15.18, 145.75], NR: [-0.5285, 166.9335], CK: [-21.2355, -159.779], MH: [7.1, 171.3], PW: [7.36, 134.48], FM: [6.9, 158.2], KI: [1.45, 173.0], TV: [-8.52, 179.2] };   // 작은 섬·도시국가 (지도 경계 없음)
function geoCenter(cc) {
  if (OV_PIN[cc]) return { lat: OV_PIN[cc][0], lng: OV_PIN[cc][1] };
  const f = S.geoWorld?.features.find(x => x.properties.cc === cc); if (!f) return null;
  const pts = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).sort((a, b) => b[0].length - a[0].length)[0][0];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return { lat: (Math.min(...ys) + Math.max(...ys)) / 2, lng: (Math.min(...xs) + Math.max(...xs)) / 2 };
}
/* 11/06 여행 간 사람 → 항로 색: 혼자 간 여행은 그 사람의 가족 카드 색 · 여럿이면 기본 색 */
/* 11/06 해외 이름 → 영문: 영문 사전 → 이름 안의 영문(바토이 Ba Toi) → 나라 영문 */
function enName(nm, cc) { if (!nm || !/[가-힣]/.test(nm)) return nm; const strip = x => x.replace(/(특별자치도|특별자치시|광역시|특별시|여행|도|시|군|구|섬)$/, ''), w0 = nm.split(' ')[0], k = CITY_EN[nm] || CITY_EN[w0] || CITY_EN[nm.replace(/\s+/g, '')] || CITY_EN[strip(nm.replace(/\s+/g, ''))] || CITY_EN[strip(w0)]; if (k) return k;   /* 11/07 제주도·평창군 등 끝말 떼고도 찾기 */ if (cc === 'KR') { const sub = Object.keys(CITY_EN).filter(x => x.length >= 2 && /[가-힣]/.test(x) && nm.includes(x)).sort((a, b) => b.length - a.length)[0]; return sub ? CITY_EN[sub] : nm; }   /* '켄싱턴호텔 평창' → Pyeongchang */ const lat = (nm.match(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 .'&-]{1,}/) || [])[0]; return lat ? lat.trim() : (regionEn(cc) || nm); }
function tripWho(t) { const w = new Set(t.who || []); tripVisits(t).forEach(({ v }) => (v.who || []).forEach(n => w.add(n))); if (!w.size && t.kind === 'biz') w.add(dadName()); return [...w]; }   /* 11/07 출장 지정 + 사람 없음 → 아빠 */
function famHex(n) { const c = famColor(n); return /^var\(/.test(c) ? cssv(c.slice(4, -1).split(',')[0].trim(), '#0e3a4b') : c; }
/* 11/06 다녀온 나라 = 대륙별 색 (세계·지구본·범례) */
const CONT_COLOR = { EU: '#e05a7a', SEA: '#f2833a', EA: '#3b7dd8', SA: '#b8732e', CAS: '#8c6b4a', ME: '#c9a227', NA: '#4f5bd5', LA: '#d64fa8', OC: '#22b5d9', AF: '#5d9b3a' };   /* 국내·항로(청록)·계획(노랑)·가고싶다(보라)와 겹치지 않게 */
const doneFill = (cc, C) => CONT_COLOR[contOf(cc)] || C.done;
function contLegend(s) { const ks = [...new Set(s.done.map(o => contOf(o.cc)).filter(Boolean))]; return ks.map(k => `<span><i style="background:${CONT_COLOR[k]}"></i>${CONT[k][0]}</span>`).join(''); }
function arcColorOf(t, plan, C) { if (plan) return C.plan; const w = tripWho(t); return w.length === 1 ? famHex(w[0]) : C.done; }
function soloLegend() { const set = new Set(); for (const t of S.db.trips) { if (t.country === 'KR') continue; const w = tripWho(t); if (w.length === 1) set.add(w[0]); } return [...set]; }
function travelStats() {
  const home = S.db.bases.find(b => b.id === 'b_home') || S.db.bases.find(b => b.country === 'KR');
  const visitedP = S.db.places.filter(p => (p.visitLog || []).length || p.visits > 0);
  const logs = S.db.places.flatMap(p => (p.visitLog || []).map(v => ({ p, v })));
  const ov = new Map();                                            // 해외 나라·지역: cc → { cc, state: 'done'|'plan', trips: [] }
  const tripLoc = t => { if (t.lat != null) return { lat: t.lat, lng: t.lng }; for (const it of t.items || []) { const p = it.place_id && placeById(it.place_id); if (p && hasCoord(p)) return p; } const b = S.db.bases.find(b => b.country === t.country && hasCoord(b)); return b || geoCenter(t.country); };
  for (const t of S.db.trips) { if (!t.country || t.country === 'KR') continue; const dd = dday(t); const st = dd != null && dd >= 0 ? 'plan' : 'done'; const o = ov.get(t.country) || { cc: t.country, state: st, trips: [] }; if (st === 'done') o.state = 'done'; o.trips.push({ t, st, loc: tripLoc(t) }); ov.set(t.country, o); }
  for (const p of visitedP) if (p.country && p.country !== 'KR' && !ov.has(p.country)) ov.set(p.country, { cc: p.country, state: 'done', trips: [] });
  for (const l of S.db.lived || []) if (l.country && l.country !== 'KR') { const o = ov.get(l.country); if (!o) ov.set(l.country, { cc: l.country, state: 'done', trips: [], lived: true }); else { o.state = 'done'; o.lived = true; } }   /* 11/06 살았던 나라도 가봤음으로 색칠 (가나 등) */
  const done = [...ov.values()].filter(o => o.state === 'done'), plan = [...ov.values()].filter(o => o.state === 'plan');
  const doCnt = {}; for (const p of visitedP) if ((p.country || 'KR') === 'KR') { const k = doKey(p); if (k) doCnt[k] = (doCnt[k] || 0) + 1; }
  for (const l of S.db.lived || []) if ((l.country || 'KR') === 'KR') { const k = doKey(l); if (k && !doCnt[k]) doCnt[k] = 1; }   /* 살았던 시·도도 색칠 */
  for (const t of S.db.trips) if (t.country === 'KR' && (dday(t) ?? -1) < 0) for (const it of t.items || []) { const p = it.place_id && placeById(it.place_id); const k = p && doKey(p); if (k && !doCnt[k]) doCnt[k] = 1; }
  const saved = {}; for (const p of S.db.places) if ((p.country || 'KR') === 'KR' && p.type !== 'mine') { const k = doKey(p); if (k) saved[k] = (saved[k] || 0) + 1; }
  let km = 0; if (home && hasCoord(home)) { for (const { p } of logs) if (hasCoord(p)) km += haversine(home, p) * 2; for (const o of done) for (const x of o.trips) if (x.st === 'done' && x.loc) { const R = tripRoute(x.t), h0 = [home.lat, home.lng], d0 = [x.loc.lat, x.loc.lng]; const pv = grpPrev(x.t); km += kmOf([pv ? [pv.lat, pv.lng] : h0, ...R.out, d0]) + (grpLast(x.t) ? kmOf([d0, ...R.back, h0]) : 0); } }   /* 11/07 경유 포함 */
  const fam = familyNames(), seasons = new Set(logs.map(({ v }) => v.date && seasonNow(new Date(v.date + 'T00:00:00'))).filter(Boolean));
  const txt = p => [p.name, p.desc, p.pros, ...(p.tags || [])].join(' ');
  return { home, visitedP, logs, done, plan, doCnt, saved, km: Math.round(km), seasons, photos: photoCount(),
    sea: visitedP.filter(p => /바다|해변|해수욕장|비치|섬|항구|해안|갯벌/.test(txt(p))).length,
    mount: visitedP.filter(p => /산|숲|수목원|계곡|휴양림|오름/.test(txt(p))).length,
    regular: S.db.places.filter(p => (p.visitLog || []).length >= 3 || p.visits >= 3).length,
    together: logs.filter(({ v }) => fam.length && fam.every(n => (v.who || []).includes(n))).length };
}
/* 11/07 아빠 출장: 해외 여행에 아빠 혼자만 있으면 = 아빠의 출장 */
const dadName = () => familyNames().find(n => /아빠/.test(n)) || familyNames()[0];
function isBiz(t) { if (!t || !t.country) return false; if (t.kind === 'biz') return true; if (t.kind === 'fam' || t.country === 'KR') return false; const w = tripWho(t); return w.length === 1 && w[0] === dadName(); }   /* 11/07 t.kind: 'biz' 출장 · 'fam' 가족 · 없음 = 자동(해외 + 아빠 혼자) */
window.jjBiz = () => S.db.trips.filter(isBiz).map(t => ({ id: t.id, title: t.title, city: t.city, country: t.country, year: t.year, start: t.start, end: t.end, ym: t.ym, grp: t.grp, seq: t.seq, memo: t.memo, lat: t.lat, lng: t.lng }));   /* 12/27 준준지도가 읽는 아빠 출장 목록 */
const tripDone = t => (dday(t) ?? -1) < 0;
/* 11/07 배지 = 단계형 시리즈 (국내·해외·가족·기록·아빠 출장) — 단계 하나하나가 배지 1개 */
function badgeSeries(s) {
  const nDo = Object.keys(s.doCnt).length, nOv = s.done.length, fam = coreFamily();
  const ovTrips = S.db.trips.filter(t => t.country && t.country !== 'KR' && tripDone(t)), biz = ovTrips.filter(isBiz), famTr = ovTrips.filter(t => !isBiz(t));
  const BIG = { SEA: '아시아', EA: '아시아', SA: '아시아', CAS: '아시아', ME: '아시아', EU: '유럽', AF: '아프리카', NA: '북미', LA: '남미', OC: '오세아니아' }, big = cc => BIG[contOf(cc)];   // 배지는 6대륙 기준
  const conts = new Set(s.done.map(o => big(o.cc)).filter(Boolean)), bizCc = new Set(biz.map(t => t.country)), bizCont = new Set([...bizCc].map(big).filter(Boolean));
  const vias = new Set([...ovTrips.flatMap(t => [...(t.via || []), ...(t.viaBack || [])]), ...(S.db.lived || []).flatMap(l => [...(l.viaIn || []), ...(l.viaOut || [])])]);
  const far = s.home && hasCoord(s.home) ? Math.max(0, ...s.visitedP.filter(p => (p.country || 'KR') === 'KR' && hasCoord(p)).map(p => haversine(s.home, p))) : 0;
  const together = s.logs.filter(({ v }) => fam.length && fam.every(n => (v.who || []).includes(n))).length;
  const X = (g, ico, name, cur, tiers, lbl, hint) => ({ g, ico, name, cur: Math.floor(cur), tiers, lbl, hint });
  return [
    X('국내', '🗺', '시·도 정복', nDo, [3, 9, 17], n => n === 17 ? '전국 정복' : `시·도 ${n}곳`, '17개 시·도 (살았던 곳 포함)'),
    X('국내', '≈', '바다', s.sea, [5, 15, 30], n => `바다 ${n}곳`, '바다·섬·해변'),
    X('국내', '▲', '산·숲', s.mount, [5, 15, 30], n => `산·숲 ${n}곳`, '산·숲·수목원·계곡'),
    X('국내', '🍜', '맛집 탐방', s.visitedP.filter(p => p.type === 'restaurant').length, [10, 30, 100], n => `맛집 ${n}곳`, '가 본 식당'),
    X('국내', '♥', '단골', s.regular, [1, 5, 10, 20, 30], n => `단골 ${n}곳`, '같은 곳 3번 이상'),
    X('국내', '🚗', '먼 길', far, [100, 250, 400, 450], n => `${n}km 밖`, '집에서 가장 먼 국내 기록 (직선)'),
    X('국내', '❀', '사계절', s.seasons.size, [4], () => '사계절', '봄·여름·가을·겨울 기록'),
    X('해외', '✈', '나라', nOv, [1, 3, 5, 10, 20, 30], n => n === 1 ? '첫 해외' : `${n}개국`, '해외 나라·지역 (출장·살았던 곳 포함)'),
    X('해외', '🧭', '대륙', conts.size, [2, 3, 4, 5, 6], n => `${n}대륙`, '아시아·유럽·아프리카·북미·남미·오세아니아'),
    X('해외', '🔁', '환승', vias.size, [1, 3, 5, 10], n => `경유 공항 ${n}곳`, '여행·이사 때 거친 공항'),
    X('해외', '🌐', '지구 바퀴', s.km / 40075, [1, 3, 5, 10], n => `지구 ${n}바퀴`, '누적 이동 ÷ 40,075km'),
    X('해외', '🧳', '가족 해외여행', famTr.length, [1, 3, 5, 10, 20], n => `가족 해외 ${n}번`, '아빠 출장 제외'),
    X('해외', '⌂', '해외 살이', (S.db.lived || []).filter(l => l.country && l.country !== 'KR').length, [1], () => '해외 살이', '해외에서 살았던 집'),
    X('가족·기록', '☺', '온 가족', together, [1, 10, 30, 50, 100], n => `온 가족 ${n}번`, `${fam.join('·')} 모두 함께 간 기록`),
    X('가족·기록', '✎', '기록', s.logs.length, [1, 50, 100, 300, 500], n => n === 1 ? '첫 기록' : `기록 ${n}개`, '방문 기록'),
    X('가족·기록', '▦', '사진', s.photos, [10, 100, 500, 1000, 3000], n => `사진 ${n}장`, '기록 사진'),
    X('가족·기록', '🌱', '성장 앨범', (S.db.growth || []).length, [10, 50, 100, 300, 500, 1000], n => `성장 ${n}장`, '성장 앨범 사진'),
    X('가족·기록', '💬', '이야기꾼', (S.db.social || []).filter(x => x.k === 'c').length, [1, 10, 50, 100], n => `댓글 ${n}개`, '사진·기록에 단 댓글'),
    X('가족·기록', '🏠', '우리 집들', (S.db.lived || []).length, [3, 5], n => `집 ${n}곳`, '살았던 곳'),
    X('아빠 출장', '💼', '출장 나라', bizCc.size, [1, 3, 5, 10, 20], n => n === 1 ? '첫 출장' : `출장 ${n}개국`, '아빠 혼자 간 해외'),
    X('아빠 출장', '🛫', '출장 횟수', new Set(biz.map(t => t.grp || t.id)).size, [3, 10, 20, 50], n => `출장 ${n}번`, '아빠 혼자 간 해외 (한 번에 여러 나라 = 1번)'),
    X('아빠 출장', '🗺', '출장 대륙', bizCont.size, [2, 3, 4], n => `출장 ${n}대륙`, '출장으로 간 대륙') ];
}
function badgeList(s) {                                              // 단계 하나 = 배지 하나 (개수·새 배지 알림용)
  return badgeSeries(s).flatMap(x => x.tiers.map(n => ({ name: x.lbl(n), ok: x.cur >= n })));
}
const BDG_SVG = {"시·도 정복": "<path d=\"M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z\"/><path d=\"M9 4v14M15 6v14\"/>", "바다": "<circle cx=\"17\" cy=\"6\" r=\"2.5\"/><path d=\"M2 14c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 19c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2\"/>", "산·숲": "<path d=\"M2 20l7-12 4 6 2.5-3.5L22 20z\"/><path d=\"M7.5 10.5l1.5 1.5 1.5-1.5\"/>", "맛집 탐방": "<path d=\"M7 3c-1.7 0-3 1.8-3 4s1.3 3.5 3 3.5S10 9.2 10 7s-1.3-4-3-4zM7 10.5V21\"/><path d=\"M15 3l1 18M20 3l-1 18\"/>", "단골": "<path d=\"M12 20s-7-4.4-7-9.6A4 4 0 0 1 12 8a4 4 0 0 1 7 2.4C19 15.6 12 20 12 20z\"/>", "먼 길": "<path d=\"M3 16v-3.5L5.5 7h13L21 12.5V16z\"/><path d=\"M3 12.5h18\"/><circle cx=\"7.5\" cy=\"16.5\" r=\"1.8\"/><circle cx=\"16.5\" cy=\"16.5\" r=\"1.8\"/>", "사계절": "<path d=\"M5 19C5 11 11 5 20 5c0 9-6 15-14 15\"/><path d=\"M5 19l9-9\"/>", "나라": "<path d=\"M21 15.5v-2l-8-5V4a1.5 1.5 0 0 0-3 0v4.5l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z\"/>", "대륙": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M15.5 8.5l-2 5-5 2 2-5z\"/>", "환승": "<path d=\"M4 8h14l-3-3M20 16H6l3 3\"/>", "지구 바퀴": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3c3.5 3.5 3.5 14.5 0 18M12 3c-3.5 3.5-3.5 14.5 0 18\"/>", "가족 해외여행": "<rect x=\"5\" y=\"7\" width=\"14\" height=\"13\" rx=\"2\"/><path d=\"M9 7V4h6v3M9.5 7v13M14.5 7v13\"/>", "해외 살이": "<path d=\"M3 12l7-6 7 6v8H3z\"/><path d=\"M8.5 20v-4.5h3V20\"/><path d=\"M16 5l5-1.5L19.5 8.5M21 3.5l-5 5\"/>", "온 가족": "<circle cx=\"7.5\" cy=\"7\" r=\"2.5\"/><circle cx=\"16.5\" cy=\"7\" r=\"2.5\"/><circle cx=\"12\" cy=\"12.5\" r=\"2\"/><path d=\"M3 20v-2.5A3.5 3.5 0 0 1 6.5 14H8M21 20v-2.5a3.5 3.5 0 0 0-3.5-3.5H16M9 20v-1.5a3 3 0 0 1 6 0V20\"/>", "기록": "<path d=\"M4 20l1.2-4.8L16 4.4l3.6 3.6L8.8 18.8z\"/><path d=\"M14 6.5l3.5 3.5\"/>", "사진": "<rect x=\"3\" y=\"7\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M8 7l2-3h4l2 3\"/><circle cx=\"12\" cy=\"13.5\" r=\"3.5\"/>", "성장 앨범": "<path d=\"M12 21v-9\"/><path d=\"M12 12C12 8 9 6 5 6c0 4 3 6 7 6zM12 12c0-4 3-7 7-7 0 4-3 7-7 7z\"/>", "이야기꾼": "<path d=\"M4 5h16v11H10l-5 4v-4H4z\"/><path d=\"M8 10h8\"/>", "우리 집들": "<path d=\"M2 12.5L7 8l5 4.5V20H2z\"/><path d=\"M12 10l5-4.5 5 4.5v10H12\"/><path d=\"M5.5 20v-3h3v3\"/>", "출장 나라": "<rect x=\"3\" y=\"7\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M9 7V5h6v2M3 12.5h18M11 12.5v2h2v-2\"/>", "출장 횟수": "<path d=\"M21 15.5v-2l-8-5V4a1.5 1.5 0 0 0-3 0v4.5l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z\"/>", "출장 대륙": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3c3.5 3.5 3.5 14.5 0 18M12 3c-3.5 3.5-3.5 14.5 0 18\"/>"};   /* 11/07 배지 그림 (선 아이콘, 색 테마 따라감) */
const BDG_SHORT = {"시·도 정복": "시·도", "맛집 탐방": "맛집", "지구 바퀴": "지구", "가족 해외여행": "가족 해외", "이야기꾼": "댓글", "우리 집들": "우리 집", "성장 앨범": "성장"};
function badgeHtmlC(s, part) {   /* 11/07 part 'biz' = 💼 출장만(지도 오른쪽) · 그 외 = 국내·해외·가족(지도 아래 한 줄) */                                              // 11/07 작은 배지 (지도 오른쪽) — 아이콘 + ●○ · 올리거나 누르면 설명
  const ser = badgeSeries(s), all = badgeList(s), got = all.filter(b => b.ok).length;
  const nxt = ser.map(x => { const n = x.tiers.find(t => x.cur < t); return n ? { x, n, r: x.cur / n } : null; }).filter(Boolean).sort((a, b) => b.r - a.r)[0];
  const chip = x => { const lv = x.tiers.filter(t => x.cur >= t).length, n = x.tiers.find(t => x.cur < t), tip = `${lv ? x.lbl(x.tiers[lv - 1]) : x.name} · ${n ? `${x.cur.toLocaleString()}/${n.toLocaleString()} → ${x.lbl(n)}` : '완료'} (${x.hint})`;
    const st = !lv ? 0 : lv === x.tiers.length ? 4 : lv / x.tiers.length < .34 ? 1 : lv / x.tiers.length < .67 ? 2 : 3;   // 0 아직 · 1 동 · 2 은 · 3 금 · 4 완료
    return `<button type="button" class="bdgc st${st}" data-bt="${esc(tip)}" data-t="${esc(x.tiers.map(x.lbl).join('|'))}" title="${esc(tip)}"><i>${BDG_SVG[x.name] ? `<svg viewBox="0 0 24 24">${BDG_SVG[x.name]}</svg>` : x.ico}</i><b>${esc(BDG_SHORT[x.name] || x.name)}</b><em>${x.tiers.map(t => `<s class="${x.cur >= t ? 'on' : ''}"></s>`).join('')}</em></button>`; };
  const isB = g => g === '아빠 출장';
  if (part === 'biz') { const b = ser.filter(x => isB(x.g)); return b.length ? `<div class="tm-bdgc tm-bdgb"><p class="cap3">💼 ${esc(dadName())}의 출장</p><div>${b.map(chip).join('')}</div></div>` : ''; }
  return `<div class="tm-bdgc"><p class="cap3">배지 <b>${got}</b>/${all.length}${nxt ? ` · 다음 <b>${esc(nxt.x.lbl(nxt.n))}</b> ${nxt.x.cur.toLocaleString()}/${nxt.n.toLocaleString()}` : ''}</p>
    ${[...new Set(ser.map(x => x.g))].filter(g => !isB(g)).map(g => `<div class="bdgc-g"><span>${g === '아빠 출장' ? '💼' : g === '가족·기록' ? '가족' : g}</span><div>${ser.filter(x => x.g === g).map(chip).join('')}</div></div>`).join('')}</div>`;
}
function travelLogHtml(mode) {                                        // 11/07 연도별 우리 여행 기록 (최근 해 위 · 휴양지·여행만 · 여행은 한 칸)
  const D = x => x ? `${+x.slice(5, 7)}/${+x.slice(8, 10)}` : '', ent = [];
  for (const t of S.db.trips) { const r = tripRange(t); if (!r) continue;   /* 11/07 지도 모드 상관없이 항상 전체 (ZED 결정 A) */
    const n = tripVisits(t).length, fut = r[0] > today(), ov = t.country && t.country !== 'KR';
    ent.push({ d: r[0], k: fut ? 'plan' : isBiz(t) ? 'biz' : ov ? 'ov' : 'kr', html: `<button class="tl-i" data-tlt="${t.id}">${t.ym ? +r[0].slice(5, 7) + '월' : D(r[0]) + (r[1] !== r[0] ? '~' + D(r[1]) : '')} <b>${ov ? (isBiz(t) ? '💼 ' : '✈ ') : ''}${esc(tripName(t))}</b>${n > 1 ? `<small>${n}곳</small>` : ''}${fut ? '<small>예정</small>' : ''}</button>` }); }
  for (const p of S.db.places) { if (p.type !== 'spot') continue; const ov = (p.country || 'KR') !== 'KR';
    for (const v of p.visitLog || []) if (v.date && !v.trip) ent.push({ d: v.date, k: ov ? 'ov' : 'kr', html: `<button class="tl-i" data-tlp="${p.id}">${D(v.date)} <b>${ov ? '✈ ' : ''}${esc(p.name)}</b></button>` }); }
  for (const l of S.db.lived || []) if (l.from) { const ov = (l.country || 'KR') !== 'KR';   /* 11/07 해외 살이(가나 등)는 국내 지도에서도 「파견」으로 */
    ent.push({ d: String(l.from).length === 4 ? l.from + '-01-01' : l.from, k: 'lv', html: `<button class="tl-i" data-tll="${l.id}">${String(l.from).length > 4 ? D(l.from) : ''} <b>${ov ? '✈ ' + esc((ccKo(l.country) || l.name) + ' 파견') : '⌂ ' + esc(l.name)}</b><small>${ov ? esc(l.name) : '이사'}</small></button>` }); }
  const ys = {}; ent.forEach(e => (ys[e.d.slice(0, 4)] ||= []).push(e));
  const yrs = Object.keys(ys).sort().reverse(); if (!yrs.length) return '';
  return `<div class="tm-log"><div class="tl-hd"><b>연도별 우리 여행</b><span class="cap3">휴양지·여행 · 누르면 그 여행·장소로 · <i class="k-kr"></i>국내 <i class="k-ov"></i>해외 <i class="k-biz"></i>출장 <i class="k-lv"></i>이사</span></div>
    <div class="tl-flow">${yrs.map(y => ys[y].sort((a, b) => b.d.localeCompare(a.d)).map((e, i) => i ? `<span class="tl-ar">‹</span><span class="tl-c k-${e.k}">${e.html}</span>` : `<span class="tl-yg"><span class="tl-yr serif">${y}</span><span class="tl-c k-${e.k}">${e.html}</span></span>`).join('')).join('<span class="tl-sep"></span>')}</div></div>`;   /* 11/07 연도 줄바꿈 없이 쭉 이어서 */
}
function badgeHtml(s) {
  const ser = badgeSeries(s), all = badgeList(s), got = all.filter(b => b.ok).length;
  const nxt = ser.map(x => { const n = x.tiers.find(t => x.cur < t); return n ? { x, n, r: x.cur / n } : null; }).filter(Boolean).sort((a, b) => b.r - a.r)[0];
  const chip = x => { const lv = x.tiers.filter(t => x.cur >= t).length, n = x.tiers.find(t => x.cur < t);
    return `<span class="bdg${lv ? ' ok' : ''}${lv === x.tiers.length ? ' max' : ''}" data-t="${esc(x.tiers.map(x.lbl).join('|'))}" title="${esc(x.hint + ' — ' + x.tiers.map(t => (x.cur >= t ? '✓ ' : '· ') + x.lbl(t)).join('  '))}"><i>${x.ico}</i><span class="bt"><b>${esc(lv ? x.lbl(x.tiers[lv - 1]) : x.name)}</b><span class="bl">${x.tiers.length > 1 ? `<em>${x.tiers.map(t => x.cur >= t ? '●' : '○').join('')}</em>` : ''}<small>${n ? `${x.cur.toLocaleString()}/${n.toLocaleString()}` : '완료'}</small></span></span></span>`; };
  const groups = [...new Set(ser.map(x => x.g))];
  return `<div class="tm-badges"><p class="cap3">배지 <b>${got}</b>/${all.length}${nxt ? ` · <span class="bdg-next">다음 목표: <b>${esc(nxt.x.lbl(nxt.n))}</b> ${nxt.x.cur.toLocaleString()}/${nxt.n.toLocaleString()}</span>` : ''}</p>
    ${groups.map(g => `<div class="bdg-g"><span class="bdg-gh">${g === '아빠 출장' ? '💼 ' : ''}${g}</span><div>${ser.filter(x => x.g === g).map(chip).join('')}</div></div>`).join('')}</div>`;
}
function travelCardHtml(s, mode) {
  const nDo = Object.keys(s.doCnt).length, nOv = s.done.length, pct = (nOv + 1) / 195 * 100;
  const notYet = DO_KEYS.filter(k => !s.doCnt[k]).sort((a, b) => (s.saved[b] || 0) - (s.saved[a] || 0));
  return `<div class="tm-hd"><div><p class="cap3">다녀온 곳</p><b class="serif">우리 가족 여행 지도</b></div>
      <div class="tm-hdr"><button class="tm-lvb" data-act="lived">⌂ 살았던 곳 <b>${(S.db.lived || []).length}</b></button><div class="tm-tg"><button class="${mode === 'kr' ? 'on' : ''}" data-tm="kr">국내</button><button class="${mode === 'world' ? 'on' : ''}" data-tm="world">세계</button><button class="${mode === 'globe' ? 'on' : ''}" data-tm="globe">🌐 지구본</button></div></div></div>
    <div class="tm-body"><div class="tm-mapw${S.tmFull ? ' full' : ''}"><div class="tm-map" id="tm-map"></div>${mode === 'kr' ? '<button class="tm-jjb" data-act="jjplay" title="연도별 여행 순서대로 준준이들이 국내를 따라가요">▶ 준준트립</button>' : ''}<button class="tm-fs" data-tmfs="1" title="${S.tmFull ? '작게 (Esc)' : '크게 보기'}">${S.tmFull ? '✕ 닫기' : '⤢ 크게 보기'}</button>${S.tmFull ? `<div class="tm-fs-modes seg">${[['kr', '국내'], ['world', '세계'], ['globe', '🌐 지구본']].map(([m, n]) => `<button data-tm="${m}" class="${(S.tmMode || 'kr') === m ? 'on' : ''}">${n}</button>`).join('')}</div>` : ''}</div>
      <div class="tm-side">
        <div class="tm-stats">
          <div><b class="num">${nDo}<small>/17</small></b><span>국내 시·도</span></div>
          <div><b class="num">${nOv}<small>곳</small></b><span>해외 나라·지역</span></div>
          <div><b class="num">${pct.toFixed(1)}<small>%</small></b><span>세계 (한국 포함 ${nOv + 1}/195)</span></div>
          <div><b class="num">${s.km >= 10000 ? (s.km / 1000).toFixed(1) + '<small>천km</small>' : s.km.toLocaleString() + '<small>km</small>'}</b><span>누적 이동 (왕복 · 경유 포함)</span></div>
        </div>
        <div class="tm-legend"><span><i class="lg-done"></i>가봤음(국내)</span>${contLegend(s)}<span><i class="lg-plan"></i>계획</span><span><i class="lg-wish"></i>가고싶다</span><span><i class="lg-lv">⌂</i>살았던 곳${(S.db.lived || []).length ? ' ' + (S.db.lived || []).length : ''}</span>${soloLegend().map(n => `<span><i class="lg-solo" style="background:${famHex(n)}"></i>${n === dadName() ? `💼 ${esc(n)} 출장` : `${esc(n)} 혼자`}</span>`).join('')}</div>
        ${s.plan.length ? `<p class="tm-next">✈ 다음 여행 · ${s.plan.map(o => `<b>${esc(o.trips.map(x => tripName(x.t)).join('·'))}</b>`).join(', ')}</p>` : ''}
        ${notYet.length ? `<div class="tm-notyet"><p class="cap3">아직 안 가본 시·도 ${notYet.length}곳 <span>· 저장한 곳 많은 순</span></p><div>${notYet.slice(0, 8).map(k => `<span class="chip">${k}${s.saved[k] ? ` <small>저장 ${s.saved[k]}</small>` : ''}</span>`).join('')}</div></div>` : '<p class="tm-next">🎉 17개 시·도를 모두 가봤어요!</p>'}
        ${badgeHtmlC(s, 'biz')}
      </div></div>
    ${badgeHtmlC(s)}
    ${travelLogHtml(mode)}`;   /* 11/07 지도 아래: 배지(크게) → 연도별 여행 */
}
const DO_LABEL = { 서울: [37.56, 126.99], 부산: [35.18, 129.07], 대구: [35.87, 128.6], 인천: [37.45, 126.62], 광주: [35.16, 126.85], 대전: [36.35, 127.38], 울산: [35.55, 129.25], 세종: [36.56, 127.26], 경기: [37.25, 127.45], 강원: [37.7, 128.35], 충북: [36.8, 127.75], 충남: [36.5, 126.85], 전북: [35.72, 127.15], 전남: [34.85, 126.85], 경북: [36.35, 128.75], 경남: [35.3, 128.25], 제주: [33.38, 126.55] };
/* ---------------- 경유 공항 · 항로 (11/07) ---------------- */
const AP = Object.fromEntries('ICN 인천 37.46 126.44|GMP 김포 37.56 126.80|PUS 김해 35.18 128.94|CJU 제주 33.51 126.49|NRT 도쿄 나리타 35.77 140.39|HND 도쿄 하네다 35.55 139.78|KIX 오사카 간사이 34.43 135.24|FUK 후쿠오카 33.59 130.45|CTS 삿포로 42.78 141.69|OKA 오키나와 26.20 127.65|PEK 베이징 40.08 116.58|PVG 상하이 31.14 121.81|CAN 광저우 23.39 113.30|HKG 홍콩 22.31 113.91|MFM 마카오 22.15 113.59|TPE 타이베이 25.08 121.23|MNL 마닐라 14.51 121.02|CEB 세부 10.31 123.98|BKK 방콕 13.69 100.75|DMK 방콕 돈므앙 13.91 100.61|HKT 푸껫 8.11 98.32|CNX 치앙마이 18.77 98.96|SGN 호찌민 10.82 106.66|HAN 하노이 21.22 105.81|DAD 다낭 16.04 108.20|CXR 나트랑 깜란 12.00 109.22|PQC 푸꾸옥 10.17 103.99|SIN 싱가포르 1.36 103.99|KUL 쿠알라룸푸르 2.75 101.71|BKI 코타키나발루 5.94 116.05|CGK 자카르타 -6.13 106.66|DPS 발리 -8.75 115.17|DEL 델리 28.56 77.10|BOM 뭄바이 19.09 72.87|CMB 콜롬보 7.18 79.88|KTM 카트만두 27.70 85.36|DXB 두바이 25.25 55.36|AUH 아부다비 24.43 54.65|DOH 도하 25.27 51.61|IST 이스탄불 41.26 28.74|CAI 카이로 30.12 31.41|ADD 아디스아바바 8.98 38.80|NBO 나이로비 -1.32 36.93|JNB 요하네스버그 -26.14 28.24|ACC 아크라 5.61 -0.17|LOS 라고스 6.58 3.32|CMN 카사블랑카 33.37 -7.59|AMS 암스테르담 52.31 4.76|CDG 파리 49.01 2.55|FRA 프랑크푸르트 50.04 8.56|MUC 뮌헨 48.35 11.79|LHR 런던 51.47 -0.45|FCO 로마 41.80 12.25|MXP 밀라노 45.63 8.72|VCE 베네치아 45.51 12.35|FLR 피렌체 43.81 11.20|NAP 나폴리 40.88 14.29|ZRH 취리히 47.46 8.55|VIE 빈 48.11 16.57|MAD 마드리드 40.49 -3.57|BCN 바르셀로나 41.30 2.08|LIS 리스본 38.77 -9.13|HEL 헬싱키 60.32 24.96|CPH 코펜하겐 55.62 12.65|ARN 스톡홀름 59.65 17.92|ATH 아테네 37.94 23.94|PRG 프라하 50.10 14.26|BUD 부다페스트 47.44 19.26|WAW 바르샤바 52.17 20.97|BRU 브뤼셀 50.90 4.48|SVO 모스크바 55.97 37.41|TAS 타슈켄트 41.26 69.28|ALA 알마티 43.35 77.04|ULN 울란바토르 47.65 106.82|VVO 블라디보스토크 43.40 132.15|LAX 로스앤젤레스 33.94 -118.41|SFO 샌프란시스코 37.62 -122.38|SEA 시애틀 47.45 -122.31|JFK 뉴욕 40.64 -73.78|ORD 시카고 41.97 -87.91|ATL 애틀랜타 33.64 -84.43|DFW 댈러스 32.90 -97.04|LAS 라스베이거스 36.08 -115.15|YVR 밴쿠버 49.19 -123.18|YYZ 토론토 43.68 -79.63|HNL 호놀룰루 21.32 -157.92|ANC 앵커리지 61.17 -150.00|GUM 괌 13.48 144.80|SPN 사이판 15.12 145.73|SYD 시드니 -33.94 151.18|MEL 멜버른 -37.67 144.84|BNE 브리즈번 -27.38 153.12|AKL 오클랜드 -37.01 174.79|NAN 피지 난디 -17.76 177.44'.split('|').map(r => { const a = r.split(' '); const lng = +a.pop(), lat = +a.pop(), c = a.shift(); return [c, [a.join(' '), lat, lng]]; }));
const apLL = c => AP[c] ? [AP[c][1], AP[c][2]] : null;
const viaTxt = v => (v || []).filter(c => AP[c]).map(c => `${AP[c][0]} ${c}`).join(', ');
function viaParse(str) {                                           // "암스테르담, IST" → ['AMS','IST'] (모르는 이름은 bad)
  const ok = [], bad = []; const s0 = (str || '').trim(); if (!s0 || /^직항$/.test(s0)) return { ok, bad };
  for (const part of s0.split(/[,→>\/·]+/).map(x => x.trim()).filter(Boolean)) {
    const m = part.match(/\b([A-Za-z]{3})\b/); if (m && AP[m[1].toUpperCase()]) { ok.push(m[1].toUpperCase()); continue; }
    const k = part.replace(/\s/g, ''); const hit = Object.entries(AP).find(([, v]) => v[0].replace(/\s/g, '') === k) || Object.entries(AP).find(([, v]) => v[0].replace(/\s/g, '').includes(k) || k.includes(v[0].split(' ')[0]));
    hit ? ok.push(hit[0]) : bad.push(part); }
  return { ok, bad };
}
const apDatalist = () => `<datalist id="ap-list">${Object.entries(AP).map(([c, v]) => `<option value="${esc(v[0])} ${c}">`).join('')}</datalist>`;
function gcPts(a, b, n) {                                           // 두 점 [lat,lng] 사이 최단 경로(대권) 점들
  const r = Math.PI / 180, [p1, l1] = [a[0] * r, a[1] * r], [p2, l2] = [b[0] * r, b[1] * r];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2)); if (!d) return [a, b];
  n = n || Math.max(8, Math.ceil(d / r / 2)); const out = [];
  for (let i = 0; i <= n; i++) { const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2), y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2), z = A * Math.sin(p1) + B * Math.sin(p2);
    out.push([Math.atan2(z, Math.hypot(x, y)) / r, Math.atan2(y, x) / r]); }
  return out;
}
function gcLine(wps) {                                              // 경유지 포함 여러 점 → 이어진 대권 항로 (날짜변경선 넘으면 경도 이어 붙임)
  const out = []; for (let i = 1; i < wps.length; i++) { const seg = gcPts(wps[i - 1], wps[i]); out.push(...(i > 1 ? seg.slice(1) : seg)); }
  for (let i = 1; i < out.length; i++) { while (out[i][1] - out[i - 1][1] > 180) out[i][1] -= 360; while (out[i][1] - out[i - 1][1] < -180) out[i][1] += 360; }
  return out;
}
function wrapArc(L) {   /* 12/27 날짜변경선을 넘는 항로 = 두 토막으로 잘라 반대쪽 가장자리에서 이어 그림(하와이·쿡 제도·에콰도르) */
  const out = [[]]; let z = null; for (const [a, o] of L) { const k = Math.floor((o + 180) / 360), q = [a, o - k * 360]; if (z != null && k !== z) { const e = k > z ? 180 : -180; out[out.length - 1].push([a, e]); out.push([[a, -e]]); } out[out.length - 1].push(q); z = k; }
  return out.filter(p => p.length > 1);
}
function tripRoute(t) {                                             // 여행 경유: via(갈 때) · viaBack(올 때, 없으면 같음)
  const out = (t.via || []).map(apLL).filter(Boolean), bk = t.viaBack ? t.viaBack.map(apLL).filter(Boolean) : out.slice().reverse();
  const same = !t.viaBack || t.viaBack.join() === (t.via || []).slice().reverse().join();
  return { out, back: bk, same, codes: [...new Set([...(t.via || []), ...(t.viaBack || [])])].filter(c => AP[c]) };
}
function livedLeg(a, b) { return [...(a.viaOut || []), ...(b.viaIn || [])].map(apLL).filter(Boolean); }   // 살았던 곳 a → b 이사 경유
const kmOf = wps => { let k = 0; for (let i = 1; i < wps.length; i++) k += haversine({ lat: wps[i - 1][0], lng: wps[i - 1][1] }, { lat: wps[i][0], lng: wps[i][1] }); return k; };
function fixVia1() {   /* 1회: ZED가 알려준 경유 (이탈리아 2013 암스테르담 왕복 · 방콕 2024 하노이 · 가나 갈 때 이스탄불/올 때 두바이) */
  if (S.db.meta.viaFix1) return 0; let n = 0;
  for (const t of S.db.trips) { if (t.via) continue; if (t.country === 'IT' && +t.year === 2013) { t.via = ['AMS']; n++; } else if (t.country === 'TH' && +t.year === 2024) { t.via = ['HAN']; n++; } }
  for (const l of S.db.lived || []) if (l.country === 'GH' && !l.viaIn && !l.viaOut) { l.viaIn = ['IST']; l.viaOut = ['DXB']; n++; }
  S.db.meta.viaFix1 = today(); return n;
}
function tmArc(a, b, bend = .22) {                                // 두 점 사이 비행 항로처럼 휜 곡선
  const [y1, x1] = a, [y2, x2] = b, mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
  const cx = mx - dy * bend, cy = my + dx * bend, pts = [];
  for (let i = 0; i <= 32; i++) { const t = i / 32, u = 1 - t; pts.push([u * u * y1 + 2 * u * t * cy + t * t * y2, u * u * x1 + 2 * u * t * cx + t * t * x2]); }
  return pts;
}
function tmLastPhoto(p) { const v = (p.visitLog || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).find(v => visitPhotos(v).length); return v ? { src: visitPhotos(v)[0], v } : { src: imgOf(p), v: (p.visitLog || []).slice(-1)[0] }; }
function tmPhIcon(src, glyph, color, size = 38, cls = '') {
  return L.divIcon({ className: 'tm-phm', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
    html: src ? `<span class="tm-ph ${cls}" style="width:${size}px;height:${size}px;background-image:url('${src}')"></span>` : `<span class="tm-ph none ${cls}" style="width:${size}px;height:${size}px;background:${color}">${glyph}</span>` });
}
/* ---------------- 지구본 (D3 정사영 · 자동 회전 · 끌어서 돌리기 · 휠 확대) ---------------- */
function loadD3() { if (window.d3?.geoOrthographic) return Promise.resolve(true); return new Promise(res => { const sc = document.createElement('script'); sc.src = 'vendor/d3geo.min.js?v=1'; sc.onload = () => res(!!window.d3?.geoOrthographic); sc.onerror = () => res(false); document.head.appendChild(sc); }); }

/* 12/12 3D 지도 연결: 3D가 만들어진 곳을 국내·세계·지구본 지도에 「3D」 핀으로 — 누르면 그 3D 지도로 */
async function sp3dList() { if (S.sp3d) return S.sp3d; try { S.sp3d = await (await fetch('map/spots_ll.json?v=' + Date.now())).json(); } catch { S.sp3d = []; } return S.sp3d; }
const isKR3d = (la, lo) => la > 33 && la < 39 && lo > 124 && lo < 132;
const REG3D = [['commute', '덕소 · 고덕 (우리집·회사)', 37.5815, 127.2131], ['seoul', '서울', 37.5665, 126.978], ['busan', '부산 송도·남포·영도', 35.076, 129.017], ['jebu', '제부도', 37.168, 126.62], ['namhae', '남해', 34.82, 127.95], ['jeju', '제주도', 33.36, 126.53]];
async function add3DLayer(map, mode) { const L3 = await sp3dList(); if (S.tmMap !== map) return;
  const go = k => { open3D(k + '-b'); };
  const icon = (big) => L.divIcon({ className: 'tm-3d' + (big ? ' big' : ''), iconSize: big ? [22, 14] : [18, 12], iconAnchor: mode === 'world' ? [-12, 30] : big ? [11, 7] : [9, 6], html: '3D' });   /* 12/12 연하게·작게 — 글 가리지 않게 */
  const items = mode === 'world' ? [...L3.filter(([k, n, la, lo]) => !isKR3d(la, lo)), ['korea', '한국 전국 지도', 36.2, 127.9]] : [...REG3D, ...L3.filter(([k, n, la, lo]) => isKR3d(la, lo))];
  for (const [k, n, la, lo] of items) { const big = REG3D.some(r => r[0] === k) || mode === 'world'; L.marker([la, lo], { icon: icon(big), zIndexOffset: mode === 'world' ? 1500 : big ? -300 : -600 }).bindTooltip(`준준지도 · ${esc(n)}`, { className: 'tm-tip' }).on('click', () => go(k)).addTo(map); } }
async function drawGlobe(s, C, st) {
  const box = $('#tm-map'); if (!(await loadD3()) || !box) { if (box) box.innerHTML = '<div class="help">지구본을 불러오지 못했어요</div>'; return; }
  box.innerHTML = ''; box.classList.add('globe');
  const W = box.clientWidth || 800, H = box.clientHeight || 420, R0 = Math.min(W, H) / 2.15, NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'gl-svg'); box.appendChild(svg);
  const mk = (tag, attrs = {}, parent = svg) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent.appendChild(e); return e; };
  const hm = s.home && hasCoord(s.home) ? [s.home.lng, s.home.lat] : [127.21, 37.58];
  let rot = [-hm[0] + 10, -hm[1] + 12], scale = R0, drag = null, idleAt = 0;
  const proj = d3.geoOrthographic().translate([W / 2, H / 2]).clipAngle(90), path = d3.geoPath(proj);
  const defs = mk('defs'); defs.innerHTML = `<radialGradient id="gl-sea" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="${isDark() ? '#1b3a46' : '#e9f6fa'}"/><stop offset="1" stop-color="${isDark() ? '#0a171d' : '#bcdbe5'}"/></radialGradient><radialGradient id="gl-glow" cx="50%" cy="50%" r="50%"><stop offset=".85" stop-color="rgba(92,195,209,0)"/><stop offset="1" stop-color="rgba(92,195,209,.35)"/></radialGradient>`;
  const glow = mk('circle', { fill: 'url(#gl-glow)' }), sphere = mk('path', { fill: 'url(#gl-sea)', stroke: isDark() ? '#2a4a55' : '#9cc7d3', 'stroke-width': 1 });
  const grat = mk('path', { fill: 'none', stroke: isDark() ? 'rgba(255,255,255,.06)' : 'rgba(14,58,75,.08)', 'stroke-width': .6 }), gratD = d3.geoGraticule10();
  const stOf = cc => cc === 'KR' ? 'home' : s.done.some(o => o.cc === cc) ? 'done' : s.plan.some(o => o.cc === cc) ? 'plan' : '';
  const gC = mk('g'), countries = S.geoWorld.features.map(f => { const x = stOf(f.properties.cc); const p = mk('path', { fill: x === 'home' ? C.home : x === 'done' ? doneFill(f.properties.cc, C) : x === 'plan' ? C.plan : C.land, 'fill-opacity': x ? .9 : 1, stroke: isDark() ? '#0d1b22' : '#fff', 'stroke-width': .5 }, gC); if (x) { const t = mk('title', {}, p); t.textContent = f.properties.n; } return { f, p }; });
  const gA = mk('g'), arcs = [], planes = [], viaSeen = new Set(), once = new Set();
  const ipPath = cs => { const legs = cs.slice(1).map((c, i) => ({ ip: d3.geoInterpolate(cs[i], c), d: d3.geoDistance(cs[i], c) })), tot = legs.reduce((a, l) => a + l.d, 0) || 1;   // 여러 구간을 이어 나는 비행기
    return k => { let x = k * tot; for (const l of legs) { if (x <= l.d || l === legs[legs.length - 1]) return l.ip(l.d ? Math.min(1, x / l.d) : 0); x -= l.d; } }; };
  for (const o of [...s.done, ...s.plan]) for (const x of o.trips) { if (!x.loc) continue; const to = [x.loc.lng, x.loc.lat], plan = x.st === 'plan';
    const pv = grpPrev(x.t), key = `${to}|${pv ? pv.city : ''}`; if (isBiz(x.t)) { if (once.has(key)) continue; once.add(key); }   /* 12/27 같은 출장지는 항로 하나 */
    const R = tripRoute(x.t), xy = ll => [ll[1], ll[0]], cOut = [pv ? [pv.lng, pv.lat] : hm, ...R.out.map(xy), to]; R.codes.forEach(c => viaSeen.add(c));   /* 11/07 경유 공항 거쳐 */
    arcs.push({ geo: { type: 'LineString', coordinates: cOut }, p: mk('path', { fill: 'none', stroke: arcColorOf(x.t, plan, C), 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-dasharray': plan ? '2 6' : '', class: plan ? 'tm-arc plan' : '' }, gA) });
    if (pv ? grpLast(x.t) : !R.same) arcs.push({ geo: { type: 'LineString', coordinates: [to, ...R.back.map(xy), hm] }, p: mk('path', { fill: 'none', stroke: arcColorOf(x.t, plan, C), 'stroke-width': 1.8, 'stroke-opacity': .55, 'stroke-linecap': 'round', 'stroke-dasharray': '5 5' }, gA) });
    if (!REDUCE()) { const g = mk('g', { class: 'gl-plane', ...(tripWho(x.t).length === 1 && !plan ? { style: `color:${arcColorOf(x.t, plan, C)};fill:${arcColorOf(x.t, plan, C)}` } : {}) }, gA); mk('path', { d: PLANE_D, transform: 'translate(10,-9.6) scale(-.8,.8)' }, g);   /* 그림의 머리가 왼쪽이라 좌우 뒤집어 진행 방향(거점 → 여행지)을 보게 */ planes.push({ ip: ipPath(cOut), off: Math.random(), e: g }); } }
  const lv = livedSorted().filter(hasCoord), lvLine = lv.length > 1 ? mk('path', { fill: 'none', stroke: C.wish, 'stroke-width': 2, 'stroke-dasharray': '1 6', 'stroke-linecap': 'round' }, gA) : null;
  const lvGeo = { type: 'LineString', coordinates: lv.flatMap((h, i) => [...(i ? livedLeg(lv[i - 1], h).map(ll => [ll[1], ll[0]]) : []), [h.lng, h.lat]]) };   // 11/07 해외 이사 경유
  for (const l of S.db.lived || []) [...(l.viaIn || []), ...(l.viaOut || [])].forEach(c => viaSeen.add(c));
  const jr = { segs: null, t0: 0, kind: '', g: null };   /* 11/07 이사 여정: ✈/🚗 갈아타며 집 → 집 */
  if (lv.length > 1 && !REDUCE()) { jr.g = mk('g', { class: 'gl-plane gl-jr', opacity: 0, style: `color:${C.wish};fill:${C.wish}` }, gA); lvJourney(lv, false).then(j => { jr.segs = j.segs; jr.t0 = performance.now() + 1200; }); }
  const gP = mk('g'), pins = [];
  let ci = 0; const pinImg = (ll, src, r, ring, onClick, label) => { const g = mk('g', { class: 'gl-pin' }, gP), id = 'glc' + (ci++);
    const cp = mk('clipPath', { id }, defs); mk('circle', { r, cx: 0, cy: 0 }, cp);
    mk('circle', { r: r + 2.5, fill: ring }, g); if (src) mk('image', { href: src, x: -r, y: -r, width: r * 2, height: r * 2, 'clip-path': `url(#${id})`, preserveAspectRatio: 'xMidYMid slice' }, g); else mk('circle', { r, fill: ring }, g);
    if (label) { const t = mk('text', { y: r + 14, 'text-anchor': 'middle', class: 'gl-lbl' }, g); t.textContent = label; }
    g.addEventListener('click', onClick); pins.push({ ll, g }); };
  for (const o of [...s.done, ...s.plan]) for (const x of o.trips) if (x.loc && !(isBiz(x.t) && o.trips.some(y => y !== x && isBiz(y.t) && y.loc && y.loc.lat === x.loc.lat && y.loc.lng === x.loc.lng && o.trips.indexOf(y) < o.trips.indexOf(x)))) pinImg([x.loc.lng, x.loc.lat], (tripCoverStyle(x.t).match(/url\('([^']+)'\)/) || [])[1], 15, x.st === 'plan' ? C.plan : '#fff', () => tripTitle(x.t), '');   // 나라 이름표와 겹치지 않게 도시명 생략
  const HOUSE_D = 'M12 3.2 2.6 11.6h2.9v8.2h5v-5.2h3v5.2h5v-8.2h2.9z';
  lv.forEach((h, i) => { const ph = (h.photos || []).map(x => photoUrl(x.path)).find(Boolean), g = mk('g', { class: 'gl-pin gl-lv' }, gP), id = 'glh' + i;   // 살았던 곳: 보라 네모 + 집 아이콘 (사진 있으면 사진 + 집 배지)
    if (ph) { const cp = mk('clipPath', { id }, defs); mk('rect', { x: -11, y: -11, width: 22, height: 22, rx: 5 }, cp); mk('rect', { x: -13, y: -13, width: 26, height: 26, rx: 6, fill: C.wish }, g); mk('image', { href: ph, x: -11, y: -11, width: 22, height: 22, 'clip-path': `url(#${id})`, preserveAspectRatio: 'xMidYMid slice' }, g);
      mk('circle', { cx: -11, cy: 11, r: 6.5, fill: C.wish, stroke: '#fff', 'stroke-width': 1.5 }, g); mk('path', { d: HOUSE_D, fill: '#fff', transform: 'translate(-16.4,6) scale(.45)' }, g); }
    else { mk('rect', { x: -11, y: -11, width: 22, height: 22, rx: 6, fill: C.wish, stroke: '#fff', 'stroke-width': 2 }, g); mk('path', { d: HOUSE_D, fill: '#fff', transform: 'translate(-7.8,-8.2) scale(.65)' }, g); }
    const nb = mk('g', { transform: 'translate(10,-10)' }, g); mk('circle', { r: 6.5, fill: '#fff' }, nb); const tn = mk('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'gl-n' }, nb); tn.textContent = i + 1;
    const tt = mk('title', {}, g); tt.textContent = `⌂ ${h.name}${livedYears(h) ? ' · ' + livedYears(h) : ''}`;
    g.addEventListener('click', () => { const parts = String(h.address || h.name || '').split(',').map(x => x.trim()).filter(Boolean); let big = (h.country || 'KR') === 'KR' ? parts[0]?.split(' ')[0] : (parts.find(x => !/\d/.test(x)) || parts[0]); locTitle(CITY_EN[big] || big, [(h.country || 'KR') === 'KR' ? h.name : regionEn(h.country), livedYears(h)].filter(Boolean).join(' · '), fmtCoord(h)); });
    pins.push({ ll: [h.lng, h.lat], g }); });
  for (const c of viaSeen) if (AP[c]) { const g = mk('g', { class: 'gl-via' }, gP); mk('circle', { r: 3.5, fill: '#fff', stroke: C.done, 'stroke-width': 2 }, g); const t = mk('text', { y: -7, 'text-anchor': 'middle', class: 'gl-lbl' }, g); t.textContent = c; const tt = mk('title', {}, g); tt.textContent = `경유 · ${AP[c][0]} (${c})`; pins.push({ ll: [AP[c][2], AP[c][1]], g }); }   // 11/07 경유 공항 점
  { const L3 = (S.sp3d || await sp3dList()).filter(([k, n, la, lo]) => !isKR3d(la, lo)).concat([['korea', '한국 전국 지도', 36.2, 127.9]]);   /* 12/12 3D 지도 핀 */
    for (const [k, n, la, lo] of L3) { const g = mk('g', { class: 'gl-pin gl-3d' }, gP); mk('rect', { x: -11, y: -7, width: 22, height: 14, rx: 5, fill: '#fff', 'fill-opacity': .78, stroke: '#e4576e', 'stroke-opacity': .6, 'stroke-width': 1 }, g); const t = mk('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'gl-3dt' }, g); t.textContent = '3D'; const tt = mk('title', {}, g); tt.textContent = '준준지도 · ' + n; g.addEventListener('click', () => { open3D(k + '-b'); }); pins.push({ ll: [lo, la], g }); } }
  const gL = mk('g'), labels = [...s.done, ...s.plan, { cc: 'KR', state: 'home' }].map(o => { const GLP = { KR: [123.2, 34.2], VN: [106.2, 21.6], TH: [98.6, 16.4], JP: [140.5, 38], AU: [134, -25], US: [-98.5, 39.5] };   // 겹치지 않게 손본 이름 위치 (경도, 위도)
    const f = S.geoWorld.features.find(f => f.properties.cc === o.cc), c = GLP[o.cc] || (f ? d3.geoCentroid(f) : (OV_PIN[o.cc] ? [OV_PIN[o.cc][1], OV_PIN[o.cc][0] - 4] : null)); if (!c) return null;
    const g = mk('g', { class: 'gl-cl ' + (o.state || '') }, gL); const a = mk('text', { 'text-anchor': 'middle', class: 'ko' }, g); a.textContent = f ? f.properties.n : (G_COUNTRY_KO[o.cc] || o.cc); const b = mk('text', { 'text-anchor': 'middle', y: 13, class: 'en' }, g); b.textContent = regionEn(o.cc).toUpperCase(); return { c, g }; }).filter(Boolean);
  svg.insertBefore(gL, gP);   // 나라 이름은 핀 아래에 (핀이 가려지지 않게)
  const vis = ll => d3.geoDistance(ll, [-rot[0], -rot[1]]) < Math.PI / 2 - .02;
  const render = now => {
    proj.rotate(rot).scale(scale); const d = path({ type: 'Sphere' });
    sphere.setAttribute('d', d); glow.setAttribute('cx', W / 2); glow.setAttribute('cy', H / 2); glow.setAttribute('r', scale * 1.08); grat.setAttribute('d', path(gratD) || '');
    for (const c of countries) c.p.setAttribute('d', path(c.f) || '');
    for (const a of arcs) a.p.setAttribute('d', path(a.geo) || '');
    if (lvLine) lvLine.setAttribute('d', path(lvGeo) || '');
    for (const pl of planes) { const k = ((now / 4200) + pl.off) % 1, a = pl.ip(k), b = pl.ip(Math.min(1, k + .01)); if (!vis(a)) { pl.e.setAttribute('opacity', 0); continue; } const pa = proj(a), pb = proj(b), ang = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) * 180 / Math.PI; pl.e.setAttribute('opacity', 1); pl.e.setAttribute('transform', `translate(${pa[0]},${pa[1]}) rotate(${ang})`); }
    if (jr.segs && now) { const p = jPos(jr.segs, Math.max(0, now - jr.t0)), A = p.ll && [p.ll[1], p.ll[0]];
      if (p.hide || !vis(A)) jr.g.setAttribute('opacity', 0); else { if (p.kind !== jr.kind) { jr.kind = p.kind; jr.g.innerHTML = p.kind === 'car' ? '<text class="gl-car" text-anchor="middle" dominant-baseline="central" font-size="16">🚗</text>' : `<path d="${PLANE_D}" transform="translate(10,-9.6) scale(-.8,.8)"/>`; }
        const pa = proj(A), pb = proj([p.b[1], p.b[0]]); jr.g.setAttribute('opacity', 1); jr.g.setAttribute('transform', `translate(${pa[0]},${pa[1]}) ` + (p.kind === 'car' ? (pb[0] > pa[0] ? 'scale(-1,1)' : '') : `rotate(${Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) * 180 / Math.PI})`)); } }
    for (const p of pins) { const on = vis(p.ll); p.g.style.display = on ? '' : 'none'; if (on) { const [x, y] = proj(p.ll); p.g.setAttribute('transform', `translate(${x},${y})`); } }
    for (const l of labels) { const on = vis(l.c); l.g.style.display = on ? '' : 'none'; if (on) { const [x, y] = proj(l.c); l.g.setAttribute('transform', `translate(${x},${y + 4})`); } }
  };
  let last = performance.now();
  const loop = now => { if (!document.body.contains(svg)) return; const dt = now - last; last = now;
    if (!drag && !REDUCE() && now > idleAt) rot[0] += dt * .006;   // 천천히 자동 회전
    render(now); requestAnimationFrame(loop); };
  svg.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, r: rot.slice() }; if (!e.target.closest('.gl-pin')) svg.setPointerCapture(e.pointerId); });   /* 12/12 핀 위에선 캡처 안 함 → 핀 클릭 살림 */
  svg.addEventListener('pointermove', e => { if (!drag) return; const k = 75 / scale; rot = [drag.r[0] + (e.clientX - drag.x) * k * 2, Math.max(-75, Math.min(75, drag.r[1] - (e.clientY - drag.y) * k * 2))]; });
  const up = () => { drag = null; idleAt = performance.now() + 2500; }; svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('wheel', e => { e.preventDefault(); scale = Math.max(R0 * .7, Math.min(R0 * 4, scale * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); idleAt = performance.now() + 2500; }, { passive: false });
  const zb = document.createElement('div'); zb.className = 'gl-zoom'; zb.innerHTML = '<button data-gz="1">+</button><button data-gz="-1">−</button>'; box.appendChild(zb);
  zb.onclick = e => { const b = e.target.closest('[data-gz]'); if (!b) return; scale = Math.max(R0 * .7, Math.min(R0 * 4, scale * (+b.dataset.gz > 0 ? 1.25 : .8))); idleAt = performance.now() + 2500; };
  requestAnimationFrame(loop);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.tmFull) { S.tmFull = false; document.body.classList.remove('tm-full-on'); drawTravelCard(); } });   /* 11/05 여행 지도 크게 보기 닫기 */
async function drawTravelCard(mode) {
  const el = $('#tm-card'); if (!el) return; mode ||= S.tmMode || 'kr'; S.tmMode = mode;
  const ok = await loadGeo(); if (!$('#tm-card')) return;
  const s = travelStats(); el.innerHTML = travelCardHtml(s, mode);
  if (!S.tmAnimated) { countUp(el.querySelector('.tm-stats')); S.tmAnimated = true; }   // 숫자 올라가기 (탭 처음 열 때)
  badgeCheck(badgeList(s)).forEach(n => [...el.querySelectorAll('.bdg, .bdgc')].find(x => (x.dataset.t || '').split('|').includes(n))?.classList.add('new'));
  el.onclick = e => { if (e.target.closest('[data-tmfs]')) { S.tmFull = !S.tmFull; document.body.classList.toggle('tm-full-on', S.tmFull); return drawTravelCard(mode); } const b = e.target.closest('[data-tm]'); if (b) return drawTravelCard(b.dataset.tm); if (e.target.closest('[data-act=lived]')) return openLivedList();
    const jb = e.target.closest('[data-act="jjplay"]'); if (jb) return jjTrip(jb);   /* 11/08 */
    const bt = e.target.closest('[data-bt]'); if (bt) return toast(bt.dataset.bt, 3000);   /* 11/07 */
    const tt = e.target.closest('[data-tlt]'); if (tt) { S.trip = S.db.trips.find(t => t.id === tt.dataset.tlt); S.tripDay = 0; showView('trips'); const t0 = S.trip; loadGeo().then(() => t0 && S.trip === t0 && tripTitle(t0)); return; }
    const tp = e.target.closest('[data-tlp]'); if (tp) return openDetail(tp.dataset.tlp);
    const tl = e.target.closest('[data-tll]'); if (tl) { const l = (S.db.lived || []).find(x => x.id === tl.dataset.tll); if (l) return openLivedForm(l); } };
  if (!ok || !window.L) { $('#tm-map').innerHTML = '<div class="help">지도 경계를 불러오지 못했어요</div>'; return; }
  try { const m0 = S.tmMap; if (m0) { m0._onZoomTransitionEnd = () => {}; m0.stop(); m0.remove(); } } catch {} S.tmMap = null;   /* 11/07 줌 애니메이션 중 지도 바꿀 때 Leaflet 오류 방지 */
  const cs = getComputedStyle(document.body), v = n => cs.getPropertyValue(n).trim();
  const C = { done: v('--primary-2') || '#288d9d', plan: v('--accent') || '#ffbc00', wish: v('--cat-mine') || '#d6336c', land: isDark() ? '#1c2c33' : '#f4f7f8', line: v('--line-strong') || '#c9d3d8', home: v('--primary') || '#0e3a4b' };
  if (mode === 'globe') return drawGlobe(s, C);
  const map = L.map('tm-map', { zoomControl: true, attributionControl: false, keyboard: false,   /* 12/12 누를 때 지도 포커스로 화면이 밀려 핀 클릭이 빗나가던 문제 */ zoomSnap: 0.25, wheelPxPerZoomLevel: 90, minZoom: 1, maxZoom: 14, scrollWheelZoom: true, worldCopyJump: false, center: mode === 'world' ? [22, 125] : [36, 127.8], zoom: mode === 'world' ? 2 : 6 }); S.tmMap = map; add3DLayer(map, mode);
  const tip = (l, t) => l.bindTooltip(t, { sticky: true, className: 'tm-tip' });
  const card = (src, title, sub, btns) => `<div class="tm-pop">${src ? `<div class="im" style="background-image:url('${src}')"></div>` : ''}<b>${esc(title)}</b>${sub ? `<p>${esc(sub)}</p>` : ''}<div class="bt">${btns}</div></div>`;
  if (mode === 'world') {
    const st = cc => cc === 'KR' ? 'home' : s.done.some(o => o.cc === cc) ? 'done' : s.plan.some(o => o.cc === cc) ? 'plan' : '';
    L.geoJSON(S.geoWorld, { style: f => { const x = st(f.properties.cc); return { color: isDark() ? '#0d1b22' : '#ffffff', weight: .7, fillColor: x === 'home' ? C.home : x === 'done' ? doneFill(f.properties.cc, C) : x === 'plan' ? C.plan : C.land, fillOpacity: x ? .85 : 1 }; },
      onEachFeature: (f, l) => { const x = st(f.properties.cc); if (x) tip(l, `${esc(f.properties.n)} · ${x === 'home' ? '우리 집' : x === 'done' ? '가봤음' : '계획'}`); } }).addTo(map);
    const EN = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
    const enName = cc => { try { return (EN && cc && cc.length === 2 && EN.of(cc)) || ''; } catch { return ''; } };
    const faint = L.layerGroup(), strong = L.layerGroup().addTo(map);
    const LPOS = { KR: [35.6, 123.9], VN: [21.2, 105.4], TH: [16.2, 99.4], US: [39.5, -98.5], RU: [61, 96], CA: [58, -100], JP: [37.8, 140.5], AU: [-25, 134], CN: [33, 104], GU: [13.45, 144.78], SG: [1.35, 103.82], HK: [22.32, 114.17], MP: [15.18, 145.75] };   // 겹치지 않게 손본 이름 위치
    const lblStrong = (cc, ko, x) => { const c = LPOS[cc] || (geoCenter(cc) && [geoCenter(cc).lat, geoCenter(cc).lng]); if (!c) return; const pin = OV_PIN[cc];
      L.marker(c, { interactive: false, zIndexOffset: -500, icon: L.divIcon({ className: 'tm-cl ' + x, iconSize: [150, 34], iconAnchor: [75, pin ? -26 : 17], html: `<b>${esc(ko)}</b><small>${esc(enName(cc).toUpperCase())}</small>` }) }).addTo(strong); };
    for (const o of [...s.done, ...s.plan]) if (!S.geoWorld.features.some(f => f.properties.cc === o.cc)) lblStrong(o.cc, ccKo(o.cc), o.state);
    for (const f of S.geoWorld.features) { const cc = f.properties.cc, x = st(cc), c = geoCenter(cc); if (!c || !cc) continue;
      const ll = LPOS[cc] || [c.lat, c.lng];
      if (x) lblStrong(cc, f.properties.n, x);
      else L.marker(ll, { interactive: false, zIndexOffset: -900, icon: L.divIcon({ className: 'tm-cl faint', iconSize: [120, 16], iconAnchor: [60, 8], html: `<b>${esc(f.properties.n)}</b>` }) }).addTo(faint); }
    const showFaint = () => { map.getZoom() >= 3.5 ? map.addLayer(faint) : map.removeLayer(faint); }; map.on('zoomend', showFaint);
    const once = new Set(), same = x => { const pv = grpPrev(x.t), k = `${x.loc.lat},${x.loc.lng}`, a = k + '|' + (pv ? pv.city : '') + (isBiz(x.t) ? 'b' : x.t.id), m = k + (isBiz(x.t) ? 'b' : x.t.id), r = { pv, arc: !once.has(a), pin: !once.has('p' + m) }; once.add(a); once.add('p' + m); return r; },   /* 12/27 같은 곳 출장 여러 번 = 항로·핀 하나 */
      bizAt = x => S.db.trips.filter(t => isBiz(t) && t.lat === x.loc.lat && t.lng === x.loc.lng).sort((a, b) => (a.start || '').localeCompare(b.start || '')), bizWhen = x => bizAt(x).map(t => t.start ? `${t.start.slice(0, 4)}.${+t.start.slice(5, 7)}` : t.year).join(' · ');
    const viaSeen = new Set(); const hm = s.home && hasCoord(s.home) ? [s.home.lat, s.home.lng] : [37.58, 127.21];
    for (const o of [...s.done, ...s.plan]) for (const x of o.trips) { if (!x.loc) continue; const ll = [x.loc.lat, x.loc.lng], plan = x.st === 'plan';
      const Q = same(x), R = tripRoute(x.t), arc = gcLine([Q.pv ? [Q.pv.lat, Q.pv.lng] : hm, ...R.out, ll]); const AW = wrapArc(arc); if (Q.arc) (S.tmArcs ||= []).push(...AW.filter(p => p.length > 8)); R.codes.forEach(c => viaSeen.add(c));   /* 11/07 실제 경유 공항을 거치는 최단 경로 */
      if (Q.arc) L.polyline(AW, { color: arcColorOf(x.t, plan, C), weight: 2.5, opacity: .9, dashArray: plan ? '2 8' : null, lineCap: 'round', className: plan ? 'tm-arc plan' : 'tm-arc', interactive: false }).addTo(map);
      if (Q.pv ? Q.arc && grpLast(x.t) : !R.same) { const bk = wrapArc(gcLine([ll, ...R.back, hm])); (S.tmArcs ||= []).push(...bk.filter(p => p.length > 8)); L.polyline(bk, { color: arcColorOf(x.t, plan, C), weight: 2, opacity: .55, dashArray: '6 6', lineCap: 'round', interactive: false }).addTo(map); }   // 올 때 다른 경유 = 옅은 점선
      if (!Q.pin) continue; const many = isBiz(x.t) && bizAt(x).length > 1 ? bizWhen(x) : '';
      const m = tmPhIcon((tripCoverStyle(x.t).match(/url\('([^']+)'\)/) || [])[1], plan ? '✈' : '●', arcColorOf(x.t, plan, C), 44, plan ? 'plan' : '');
      L.marker(ll, { icon: m }).addTo(map).bindTooltip(`${esc(tripName(x.t))} · ${many || x.t.year || ''}${plan ? ' (예정)' : ''}${isBiz(x.t) ? ' · 💼 아빠의 출장' : ''}`, { direction: 'top', offset: [0, -20] })
        .bindPopup(card((tripCoverStyle(x.t).match(/url\('([^']+)'\)/) || [])[1], `${tripName(x.t)} ${many || x.t.year || ''}`, plan ? '예정된 여행' : isBiz(x.t) ? '💼 아빠의 출장' : '다녀온 여행', ''), { className: 'tm-popw', closeButton: false }).on('click', () => tripTitle(x.t));
    }
    L.marker(hm, { icon: L.divIcon({ className: 'tm-home', html: '⌂', iconSize: [26, 26] }) }).addTo(map).bindTooltip('우리 집');
    for (const l of S.db.lived || []) [...(l.viaIn || []), ...(l.viaOut || [])].forEach(c => viaSeen.add(c));
    for (const c of viaSeen) if (AP[c]) L.marker(apLL(c), { zIndexOffset: 300, icon: L.divIcon({ className: 'tm-via', iconSize: [40, 22], iconAnchor: [20, 5], html: `<i></i><b>${c}</b>` }) }).addTo(map).bindTooltip(`경유 · ${esc(AP[c][0])} (${c})`, { direction: 'top', offset: [0, -4] });
    planeFx(map, S.tmArcs || []); S.tmArcs = [];
  } else {
    const max = Math.max(1, ...Object.values(s.doCnt));
    const kr = L.geoJSON(S.geoKr, { style: f => { const n = s.doCnt[f.properties.k] || 0; return { color: isDark() ? '#0d1b22' : '#ffffff', weight: 1.4, fillColor: n ? C.done : C.land, fillOpacity: n ? .3 + .55 * Math.min(1, n / Math.max(5, max * .6)) : 1 }; },
      onEachFeature: (f, l) => { const k = f.properties.k, n = s.doCnt[k] || 0; tip(l, `<b>${k}</b> · ${n ? `다녀온 곳 ${n}` : '아직 안 가봄'}${s.saved[k] ? ` · 저장 ${s.saved[k]}` : ''}`); } }).addTo(map);
    S.tmKrB = kr.getBounds();
    if (!REDUCE()) { let i = 0; kr.eachLayer(l => { const k = l.feature.properties.k; if (!s.doCnt[k]) return; const to = l.options.fillOpacity, d0 = 250 + i++ * 140; l.setStyle({ fillColor: C.land, fillOpacity: 1 });   /* 11/07 바다색 X → 안 간 곳 색에서 시작 */   // 가본 도가 하나씩 색칠됨
      setTimeout(() => { const t0 = performance.now(); const st = now => { const q = Math.min(1, (now - t0) / 500); l.setStyle({ fillColor: mixHex(C.land, C.done, q), fillOpacity: 1 - (1 - to) * q }); if (q < 1) requestAnimationFrame(st); }; requestAnimationFrame(st); }, d0); }); }
    const labels = L.layerGroup().addTo(map);
    for (const [k, ll] of Object.entries(DO_LABEL)) { const n = s.doCnt[k] || 0; if (['서울', '인천', '대전', '광주', '세종', '울산', '대구'].includes(k) && !n) continue;
      L.marker(ll, { interactive: false, icon: L.divIcon({ className: 'tm-lbl' + (n ? ' on' : ''), html: `${k}${n ? `<b>${n}</b>` : ''}`, iconSize: [70, 20], iconAnchor: [35, 10] }) }).addTo(labels); }
    for (const [t, ll] of [['동 해', [37.3, 130.4]], ['서 해', [36.3, 125.25]], ['남 해', [33.95, 127.9]]]) L.marker(ll, { interactive: false, icon: L.divIcon({ className: 'tm-sea', html: t, iconSize: [60, 18], iconAnchor: [30, 9] }) }).addTo(labels);
    const cl = L.markerClusterGroup({ maxClusterRadius: 46, showCoverageOnHover: false, spiderfyOnMaxZoom: true, disableClusteringAtZoom: 11,
      iconCreateFunction: c => { const kids = c.getAllChildMarkers(), src = (kids.find(m => m.options.ph) || {}).options?.ph; const n = c.getChildCount(), sz = n > 20 ? 52 : n > 8 ? 46 : 42;
        return L.divIcon({ className: 'tm-phm', iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2], html: `<span class="tm-ph cl" style="width:${sz}px;height:${sz}px;${src ? `background-image:url('${src}')` : `background:${C.done}`}"></span><i class="tm-cnt">${n}</i>` }); } });
    for (const p of s.visitedP) if ((p.country || 'KR') === 'KR' && hasCoord(p)) { const { src, v: lv } = tmLastPhoto(p);
      const m = L.marker([p.lat, p.lng], { icon: tmPhIcon(src, p.type === 'spot' ? '휴' : isMine(p) ? '◆' : '식', catColor(p), 36), ph: src || null });
      m.bindTooltip(esc(p.name), { direction: 'top', offset: [0, -18] });
      m.bindPopup(card(src, p.name, [areaOf(p), lv?.date ? lv.date.replace(/-/g, '.') : `방문 ${p.visits || (p.visitLog || []).length}회`].filter(Boolean).join(' · '), `${lv?.id ? `<button data-tmpost="${esc(lv.id)}">글 보기</button>` : ''}<button data-tmgo="${p.id}">상세</button>`), { className: 'tm-popw', closeButton: false });
      cl.addLayer(m); }
    map.addLayer(cl);
    for (const p of S.db.places) if (p.wish && (p.country || 'KR') === 'KR' && hasCoord(p)) tip(L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'tm-wish', html: '★', iconSize: [18, 18] }) }).addTo(map).on('click', () => openDetail(p.id)), `★ ${esc(p.name)} (가고싶다)`);
    map.fitBounds(S.tmKrB, { padding: [10, 10] });
  }
  { const all = livedSorted().filter(hasCoord), lv = all.filter(h => mode === 'world' || lvKR(h));     // 살았던 곳 ⌂ + 이사 경로 (11/07: ✈/🚗 여정)
    if (all.length > 1) lvJourney(all, mode !== 'world').then(({ lines, segs }) => { if (S.tmMap !== map) return;
      const ls = lines.map(pts => L.polyline(REDUCE() ? pts : [pts[0]], { color: C.wish, weight: 2.5, opacity: .9, dashArray: '1 7', lineCap: 'round', interactive: false }).addTo(map));
      if (REDUCE()) return; const t0 = performance.now() + 300, per = 700;   // 이사 경로가 1→2→3 순서로 그려진 뒤 여정 시작
      const st = now => { if (S.tmMap !== map) return; const f = Math.max(0, (now - t0) / per); ls.forEach((l, i) => { const pts = lines[i], q = Math.min(1, Math.max(0, f - i)); if (q <= 0) return; const n = q * (pts.length - 1), j = Math.floor(n), r = n - j, a = pts[j], b = pts[Math.min(j + 1, pts.length - 1)]; l.setLatLngs([...pts.slice(0, j + 1), [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r]]); });
        if (f < lines.length) requestAnimationFrame(st); else journeyFx(map, segs); };
      requestAnimationFrame(st); });
    lv.forEach((h, i) => { const no = all.indexOf(h) + 1; const mk = L.marker([h.lat, h.lng], { zIndexOffset: 400, icon: L.divIcon({ className: 'tm-lvm', iconSize: [30, 30], iconAnchor: [15, 15], html: `<span style="animation-delay:${(.5 + i * .6).toFixed(1)}s">⌂</span><i>${no}</i>` }) }).addTo(map)
      .bindTooltip(`<b>⌂ ${esc(h.name)}</b>${livedYears(h) ? ' · ' + esc(livedYears(h)) : ''}`, { direction: 'top', offset: [0, -14] });
      const phs = (h.photos || []).map(x => photoUrl(x.path)).filter(Boolean);
      if (phs.length) mk.setIcon(L.divIcon({ className: 'tm-lvm ph', iconSize: [40, 40], iconAnchor: [20, 20], html: `<span style="background-image:url('${phs[0]}');animation-delay:${(.5 + i * .6).toFixed(1)}s"></span><b>⌂</b><i>${no}</i>` }));
      mk.bindPopup(`<div class="tm-pop">${phs.length ? `<div class="lvp-strip">${phs.slice(0, 4).map((u, k) => `<button data-lvlb="${h.id}" data-k="${k}" style="background-image:url('${u}')">${k === 3 && phs.length > 4 ? `<b>+${phs.length - 4}</b>` : ''}</button>`).join('')}</div>` : ''}<b>⌂ ${esc(h.name)}</b><p>${esc([livedYears(h), phs.length ? `사진 ${phs.length}장` : ''].filter(Boolean).join(' · '))}</p><div class="bt">${phs.length ? `<button data-lvlb="${h.id}" data-k="0">사진 보기</button>` : ''}<button data-lvedit="${h.id}">${phs.length ? '사진 추가' : '＋ 사진 올리기'}</button></div></div>`, { className: 'tm-popw', closeButton: false });
      mk.on('click', () => { const parts = String(h.address || h.name || '').split(',').map(x => x.trim()).filter(Boolean); let big = (h.country || 'KR') === 'KR' ? parts[0]?.split(' ')[0] : (parts.find(x => !/\d/.test(x)) || parts[0]); big = CITY_EN[big] || big;
        locTitle(big, [(h.country || 'KR') === 'KR' ? h.name : regionEn(h.country), livedYears(h)].filter(Boolean).join(' · '), fmtCoord(h)); }); }); }
  map.getContainer().addEventListener('click', e => {
    const lb = e.target.closest('[data-lvlb]'), le = e.target.closest('[data-lvedit]');
    if (lb) { const h = (S.db.lived || []).find(x => x.id === lb.dataset.lvlb); const ps = (h.photos || []).filter(x => photoUrl(x.path)); return openLightbox(ps.map(x => photoUrl(x.path)), +lb.dataset.k, `⌂ ${h.name}`, { raws: ps.map(x => x.path), dates: ps.map(x => x.date || null), who: lvPre(h), covers: [{ label: '집 대표', now: () => (h.photos || [])[0]?.path, set: ph => { const k = h.photos.findIndex(x => x.path === ph); h.photos.unshift(...h.photos.splice(k, 1)); markDirty(); toast('집 대표 사진으로 지정'); } }], delLabel: '집 사진에서 빼기', del: k => { const ph = ps[k].path; h.photos = h.photos.filter(x => x.path !== ph); ps.splice(k, 1); markDirty(); } }); }
    if (le) return isRO() ? goToken() : openLivedForm((S.db.lived || []).find(x => x.id === le.dataset.lvedit));
    const b = e.target.closest('[data-tmgo],[data-tmpost]'); if (!b) return; if (b.dataset.tmgo) openDetail(b.dataset.tmgo); else openJournal({ page: true, post: b.dataset.tmpost }); });
  const wpts = mode === 'world' ? [[37.58, 127.21], ...[...s.done, ...s.plan].flatMap(o => o.trips.filter(x => x.loc).map(x => [x.loc.lat, x.loc.lng])), ...livedSorted().filter(hasCoord).map(h => [h.lat, h.lng])] : [];   // 여행지 + 살았던 곳 모두 보이게
  const view = mode === 'world' ? () => (wpts.length > 1 ? map.fitBounds(L.latLngBounds(wpts).pad(.35), { maxZoom: 3.5, animate: false }) : map.setView([22, 128], window.innerWidth > 860 ? 2.25 : 1.25, { animate: false })) : () => map.fitBounds(S.tmKrB, { padding: [10, 10], animate: false });
  setTimeout(() => { try { map.invalidateSize(false); view(); } catch {} }, 60);
}
/* ---------------- 여행 일정 파일 가져오기 (여행 탭에 드래그 · 버튼) ----------------
 * 지원: ① 준준 안내서 HTML (trip-guide-html, <script id="trip-data">) ② 준준 여행 JSON ({trip, places, base} 또는 trip 객체)
 * 일정(날짜·시간·활동·메모)·도시·나라·숙소 이름만 가져옴 — 여권·항공권·예약번호 등 개인정보는 가져오지 않음
 */
const CITY_CC = { sydney: 'AU', 시드니: 'AU', melbourne: 'AU', 멜버른: 'AU', 브리즈번: 'AU', tokyo: 'JP', 도쿄: 'JP', osaka: 'JP', 오사카: 'JP', 후쿠오카: 'JP', 삿포로: 'JP', 오키나와: 'JP', 다낭: 'VN', 나트랑: 'VN', 하노이: 'VN', 호치민: 'VN', 푸꾸옥: 'VN', 방콕: 'TH', 치앙마이: 'TH', 푸켓: 'TH', 괌: 'GU', guam: 'GU', 사이판: 'MP', 싱가포르: 'SG', singapore: 'SG', 홍콩: 'HK', 대만: 'TW', 타이베이: 'TW', 세부: 'PH', 보라카이: 'PH', 발리: 'ID', 하와이: 'US', 뉴욕: 'US', 파리: 'FR', 런던: 'GB', 로마: 'IT' };
function tripScrub(s) {                                            // 메모 속 예약·티켓·여권 번호 지우기
  return String(s || '').replace(/(예약\s*번호|예약번호|PNR|티켓\s*번호|e-?ticket|ticket|여권\s*번호|스카이패스|skypass)\s*[:：]?\s*[A-Z0-9*-]{5,}/gi, '$1 (생략)').replace(/\b\d{13}\b/g, '(생략)').replace(/\b[A-Z][0-9]{7,8}\b/g, '(생략)');
}
function tripFromJson(j) {
  const t = j && (j.trip || (Array.isArray(j.items) ? j : null)); if (!t || !Array.isArray(t.items)) return null;
  return { id: t.id, title: t.title, city: t.city, country: (t.country || '').toUpperCase(), year: t.year || +(String(t.start || '').slice(0, 4)) || new Date().getFullYear(),
    items: t.items.map(it => ({ day: it.day || '', time: it.time || '', activity: tripScrub(it.activity), place: it.place || '', place_id: it.place_id || null, note: tripScrub(it.note) })),
    places: Array.isArray(j.places) ? j.places : [], base: j.base && j.base.name ? j.base : null, src: 'JSON' };
}
function tripFromGuide(d) {
  if (!d || !Array.isArray(d.itin)) return null;
  const v = d.view || {}, city = v.heroCity || v.footCity || '', year = +(String(d.start || '').slice(0, 4)) || new Date().getFullYear();
  const items = d.itin.flatMap((dd, i) => (dd.events || []).map(ev => ({ day: (d.labels || [])[i] || `DAY ${i + 1}`, time: ev[0] || '', activity: tripScrub(ev[1]), place: '', place_id: null, note: tripScrub(ev[2] || '') })));
  let cc = CITY_CC[city.toLowerCase()] || CITY_CC[city] || '';
  if (!cc && S.geoWorld) { const pts = [...(d.rest || []), ...(d.guide || []), ...(d.parking || [])].map(x => x && (x.lat != null ? [x.lng, x.lat] : null)).filter(Boolean); for (const [x, y] of pts) { const f = S.geoWorld.features.find(f => geoHit(f.geometry, +x, +y)); if (f) { cc = f.properties.cc; break; } } }
  const title = `${year} ${city} 여행`;
  return { id: d.id, title, city, country: cc, year, items, places: [], base: d.hotel ? { name: d.hotel } : null, src: '안내서 HTML' };
}
async function importTripFile(file) {
  if (!file) return; if (isRO()) return goToken();
  let r = null;
  try { await loadGeo(); const txt = await file.text();
    if (/\.json$/i.test(file.name) || /^\s*[{[]/.test(txt)) r = tripFromJson(JSON.parse(txt));
    else { const m = txt.match(/<script id="trip-data" type="application\/json">([\s\S]*?)<\/script>/); if (m) r = tripFromGuide(JSON.parse(m[1].replace(/<\\\//g, '</'))); }
  } catch (e) { console.warn(e); }
  if (!r || !r.items.length) return toast('여행 일정을 찾지 못했어요 — 준준 안내서 HTML이나 여행 JSON을 넣어주세요', 4000);
  openTripImport(r, file.name);
}
function openTripImport(r, fname) {
  const days = [...new Set(r.items.map(i => i.day))];
  const same = S.db.trips.find(t => (r.id && t.id === r.id) || (t.title && t.title === r.title && t.year === r.year));
  const ccs = [...new Set([r.country, ...Object.keys(G_COUNTRY_KO), ...Object.keys(COUNTRY_EN)].filter(Boolean))];
  const nm = s => String(s || '').replace(/\s/g, '').toLowerCase();
  const newPl = r.places.filter(x => x && x.name && !S.db.places.some(p => nm(p.name) === nm(x.name)));
  const baseHas = r.base && S.db.bases.some(b => nm(b.name) === nm(r.base.name));
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">취소</button><b>여행 가져오기</b><span></span></div><div class="vf-scroll" style="padding:16px">
    <p class="cap3">${esc(fname)} · ${esc(r.src)}</p>
    <div class="ti-f" style="margin-top:10px"><label>제목</label><input id="ti-title" value="${esc(r.title || '')}"></div>
    <div class="two" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px"><div class="ti-f"><label>도시</label><input id="ti-city" value="${esc(r.city || '')}"></div>
      <div class="ti-f"><label>나라</label><select id="ti-cc">${r.country ? '' : '<option value="">선택하세요</option>'}${ccs.map(c => `<option value="${c}"${c === r.country ? ' selected' : ''}>${esc(G_COUNTRY_KO[c] || COUNTRY_EN[c] || c)}</option>`).join('')}<option value="__">직접 입력…</option></select></div></div>
    <div class="ti-sum"><div><b class="num">${days.length}</b><span>일</span></div><div><b class="num">${r.items.length}</b><span>일정</span></div><div><b class="num">${esc(days[0] || '')}</b><span>~ ${esc(days[days.length - 1] || '')}</span></div></div>
    <div class="ti-prev">${days.slice(0, 7).map(d => `<p><b>${esc(d)}</b> ${r.items.filter(i => i.day === d).slice(0, 4).map(i => esc(i.activity)).join(' · ')}${r.items.filter(i => i.day === d).length > 4 ? ' …' : ''}</p>`).join('')}</div>
    ${newPl.length ? `<label class="ti-chk"><input type="checkbox" id="ti-places" checked> 장소 ${newPl.length}곳 새로 등록 (일정과 연결)</label>` : ''}
    ${r.base && !baseHas ? `<label class="ti-chk"><input type="checkbox" id="ti-base" ${r.base.lat != null ? 'checked' : ''}> 숙소 「${esc(r.base.name)}」 거점으로 추가${r.base.lat == null ? ' (좌표 없음 · 나중에 위치 지정)' : ''}</label>` : ''}
    ${same ? `<label class="ti-chk warn"><input type="checkbox" id="ti-replace" checked> 같은 여행 「${esc(same.title || tripCity(same))}」이 있어요 — 일정 덮어쓰기 (끄면 새 여행으로 추가)</label>` : ''}
    <p class="cap3" style="margin-top:12px">일정·메모·도시·숙소 이름만 가져옵니다. 여권·항공권·예약번호 같은 개인정보는 가져오지 않고, 메모 속 번호도 지웁니다.</p>
    </div><div class="vf-foot"><button class="btn-pri" data-act="tiok">여행에 추가</button></div></div>`);
  $('#ti-cc').onchange = e => { if (e.target.value === '__') { const c = (prompt('나라 코드 2자리 (예: AU, JP)') || '').trim().toUpperCase(); if (c) { e.target.insertAdjacentHTML('afterbegin', `<option value="${esc(c)}" selected>${esc(c)}</option>`); e.target.value = c; } } };
  $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'back') return closeSheet();
    if (b.dataset.act !== 'tiok') return;
    const cc = $('#ti-cc').value; if (!cc || cc === '__') return toast('나라를 골라주세요');
    const city = $('#ti-city').value.trim(), title = $('#ti-title').value.trim() || `${r.year} ${city} 여행`;
    const idMap = {};
    if ($('#ti-places')?.checked) for (const x of r.places) { if (!x || !x.name) continue; const ex = S.db.places.find(p => nm(p.name) === nm(x.name)); if (ex) { idMap[x.id] = ex.id; continue; }
      const np = { id: uid('p'), type: x.type === 'restaurant' ? 'restaurant' : 'spot', country: cc, region: nm(city) || 'c:', name: x.name, lat: typeof x.lat === 'number' ? x.lat : null, lng: typeof x.lng === 'number' ? x.lng : null, address: x.addr || x.address || null, tags: [], visitLog: [], visits: 0, wish: false };
      S.db.places.push(np); idMap[x.id] = np.id; }
    else for (const x of r.places) { const ex = x && S.db.places.find(p => nm(p.name) === nm(x.name)); if (ex) idMap[x.id] = ex.id; }
    const items = r.items.map(i => ({ ...i, place_id: i.place_id && idMap[i.place_id] ? idMap[i.place_id] : null, place: i.place || (i.place_id && (r.places.find(x => x.id === i.place_id) || {}).name) || '' }));
    if ($('#ti-base')?.checked && r.base) S.db.bases.push({ id: uid('b'), name: r.base.name, country: cc, lat: typeof r.base.lat === 'number' ? r.base.lat : null, lng: typeof r.base.lng === 'number' ? r.base.lng : null, note: r.base.addr || '' });
    let t = $('#ti-replace')?.checked ? same : null;
    if (t) Object.assign(t, { title, city, country: cc, year: r.year, items });
    else { t = { id: uid('t'), title, city, country: cc, year: r.year, items }; S.db.trips.push(t); }
    markDirty(); closeSheet(); S.trip = t; S.tripDay = 0; showView('trips'); renderTrips(); toast(`여행 추가 · ${tripCity(t)} 일정 ${items.length}개`);
  };
}
function bindTripDrop() {                                          // 여행 탭에 파일을 끌어다 놓으면 가져오기
  const hasFile = e => [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragover', e => { if (S.view !== 'trips' || !hasFile(e)) return; e.preventDefault(); document.body.classList.add('trip-drop'); });
  document.addEventListener('dragleave', e => { if (e.target === document.documentElement || !e.relatedTarget) document.body.classList.remove('trip-drop'); });
  document.addEventListener('drop', e => { if (S.view !== 'trips' || !hasFile(e)) return; e.preventDefault(); document.body.classList.remove('trip-drop'); importTripFile(e.dataTransfer.files[0]); });
}
/* ---------------- 살았던 곳 (지도 ⌂ 핀 · 이사 경로) ---------------- */
function livedSorted() { return (S.db.lived || []).slice().sort((a, b) => (+a.from || 0) - (+b.from || 0)); }
function livedYears(h) { return h.from || h.to ? `${h.from || '?'}~${h.to || '현재'}` : ''; }
async function addrSearch(q, cc) {                                  // 주소·건물명 → 좌표 (국내: 카카오 주소 → 키워드 → OSM)
  q = (q || '').trim(); if (!q) return [];
  if (cc === 'KR') { await loadKakao(); if (window.kakao?.maps?.services?.Geocoder) { const r = await new Promise(res => new kakao.maps.services.Geocoder().addressSearch(q, (d, st) => res(st === kakao.maps.services.Status.OK ? d : []))); if (r.length) return r.slice(0, 6).map(d => ({ name: d.address_name, lat: +d.y, lng: +d.x, address: d.road_address?.address_name || d.address_name, src: '카카오 주소' })); } }
  let r = await osmSearch(q, cc);                                    // 해외: OSM(나라 지정) → 나라 이름 붙여서 → 전 세계
  if (!r.length) r = await osmSearch(`${q}, ${regionEn(cc)}`, ''); if (!r.length) r = await osmSearch(q, '');
  if (!r.length && googleKey()) r = await googleSearch(`${q} ${regionEn(cc)}`, null);
  return r;
}
function openLivedList() {
  const L0 = livedSorted();
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">닫기</button><b>살았던 곳</b><span></span></div><div class="vf-scroll" style="padding:16px">
    <p class="cap3">지도에 ⌂ 핀과 기간이 표시되고, 살았던 순서대로 이사 경로가 이어집니다</p>
    <div class="lv-list">${L0.map(h => `<button class="lv-row" data-lv="${h.id}"><span class="lv-ico"${(h.photos || []).length ? ` style="background:center/cover url('${photoUrl(h.photos[0].path)}')"` : ''}>${(h.photos || []).length ? '' : '⌂'}</span><span class="m"><b>${esc(h.name || '집')}</b><small>${esc([livedYears(h), (h.photos || []).length ? `사진 ${h.photos.length}장` : '', h.address].filter(Boolean).join(' · '))}</small></span><i>›</i></button>`).join('') || '<div class="help">아직 없어요 — 아래에서 추가하세요</div>'}</div>
    <button class="btn-line rw" data-act="lvadd" style="margin-top:12px;width:100%">＋ 살았던 곳 추가</button></div></div>`);
  $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.act === 'back') { closeSheet(); return drawTravelCard(); } if (b.dataset.act === 'lvadd') return isRO() ? goToken() : openLivedForm(); if (b.dataset.lv) return isRO() ? goToken() : openLivedForm((S.db.lived || []).find(x => x.id === b.dataset.lv)); };
}
function lvUntag(h) { return (h?.photos || []).filter(x => !(x.who || []).length); }
function lvPre(h) {   /* 11/06 항상: 그때 함께 산 우리 가족 미리 선택 (새로 올리는 사진도 성장 앨범에) */ const by = (S.db.meta.family || {}).birthYear || {}, end = h.to || new Date().getFullYear(); return coreFamily().filter(n => !by[n] || by[n] <= end); }   /* 사람 안 고른 사진이 있으면 그때 함께 산 우리 가족 미리 선택 */
async function openLivedForm(h) {
  await loadGeo(); const st = { ...(h || { country: 'KR' }) };
  const all = (S.geoWorld?.features || []).map(f => [f.properties.cc, f.properties.n]).filter(([c]) => c && c.length === 2).sort((a, b) => a[1].localeCompare(b[1], 'ko'));
  const top = ['KR', ...Object.keys(G_COUNTRY_KO).filter(c => c !== 'KR')], koName = c => G_COUNTRY_KO[c] || (all.find(x => x[0] === c) || [])[1] || c;
  const yr = new Date().getFullYear();
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">취소</button><b>${h ? '살았던 곳 수정' : '살았던 곳 추가'}</b><button class="lnk pri" data-act="lvsave">저장</button></div><div class="vf-scroll" style="padding:16px">
    <div class="ti-f"><label>이름</label><input id="lv-name" placeholder="예: 신혼집 · 하준이 태어난 집 · 시드니 주재원 시절" value="${esc(st.name || '')}"></div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="ti-f"><label>나라</label><select id="lv-cc"><optgroup label="자주">${top.map(c => `<option value="${c}"${c === st.country ? ' selected' : ''}>${esc(koName(c))}</option>`).join('')}</optgroup><optgroup label="전체 (가나다)">${all.filter(([c]) => !top.includes(c)).map(([c, n]) => `<option value="${c}"${c === st.country ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup></select></div>
      <div class="ti-f"><label>살기 시작 (년)</label><input id="lv-from" type="number" min="1950" max="${yr}" placeholder="2012" value="${esc(st.from || '')}"></div>
      <div class="ti-f"><label>떠난 해 (비우면 현재)</label><input id="lv-to" type="number" min="1950" max="${yr}" placeholder="2018" value="${esc(st.to || '')}"></div></div>
    <div class="ti-f" style="margin-top:10px"><label>주소 또는 아파트·동네 이름</label><div style="display:flex;gap:8px"><input id="lv-q" placeholder="예: 부산 해운대구 우동 · 송파 헬리오시티" value="${esc(st.address || '')}"><button class="btn-line" data-act="lvfind" style="flex:none;padding:0 14px">검색</button></div></div>
    <div id="lv-hits" class="lv-hits"></div>
    <div id="lv-map" class="lv-map"></div>
    <p class="cap3" id="lv-pos" style="margin-top:8px">${st.lat != null ? `위치 지정됨 · ${(+st.lat).toFixed(4)}, ${(+st.lng).toFixed(4)}` : '검색 결과를 고르거나, 지도를 직접 눌러 위치를 정하세요'}</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px"><div class="ti-f"><label>✈ 올 때 경유 <small class="cap3">(해외 집 · 비우면 직항)</small></label><input id="lv-via-in" list="ap-list" autocomplete="off" value="${esc(viaTxt(st.viaIn))}" placeholder="예: 이스탄불 IST"></div>
      <div class="ti-f"><label>✈ 떠날 때 경유</label><input id="lv-via-out" list="ap-list" autocomplete="off" value="${esc(viaTxt(st.viaOut))}" placeholder="예: 두바이 DXB"></div>${apDatalist()}</div>
    <div class="vsec" style="margin-top:14px"><h4>그 집에서의 사진 <span class="cap3">촬영일 자동 · 장수 제한 없음</span></h4>
      <div class="lv-phs" id="lv-phs"></div><button type="button" class="btn-line" data-act="lvpick" style="width:100%;margin-top:8px">＋ 사진 올리기</button><input type="file" id="lv-file" accept="image/*" multiple hidden>
      <div class="lv-gr"><span class="cap3">누구 사진인가요 (선택)${lvUntag(h).length ? ` · <b style="color:var(--warning)">사람 안 고른 사진 ${lvUntag(h).length}장 있음 → 고르고 저장하면 함께 지정</b>` : ''}</span><div class="chips" id="lv-who">${familyNames().map(n => `<button type="button" class="chip${lvPre(h).includes(n) ? ' on' : ''}" data-lw="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      <label class="ti-chk"><input type="checkbox" id="lv-togr" checked> 고른 사람의 🌱 성장 앨범에도 넣기 <span class="cap3">(사진 날짜에 태어난 사람만)</span></label></div></div>
    <p class="cap3" style="margin-top:12px">⚠ 저장소가 공개라 주소가 보일 수 있어요. 동·아파트 이름 정도로만 넣는 것을 권장합니다</p>
    ${h ? '<button class="btn-line" data-act="lvdel" style="margin-top:16px;color:var(--danger)">삭제</button>' : ''}</div></div>`);
  $('#lv-q').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('[data-act=lvfind]').click(); } };
  st.photos = (st.photos || []).slice(); const newPh = [], lwho = new Set(lvPre(h));   // 사진: 기존(path) + 새로 고른 것(b64)
  const drawPh = () => { $('#lv-phs').innerHTML = [...st.photos.map((x, i) => `<div class="lv-ph" style="background-image:url('${photoUrl(x.path)}')"><small>${esc((x.date || '').slice(0, 7).replace('-', '.'))}</small><button type="button" data-lvrm="o${i}">✕</button></div>`), ...newPh.map((x, i) => `<div class="lv-ph new" style="background-image:url('${x.url}')"><small>${esc((x.date || '').slice(0, 7).replace('-', '.'))}</small><button type="button" data-lvrm="n${i}">✕</button></div>`)].join(''); };
  drawPh();
  $('#lv-file').onchange = async e => { for (const f of [...e.target.files]) { try { const ex = exifDate(await f.slice(0, 256 * 1024).arrayBuffer()); const b64 = await resizeImage(f); const lm0 = f.lastModified ? new Date(f.lastModified) : null;
      newPh.push({ b64, url: 'data:image/jpeg;base64,' + b64, date: ex || (lm0 ? lm0.toISOString().slice(0, 10) : null) }); } catch { toast('사진을 읽지 못했습니다'); } } drawPh(); e.target.value = ''; };
  let lm = null, mk = null;                                          // 지도에서 직접 찍기
  try { lm = L.map('lv-map', { attributionControl: false, zoomControl: true }); L.tileLayer(tileUrl(), { maxZoom: 18 }).addTo(lm);
    const c0 = st.lat != null ? [st.lat, st.lng] : (() => { const g = geoCenter(st.country || 'KR'); return g ? [g.lat, g.lng] : [36.3, 127.8]; })(); lm.setView(c0, st.lat != null ? 14 : st.country === 'KR' ? 6 : 5);
    const put = (ll, z) => { if (mk) mk.setLatLng(ll); else mk = L.marker(ll, { icon: L.divIcon({ className: 'tm-lvm', iconSize: [30, 30], iconAnchor: [15, 15], html: '<span>⌂</span>' }) }).addTo(lm); if (z) lm.setView(ll, z); };
    if (st.lat != null) put([st.lat, st.lng]);
    lm.on('click', e => { Object.assign(st, { lat: +e.latlng.lat.toFixed(5), lng: +e.latlng.lng.toFixed(5) }); if (!st.address) st.address = $('#lv-q').value.trim() || null; put(e.latlng); $('#lv-pos').textContent = `지도에서 지정 · ${st.lat.toFixed(4)}, ${st.lng.toFixed(4)}`; });
    S.lvPut = put; setTimeout(() => lm.invalidateSize(), 120);
    $('#lv-cc').onchange = e => { const g = geoCenter(e.target.value); if (g && st.lat == null) lm.setView([g.lat, g.lng], e.target.value === 'KR' ? 6 : 5); };
  } catch (e) { console.warn(e); }
  $('#sheet-inner').onclick = async e => { const b = e.target.closest('button'); if (!b) return; const act = b.dataset.act;
    if (act === 'back') return openLivedList();
    if (act === 'lvpick') return $('#lv-file').click();
    if (b.dataset.lw) { lwho.has(b.dataset.lw) ? lwho.delete(b.dataset.lw) : lwho.add(b.dataset.lw); b.classList.toggle('on'); return; }
    if (b.dataset.lvrm) { const k = b.dataset.lvrm; if (k[0] === 'o') st.photos.splice(+k.slice(1), 1); else newPh.splice(+k.slice(1), 1); return drawPh(); }
    if (act === 'lvfind') { const box = $('#lv-hits'); box.innerHTML = '<div class="help">찾는 중…</div>'; const hits = await addrSearch($('#lv-q').value, $('#lv-cc').value); S.lvHits = hits;
      box.innerHTML = hits.length ? hits.map((x, i) => `<button class="lv-hit" data-hit="${i}"><b>${esc(x.name)}</b><small>${esc(x.address || '')} · ${esc(x.src || '')}</small></button>`).join('') : '<div class="help">못 찾았어요 — 동·구 이름으로 다시 검색해 보세요</div>'; return; }
    if (b.dataset.hit != null) { const x = S.lvHits[+b.dataset.hit]; Object.assign(st, { lat: x.lat, lng: x.lng, address: x.address || x.name }); $('#lv-pos').textContent = `위치 지정됨 · ${x.name}`; S.lvPut?.([x.lat, x.lng], 15); $$('.lv-hit').forEach(y => y.classList.toggle('on', y === b)); return; }
    if (act === 'lvdel') { if (!b.dataset.c) { b.dataset.c = 1; b.textContent = '정말 삭제?'; return; } S.db.lived = (S.db.lived || []).filter(x => x.id !== h.id); markDirty(); toast('삭제'); return openLivedList(); }
    if (act === 'lvsave') {
      if (st.lat == null) return toast('주소를 검색하거나 지도를 눌러 위치를 정해주세요');
      const it = { id: st.id || uid('h'), name: niceName($('#lv-name').value) || '우리 집', country: $('#lv-cc').value, from: +$('#lv-from').value || null, to: +$('#lv-to').value || null, address: st.address || null, lat: st.lat, lng: st.lng, photos: st.photos };
      { const a = viaParse($('#lv-via-in')?.value), c = viaParse($('#lv-via-out')?.value); if (a.ok.length) it.viaIn = a.ok; if (c.ok.length) it.viaOut = c.ok; if (a.bad.length || c.bad.length) toast(`모르는 공항: ${[...a.bad, ...c.bad].join(', ')} — 공항 코드(예: IST)로`, 4000); }   /* 11/07 경유 */
      if (newPh.length) { b.disabled = true; const toGr = $('#lv-togr')?.checked && lwho.size;
        const up = await uploadPhotos(newPh, `lived/${it.id}`, { who: [...lwho], toGrowth: !!toGr, memo: it.name, onStep: (i, n) => { b.textContent = `사진 ${i}/${n}`; } });   // 커밋 1번
        it.photos.push(...up);
        it.photos.sort((a, c) => (a.date || '').localeCompare(c.date || '')); }
      let nTag = 0; if (lwho.size) { const by = (S.db.meta.family || {}).birthYear || {}; S.db.growth ||= []; const inGr = new Set(S.db.growth.map(g => g.photo));   /* 11/06 사람 안 고른 기존 사진 → 고른 사람(그 날짜에 태어난 사람만) + 성장 앨범 */
        for (const x of it.photos) { if ((x.who || []).length) continue; const y = +(x.date || '').slice(0, 4); const w = [...lwho].filter(n => !by[n] || !y || by[n] <= y); if (!w.length) continue; x.who = w; nTag++;
          if ($('#lv-togr')?.checked && !inGr.has(x.path)) { S.db.growth.push({ id: uid('g'), who: w, date: x.date || null, photo: x.path, memo: it.name }); inGr.add(x.path); } } }
      S.db.lived ||= []; const i = S.db.lived.findIndex(x => x.id === it.id); if (i >= 0) S.db.lived[i] = it; else S.db.lived.push(it);
      markDirty(); toast(nTag ? `살았던 곳 저장 · 사진 ${nTag}장 사람 지정${$('#lv-togr')?.checked ? '·성장 앨범 추가' : ''}` : '살았던 곳 저장', 3500); return openLivedList(); }
  };
}

/* ---------------- 성장 앨범 (사람별 · 연도별 · 연도순 재생) ---------------- */
function exifDate(buf) {                                          // JPEG EXIF 촬영일(DateTimeOriginal) → 'YYYY-MM-DD'
  try { const v = new DataView(buf); if (v.getUint16(0) !== 0xFFD8) return null; let o = 2;
    while (o < v.byteLength - 4) { const mk = v.getUint16(o), len = v.getUint16(o + 2);
      if (mk === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) { const t = o + 10, le = v.getUint16(t) === 0x4949, g16 = p => v.getUint16(p, le), g32 = p => v.getUint32(p, le);
        const read = (ifd, want) => { const n = g16(t + ifd); for (let i = 0; i < n; i++) { const e = t + ifd + 2 + i * 12, tag = g16(e); if (want.includes(tag)) return { tag, off: g32(e + 8), cnt: g32(e + 4) }; } return null; };
        const ex = read(g32(t + 4), [0x8769]); let d = ex && read(ex.off, [0x9003, 0x9004]); if (!d) d = read(g32(t + 4), [0x0132]);
        if (d) { let s = ''; for (let i = 0; i < 10; i++) s += String.fromCharCode(v.getUint8(t + d.off + i)); const m = s.match(/^(\d{4}):(\d{2}):(\d{2})/); if (m && m[1] > '1900') return `${m[1]}-${m[2]}-${m[3]}`; }
        return null; }
      if ((mk & 0xFF00) !== 0xFF00) break; o += 2 + len; } } catch {} return null;
}
function growthAge(name, date) { const by = ((S.db.meta.family || {}).birthYear || {})[name]; if (!by || !date) return ''; const a = +date.slice(0, 4) - by; return a >= 0 ? `${a + 1}살` : ''; }   // 한국식 나이(연 기준) — 생년만 저장
function growthEntsAll(who) { return (S.db.growth || []).filter(g => !who || (g.who || []).includes(who)).slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')); }
/* 11/07 성장 앨범 보기 필터 — 사람별 연도·여행 체크 · 해제 = 숨김 (사진·메모·♡💬 그대로) · meta.growthView[사람 | '_all'] = { hideY[], hideT[], incT[] } */
const gvKey = who => who || '_all';
function gvOf(who) { const m = (S.db.meta.growthView ||= {}); return m[gvKey(who)] ||= { hideY: [], hideT: [], incT: [] }; }
function grSrcAll() {                                                // 사진 → 묶음 (여행 · 장소 · 살았던 곳 · 직접 올림)
  if (S._grSrc && S._grSrc.n === S.db.places.length + S.db.trips.length + (S.db.lived || []).length && S._grSrc.at > Date.now() - 3000) return S._grSrc.m;
  const m = new Map(), put = (ph, k, d) => { if (ph && !m.has(ph)) m.set(ph, { k, d }); };
  for (const t of S.db.trips) for (const x of t.photos || []) put(x.path, 't:' + t.id, x.date);
  for (const p of S.db.places) for (const v of p.visitLog || []) for (const ph of (v.photos && v.photos.length ? v.photos : v.photo ? [v.photo] : [])) put(ph, v.trip ? 't:' + v.trip : 'p:' + p.id, v.date);
  for (const l of S.db.lived || []) for (const x of l.photos || []) put(x.path, 'l:' + l.id, x.date);
  S._grSrc = { m, n: S.db.places.length + S.db.trips.length + (S.db.lived || []).length, at: Date.now() }; return m;
}
const grGroup = g => grSrcAll().get(g.photo)?.k || 'up';
function grGroupName(k) {
  if (k === 'up') return '직접 올린 사진'; const [ty, id] = [k.slice(0, 1), k.slice(2)];
  if (ty === 't') { const t = S.db.trips.find(x => x.id === id); return t ? `${t.year || ''} ${tripName(t)}`.trim() : '여행'; }
  if (ty === 'p') { const p = placeById(id); return p ? p.name : '장소'; }
  if (ty === 'l') { const l = (S.db.lived || []).find(x => x.id === id); return l ? '⌂ ' + l.name : '살았던 곳'; } return k;
}
function growthEnts(who) {                                           // 보이는 성장 사진 (필터 적용)
  const v = gvOf(who), hy = new Set(v.hideY), ht = new Set(v.hideT);
  return growthEntsAll(who).filter(g => !hy.has((g.date || '').slice(0, 4) || '?') && !ht.has(grGroup(g)));
}
function grIncApply(who) {                                           // 「포함」 체크한 여행 → 나중에 추가된 사진도 자동으로 (사람 = 그 앨범 사람 · 전체면 기본 4명)
  const v = gvOf(who); if (!v.incT.length || isRO()) return 0; const have = new Set((S.db.growth || []).filter(g => !who || (g.who || []).includes(who)).map(g => g.photo)); let n = 0;
  for (const [ph, x] of grSrcAll()) if (v.incT.includes(x.k) && !have.has(ph) && !/^local:/.test(ph)) {
    const g = (S.db.growth ||= []).find(y => y.photo === ph), people = who ? [who] : coreFamily();
    if (g) g.who = [...new Set([...(g.who || []), ...people])]; else S.db.growth.push({ id: uid('g'), who: people, date: x.d || null, photo: ph, memo: null }); n++; }
  if (n) markDirty(); return n;
}
function openGrowthFilter(who, back) {                               // 11/07 [필터] 창 — 연도 · 여행·장소 체크
  const v = gvOf(who), all = growthEntsAll(who), src = grSrcAll();
  const ys = {}; all.forEach(g => { const y = (g.date || '').slice(0, 4) || '?'; ys[y] = (ys[y] || 0) + 1; });
  const gs = {}; all.forEach(g => { const k = grGroup(g); gs[k] = (gs[k] || 0) + 1; });
  const tot = {}; for (const [, x] of src) tot[x.k] = (tot[x.k] || 0) + 1;
  const cand = Object.keys(tot).filter(k => k.startsWith('t:') && !gs[k]).sort((a, b) => grGroupName(b).localeCompare(grGroupName(a)));   // 아직 앨범에 없는 여행
  const ord = k => k === 'up' ? '0000' : grGroupName(k);
  document.querySelector('.gy-pop')?.remove(); const el = document.createElement('div'); el.className = 'gy-pop'; document.body.appendChild(el);
  const draw = () => { const hy = new Set(v.hideY), ht = new Set(v.hideT), vis = growthEnts(who).length;
    el.innerHTML = `<div class="gy-box gf-box" role="dialog" aria-label="성장 앨범 필터"><b>성장 앨범 보기 · ${esc(who || '전체')}</b><p class="cap3">보이는 사진 ${vis}/${all.length}장 · 체크 해제 = 숨김 (사진·메모·♡💬 그대로, 다시 체크하면 돌아옴)</p>
      <h4>연도</h4><div class="gf-chips">${Object.keys(ys).sort().map(y => `<button type="button" class="${hy.has(y) ? '' : 'on'}" data-gfy="${esc(y)}">${hy.has(y) ? '☐' : '☑'} ${esc(y === '?' ? '날짜 없음' : y)} <small>${ys[y]}</small></button>`).join('')}</div>
      <h4>여행·장소</h4><div class="gf-list">${Object.keys(gs).sort((a, b) => ord(b).localeCompare(ord(a))).map(k => `<button type="button" class="${ht.has(k) ? '' : 'on'}" data-gft="${esc(k)}"><span>${ht.has(k) ? '☐' : '☑'}</span><b>${esc(grGroupName(k))}</b><small>${gs[k]}장${tot[k] && tot[k] > gs[k] && k !== 'up' ? ` / 전체 ${tot[k]}` : ''}${v.incT.includes(k) ? ' · 자동 포함' : ''}</small></button>`).join('')}</div>
      ${cand.length && !isRO() ? `<h4>앨범에 없는 여행 <small class="cap3">체크하면 그 여행 사진이 들어와요 (${esc(who || coreFamily().join('·'))}) · 나중에 추가한 사진도 자동</small></h4><div class="gf-list">${cand.map(k => `<button type="button" data-gfa="${esc(k)}"><span>☐</span><b>${esc(grGroupName(k))}</b><small>사진 ${tot[k]}장</small></button>`).join('')}</div>` : ''}
      <div class="gy-btns">${v.hideY.length || v.hideT.length ? '<button type="button" data-gfr="1">모두 보이기</button>' : ''}<button type="button" class="pri" data-gfx="1">완료</button></div></div>`; };
  draw();
  const close = () => { el.remove(); document.removeEventListener('keydown', key, true); back?.(); }, key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', key, true);
  el.onclick = e => { const b = e.target.closest('button'); if (e.target === el) return close(); if (!b) return;
    const tog = (arr, x) => { const i = arr.indexOf(x); i < 0 ? arr.push(x) : arr.splice(i, 1); };
    if (b.dataset.gfy) { tog(v.hideY, b.dataset.gfy); markDirty(); return draw(); }
    if (b.dataset.gft) { const k = b.dataset.gft; tog(v.hideT, k); if (v.hideT.includes(k)) v.incT = v.incT.filter(x => x !== k); markDirty(); return draw(); }
    if (b.dataset.gfa) { if (isRO()) return goToken(); const k = b.dataset.gfa; if (!v.incT.includes(k)) v.incT.push(k); v.hideT = v.hideT.filter(x => x !== k); const n = grIncApply(who); markDirty(); toast(`🌱 ${grGroupName(k)} · ${n}장 넣었어요`); const nk = growthEntsAll(who); nk.forEach(g => { const kk = grGroup(g); gs[kk] = gs[kk] || 0; }); Object.keys(gs).forEach(x => delete gs[x]); nk.forEach(g => { const kk = grGroup(g); gs[kk] = (gs[kk] || 0) + 1; }); cand.splice(cand.indexOf(k), 1); return draw(); }
    if (b.dataset.gfr) { v.hideY = []; v.hideT = []; markDirty(); return draw(); }
    if (b.dataset.gfx) return close(); };
}
function grSb() { return !!LS.get('grSb', false); }
function growthScrap(list, years, who, by, fam) {   /* 11/06 성장 앨범 스크랩북: 연도마다 한 장 · 폴라로이드 · 손글씨 날짜 · 나이 스탬프 */
  const ROT = [-3, 2.5, -1.5, 3.5, -2.5, 1.5, -3.5, 2];
  return `<div class="gsb">${years.map(y => { const ys = list.filter(g => ((g.date || '').slice(0, 4) || '날짜 없음') === y);
    const ages = y === '날짜 없음' ? [] : (who ? [who] : fam).filter(n => by[n] && +y >= by[n]).map(n => `${n} ${+y - by[n] + 1}살`);
    return `<article class="sb-page gsb-page"><div class="sb-top"><span class="sb-date num">${ys.length}장</span><img class="sb-stamp" src="${asset('assets/mark-stamp.png')}" alt=""></div>
      <h2 class="sb-title hand">${esc(y)}${y !== '날짜 없음' ? '년' : ''}</h2>${ages.length ? `<div class="gsb-ages">${ages.map(a => `<span class="sb-sticker hand">${esc(a)}</span>`).join('')}</div>` : ''}
      <div class="sb-photos many gsb-photos">${ys.map((g, k) => { const so = socOf('g:' + g.id), nl = so.filter(x => x.k === 'l').length, nc = so.filter(x => x.k === 'c').length;
        return `<button class="sb-pol" data-gr="${g.id}" style="--r:${ROT[k % 8]}deg"><span class="tape"></span><img src="${photoUrl(g.photo)}" alt="" loading="lazy"><small class="hand">${esc((g.date || '').slice(5).replace('-', '.'))}${g.memo ? ' ' + esc(g.memo) : ''}</small>${nl || nc ? `<i class="gsb-soc">${nl ? '♥' + nl : ''}${nc ? ' 💬' + nc : ''}</i>` : ''}</button>`; }).join('')}</div></article>`; }).join('')}</div>`;
}
function growthHtml(who) {
  const fam = familyNames(), list = growthEnts(who), years = [...new Set(list.map(g => (g.date || '').slice(0, 4) || '날짜 없음'))];
  const by = (S.db.meta.family || {}).birthYear || {};
  return `<div class="gr-hd"><div class="gr-people">${['', ...fam].map(n => `<button class="chip${(who || '') === n ? ' on' : ''}" data-grwho="${esc(n)}">${n ? esc(n) + (by[n] ? ` <small>${by[n]}</small>` : '') : '전체'}</button>`).join('')}</div>
      <div class="gr-acts"><div class="seg gr-view"><button data-grv="0" class="${grSb() ? '' : 'on'}">▦ 모아보기</button><button data-grv="1" class="${grSb() ? 'on' : ''}">📒 스크랩북</button></div><button class="btn-pri rw" data-act="grup">＋ 사진 올리기</button><button class="btn-line" data-act="grplay" ${list.length ? '' : 'disabled'}>▶ 연도순 재생</button><button class="btn-line${gvOf(who).hideY.length || gvOf(who).hideT.length ? ' on' : ''}" data-act="grfilter">☑ 연도·여행${(() => { const h = growthEntsAll(who).length - list.length; return h ? ` <small>숨김 ${h}</small>` : ''; })()}</button><button class="btn-line" data-act="grmusic" title="재생 음악">♪ ${esc(musicLabel())}</button><button class="btn-line rw" data-act="grbirth" title="나이 표시용 · 생년만 저장">생년 설정</button></div></div>
    ${(S.db.lived || []).filter(l => lvUntag(l).length).map(l => `<div class="gr-todo"><span>📷 <b>${esc(l.name)}</b> 사진 ${lvUntag(l).length}장이 아직 사람이 안 정해져서 성장 앨범에 없어요</span><button class="btn-pri rw" data-grlv="${esc(l.id)}">사람 정하고 넣기 ›</button></div>`).join('')}
    ${list.length && grSb() ? growthScrap(list, years, who, by, fam) : list.length ? years.map(y => { const ys = list.filter(g => ((g.date || '').slice(0, 4) || '날짜 없음') === y);
      return `<section class="gr-year"><div class="gr-band"><b class="serif">${y}</b><span>${who && growthAge(who, ys[0].date) ? esc(who + ' · ' + growthAge(who, ys[0].date)) : !who ? fam.filter(n => by[n] && y !== '날짜 없음' && +y >= by[n]).map(n => `${n} ${+y - by[n] + 1}살`).join(' · ') : ''}</span><small>${ys.length}장</small></div>
        <div class="gr-grid">${ys.map(g => `<button class="gr-ph" data-gr="${g.id}" style="background-image:url('${photoUrl(g.photo)}')">${g.date && (g.who || []).some(n => by[n] && +g.date.slice(0, 4) < by[n]) ? '<i class="gr-warn" title="태그한 사람이 태어나기 전 날짜예요">날짜 확인</i>' : ''}<span>${esc((g.date || '').slice(5).replace('-', '.'))}${!who && (g.who || []).length ? ' · ' + esc(g.who.join('·')) : ''}</span></button>`).join('')}</div></section>`; }).join('')
      : `<div class="empty11"><img src="${asset('assets/mark-stamp.png')}" alt=""><b>성장 앨범이 비어 있어요</b><p class="cap">「＋ 사진 올리기」로 아이·가족 사진을 넣으면 연도별로 쌓입니다. 방문 기록 사진은 크게 보기에서 「🌱 성장 앨범」으로 바로 넣을 수 있어요</p></div>`}`;
}
function openGrowthUpload(who0) {
  const fam = familyNames(); const st = { who: new Set(who0 ? [who0] : []), items: [] };
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">취소</button><b>성장 앨범에 올리기</b><button class="lnk pri" data-act="grsave">저장</button></div><div class="vf-scroll" style="padding:16px">
    <div class="vsec"><h4>누구 사진인가요 <span class="cap3">여러 명 선택 가능</span></h4><div class="chips" id="gr-who">${fam.map(n => `<button type="button" class="chip${st.who.has(n) ? ' on' : ''}" data-w="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>
    <div class="vsec"><h4>사진 <span class="cap3">촬영일은 사진 정보에서 자동 · 없으면 직접 입력</span></h4><div id="gr-items" class="gr-items"></div><button type="button" class="btn-line" data-act="grpick" style="width:100%;margin-top:8px">사진 고르기</button><input type="file" id="gr-file" accept="image/*" multiple hidden></div>
    <div class="vsec"><h4>한 줄 메모 <span class="cap3">선택 · 모든 사진에 적용</span></h4><input id="gr-memo" class="vmemo" style="min-height:0;height:40px" placeholder="예: 첫 자전거"></div></div>
    <div class="vf-foot"><button class="btn-pri" data-act="grsave">성장 앨범에 저장</button></div></div>`);
  const draw = () => { $('#gr-items').innerHTML = st.items.map((x, i) => `<div class="gr-it"><span style="background-image:url('${x.url}')"></span><input type="date" value="${x.date || ''}" data-gd="${i}" max="${today()}"><small>${x.exif ? '사진 정보' : '직접 입력'}</small><button type="button" data-grm="${i}">✕</button></div>`).join(''); };
  $('#gr-file').onchange = async e => { const fs = [...e.target.files]; let k = 0; for (const f of fs) { k++; $('#gr-items').dataset.busy = `사진 읽는 중 ${k}/${fs.length}`;
      try { const ex = exifDate(await f.slice(0, 256 * 1024).arrayBuffer()); const b64 = await resizeImage(f); const lm = f.lastModified ? new Date(f.lastModified) : null;
        st.items.push({ b64, url: 'data:image/jpeg;base64,' + b64, date: ex || (lm ? `${lm.getFullYear()}-${String(lm.getMonth() + 1).padStart(2, '0')}-${String(lm.getDate()).padStart(2, '0')}` : ''), exif: !!ex }); } catch { toast('사진을 읽지 못했습니다'); } }
    delete $('#gr-items').dataset.busy; draw(); e.target.value = ''; };
  $('#sheet-inner').oninput = e => { if (e.target.dataset.gd != null) st.items[+e.target.dataset.gd].date = e.target.value; };
  $('#sheet-inner').onclick = async e => { const b = e.target.closest('button'); if (!b) return; const act = b.dataset.act;
    if (act === 'back') { closeSheet(); return; }
    if (act === 'grpick') return $('#gr-file').click();
    if (b.dataset.w) { st.who.has(b.dataset.w) ? st.who.delete(b.dataset.w) : st.who.add(b.dataset.w); b.classList.toggle('on'); return; }
    if (b.dataset.grm != null) { st.items.splice(+b.dataset.grm, 1); draw(); return; }
    if (act === 'grsave') {
      if (!st.who.size) return toast('누구 사진인지 골라주세요'); if (!st.items.length) return toast('사진을 골라주세요');
      $$('[data-act=grsave]').forEach(x => { x.disabled = true; }); const memo = $('#gr-memo').value.trim() || null; let n = 0;
      S.db.growth ||= [];
      await uploadPhotos(st.items, 'growth', { who: [...st.who], toGrowth: true, memo, dirOf: x => 'growth/' + (x.date || today()).slice(0, 4), onStep: (i, k) => { n = i; $('.vf-foot .btn-pri').textContent = `올리는 중 ${i}/${k}`; } }); n = st.items.length;   // 커밋 1번
      markDirty(); closeSheet(); toast(`성장 앨범 ${n}장 저장`); openJournal({ page: true, growth: true, gwho: st.who.size === 1 ? [...st.who][0] : '' });
    }
  };
}
function openGrowthBirth() {
  const fam = familyNames(), by = (S.db.meta.family || {}).birthYear || {};
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">취소</button><b>생년 설정</b><button class="lnk pri" data-act="bysave">저장</button></div><div class="vf-scroll" style="padding:16px">
    <p class="cap3">사진 옆에 「○살」을 표시하는 데만 씁니다 · 생일은 저장하지 않고 <b>태어난 해만</b> 저장해요</p>
    ${fam.map(n => `<div class="ti-f" style="margin-top:10px"><label>${esc(n)}</label><input type="number" min="1930" max="${new Date().getFullYear()}" data-by="${esc(n)}" placeholder="예: 2014" value="${esc(by[n] || '')}"></div>`).join('')}</div></div>`);
  $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.act === 'back') return closeSheet();
    if (b.dataset.act === 'bysave') { const o = {}; $$('[data-by]').forEach(i => { if (+i.value) o[i.dataset.by] = +i.value; }); S.db.meta.family ||= {}; S.db.meta.family.birthYear = o; markDirty(); closeSheet(); toast('생년 저장'); openJournal({ page: true, growth: true, gwho: S.gwho || '' }); } };
}
/* 11/06 성장 앨범 재생 음악 — 기본: 앱이 직접 연주하는 오르골(Web Audio, 저작권 무관) · 내 음악 파일(가족 공유, music/) · 끄기 */
function musicPref() { return S.db.meta.growthMusic || { kind: 'memory' }; }   /* 11/08 기본 = Family Memory */
function musicLabel() { const m = musicPref(); return m.kind === 'off' ? '음악 끔' : m.kind === 'file' ? (m.name || '내 음악') : m.kind === 'memory' ? 'Family Memory' : '오르골'; }
function musicBox() {   /* 잔잔한 오르골: C–Am–F–G 아르페지오 + 은은한 메아리, 16마디 반복 */
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  const ac = new AC(), out = ac.createGain(); out.gain.value = 0; out.connect(ac.destination);
  const dl = ac.createDelay(); dl.delayTime.value = .33; const fb = ac.createGain(); fb.gain.value = .28; const wet = ac.createGain(); wet.gain.value = .35; dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(out);
  const hz = n => 440 * 2 ** ((n - 69) / 12);
  const prog = [[60, 64, 67, 72], [57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67]], pat = [0, 1, 2, 3, 2, 1, 2, 3];
  const mel = [76, 74, 72, 74, 76, 76, 76, null, 74, 74, 74, null, 76, 79, 79, null];
  const note = (n, t, len, vol, type = 'sine') => { const o = ac.createOscillator(), g = ac.createGain(), o2 = ac.createOscillator(), g2 = ac.createGain(); o.type = type; o.frequency.value = hz(n); o2.type = 'sine'; o2.frequency.value = hz(n) * 4; g2.gain.value = .08;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.0008, t + len);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(out); g.connect(dl); o.start(t); o2.start(t); o.stop(t + len + .05); o2.stop(t + len + .05); };
  const beat = .3; let bar = 0, next = ac.currentTime + .1, alive = true, tm = null;
  const sched = () => { if (!alive) return; while (next < ac.currentTime + 1.2) { const ch = prog[bar % 4];
      pat.forEach((k, j) => note(ch[k], next + j * beat, 1.6, .09, 'triangle'));
      note(ch[0] - 12, next, 2.4, .07);
      const m1 = mel[(bar * 2) % mel.length], m2 = mel[(bar * 2 + 1) % mel.length];
      if (bar % 8 >= 4) { if (m1) note(m1, next, 1.2, .07); if (m2) note(m2, next + beat * 4, 1.2, .07); }
      next += beat * 8; bar++; }
    tm = setTimeout(sched, 300); };
  ac.resume?.(); sched(); out.gain.linearRampToValueAtTime(.9, ac.currentTime + 1.5);
  return { stop() { alive = false; clearTimeout(tm); try { out.gain.cancelScheduledValues(ac.currentTime); out.gain.setValueAtTime(out.gain.value, ac.currentTime); out.gain.linearRampToValueAtTime(0, ac.currentTime + .8); setTimeout(() => ac.close(), 900); } catch {} },
    mute(m) { try { out.gain.setTargetAtTime(m ? 0 : .9, ac.currentTime, .15); } catch {} } };
}
function musicStart() {
  const m = musicPref(); if (m.kind === 'off') return null;
  if ((m.kind === 'file' && m.path) || m.kind === 'memory') { const src = m.kind === 'memory' ? 'music/growth-memory.mp3' : m.path.startsWith('local:') ? LS.get('music', {})[m.path] : (/^https?:/.test(m.path) ? m.path : rawUrl(m.path)); if (src) { const a = new Audio(src); a.loop = true; a.volume = 0; a.play().catch(() => {}); let v = 0; const fi = setInterval(() => { v = Math.min(.8, v + .08); a.volume = v; if (v >= .8) clearInterval(fi); }, 120);
      return { stop() { clearInterval(fi); let w = a.volume; const fo = setInterval(() => { w = Math.max(0, w - .1); a.volume = w; if (!w) { clearInterval(fo); a.pause(); } }, 80); }, mute(x) { a.muted = x; } }; } }
  return musicBox();
}
function openGrowthMusic(back) {
  const m = musicPref(); let file = null;
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">닫기</button><b>성장 앨범 음악</b><span></span></div><div class="vf-scroll" style="padding:16px">
    <div class="mu-list">${[['memory', '🎵 Family Memory (기본)', '성장 앨범 전용 곡 · 재생 누르면 자동'], ['box', '🎹 오르골', '앱이 직접 연주하는 잔잔한 곡 · 데이터 안 씀'], ['file', '📁 내 음악', m.kind === 'file' && m.name ? m.name : 'mp3 · m4a 파일 올리기 (15MB 이하)'], ['off', '🔇 음악 끄기', '사진만 재생']].map(([k, t, d]) => `<button class="mu${m.kind === k ? ' on' : ''}" data-mu="${k}"><b>${t}</b><span>${esc(d)}</span></button>`).join('')}</div>
    <button class="btn-line" data-act="mutest" style="margin-top:12px;width:100%">▶ 미리 듣기 (5초)</button>
    <div id="mu-file" ${m.kind === 'file' ? '' : 'hidden'} style="margin-top:14px"><label class="fo-pick"><input id="mu-in" type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.wav" hidden><span class="fo-pick-b">📁 음악 파일 고르기</span><span class="fo-pick-n" id="mu-fname">${m.kind === 'file' && m.name ? esc(m.name) : '선택한 파일 없음'}</span></label>
      <p class="cap3" style="margin-top:6px">가족 모두에게 같이 적용 · 저장소 music/ 폴더에 저장 · 저작권 있는 곡은 가족끼리만 보는 용도로</p></div></div></div>`);
  const fi = $('#mu-in'); if (fi) fi.onchange = async () => { file = fi.files[0]; if (!file) return; if (file.size > 15 * 1048576) { toast('15MB 이하 파일만 가능해요'); return; }
    $('#mu-fname').textContent = `${file.name} · 올리는 중…`; const buf = await file.arrayBuffer(); let bin = ''; const u8 = new Uint8Array(buf); for (let k = 0; k < u8.length; k += 32768) bin += String.fromCharCode.apply(null, u8.subarray(k, k + 32768));
    const ext = (file.name.match(/\.(mp3|m4a|aac|ogg|wav)$/i) || [, 'mp3'])[1].toLowerCase(); let path = null;
    if (S.token && !OFFLINE) { try { path = (await ghPutFiles([{ path: `music/growth_${Date.now().toString(36)}.${ext}`, b64: btoa(bin) }], `jjtrip: music ${file.name}`))[0]; } catch (err) { toast('업로드 실패: ' + err.message, 3500); } }
    if (!path) { if (file.size > 3 * 1048576) { $('#mu-fname').textContent = '선택한 파일 없음'; return toast('토큰 없는 기기는 3MB 이하만 이 기기에 저장돼요'); } const lm = LS.get('music', {}); path = 'local:music:' + Date.now().toString(36); lm[path] = `data:${file.type || 'audio/mpeg'};base64,${btoa(bin)}`; LS.set('music', lm); }
    S.db.meta.growthMusic = { kind: 'file', path, name: file.name.replace(/\.[^.]+$/, '') }; markDirty(); $('#mu-fname').textContent = file.name; toast('성장 앨범 음악으로 지정'); };
  let test = null;
  $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'back') { test?.stop(); return back ? (closeSheet(), back()) : closeSheet(); }
    if (b.dataset.mu) { const k = b.dataset.mu; $$('.mu').forEach(x => x.classList.toggle('on', x === b)); $('#mu-file').hidden = k !== 'file'; if (k !== 'file' || musicPref().path) { S.db.meta.growthMusic = { ...musicPref(), kind: k }; markDirty(); } if (k === 'file' && !musicPref().path) $('#mu-in').click(); return; }
    if (b.dataset.act === 'mutest') { test?.stop(); bgmHold(true); test = musicStart(); if (!test) { bgmHold(false); return toast('음악 꺼짐'); } setTimeout(() => bgmHold(false), 5200); b.textContent = '♪ 재생 중…'; setTimeout(() => { test?.stop(); test = null; b.textContent = '▶ 미리 듣기 (5초)'; }, 5000); } };
}
function growthPickYear(who) {                                     // 11/07 재생 시작 연도 고르기
  const list = growthEnts(who); if (!list.length) return; const cnt = {}; list.forEach(g => { const y = (g.date || '').slice(0, 4) || '?'; cnt[y] = (cnt[y] || 0) + 1; });
  const ys = Object.keys(cnt); if (ys.length < 2) return growthPlay(who);
  document.querySelector('.gy-pop')?.remove(); const el = document.createElement('div'); el.className = 'gy-pop';
  const nShort = growthShort(list).length, opt = () => `<div class="gy-opt"><span>재생</span><div class="seg"><button type="button" data-gys="0" class="${LS.get('grShort', false) ? '' : 'on'}">전체 ${list.length}장</button><button type="button" data-gys="1" class="${LS.get('grShort', false) ? 'on' : ''}">하이라이트 ${nShort}장 <small>(해마다 10장)</small></button></div></div>
    <div class="gy-opt"><span>속도</span><div class="seg">${GR_SPEED.map(([v, n]) => `<button type="button" data-gyv="${v}" class="${grSpeed() === v ? 'on' : ''}">${n}</button>`).join('')}</div></div>`;
  el.innerHTML = `<div class="gy-box" role="dialog" aria-label="시작 연도"><b>어느 해부터 볼까요?</b><p class="cap3">${who ? esc(who) + ' · ' : ''}사진 ${list.length}장 · 고른 해부터 끝까지 재생</p><div class="gy-opts">${opt()}</div>
    <div class="gy-grid">${ys.map((y, k) => `<button type="button" data-gy="${esc(y)}"${k === 0 ? ' class="on"' : ''}><b>${esc(y === '?' ? '날짜 없음' : y)}</b><small>${cnt[y]}장${who && y !== '?' && growthAge(who, y + '-12-31') ? ' · ' + esc(growthAge(who, y + '-12-31')) : ''}</small></button>`).join('')}</div>
    <div class="gy-btns"><button type="button" data-gyx="1">취소</button><button type="button" class="pri" data-gy="${esc(ys[0])}">▶ 처음부터</button></div></div>`;
  document.body.appendChild(el);
  const close = () => { el.remove(); document.removeEventListener('keydown', key); }, key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  el.onclick = e => { const b = e.target.closest('button'); if (e.target === el || b?.dataset.gyx) return close();
    if (b?.dataset.gys) { LS.set('grShort', b.dataset.gys === '1'); el.querySelector('.gy-opts').innerHTML = opt(); return; }
    if (b?.dataset.gyv) { LS.set('grSpeed', +b.dataset.gyv); el.querySelector('.gy-opts').innerHTML = opt(); return; }
    if (!b?.dataset.gy) return; const y = b.dataset.gy; close(); growthPlay(who, y); };
}
const GR_SPEED = [[1, '보통'], [.6, '빠르게'], [.35, '아주 빠르게']];
const grSpeed = () => { const v = +LS.get('grSpeed', 1); return GR_SPEED.some(x => x[0] === v) ? v : 1; };
function growthShort(list, per = 10) {                              // 11/07 하이라이트: 해마다 최대 per장 (그해 전체에 고르게)
  const by = {}; list.forEach(g => (by[(g.date || '').slice(0, 4) || '?'] ||= []).push(g));
  return Object.values(by).flatMap(a => a.length <= per ? a : Array.from({ length: per }, (_, k) => a[Math.round(k * (a.length - 1) / (per - 1))]));
}
function growthSrcMap() {                                            // 11/07 사진 → 어느 방문 기록(장소·여행)에서 왔는지
  const m = new Map(); for (const p of S.db.places) for (const v of p.visitLog || []) for (const ph of (v.photos && v.photos.length ? v.photos : v.photo ? [v.photo] : [])) if (ph && !m.has(ph)) m.set(ph, { p, v }); return m;
}
function growthLoc(src) {                                             // 방문 기록 → 장소 제목 [키, 큰 영문, 부제, 좌표]
  if (!src) return null; const { p, v } = src, t = v.trip && S.db.trips.find(x => x.id === v.trip);
  if (t) return [t.id, ...tripTitleParts(t)];
  const nm = p.city || p.name; return [p.id, enName(nm, p.country || 'KR'), [p.name, (v.date || '').replace(/-/g, '.')].filter(Boolean).join(' · '), hasCoord(p) ? fmtCoord(p) : ''];
}
function growthPlay(who, fromY) {                                   // 연도순 재생 (전체 화면 · 자동 넘김) · fromY = 시작 연도 · 11/07 하이라이트·속도·여행지 이름 효과
  const all = growthEnts(who); if (!all.length) return; const list = LS.get('grShort', false) ? growthShort(all) : all;
  const src = growthSrcMap(), locOf = g => growthLoc(src.get(g.photo));
  document.getElementById('grplay')?.remove(); const el = document.createElement('div'); el.id = 'grplay'; el.className = 'grplay'; document.body.appendChild(el);
  let i = Math.max(0, fromY ? list.findIndex(g => ((g.date || '').slice(0, 4) || '?') === fromY) : 0), on = true, tm = null, muted = !!LS.get('grMute', false), sp = grSpeed();
  let lastY = null, lastK = null, shownI = -1; bgmHold(true); const mus = musicStart(); mus?.mute(muted);   /* 11/08 배경 음악 멈추고 성장 앨범 곡 */
  const draw = () => { const g = list[i], y = (g.date || '').slice(0, 4), names = who ? [who] : (g.who || []), fresh = shownI !== i; shownI = i;
    const newY = fresh && y && y !== lastY && !REDUCE(); if (fresh) lastY = y;
    const L0 = locOf(g), newL = fresh && L0 && L0[0] !== lastK && !REDUCE(); if (fresh) lastK = L0 ? L0[0] : null;
    const off = newY ? 1.55 : 0, latin = L0 && /^[\x20-\x7E·]+$/.test(L0[1]);
    el.innerHTML = `<div class="gp-img" style="background-image:url('${photoUrl(g.photo)}')"></div><div class="gp-cap"><b class="serif">${esc(y || '')}</b><span>${esc(names.map(n => n + (growthAge(n, g.date) ? ' ' + growthAge(n, g.date) : '')).join(' · '))}</span>${g.memo ? `<em class="hand">${esc(g.memo)}</em>` : ''}<small class="num">${esc((g.date || '').replace(/-/g, '.'))}${L0 ? ' · ' + esc(L0[2].split(' · ')[0]) : ''} · ${i + 1}/${list.length}</small></div>
      <div class="gp-bar"><i style="width:${(i + 1) / list.length * 100}%"></i></div>
      ${newY ? `<div class="gp-title"><div class="big">${[...y].map((c, k) => `<span style="animation-delay:${(k * .07).toFixed(2)}s">${c}</span>`).join('')}</div><div class="sub">${esc(names.map(n => (n + (growthAge(n, g.date) ? ' · ' + growthAge(n, g.date) : ''))).join('  '))}</div></div>` : ''}
      ${newL ? `<div class="gp-loc" style="animation-delay:${off}s,${(off + 1.9).toFixed(2)}s"><div class="big${latin ? '' : ' ko'}">${[...L0[1]].map((c, k) => `<span style="animation-delay:${(off + k * .05).toFixed(2)}s">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('')}</div>${L0[2] ? `<div class="sub" style="animation-delay:${(off + .55).toFixed(2)}s">${esc(L0[2])}</div>` : ''}${L0[3] ? `<div class="crd" style="animation-delay:${(off + .8).toFixed(2)}s">${esc(L0[3])}</div>` : ''}</div>` : ''}
      <div class="gp-ctl"><button data-gp="-1">‹</button><button data-gp="0">${on ? '❚❚' : '▶'}</button><button data-gp="1">›</button><button data-gp="s" title="속도">${sp === 1 ? '×1' : sp === .6 ? '×1.7' : '×3'}</button>${mus ? `<button data-gp="m" title="음악">${muted ? '🔇' : '🔊'}</button>` : ''}<button data-gp="x">✕</button></div>`;
    const nx = list[i + 1]; if (nx) new Image().src = photoUrl(nx.photo); };
  const go = d => { i = Math.max(0, Math.min(list.length - 1, i + d)); draw(); };
  const wait = () => { const t = !!el.querySelector('.gp-title'), l = !!el.querySelector('.gp-loc'); return (t && l ? 4000 : t ? 1200 : l ? 2400 : 0) + 2800 * sp; };   // 제목 효과 시간은 그대로, 사진 시간만 속도 반영
  const tick = () => { clearTimeout(tm); if (!on) return; tm = setTimeout(() => { if (i >= list.length - 1) { on = false; draw(); return; } go(1); tick(); }, wait()); };
  const close = () => { clearTimeout(tm); mus?.stop(); setTimeout(() => bgmHold(false), 700); el.remove(); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') { go(1); tick(); } else if (e.key === 'ArrowLeft') { go(-1); tick(); } else if (e.key === ' ') { e.preventDefault(); on = !on; draw(); tick(); } };
  document.addEventListener('keydown', key);
  el.onclick = e => { const b = e.target.closest('[data-gp]'); if (!b) return; const a = b.dataset.gp; if (a === 'x') return close(); if (a === 'm') { muted = !muted; LS.set('grMute', muted); mus?.mute(muted); return draw(); }
    if (a === 's') { const k = GR_SPEED.findIndex(x => x[0] === sp); sp = GR_SPEED[(k + 1) % GR_SPEED.length][0]; LS.set('grSpeed', sp); toast(`재생 속도: ${GR_SPEED.find(x => x[0] === sp)[1]}`); draw(); return tick(); }
    if (a === '0') { on = !on; draw(); return tick(); } go(+a); tick(); };
  draw(); tick();
}
function openVisitGrowth(v) {                                       // 11/07 방문 기록 → 성장 앨범 (사진 여러 장 한 번에 · 날짜는 기록 날짜)
  if (!v) return; openGrowthPicker({ raws: (v.photos && v.photos.length ? v.photos : v.photo ? [v.photo] : []), date: v.date, who: v.who });
}
async function openPhotoClean() {                                     // 11/07 안 쓰는 사진 정리: 저장소 photos/ 중 db 어디에도 안 나오는 파일 → 목록 확인 → 한 커밋으로 삭제
  if (isRO() || OFFLINE) return goToken();
  if (dirty || saving) return toast('저장 중인 내용이 있어요 — 잠시 뒤 다시 눌러주세요', 3000);
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">‹ 설정</button><b>🧹 안 쓰는 사진 정리</b><span></span></div><div class="vf-scroll" style="padding:16px" id="pc-body"><p class="cap3">저장소 사진 목록 확인 중…</p></div><div class="vf-foot"><button class="btn-pri" data-act="pcdel" disabled>선택한 사진 지우기</button></div></div>`);
  const H = { Authorization: 'Bearer ' + S.token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, A = `https://api.github.com/repos/${S.repo}/git`;
  let list = [];
  try { const ref = await (await fetch(`${A}/ref/heads/${CFG.branch}`, { headers: H })).json(), tr = await (await fetch(`${A}/trees/${ref.object.sha}?recursive=1`, { headers: H })).json();
    const used = JSON.stringify(S.db) + JSON.stringify(LS.get('photos', {}));
    list = (tr.tree || []).filter(x => x.type === 'blob' && /^photos\/.+\.(jpe?g|png|webp)$/i.test(x.path) && !used.includes(x.path)).map(x => ({ path: x.path, size: x.size || 0 }));
    if (tr.truncated) toast('사진이 너무 많아 일부만 확인했어요', 3000);
  } catch (e) { $('#pc-body').innerHTML = `<p class="cap3">목록을 못 가져왔어요: ${esc(e.message)}</p>`; return; }
  const pick = new Set(list.map(x => x.path)), grp = x => x.path.split('/').slice(0, -1).join('/') + ' · ' + (x.path.split('/').pop().match(/^\d{4}-\d{2}-\d{2}/) || ['기타'])[0];
  const owner = x => { const id = x.path.split('/')[1]; if (id === 'hero') return '홈 배경'; if (id === 'lived') return '살았던 곳'; if (id === 'trips') return '여행 ' + (S.db.trips.find(t => t.id === x.path.split('/')[2])?.title || ''); return placeById(id)?.name || '지워진 장소'; };
  const draw = () => { const gs = {}; list.forEach(x => (gs[grp(x)] ||= []).push(x)); const mb = list.filter(x => pick.has(x.path)).reduce((a, x) => a + x.size, 0) / 1e6;
    $('#pc-body').innerHTML = list.length ? `<p class="cap3">기록·여행·살았던 곳·성장 앨범·홈 배경 어디에도 쓰이지 않는 사진 <b>${list.length}장</b> · 지우면 저장소에서 사라집니다 (예전 커밋 기록엔 남음)</p>
      ${Object.entries(gs).map(([k, xs]) => `<div class="pc-g"><h4>${esc(owner(xs[0]))} <small class="cap3">${esc(k.split(' · ')[1])} · ${xs.length}장</small> <button type="button" class="lnk" data-pcg="${esc(k)}">${xs.every(x => pick.has(x.path)) ? '모두 해제' : '모두 선택'}</button></h4>
        <div class="vg-grid">${xs.map(x => `<button type="button" class="${pick.has(x.path) ? 'on' : ''}" data-pcp="${esc(x.path)}"><img src="${rawUrl(x.path)}" alt="" loading="lazy"><i></i></button>`).join('')}</div></div>`).join('')}` : '<p class="cap3">안 쓰는 사진이 없어요 👍</p>';
    const btn = $('.vf-foot [data-act=pcdel]'); btn.disabled = !pick.size; btn.textContent = pick.size ? `선택한 ${pick.size}장 지우기 (${mb.toFixed(1)}MB)` : '선택한 사진 지우기'; };
  draw();
  $('#sheet-inner').onclick = async e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'back') return closeSheet();
    if (b.dataset.pcp) { const k = b.dataset.pcp; pick.has(k) ? pick.delete(k) : pick.add(k); return draw(); }
    if (b.dataset.pcg) { const xs = list.filter(x => grp(x) === b.dataset.pcg), all = xs.every(x => pick.has(x.path)); xs.forEach(x => all ? pick.delete(x.path) : pick.add(x.path)); return draw(); }
    if (b.dataset.act === 'pcdel') { if (!pick.size || !confirm(`사진 ${pick.size}장을 저장소에서 지울까요?\n(되돌리려면 GitHub 예전 커밋에서 받아야 해요)`)) return;
      const used = JSON.stringify(S.db); const del = [...pick].filter(x => !used.includes(x)); b.disabled = true; b.textContent = '지우는 중…';
      try { const j = async (u, o) => { const r = await fetch(u, { headers: H, ...o }); if (!r.ok) throw new Error('삭제 실패 ' + r.status); return r.json(); };
        const ref = await j(`${A}/ref/heads/${CFG.branch}`), base = await j(`${A}/commits/${ref.object.sha}`);
        const tree = await j(`${A}/trees`, { method: 'POST', body: JSON.stringify({ base_tree: base.tree.sha, tree: del.map(path => ({ path, mode: '100644', type: 'blob', sha: null })) }) });
        const cm = await j(`${A}/commits`, { method: 'POST', body: JSON.stringify({ message: `jjtrip: 안 쓰는 사진 ${del.length}장 정리`, tree: tree.sha, parents: [ref.object.sha] }) });
        await j(`${A}/refs/heads/${CFG.branch}`, { method: 'PATCH', body: JSON.stringify({ sha: cm.sha }) });
        list = list.filter(x => !del.includes(x.path)); del.forEach(x => pick.delete(x)); draw(); toast(`🧹 ${del.length}장 지웠어요`, 3000);
      } catch (err) { toast(err.message + ' — 잠시 뒤 다시', 3500); b.disabled = false; draw(); } } };
}
function openHowto() {                                              // 11/07 사진·검색 쓰는 법 (한 장)
  const R = (a, b) => `<tr><th>${a}</th><td>${b}</td></tr>`;
  openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">‹ 설정</button><b>사진·검색 쓰는 법</b><span></span></div><div class="vf-scroll howto" style="padding:16px">
    <h4>📷 사진을 누르면 — 어디서나 같은 버튼 줄</h4>
    <div class="ht-bar"><span class="a">★ 대표로</span><span>🌱 성장앨범</span><span>⬇ 저장</span><span class="d">🗑 빼기</span></div>
    <table>${R('★ 대표로', '방문 기록 → <b>장소 대표</b> · <b>여행 표지</b>(여행에 묶인 기록) / 여행 → <b>여행 표지</b> / 살았던 곳 → <b>집 대표</b>')}${R('🌱 성장앨범', '지금 사진이 골라진 채로 넣기 창이 열림 · 다른 사진도 같이 고를 수 있음')}${R('🗑 빼기', '그 목록에서만 빠짐 · 사진 파일은 저장소에 남음')}</table>
    <h4>🌱 성장 앨범에 넣는 법 (창은 하나)</h4>
    <table>${R('여행·장소 사진', '방문 기록 옆 <b>🌱 성장앨범</b> → 그 기록 사진 전부 한 번에 (날짜 = 기록 날짜)')}${R('사진 한두 장', '사진 크게 보기 → <b>🌱 성장앨범</b>')}${R('그 밖의 사진', '성장 앨범 → <b>＋ 사진 올리기</b>')}${R('사람', '기본 = ' + esc(coreFamily().join('·')) + ' · 친척은 그때그때 누르기')}</table>
    <h4>⭐ 표지 고르기</h4>
    <table>${R('사진 올릴 때', '사진 칸의 <b>★</b> 누르기 → 「표지」 (안 고르면 첫 장)')}${R('올린 뒤에', '사진 크게 보기 → <b>★ 대표로</b>')}</table>
    <h4>🔍 찾기</h4>
    <table>${R('우리 기록', '검색어를 치면 바로 목록에 걸러짐')}${R('새 장소', '목록 맨 위 <b>🌍 새로 찾기</b> 또는 <b>엔터</b> → 국내(카카오) + 전 세계')}${R('이미 저장된 곳', '새로 찾기 결과에 <b>저장됨 ✓ 열기</b> → 누르면 그 장소로 (중복 저장 안 됨)')}</table>
    <h4>▶ 성장 앨범 재생</h4>
    <table>${R('시작', '<b>▶ 연도순 재생</b> → 시작 연도 · 전체/하이라이트 · 속도 고르기')}${R('재생 중', '‹ › 넘기기 · ❚❚ 멈춤 · ×1/×1.7/×3 속도 · 🔊 음악')}</table>
  </div></div>`);
  $('#sheet-inner').onclick = e => { if (e.target.closest('[data-act=back]')) { closeSheet(); } };
}
function openGrowthPicker(o) {                                      // 11/07 성장 앨범 넣기 창 하나로 통일 — o: { raws, date, dates[], who, pre[] (미리 고를 사진, 없으면 전부) }
  if (isRO()) return goToken();
  const all = (o.raws || []).map((ph, k) => ({ ph, d: o.dates?.[k] || o.date || null })).filter(x => x.ph && !/^local:/.test(x.ph)); if (!all.length) return toast('이 기기에만 있는 사진은 넣을 수 없어요');
  const raws = all.map(x => x.ph), dOf = ph => all.find(x => x.ph === ph)?.d || null;
  const by = (S.db.meta.family || {}).birthYear || {}, fam = familyNames(), pickY = () => Math.min(...[...pick].map(ph => +(dOf(ph) || '').slice(0, 4) || 9999)), born = n => { const y = pickY(); return !by[n] || y === 9999 || by[n] <= y; };
  const sel = new Set(((o.who || []).filter(n => fam.includes(n)).length ? o.who : coreFamily()).filter(n => fam.includes(n)));
  const inGr = ph => new Set((S.db.growth || []).filter(g => g.photo === ph).flatMap(g => g.who || []));
  const done = ph => sel.size && [...sel].every(n => inGr(ph).has(n));
  const pick = new Set(o.pre?.length ? o.pre.filter(ph => raws.includes(ph)) : raws.filter(ph => !done(ph)));
  document.querySelector('.gy-pop')?.remove(); const el = document.createElement('div'); el.className = 'gy-pop'; document.body.appendChild(el);
  const ds = [...new Set(all.map(x => x.d).filter(Boolean))].sort(), dTxt = ds.length ? ds[0].replace(/-/g, '.') + (ds.length > 1 ? ' ~ ' + ds[ds.length - 1].replace(/-/g, '.') : '') : '날짜 없음';
  const draw = () => { [...sel].forEach(n => { if (!born(n)) sel.delete(n); });
    el.innerHTML = `<div class="gy-box vg-box" role="dialog" aria-label="성장 앨범에 넣기"><b>🌱 성장 앨범에 넣기</b><p class="cap3">${esc(dTxt)} · 사진 날짜로 들어가요 · 이미 넣은 사진은 ✓</p>
    <div class="chips vg-who">${fam.map(n => `<button type="button" class="chip${sel.has(n) ? ' on' : ''}" data-vgn="${esc(n)}" ${born(n) ? '' : 'disabled'}>${esc(n)}${born(n) ? '' : ' <small>출생 전</small>'}</button>`).join('')}</div>
    <div class="vg-bar"><span class="cap3">사진 ${pick.size}/${raws.length}장 선택</span>${raws.length > 1 ? `<button type="button" class="lnk" data-vga="1">${pick.size === raws.length ? '전체 해제' : '전체 선택'}</button>` : ''}</div>
    <div class="vg-grid">${raws.map((ph, k) => `<button type="button" class="${pick.has(ph) ? 'on' : ''}" data-vgp="${k}"><img src="${photoUrl(ph)}" alt="" loading="lazy">${done(ph) ? '<em>✓</em>' : ''}<i></i></button>`).join('')}</div>
    <div class="gy-btns"><button type="button" data-vgx="1">취소</button><button type="button" class="pri" data-vgok="1" ${sel.size && pick.size ? '' : 'disabled'}>🌱 ${pick.size}장 넣기</button></div></div>`; };
  draw();
  const close = () => { el.remove(); document.removeEventListener('keydown', key, true); }, key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', key, true);
  el.onclick = e => { e.stopPropagation(); const b = e.target.closest('button'); if (e.target === el) return close(); if (!b || b.disabled) return;
    if (b.dataset.vgn) { const n = b.dataset.vgn; sel.has(n) ? sel.delete(n) : sel.add(n); return draw(); }
    if (b.dataset.vgp) { const ph = raws[+b.dataset.vgp]; pick.has(ph) ? pick.delete(ph) : pick.add(ph); return draw(); }
    if (b.dataset.vga) { if (pick.size === raws.length) pick.clear(); else raws.forEach(ph => pick.add(ph)); return draw(); }
    if (b.dataset.vgx) return close();
    if (b.dataset.vgok) { S.db.growth ||= []; let add = 0, upd = 0;
      for (const ph of raws.filter(x => pick.has(x))) { const g = S.db.growth.find(x => x.photo === ph);
        if (g) { const before = (g.who || []).length; g.who = [...new Set([...(g.who || []), ...sel])]; if (g.who.length > before) upd++; }
        else { S.db.growth.push({ id: uid('g'), who: [...sel], date: dOf(ph), photo: ph, memo: null }); add++; } }
      markDirty(); toast(`🌱 ${[...sel].join('·')} · ${add}장 추가${upd ? ` · ${upd}장 사람 추가` : ''}`, 3000); close(); } };
}
/* ---------------- 애니메이션 · 장소 타이틀 (11/04) — 「동작 줄이기」 설정이면 모두 끔 ---------------- */
const PLANE_D = 'M2 11 L10 10 L14 3 L16 3 L13.5 10 L20 10 L22 7.5 L23.5 7.5 L22.5 12 L23.5 16.5 L22 16.5 L20 14 L13.5 14 L16 21 L14 21 L10 14 L2 13 Z';   // 비행기 그림 (원본은 머리가 왼쪽 → 쓸 때 좌우 뒤집음) — 윈도우 이모지(파란 네모) 대신 직접 그림
const REDUCE = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const CITY_EN = { 송클라: 'Songkhla', 만타: 'Manta', 수바: 'Suva', 라로통가: 'Rarotonga', 파로: 'Faro', 브뤼셀: 'Brussels', 나우루: 'Nauru', 마주로: 'Majuro', 호놀룰루: 'Honolulu', 팔라우: 'Palau', '바티칸 시국': 'Vatican City', 바티칸: 'Vatican', 베네치아: 'Venezia', 시에나: 'Siena', 피사: 'Pisa', 아말피: 'Amalfi', 포지타노: 'Positano', 소렌토: 'Sorrento', 폼페이: 'Pompeii', 카프리: 'Capri', 인터라켄: 'Interlaken', 취리히: 'Zürich', 루체른: 'Luzern', 제네바: 'Genève', 도쿄: 'Tokyo', 오사카: 'Osaka', 후쿠오카: 'Fukuoka', 삿포로: 'Sapporo', 오키나와: 'Okinawa', 타이베이: 'Taipei', 홍콩: 'Hong Kong', 싱가포르: 'Singapore', 세부: 'Cebu', 보라카이: 'Boracay', 발리: 'Bali', 푸켓: 'Phuket', 치앙마이: 'Chiang Mai', 하노이: 'Hanoi', 호치민: 'Ho Chi Minh', 푸꾸옥: 'Phu Quoc', 하와이: 'Hawaii', 뉴욕: 'New York', 로마: 'Roma', 피렌체: 'Firenze', 나폴리: 'Napoli', 베네치아: 'Venezia', 베니스: 'Venezia', 밀라노: 'Milano', 파리: 'Paris', 런던: 'London', 바르셀로나: 'Barcelona', 마드리드: 'Madrid', 프라하: 'Praha', 빈: 'Wien', 아크라: 'Accra', 나트랑: 'Nha Trang', 다낭: 'Da Nang', 방콕: 'Bangkok', 괌: 'Guam', 평창: 'Pyeongchang', 시드니: 'Sydney', 도쿄: 'Tokyo', 오사카: 'Osaka', 후쿠오카: 'Fukuoka', 삿포로: 'Sapporo', 오키나와: 'Okinawa', 하노이: 'Hanoi', 호치민: 'Ho Chi Minh', 푸꾸옥: 'Phu Quoc', 치앙마이: 'Chiang Mai', 푸켓: 'Phuket', 싱가포르: 'Singapore', 홍콩: 'Hong Kong', 타이베이: 'Taipei', 세부: 'Cebu', 발리: 'Bali', 사이판: 'Saipan', 하와이: 'Hawaii', 제주: 'Jeju', 부산: 'Busan', 강릉: 'Gangneung', 서울: 'Seoul', 경주: 'Gyeongju', 여수: 'Yeosu', 속초: 'Sokcho', 양평: 'Yangpyeong', 가평: 'Gapyeong', 테마: 'Tema', 아크라: 'Accra' };
Object.assign(CITY_EN, Object.fromEntries('서울 Seoul|부산 Busan|대구 Daegu|인천 Incheon|광주 Gwangju|대전 Daejeon|울산 Ulsan|세종 Sejong|경기 Gyeonggi|강원 Gangwon|충북 Chungbuk|충남 Chungnam|전북 Jeonbuk|전남 Jeonnam|경북 Gyeongbuk|경남 Gyeongnam|제주 Jeju|서귀포 Seogwipo|수원 Suwon|성남 Seongnam|용인 Yongin|고양 Goyang|일산 Ilsan|파주 Paju|남양주 Namyangju|덕소 Deokso|양평 Yangpyeong|가평 Gapyeong|포천 Pocheon|이천 Icheon|여주 Yeoju|안성 Anseong|평택 Pyeongtaek|화성 Hwaseong|안산 Ansan|시흥 Siheung|김포 Gimpo|강화 Ganghwa|송도 Songdo|영종도 Yeongjongdo|을왕리 Eurwangni|대부도 Daebudo|제부도 Jebudo|춘천 Chuncheon|원주 Wonju|강릉 Gangneung|속초 Sokcho|양양 Yangyang|고성 Goseong|동해 Donghae|삼척 Samcheok|태백 Taebaek|정선 Jeongseon|영월 Yeongwol|평창 Pyeongchang|대관령 Daegwallyeong|용평 Yongpyeong|알펜시아 Alpensia|홍천 Hongcheon|인제 Inje|철원 Cheorwon|화천 Hwacheon|횡성 Hoengseong|청주 Cheongju|충주 Chungju|제천 Jecheon|단양 Danyang|괴산 Goesan|천안 Cheonan|아산 Asan|공주 Gongju|부여 Buyeo|보령 Boryeong|대천 Daecheon|태안 Taean|안면도 Anmyeondo|서산 Seosan|당진 Dangjin|전주 Jeonju|군산 Gunsan|익산 Iksan|남원 Namwon|무주 Muju|고창 Gochang|부안 Buan|목포 Mokpo|여수 Yeosu|순천 Suncheon|광양 Gwangyang|담양 Damyang|보성 Boseong|해남 Haenam|완도 Wando|진도 Jindo|신안 Sinan|포항 Pohang|경주 Gyeongju|안동 Andong|구미 Gumi|영주 Yeongju|문경 Mungyeong|울진 Uljin|영덕 Yeongdeok|울릉도 Ulleungdo|울릉 Ulleung|독도 Dokdo|창원 Changwon|마산 Masan|진해 Jinhae|김해 Gimhae|통영 Tongyeong|거제 Geoje|남해 Namhae|진주 Jinju|사천 Sacheon|하동 Hadong|양산 Yangsan|밀양 Miryang|해운대 Haeundae|광안리 Gwangalli|기장 Gijang|우도 Udo|성산 Seongsan|애월 Aewol|한림 Hallim|협재 Hyeopjae|중문 Jungmun|설악산 Seoraksan|지리산 Jirisan|한라산 Hallasan|내장산 Naejangsan|에버랜드 Everland|롯데월드 Lotte World'.split('|').map(x => x.split(' ')).filter(([k]) => !CITY_EN[k])));   /* 11/07 국내 시·군·관광지 영문 (표준 로마자) */
function regionEn(cc) { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) || cc; } catch { return cc || ''; } }
function fmtCoord(ll) { if (!ll || ll.lat == null) return ''; const a = Math.abs(+ll.lat).toFixed(2) + '°' + (ll.lat >= 0 ? 'N' : 'S'), b = Math.abs(+ll.lng).toFixed(2) + '°' + (ll.lng >= 0 ? 'E' : 'W'); return `${a}  ${b}`; }
function locTitle(big, sub, coord) {                               // 화면 가득 도시 이름 (글자가 차례로 찍힘 → 1.8초 뒤 사라짐)
  if (REDUCE() || !big) return; document.querySelector('.loctitle')?.remove();
  const latin = /^[\x20-\x7E·]+$/.test(big), el = document.createElement('div'); el.className = 'loctitle';
  el.innerHTML = `<div class="big${latin ? '' : ' ko'}">${[...big].map((c, i) => `<span style="animation-delay:${(i * .05).toFixed(2)}s">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('')}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}${coord ? `<div class="crd">${esc(coord)}</div>` : ''}`;
  el.onclick = () => el.remove(); document.body.appendChild(el); setTimeout(() => el.remove(), 2400);
}
function tripTitleParts(t) {                                       // 여행 → [큰 영문, 부제, 좌표] (여행 열 때 · 성장 앨범 재생 때 같이 씀)
  const au = t.cover ? null : tripAuto(t), c = t.cover || tripCity(t), en = t.en || (au ? au.en : enName(c, t.country));
  const { start, end } = tripDates(t); const d = x => x ? `${x.getFullYear()}.${String(x.getMonth() + 1).padStart(2, '0')}.${String(x.getDate()).padStart(2, '0')}` : '';
  const loc = (t.lat != null ? { lat: t.lat, lng: t.lng } : null) || (t.items || []).map(i => i.place_id && placeById(i.place_id)).find(p => p && hasCoord(p)) || S.db.bases.find(b => b.country === t.country && hasCoord(b)) || (S.geoWorld && geoCenter(t.country));
  return [en, [t.country === 'KR' ? (/[가-힣]/.test(c) ? c : 'KOREA') : au?.many ? au.sub : regionEn(t.country), t.ym ? ymTxt(t) : start ? d(start) + (end && +end !== +start ? ' — ' + d(end).slice(5) : '') : t.year].filter(Boolean).join(' · '), fmtCoord(loc)];
}
function tripTitle(t) { locTitle(...tripTitleParts(t)); }

/* ---------------- 11/08 효과음 — 음원 파일 없이 Web Audio로 직접 만듦 (기본 켜짐 · 설정에서 끄기/크기) ---------------- */
const SFX = { ctx: null };
function sfxVol() { const v = LS.get('sfxVol', null); if (v != null) return +v; const o = LS.get('sfx', 'm'); return o === 'off' ? 0 : o === 's' ? 30 : 60; }   // 0~100 (11/08 슬라이더)
function sfx(kind) {
  const vol = sfxVol(); if (!vol || document.querySelector('.grplay')) return;   // 성장 앨범 재생 중엔 조용히
  try { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; SFX.ctx ||= new AC(); const c = SFX.ctx; if (c.state === 'suspended') c.resume();
    const V = .18 * vol / 100, t0 = c.currentTime;
    const tone = (f, at, dur, type = 'sine', g = 1, f2) => { const o = c.createOscillator(), a = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0 + at); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + at + dur);
      a.gain.setValueAtTime(0.0001, t0 + at); a.gain.exponentialRampToValueAtTime(V * g, t0 + at + .008); a.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur); o.connect(a).connect(c.destination); o.start(t0 + at); o.stop(t0 + at + dur + .02); };
    const P = {
      tap: () => tone(1200, 0, .045, 'sine', .35),                                   // 버튼 톡
      tab: () => { tone(660, 0, .07, 'triangle', .6); tone(990, .05, .09, 'triangle', .5); },   // 탭 이동
      like: () => tone(520, 0, .14, 'sine', .9, 1040),                              // 좋아요 뽁
      send: () => { tone(880, 0, .08, 'triangle', .6); tone(1320, .07, .12, 'triangle', .5); },  // 댓글·저장 딩
      stamp: () => { tone(140, 0, .18, 'sine', 1.2, 60); tone(320, 0, .05, 'square', .15); },   // 스탬프 쿵
      badge: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .09, .35, 'triangle', .55)),   // 배지 차임
      step: () => tone(880 + Math.random() * 160, 0, .05, 'sine', .3),             // 준준이 총총
      arrive: () => { tone(784, 0, .12, 'triangle', .5); tone(1175, .09, .2, 'triangle', .45); },   // 도착
    };
    (P[kind] || P.tap)(); } catch {}
}
document.addEventListener('click', e => { const b = e.target.closest('button, .chip, [data-go], label.st-import'); if (!b || b.disabled) return;
  if (b.closest('#tabs, #mobile-nav, .pc-nav') || b.id === 'set-btn') return sfx('tab');
  if (b.dataset.slike != null) return sfx('like');
  if (b.closest('.soc-f') || b.type === 'submit') return sfx('send');
  sfx('tap'); }, true);

/* ---------------- 11/08 배경 음악 — Sunny Highway · Sunny Morning Adventure 번갈아 (기본 켜짐, 이 기기만) · 성장 앨범 재생 = Family Memory ---------------- */
const BGM_LIST = [['music/bgm-highway.mp3', 'Sunny Highway Morning'], ['music/bgm-adventure.mp3', 'Sunny Morning Adventure']];
const BGM = { a: null, i: 0, held: 0, fade: null };
function bgmOn() { return LS.get('bgmOn', true) !== false; }
function bgmVol() { return +LS.get('bgmVol', 40); }
function bgmFade(to, ms = 900, done) { const a = BGM.a; if (!a) return; clearInterval(BGM.fade); const from = a.volume, n = Math.max(1, Math.round(ms / 60)); let k = 0;
  BGM.fade = setInterval(() => { k++; a.volume = Math.max(0, Math.min(1, from + (to - from) * k / n)); if (k >= n) { clearInterval(BGM.fade); done?.(); } }, 60); }
function bgmPlay() {
  if (!bgmOn() || BGM.held || document.hidden || OFFLINE) return;
  if (!BGM.a) { BGM.a = new Audio(); BGM.a.preload = 'auto'; BGM.a.addEventListener('ended', () => { BGM.i = (BGM.i + 1) % BGM_LIST.length; BGM.a.src = BGM_LIST[BGM.i][0]; BGM.a.play().catch(() => {}); });
    BGM.i = Math.floor(Math.random() * BGM_LIST.length); BGM.a.src = BGM_LIST[BGM.i][0]; }
  const a = BGM.a; if (!a.paused) return bgmFade(bgmVol() / 100 * .6, 400); a.volume = 0; a.play().then(() => bgmFade(bgmVol() / 100 * .6, 1600)).catch(() => {});
}
function bgmPause(ms = 700) { const a = BGM.a; if (!a || a.paused) return; bgmFade(0, ms, () => a.pause()); }
function bgmHold(on) { BGM.held = Math.max(0, BGM.held + (on ? 1 : -1)); BGM.held ? bgmPause() : bgmPlay(); }   /* 성장 앨범 재생 중엔 멈춤 */
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, function first() { bgmPlay(); document.removeEventListener(ev, first, true); }, true));   // 브라우저: 첫 터치 뒤에만 소리
document.addEventListener('visibilitychange', () => document.hidden ? bgmPause(200) : bgmPlay());
function stampFx() { sfx('stamp');  if (REDUCE()) return; const im = document.createElement('img'); im.className = 'stampfx'; im.src = asset('assets/mark-stamp.png'); document.body.appendChild(im); setTimeout(() => im.remove(), 1200); }
function confettiFx() { if (REDUCE()) return; const box = document.createElement('div'); box.className = 'confetti'; const cols = ['#ffbc00', '#288d9d', '#e8913a', '#d6336c', '#5cc3d1', '#7bc67b'];
  box.innerHTML = Array.from({ length: 48 }, (_, i) => `<i style="left:${Math.random() * 100}%;background:${cols[i % cols.length]};--dx:${(Math.random() * 160 - 80).toFixed(0)}px;--r:${(Math.random() * 720 - 360).toFixed(0)}deg;animation-delay:${(Math.random() * .4).toFixed(2)}s"></i>`).join('');
  document.body.appendChild(box); setTimeout(() => box.remove(), 2600); }
function countUp(root) {                                           // 통계 숫자 0 → 값
  if (REDUCE() || !root) return;
  root.querySelectorAll('b.num').forEach(b => { const n = b.firstChild; if (!n || n.nodeType !== 3) return; const target = parseFloat(n.textContent.replace(/,/g, '')); if (!isFinite(target) || target === 0) return;
    const dec = (n.textContent.split('.')[1] || '').length, t0 = performance.now(), D = 900;
    const step = now => { const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3); n.textContent = (target * e).toFixed(dec); if (k < 1) requestAnimationFrame(step); else n.textContent = target.toFixed(dec); }; requestAnimationFrame(step); });
}
function badgeCheck(bs) {                                          // 새로 딴 배지 → 반짝 + 꽃가루 (처음 실행 땐 조용히 기록만)
  const ok = bs.filter(b => b.ok).map(b => b.name), seen = LS.get('badgesSeen2', null);   /* 11/07 배지 개편 → 새 키 (처음엔 조용히) */
  if (!seen) { LS.set('badgesSeen2', ok); return []; }
  const fresh = ok.filter(n => !seen.includes(n)); if (fresh.length) { LS.set('badgesSeen2', [...new Set([...seen, ...ok])]); setTimeout(() => { confettiFx(); sfx('badge'); toast(`🏅 새 배지! ${fresh.join(' · ')}`, 3500); }, 600); }
  return fresh;
}
function mixHex(a, b, q) {                                         // 색 a → b 사이 (hex만, 아니면 b)
  const h = c => { c = String(c).trim(); if (/^#[0-9a-f]{3}$/i.test(c)) c = '#' + [...c.slice(1)].map(x => x + x).join(''); return /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : null; };
  const A = h(a), B = h(b); if (!A || !B) return q < .5 ? a : b; return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * q).toString(16).padStart(2, '0')).join('');
}
async function lvRoads(pairs) {                                     // 11/07 국내 이사 [a,b] 쌍 → 카카오 길찾기 도로 선 (한 번 받으면 기기에 저장 · 키 없으면 직선)
  const cache = LS.get('lvRoad', {}); let changed = false;
  const out = await Promise.all(pairs.map(async ([a, b]) => { const k = [a.lat, a.lng, b.lat, b.lng].map(x => (+x).toFixed(4)).join(',');
    if (cache[k]) return cache[k]; const st = [[a.lat, a.lng], [b.lat, b.lng]]; if (!kakaoRestKey()) return st;
    const r = await kakaoRoute(a, b, true); if (!r?.path?.length) return st;
    const step = Math.max(1, Math.ceil(r.path.length / 160)), pts = r.path.filter((_, j) => j % step === 0).map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]); pts.push(r.path[r.path.length - 1]);
    cache[k] = pts; changed = true; return pts; }));
  if (changed) LS.set('lvRoad', cache); return out;
}
const lvKR = h => (h.country || 'KR') === 'KR';
function clipKm(pts, km, fromEnd) {                                 // 경로 앞(또는 뒤)에서 km 만큼만
  const P = fromEnd ? pts.slice().reverse() : pts, out = [P[0]]; let d = 0;
  for (let i = 1; i < P.length; i++) { const s = haversine({ lat: P[i - 1][0], lng: P[i - 1][1] }, { lat: P[i][0], lng: P[i][1] }); if (d + s >= km) { const r = (km - d) / s; out.push([P[i - 1][0] + (P[i][0] - P[i - 1][0]) * r, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * r]); break; } d += s; out.push(P[i]); }
  return fromEnd ? out.reverse() : out;
}
async function lvJourney(all, krOnly) {                             // 11/07 이사 여정: 해외 낀 구간 = ✈ (경유 공항 거쳐) · 국내끼리 = 🚗 (실제 도로)
  const legs = all.slice(1).map((b, i) => { const a = all[i], car = lvKR(a) && lvKR(b); return { a, b, car, pts: car ? null : gcLine([[a.lat, a.lng], ...livedLeg(a, b), [b.lat, b.lng]]) }; });
  const cars = legs.filter(l => l.car), roads = await lvRoads(cars.map(l => [l.a, l.b])); cars.forEach((l, i) => { l.pts = roads[i]; });
  const lines = [], segs = [];
  for (const l of legs) {
    if (l.car) { lines.push(l.pts); segs.push({ pts: l.pts, kind: 'car', D: krOnly ? 8000 : 5000 }); continue; }   // 11/07 속도 ↓ (국내 지도는 더 천천히)
    if (!krOnly) { lines.push(l.pts); segs.push({ pts: l.pts, kind: 'plane', D: 6500 }); continue; }
    if (lvKR(l.a)) { const o = clipKm(l.pts, 1600); lines.push(o); segs.push({ pts: o, kind: 'plane', D: 3000 }, { kind: 'gap', D: 1200 }); }   // 국내 지도: 지도 밖으로 날아가 사라짐
    if (lvKR(l.b)) { const o = clipKm(l.pts, 1600, true); lines.push(o); segs.push({ pts: o, kind: 'plane', D: 3000 }); }                          // … 다시 들어와 착륙
  }
  return { lines, segs };
}
function jPos(segs, ms) {                                           // 여정 시간(ms) → 위치·다음점·종류
  const tot = segs.reduce((a, s) => a + s.D, 0) + 3000; let t = ms % tot;
  for (const s of segs) { if (t > s.D) { t -= s.D; continue; } if (s.kind === 'gap') return { hide: true };
    const f = (t / s.D) * (s.pts.length - 1), i = Math.min(Math.floor(f), s.pts.length - 2), r = f - i, a = s.pts[i], b = s.pts[i + 1] || a;
    return { ll: [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r], a, b, kind: s.kind }; }
  return { hide: true };                                              // 끝나고 잠깐 쉼
}
const PLANE_HTML = () => `<span><svg viewBox="0 0 25 24" width="20" height="20"><path d="${PLANE_D}" transform="translate(25,0) scale(-1,1)"/></svg></span>`;

/* ---------------- 11/08 ▶ 준준트립 — 국내 지도에서 준준이들이 연도별 여행 순서대로 총총총 (버튼 누를 때만) ---------------- */
function jjStops() {
  const out = [], now = today(), ok = (lat, lng) => typeof lat === 'number' && typeof lng === 'number' && !isNaN(lat) && !isNaN(lng);
  for (const t of S.db.trips) { const r = tripRange(t); if (!r || t.country !== 'KR' || r[0] > now) continue;
    const ps = tripVisits(t).map(e => e.p).filter(p => ok(p.lat, p.lng)), c = ps[0] || S.db.places.find(p => ok(p.lat, p.lng) && tripCity(t) && p.name.includes(tripCity(t)));
    if (c) out.push({ d: r[0], ll: [c.lat, c.lng], name: tripName(t), sel: `[data-tlt="${t.id}"]` }); }
  for (const p of S.db.places) { if (p.type !== 'spot' || (p.country || 'KR') !== 'KR' || !ok(p.lat, p.lng)) continue;
    for (const v of p.visitLog || []) if (v.date && !v.trip && v.date <= now) out.push({ d: v.date, ll: [p.lat, p.lng], name: p.name, sel: `[data-tlp="${p.id}"]` }); }
  for (const l of S.db.lived || []) if (l.from && (l.country || 'KR') === 'KR' && ok(l.lat, l.lng)) out.push({ d: String(l.from).length === 4 ? l.from + '-01-01' : l.from, ll: [l.lat, l.lng], name: '⌂ ' + l.name, sel: `[data-tll="${l.id}"]`, home: 1 });
  return out.sort((a, b) => a.d.localeCompare(b.d));
}
const JJ_CHARS = [['face', '준준이 얼굴'], ['car', '카니발'], ['carroof', '카니발 루프박스'], ['back', '형제 (지도 들고)']];   /* 11/08 설정에서 고르기 · 카니발 = ZED가 준 그림(배경 제거) */
function jjChar() { const c = LS.get('jjChar', 'face'); return JJ_CHARS.some(x => x[0] === c) ? c : 'face'; }
const JJ_CAR_COLORS = [['white', '흰색', null], ['black', '검정', '#2b2f36'], ['silver', '은색', '#a9b1bb'], ['blue', '파랑', '#2f5fa8'], ['red', '빨강', '#b3202a'], ['green', '그린', '#3f6b52'], ['beige', '베이지', '#c9b48f']];   /* 11/08 카니발 색 */
function jjCarColor() { const c = LS.get('jjCarColor', 'white'); return JJ_CAR_COLORS.find(x => x[0] === c) || JJ_CAR_COLORS[0]; }
const JJ_TINT = {};
function jjCarSrc(kind, color = jjCarColor()) {                       // 흰 차 그림 → 차체(밝은 무채색, 바퀴 제외)만 색 입히기 · 기기 안에서 한 번 만들고 기억
  const base = asset(kind === 'carroof' ? 'assets/car-carnival-roof.png' : 'assets/car-carnival.png'); if (!color[2]) return base;
  const key = kind + color[0]; if (JJ_TINT[key]?.url) return JJ_TINT[key].url; if (JJ_TINT[key]) return base;
  JJ_TINT[key] = {}; const im = new Image(); im.crossOrigin = 'anonymous';
  im.onload = () => { try { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height), a = d.data, W = c.width, H = c.height;
      const cy = kind === 'carroof' ? .849 : .837, wh = [[.236 * W, cy * H], [.819 * W, cy * H]], R2 = (.085 * W) ** 2, rgb = [1, 3, 5].map(i => parseInt(color[2].slice(i, i + 2), 16));
      for (let p = 0; p < a.length; p += 4) { if (!a[p + 3]) continue; const r = a[p], g = a[p + 1], b = a[p + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (r + g + b) / 3; if (mx - mn >= 30 || l <= 110) continue;
        const px = (p / 4) % W, py = Math.floor(p / 4 / W); if (wh.some(([u, v]) => (px - u) ** 2 + (py - v) ** 2 < R2)) continue;
        const sh = l / 255, hi = sh > .97 ? 40 : 0; for (let k = 0; k < 3; k++) a[p + k] = Math.min(255, rgb[k] * (.35 + .75 * sh) + hi); }
      x.putImageData(d, 0, 0); JJ_TINT[key].url = c.toDataURL('image/png'); document.querySelectorAll(`img[data-jjcar="${key}"]`).forEach(e => { e.src = JJ_TINT[key].url; }); } catch {} };
  im.src = base; return base;
}
function jjJeju() { return LS.get('jjJeju', 'ship') === 'plane' ? 'plane' : 'ship'; }   /* 제주 가는 길: ⛴ 배 · ✈ 비행기(김포↔제주) */
const JJ_SVG = {
  car: '<svg viewBox="0 0 80 40" width="64" height="32" aria-hidden="true"><path d="M4 30V20c0-2 1-3 3-4l9-7c2-1.5 4-2 6-2h38c4 0 6 2 8 5l5 7c2 1 3 2 3 4v7z" fill="#fbfbfb" stroke="#3b3f45" stroke-width="1.6" stroke-linejoin="round"/><path d="M17 10h12v8H9zM32 10h13v8H32zM48 10h12c2 0 3 1 4 2l4 6H48z" fill="#2c3440"/><path d="M46 18v10M30 18v10" stroke="#9aa3ad" stroke-width="1"/><path d="M20 7h40" stroke="#6b737c" stroke-width="2" stroke-linecap="round"/><rect x="70" y="21" width="5" height="3" rx="1" fill="#ffd166"/><rect x="4" y="21" width="3" height="3" rx="1" fill="#e03131"/><circle cx="18" cy="30" r="6" fill="#23262b"/><circle cx="18" cy="30" r="2.6" fill="#c9ced4"/><circle cx="62" cy="30" r="6" fill="#23262b"/><circle cx="62" cy="30" r="2.6" fill="#c9ced4"/></svg>',
  back: '<svg viewBox="0 0 64 56" width="58" height="51" aria-hidden="true"><g><path d="M8 54V40c0-6 4-10 10-10h4c6 0 10 4 10 10v14z" fill="#2f6fdb"/><rect x="12" y="34" width="16" height="16" rx="4" fill="#f08a1c"/><path d="M14 36v-4M26 36v-4" stroke="#b25f0c" stroke-width="2"/><circle cx="20" cy="22" r="9" fill="#3a2414"/><path d="M10 20c0-7 4-11 10-11s10 4 10 11z" fill="#1f5fbf"/><path d="M8 20h24" stroke="#174a96" stroke-width="2.4" stroke-linecap="round"/></g><g><path d="M33 54V42c0-5 3.5-9 9-9h3c5.5 0 9 4 9 9v12z" fill="#2e9d5b"/><rect x="36" y="37" width="14" height="13" rx="4" fill="#ffd166"/><path d="M38 39v-3M48 39v-3" stroke="#c9a12a" stroke-width="2"/><circle cx="43.5" cy="26" r="8" fill="#3a2414"/><path d="M35 24.5c0-6 3.5-9.5 8.5-9.5s8.5 3.5 8.5 9.5z" fill="#1f7a45"/><path d="M33.5 24.5h20" stroke="#175c34" stroke-width="2.2" stroke-linecap="round"/></g><path d="M30 46l4-1" stroke="#f2c9a6" stroke-width="3" stroke-linecap="round"/></svg>',
  ship: '<svg viewBox="0 0 64 40" width="58" height="36" aria-hidden="true"><path d="M8 13h30l6 8H12z" fill="#fff" stroke="#3b3f45" stroke-width="1.4"/><rect x="16" y="6" width="14" height="7" rx="1.5" fill="#e8833a"/><path d="M18 9h10" stroke="#fff" stroke-width="1.6"/><path d="M2 21h60l-8 11H10z" fill="#2f6fdb" stroke="#1d4b98" stroke-width="1.4"/><circle cx="20" cy="26" r="1.8" fill="#fff"/><circle cx="30" cy="26" r="1.8" fill="#fff"/><circle cx="40" cy="26" r="1.8" fill="#fff"/><path d="M0 36c5 0 5-3 10-3s5 3 10 3 5-3 10-3 5 3 10 3 5-3 10-3 5 3 10 3" fill="none" stroke="#5cc3d1" stroke-width="2"/></svg>'
};
function jjCharHtml(kind) { return kind === 'ship' ? JJ_SVG.ship : kind === 'plane' ? `<svg class="jj-pl" viewBox="0 0 25 24" width="34" height="34" aria-hidden="true"><path d="${PLANE_D}" transform="translate(25,0) scale(-1,1)" fill="#fff" stroke="#0e3a4b" stroke-width="1.2"/></svg>` : /^car/.test(kind) ? `<img class="jj-carimg" data-jjcar="${kind + jjCarColor()[0]}" src="${jjCarSrc(kind)}" alt="">` : kind === 'back' ? `<img class="jj-broimg" src="${asset('assets/jj-brothers.png')}" alt="">` : `<img src="${asset('assets/mark-faces.png')}" alt="">`; }
const JJ_AIR = [['김포공항', 37.5583, 126.7906], ['제주공항', 33.5104, 126.4914]];
const JJ_PORTS = [['목포항', 34.7797, 126.3881], ['완도항', 34.3155, 126.758], ['녹동항', 34.524, 127.087]], JJ_JEJU = [33.5196, 126.5434];
const jjIsJeju = ll => ll[0] < 33.7 && ll[1] > 125.9 && ll[1] < 127.1;
async function jjLeg(a, b) {                                          // 11/08 한 구간: 도로(카카오 내비 길, 키 없으면 직선) · 제주 들고 날 때 = 가까운 항구까지 도로 → ⛴ 배 → 도로
  const road = async (x, y) => (await lvRoads([[{ lat: x[0], lng: x[1] }, { lat: y[0], lng: y[1] }]]))[0];
  const sea = (x, y) => { const mx = (x[0] + y[0]) / 2, my = (x[1] + y[1]) / 2 - .18; return Array.from({ length: 31 }, (_, k) => { const t = k / 30; return [(1 - t) * (1 - t) * x[0] + 2 * (1 - t) * t * mx + t * t * y[0], (1 - t) * (1 - t) * x[1] + 2 * (1 - t) * t * my + t * t * y[1]]; }); };
  const ja = jjIsJeju(a), jb = jjIsJeju(b), segs = [];
  if (ja === jb) { segs.push({ kind: 'road', pts: await road(a, b) }); return segs; }
  if (jjJeju() === 'plane') { const g = [JJ_AIR[0][1], JJ_AIR[0][2]], c = [JJ_AIR[1][1], JJ_AIR[1][2]], air = (x, y) => { const mx = (x[0] + y[0]) / 2, my = (x[1] + y[1]) / 2 + .55; return Array.from({ length: 41 }, (_, k) => { const t = k / 40; return [(1 - t) * (1 - t) * x[0] + 2 * (1 - t) * t * mx + t * t * y[0], (1 - t) * (1 - t) * x[1] + 2 * (1 - t) * t * my + t * t * y[1]]; }); };
    if (!ja) segs.push({ kind: 'road', pts: await road(a, g), to: '김포공항' }, { kind: 'air', pts: air(g, c), to: '제주공항' }, { kind: 'road', pts: await road(c, b) });
    else segs.push({ kind: 'road', pts: await road(a, c), to: '제주공항' }, { kind: 'air', pts: air(c, g), to: '김포공항' }, { kind: 'road', pts: await road(g, b) });
    return segs; }
  const main = ja ? b : a, pt = JJ_PORTS.map(p => ({ p, d: haversine({ lat: p[1], lng: p[2] }, { lat: main[0], lng: main[1] }) })).sort((x, y) => x.d - y.d)[0].p, port = [pt[1], pt[2]];
  if (!ja) { segs.push({ kind: 'road', pts: await road(a, port), to: pt[0] }, { kind: 'sea', pts: sea(port, JJ_JEJU), to: '제주항' }, { kind: 'road', pts: await road(JJ_JEJU, b) }); }
  else { segs.push({ kind: 'road', pts: await road(a, JJ_JEJU), to: '제주항' }, { kind: 'sea', pts: sea(JJ_JEJU, port), to: pt[0] }, { kind: 'road', pts: await road(port, b) }); }
  return segs;
}
function openJjPicker() {                                             // 11/08 ▶ 준준트립 설정: 캐릭터(그림) · 카니발 색 · 제주 가는 길
  const draw = () => { const ch = jjChar(), car = /^car/.test(ch);
    openSheet(`<div class="vf-sheet"><div class="hd"><button class="lnk" data-act="back">닫기</button><b>▶ 준준트립</b><span></span></div><div class="vf-scroll jjp" style="padding:16px">
      <p class="cap3">누가 달릴까?</p><div class="jjp-grid">${JJ_CHARS.map(([k, n]) => `<button type="button" class="jjp-c${ch === k ? ' on' : ''}" data-jjc="${k}"><span class="jjp-im jj-${k}">${jjCharHtml(k)}</span><b>${esc(n)}</b><small>${/^car/.test(k) ? '타이어 자국' : '발자국'}</small></button>`).join('')}</div>
      ${car ? `<p class="cap3" style="margin-top:16px">카니발 색</p><div class="jjp-col">${JJ_CAR_COLORS.map(([k, n, h]) => `<button type="button" class="${jjCarColor()[0] === k ? 'on' : ''}" data-jjcol="${k}" aria-label="${n}" title="${n}" style="--c:${h || '#ffffff'}"><i></i><small>${n}</small></button>`).join('')}</div>` : ''}
      <p class="cap3" style="margin-top:16px">제주 가는 길</p><div class="seg jjp-jeju"><button type="button" data-jjj="ship" class="${jjJeju() === 'ship' ? 'on' : ''}">⛴ 배 (목포·완도·녹동)</button><button type="button" data-jjj="plane" class="${jjJeju() === 'plane' ? 'on' : ''}">✈ 비행기 (김포 출발)</button></div>
      <p class="cap3" style="margin-top:14px">발자취 › 국내 지도 왼쪽 위 「▶ 준준트립」을 누르면 이 친구가 연도별 여행 순서대로 길을 따라가요</p></div></div>`);
    $('#sheet-inner').onclick = e => { const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'back') { closeSheet(); return renderSettings(); }
      if (b.dataset.jjc) { LS.set('jjChar', b.dataset.jjc); return draw(); }
      if (b.dataset.jjcol) { LS.set('jjCarColor', b.dataset.jjcol); return draw(); }
      if (b.dataset.jjj) { LS.set('jjJeju', b.dataset.jjj); return draw(); } }; };
  draw();
}
function jjTrip(btn) {
  const map = S.tmMap; if (S.jj) { S.jj.stop(); return; } if (!map || S.tmMode !== 'kr') return;
  const stops = jjStops(); if (stops.length < 2) return toast('국내 기록이 2곳 이상 있어야 해요');
  const wrap = map.getContainer().closest('.tm-mapw'), card = $('#tm-card'), ch = jjChar();
  const me = L.marker(stops[0].ll, { interactive: false, zIndexOffset: 1200, icon: L.divIcon({ className: 'jj-mk', html: `<span class="jj-hop jj-${ch}">${jjCharHtml(ch)}</span><b class="jj-lbl"></b>`, iconSize: [60, 44], iconAnchor: [30, 38] }) }).addTo(map);
  const yr = document.createElement('div'); yr.className = 'jj-year serif'; wrap?.appendChild(yr);
  const trail = L.layerGroup().addTo(map);
  btn.textContent = '■ 멈춤'; btn.classList.add('on'); if (!kakaoRestKey()) toast('카카오 키가 없으면 길 대신 직선으로 가요 (설정 › 카카오 REST)', 3500);
  const legs = []; const legOf = k => legs[k] ||= jjLeg(stops[k].ll, stops[k + 1].ll).catch(() => [{ kind: 'road', pts: [stops[k].ll, stops[k + 1].ll] }]);
  legOf(0); if (stops.length > 2) legOf(1);
  const kmOf = pts => { const c = [0]; for (let j = 1; j < pts.length; j++) c.push(c[j - 1] + haversine({ lat: pts[j - 1][0], lng: pts[j - 1][1] }, { lat: pts[j][0], lng: pts[j][1] })); return c; };
  const at = (pts, cum, f) => { const d = f * cum[cum.length - 1]; let j = 1; while (j < cum.length - 1 && cum[j] < d) j++; const s0 = cum[j - 1], s1 = cum[j] || s0 + 1e-9, r = Math.min(1, Math.max(0, (d - s0) / (s1 - s0))), p = pts[j - 1], q = pts[j] || p; return [[p[0] + (q[0] - p[0]) * r, p[1] + (q[1] - p[1]) * r], q[1] < p[1]]; };
  let skL = null, skR = null, skP = null, fpN = 0, i = 0, phase = 'dwell', t0 = performance.now(), lastStep = 0, alive = true, segs = null, si = 0, seg = null, cum = null, D = 0, kind = '';
  const el = () => me.getElement(), lblOf = () => el()?.querySelector('.jj-lbl'), hopEl = () => el()?.querySelector('.jj-hop');
  const setKind = k => { if (k === kind) return; kind = k; const ck = k === 'sea' ? 'ship' : k === 'air' ? 'plane' : ch, h = hopEl(); if (h) { h.className = `jj-hop jj-${ck}`; h.innerHTML = jjCharHtml(ck); } };
  const say = t => { const l = lblOf(); if (!l) return; if (t) { l.textContent = t; l.classList.add('on'); } else l.classList.remove('on'); };
  const mark = k => { const st = stops[k]; card?.querySelectorAll('.tl-now').forEach(x => x.classList.remove('tl-now')); card?.querySelector(st.sel)?.classList.add('tl-now');
    say(`${+st.d.slice(5, 7) && !st.home ? `${+st.d.slice(5, 7)}/${+st.d.slice(8, 10)} ` : ''}${st.name}`);
    if (yr.textContent !== st.d.slice(0, 4)) { yr.textContent = st.d.slice(0, 4); yr.classList.remove('pop'); void yr.offsetWidth; yr.classList.add('pop'); } sfx('arrive'); };
  const stop = () => { alive = false; S.jj = null; try { me.remove(); trail.remove(); } catch {} yr.remove(); card?.querySelectorAll('.tl-now').forEach(x => x.classList.remove('tl-now')); if (btn.isConnected) { btn.textContent = '▶ 준준트립'; btn.classList.remove('on'); } };
  const startSeg = now => { seg = segs[si]; cum = kmOf(seg.pts); const km = cum[cum.length - 1]; D = seg.kind === 'sea' ? 8400 : seg.kind === 'air' ? 7600 : Math.max(3600, Math.min(10400, 2800 + km * 16)); t0 = now; setKind(seg.kind);   // 11/08 절반 속도 (ZED: 너무 빠름)
    skL = skR = skP = null; if (seg.kind === 'road' && /^car/.test(ch)) { const o = { color: '#9a938b', weight: 3, opacity: .5, lineCap: 'butt', dashArray: '26 3 9 2', interactive: false }; skL = L.polyline([], o).addTo(trail); skR = L.polyline([], o).addTo(trail); }   // 차 = 두 줄 스키드 마크(연한 회색)
    if (seg.kind === 'sea') say('⛴ 배 타고 ' + (seg.to || '')); else if (seg.kind === 'air') say('✈ 비행기 타고 ' + (seg.to || '')); else say(''); hopEl()?.classList.toggle('go', seg.kind === 'road'); hopEl()?.classList.toggle('sail', seg.kind === 'sea'); };
  S.jj = { stop }; setKind('road'); mark(0);
  const tick = now => { if (!alive) return; if (S.tmMap !== map || !document.body.contains(map.getContainer())) return stop();
    if (phase === 'dwell') {
      if (now - t0 > 1700) { if (i >= stops.length - 1) { toast(`준준트립 끝! 국내 ${stops.length}곳`, 3000); return stop(); } phase = 'wait'; legOf(i).then(r => { if (!alive) return; segs = r; si = 0; legOf(i + 1 < stops.length - 1 ? i + 1 : i); phase = 'go'; startSeg(performance.now()); }); } }
    else if (phase === 'go') { const k = Math.min(1, (now - t0) / D), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2, [ll, west] = at(seg.pts, cum, e);
      me.setLatLng(ll); const fl = hopEl()?.firstElementChild; if (fl) { if (kind === 'air') { const j = Math.min(seg.pts.length - 1, Math.round(e * (seg.pts.length - 1)) + 1), q0 = seg.pts[j - 1], q1 = seg.pts[j] || q0, pa = map.latLngToLayerPoint(q0), pb = map.latLngToLayerPoint(q1); fl.style.transform = `rotate(${Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI}deg)`; }
        else { const carL = kind === 'road' && /^car/.test(ch); fl.style.transform = (ch === 'back' && kind === 'road') ? '' : (carL ? !west : west) ? 'scaleX(-1)' : ''; } }   // 카니발 그림은 왼쪽 보기 → 동쪽 갈 때 뒤집기 · 뒷모습은 그대로
      if (skL) { const p = map.latLngToLayerPoint(ll); if (!skP || Math.hypot(p.x - skP.x, p.y - skP.y) > 2) { const j = Math.min(seg.pts.length - 1, Math.round(e * (seg.pts.length - 1)) + 1), pa = map.latLngToLayerPoint(seg.pts[j - 1]), pb = map.latLngToLayerPoint(seg.pts[j] || seg.pts[j - 1]), dx = pb.x - pa.x, dy = pb.y - pa.y, ln = Math.hypot(dx, dy) || 1, nx = -dy / ln * 4, ny = dx / ln * 4;
          skL.addLatLng(map.layerPointToLatLng(L.point(p.x + nx, p.y + ny))); skR.addLatLng(map.layerPointToLatLng(L.point(p.x - nx, p.y - ny))); skP = p; } }
      if (seg.kind === 'road' && now - lastStep > (/^car/.test(ch) ? 420 : 260)) { sfx('step'); lastStep = now;
        if (!/^car/.test(ch)) { const j = Math.min(seg.pts.length - 1, Math.round(e * (seg.pts.length - 1)) + 1), q0 = seg.pts[j - 1], q1 = seg.pts[j] || q0, pa = map.latLngToLayerPoint(q0), pb = map.latLngToLayerPoint(q1), ang = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI + 90;
          L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'jj-fp', html: `<i style="transform:rotate(${ang.toFixed(0)}deg)${(fpN++ % 2) ? ' translateX(4px)' : ' translateX(-4px)'}"></i>`, iconSize: [14, 14], iconAnchor: [7, 7] }) }).addTo(trail); } }   // 걷는 친구 = 발자국 · 차 = 짧은 타이어 자국(두 줄) 콕콕 (11/08 선 → 자국)
      if (k >= 1) { if (seg.kind !== 'road') L.polyline(seg.pts, { color: seg.kind === 'sea' ? '#3d86d6' : '#ff7a59',   /* 11/08 비행기 = 코랄 (이사 보라와 구분) */ weight: 3, opacity: .85, dashArray: '4 6', lineCap: 'round', interactive: false }).addTo(trail);
        if (++si < segs.length) startSeg(now); else { i++; phase = 'dwell'; t0 = now; hopEl()?.classList.remove('go', 'sail'); setKind('road'); mark(i); } } }
    requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
function journeyFx(map, segs) {                                      // Leaflet: 한 명이 ✈/🚗 갈아타며 집 → 집
  if (REDUCE() || !segs.length) return; let kind = '';
  const m = L.marker(segs[0].pts?.[0] || [0, 0], { interactive: false, zIndexOffset: 900, icon: L.divIcon({ className: 'tm-plane tm-jr', html: '', iconSize: [24, 24], iconAnchor: [12, 12] }) }).addTo(map);
  const t0 = performance.now();
  const step = now => { if (S.tmMap !== map || !map._container || !document.body.contains(map._container)) return; const p = jPos(segs, Math.max(0, now - t0)), el = m.getElement();
    if (el) { el.style.opacity = p.hide ? 0 : 1; if (!p.hide) { if (p.kind !== kind) { kind = p.kind; el.innerHTML = kind === 'car' ? '<span class="car">🚗</span>' : PLANE_HTML(); }
      m.setLatLng(p.ll); const pa = map.latLngToLayerPoint(p.a), pb = map.latLngToLayerPoint(p.b), sp = el.firstChild;
      if (sp) sp.style.transform = kind === 'car' ? (pb.x > pa.x ? 'scaleX(-1)' : '') : `rotate(${Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI}deg)`; } }
    requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function planeFx(map, arcs) {                                      // 항로를 따라 ✈ 날기
  if (REDUCE() || !arcs.length) return; const planes = arcs.map(pts => ({ pts, m: L.marker(pts[0], { interactive: false, zIndexOffset: 800, icon: L.divIcon({ className: 'tm-plane', html: `<span><svg viewBox="0 0 25 24" width="20" height="20"><path d="${PLANE_D}" transform="translate(25,0) scale(-1,1)"/></svg></span>`, iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(map), off: Math.random() }));
  const t0 = performance.now(), D = 4200;
  const step = now => { if (S.tmMap !== map || !map._container || !document.body.contains(map._container)) return;
    for (const p of planes) { const k = ((((now - t0) / D) + p.off) % 1 + 1) % 1, f = k * (p.pts.length - 1), i = Math.floor(f), r = f - i, a = p.pts[i], b = p.pts[Math.min(i + 1, p.pts.length - 1)];
      const ll = [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r]; p.m.setLatLng(ll);
      const pa = map.latLngToLayerPoint(a), pb = map.latLngToLayerPoint(b), ang = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI; const sp = p.m.getElement()?.firstChild; if (sp) sp.style.transform = `rotate(${ang}deg)`; }
    requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function seasonFx(host, season) {                                  // 홈: 계절별 벚꽃·여름 반짝이·낙엽·눈
  if (REDUCE() || !host) return; host.querySelector('.season-fx')?.remove(); const k = SEASON_EN[season] || 'autumn', box = document.createElement('div'); box.className = 'season-fx ' + k;
  box.innerHTML = Array.from({ length: 16 }, () => `<i style="left:${(Math.random() * 100).toFixed(1)}%;--dx:${(Math.random() * 200 - 100).toFixed(0)}px;--r:${(Math.random() * 540).toFixed(0)}deg;animation-duration:${(7 + Math.random() * 7).toFixed(1)}s;animation-delay:-${(Math.random() * 10).toFixed(1)}s;transform:scale(${(.6 + Math.random() * .8).toFixed(2)})"></i>`).join('');
  host.appendChild(box);
}
const FX_SEL = '.jr-tile, .reco-card, .pc-log, .tp-sm, .tp-big, .gr-ph, .dcard, .log-card, .row-nl, .bdg';
let fxIO = null;
function fxObserve() {                                              // 카드가 화면에 들어올 때 살짝 떠오름
  if (REDUCE() || !('IntersectionObserver' in window)) return;
  fxIO ||= new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('fx-in'); fxIO.unobserve(e.target); } }), { threshold: .08 });
  const mark = root => root.querySelectorAll?.(FX_SEL).forEach(el => { if (el.dataset.fx) return; el.dataset.fx = 1; el.classList.add('fx-up'); fxIO.observe(el); });
  mark(document); new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && (n.matches?.(FX_SEL) ? mark(n.parentNode) : mark(n))))).observe(document.body, { childList: true, subtree: true });
}
function visitRaw(v) { return (v.photos && v.photos.length ? v.photos : v.photo ? [v.photo] : []).filter(x => photoUrl(x)); }
/* ---------------- 11/07 사진 보이는 위치 (화면 비율 따라 잘릴 때 초점 지정) ----------------
 * S.db.meta.photoPos = { '사진 경로 또는 주소': 'x% y%' } — 같은 사진이면 홈·여행 표지·카드·스크랩북 어디서나 같은 위치
 * 화면에 그려지는 모든 배경 사진·img 를 자동으로 찾아 적용 (MutationObserver) → 화면마다 따로 손댈 필요 없음
 */
const posKey = u => String(u || '').replace(/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\//, '');
function posGet(u) { const m = S.db?.meta?.photoPos; return m ? m[posKey(u)] || null : null; }
function zoomGet(u) { const m = S.db?.meta?.photoZoom; return m ? m[posKey(u)] || null : null; }   /* 11/07 사진 크기 { z: 0.5~3, r: 가로/세로 비율 } */
function zoomSize(zm, w, h) {                                        // 틀(w×h)에 「꽉 채움 × z」 크기 → background-size (%)
  if (!zm || !w || !h) return ''; const rf = w / h, ri = zm.r || rf, z = zm.z || 1;
  return ri > rf ? `${(ri / rf * 100 * z).toFixed(1)}% ${(100 * z).toFixed(1)}%` : `${(100 * z).toFixed(1)}% ${(rf / ri * 100 * z).toFixed(1)}%`;
}
function posApply(root) {
  if (!(S.db?.meta?.photoPos || S.db?.meta?.photoZoom) || !root || root.nodeType !== 1) return;
  const one = el => { if (el.closest('.ps-box, .lb')) return;   /* 11/07 편집 창 미리보기·사진 크게 보기는 건드리지 않음 (저장된 값으로 되돌려 고정되던 문제) */
    if (el.tagName === 'IMG') { const p = posGet(el.getAttribute('src')); if (p && el.style.objectPosition !== p) el.style.objectPosition = p; return; }
    const bg = el.style?.backgroundImage; if (!bg || bg.indexOf('url(') < 0) return; const u = (bg.match(/url\(["']?([^"')]+)["']?\)/) || [])[1]; if (!u) return;
    const p = posGet(u); if (p && el.style.backgroundPosition !== p) el.style.backgroundPosition = p;
    const zm = zoomGet(u); if (zm && zm.z !== 1 && !/gradient/.test(bg)) { const sz = zoomSize(zm, el.clientWidth, el.clientHeight); if (sz && el.style.backgroundSize !== sz) { el.style.backgroundSize = sz; el.style.backgroundRepeat = 'no-repeat'; } } };
  one(root); root.querySelectorAll?.('[style*="background-image"], img').forEach(one);
}
function posWatch() {
  if (S._posObs) return; S._posObs = new MutationObserver(ms => { for (const m of ms) { if (m.type === 'attributes') posApply(m.target); else m.addedNodes.forEach(posApply); } });
  S._posObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'src'] }); posApply(document.body);
  let rz = 0; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => posApply(document.body), 200); });
  document.addEventListener('click', e => { const b = e.target.closest('[data-posu]'); if (b) { e.stopPropagation(); e.preventDefault(); openPosEditor(b.dataset.posu); } }, true);
}
function openPosEditor(url) {                                          // 11/07 보이는 위치 + 사진 크기: 큰 사진에 점 찍기 · 아래 틀(PC 가로·폰 세로·정사각)을 끌어서 옮기기 · 크기 －/＋ (50%~300%)
  if (isRO()) return goToken(); if (!url) return; const k = posKey(url); let [x, y] = (posGet(url) || '50% 50%').split(' ').map(v => parseFloat(v)), z = zoomGet(url)?.z || 1, r = zoomGet(url)?.r || 0;
  document.querySelector('.gy-pop')?.remove(); const el = document.createElement('div'); el.className = 'gy-pop'; document.body.appendChild(el);
  el.innerHTML = `<div class="gy-box ps-box" role="dialog" aria-label="보이는 위치"><b>⌖ 보이는 위치 · 크기</b><p class="cap3">위 사진에서 꼭 보일 곳을 누르거나, 아래 틀 속 사진을 끌어서 옮기세요 · 크기 －/＋ · 이 사진이 나오는 모든 화면에 적용</p>
    <div class="ps-main"><span class="ps-in"><img src="${url}" alt="" draggable="false"><i class="ps-dot"></i></span></div>
    <div class="ps-zb2"><span>사진 크기</span><button type="button" data-psz="-1">－</button><b class="ps-zl">100%</b><button type="button" data-psz="1">＋</button><small>100%보다 작으면 사진 전체가 보이고 빈 곳은 바탕색</small></div>
    <div class="ps-prev"><div><span class="ps-w" style="background-image:url('${url}')"></span><small>PC 가로 · 여행 표지</small></div><div><span class="ps-t" style="background-image:url('${url}')"></span><small>폰·카드 세로</small></div><div><span class="ps-s" style="background-image:url('${url}')"></span><small>정사각</small></div></div>
    <div class="gy-btns"><button type="button" data-psc="1">처음대로</button><button type="button" data-psx="1">취소</button><button type="button" class="pri" data-psok="1">저장</button></div></div>`;
  const img = el.querySelector('.ps-main img'), dot = el.querySelector('.ps-dot'), pv = [...el.querySelectorAll('.ps-prev span')];
  const draw = () => { const p = `${x.toFixed(1)}% ${y.toFixed(1)}%`; dot.style.left = x + '%'; dot.style.top = y + '%'; el.querySelector('.ps-zl').textContent = Math.round(z * 100) + '%';
    pv.forEach(s0 => { s0.style.backgroundPosition = p; s0.style.backgroundSize = z === 1 ? 'cover' : zoomSize({ z, r }, s0.clientWidth, s0.clientHeight); s0.style.backgroundRepeat = 'no-repeat'; }); };
  img.onload = () => { r = img.naturalWidth / img.naturalHeight; draw(); }; if (img.complete && img.naturalWidth) r = img.naturalWidth / img.naturalHeight;
  const at = e => { const rc = img.getBoundingClientRect(); x = Math.max(0, Math.min(100, (e.clientX - rc.left) / rc.width * 100)); y = Math.max(0, Math.min(100, (e.clientY - rc.top) / rc.height * 100)); draw(); };
  const main = el.querySelector('.ps-in'); let md = false;
  main.onpointerdown = e => { md = true; main.setPointerCapture?.(e.pointerId); at(e); }; main.onpointermove = e => { if (md) at(e); }; main.onpointerup = main.onpointercancel = () => { md = false; };
  pv.forEach(s0 => { let d0 = null;   // 틀 속 사진 끌어서 옮기기 (끄는 방향으로 사진이 따라옴)
    s0.onpointerdown = e => { s0.setPointerCapture?.(e.pointerId); d0 = { cx: e.clientX, cy: e.clientY, x, y }; };
    s0.onpointermove = e => { if (!d0) return; const k2 = 100 / Math.max(.3, z); x = Math.max(0, Math.min(100, d0.x - (e.clientX - d0.cx) / s0.clientWidth * k2)); y = Math.max(0, Math.min(100, d0.y - (e.clientY - d0.cy) / s0.clientHeight * k2)); draw(); };
    s0.onpointerup = s0.onpointercancel = () => { d0 = null; }; });
  el.querySelector('.ps-prev').addEventListener('wheel', e => { e.preventDefault(); z = Math.max(.5, Math.min(3, +(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)).toFixed(2))); if (Math.abs(z - 1) < .04) z = 1; draw(); }, { passive: false });
  draw();
  const close = () => { el.remove(); document.removeEventListener('keydown', key, true); }, key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', key, true);
  el.onclick = e => { e.stopPropagation(); const b = e.target.closest('button'); if (e.target === el) return close(); if (!b) return;
    if (b.dataset.psz) { const st = [.5, .6, .7, .8, .9, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5, 3], d = +b.dataset.psz; let n = d > 0 ? st.find(v => v > z + .001) : [...st].reverse().find(v => v < z - .001); z = n ?? z; return draw(); }
    if (b.dataset.psc) { x = 50; y = 50; z = 1; return draw(); } if (b.dataset.psx) return close();
    if (b.dataset.psok) { const m = (S.db.meta.photoPos ||= {}), mz = (S.db.meta.photoZoom ||= {});
      if (Math.abs(x - 50) < .5 && Math.abs(y - 50) < .5) delete m[k]; else m[k] = `${x.toFixed(1)}% ${y.toFixed(1)}%`;
      if (z === 1) delete mz[k]; else mz[k] = { z, r: +(r || 1).toFixed(4) }; markDirty();
      document.querySelectorAll('[style*="background-image"], img').forEach(n => { const u = n.tagName === 'IMG' ? n.getAttribute('src') : (n.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/) || [])[1]; if (!u || posKey(u) !== k) return;
        if (n.tagName === 'IMG') { n.style.objectPosition = m[k] || ''; return; } n.style.backgroundPosition = m[k] || ''; if (/gradient/.test(n.style.backgroundImage)) return; n.style.backgroundSize = mz[k] ? zoomSize(mz[k], n.clientWidth, n.clientHeight) : ''; if (mz[k]) n.style.backgroundRepeat = 'no-repeat'; });
      toast('보이는 위치·크기 저장 · 모든 화면에 적용'); close(); } };
}
function openLightbox(srcs, i = 0, cap = '', meta = null) {        // 사진 크게 보기 (좌우 넘김 · 스와이프) · 11/07 어디서 열어도 같은 버튼 줄
  /* meta: { raws[], date | dates[], who, covers: [{ label, now: () => path, set: path => {} }], growth (기본 true), extra: [{ label: i => '', click: i => {} }], del: i => bool, delLabel } */
  document.getElementById('lb')?.remove(); if (!srcs.length) return; meta = meta || {};
  const el = document.createElement('div'); el.id = 'lb'; el.className = 'lb'; document.body.appendChild(el);
  const rw = !isRO(), raw = () => meta.raws?.[i], dt = () => meta.dates?.[i] || meta.date || null;
  let z = 1, tx = 0, ty = 0;   /* 11/07 확대 · 이동 */
  const im = () => el.querySelector('img');
  const zApply = () => { const m = im(); if (!m) return; const w = m.offsetWidth, h = m.offsetHeight, mx = (w * z - w) / 2, my = (h * z - h) / 2; tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty));
    m.style.transform = z > 1 ? `translate(${tx}px,${ty}px) scale(${z})` : ''; el.classList.toggle('zoomed', z > 1); const r = el.querySelector('.lb-z'); if (r) { r.hidden = z <= 1; r.textContent = `${Math.round(z * 100)}% · 원래 크기`; } };
  const zAt = (nz, px, py) => { const m = im(); if (!m) return; nz = Math.max(1, Math.min(6, nz)); const rc = m.getBoundingClientRect(), cx = rc.left + rc.width / 2 - tx, cy = rc.top + rc.height / 2 - ty, rx = px - cx, ry = py - cy;
    tx = rx - (rx - tx) * nz / z; ty = ry - (ry - ty) * nz / z; z = nz; if (z < 1.03) { z = 1; tx = ty = 0; } zApply(); };
  const zReset = () => { z = 1; tx = ty = 0; zApply(); };
  const draw = () => { if (!srcs.length) return el.remove(); i = Math.min(i, srcs.length - 1);
    const covers = rw && raw() ? (meta.covers || []).filter(Boolean) : [], gr = rw && raw() && meta.growth !== false && !/^local:/.test(raw());
    z = 1; tx = 0; ty = 0;   /* 11/07 넘기면 원래 크기 */
    el.innerHTML = `<img src="${srcs[i]}" alt="" draggable="false"><button class="lb-z" data-lbz="1" hidden>원래 크기</button><button class="x" data-lbx="1">✕</button>${srcs.length > 1 ? `<button class="pv" data-lbp="-1">‹</button><button class="nx" data-lbp="1">›</button>` : ''}<p class="cap">${esc(cap)}${srcs.length > 1 ? ` · ${i + 1}/${srcs.length}` : ''}</p>
      <div class="lb-acts">${covers.map((c, k) => { const on = c.now() === raw(); return `<button class="lb-gr${on ? ' on' : ''}" data-lbcv="${k}" ${on ? 'disabled' : ''}>${on ? '✓' : '★'} ${esc(c.label)}${on ? '' : '로'}</button>`; }).join('')}${gr ? '<button class="lb-gr" data-lbg="1">🌱 성장앨범</button>' : ''}${(meta.extra || []).map((x, k) => `<button class="lb-gr" data-lbe="${k}">${esc(x.label(i))}</button>`).join('')}${rw ? '<button class="lb-gr" data-lbpos="1">⌖ 위치</button>' : ''}<button class="lb-gr" data-lbdl="1">⬇ 저장</button>${rw && meta.del ? `<button class="lb-gr lb-del" data-lbdel="1">🗑 ${esc(meta.delLabel || '빼기')}</button>` : ''}</div>`; };
  const save = async () => { const u = srcs[i], name = `jjtrip_${(dt() || cap || 'photo').replace(/[^\w가-힣.-]+/g, '_')}_${i + 1}.jpg`;
    try { const bl = await (await fetch(u)).blob(), a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); } catch { window.open(u, '_blank'); } };
  draw();
  el.onclick = async e => { const b = e.target.closest('button'); if (!b) { if (e.target === el) el.remove(); return; }
    if (b.dataset.lbg) return openGrowthPicker({ raws: meta.raws, dates: meta.dates, date: meta.date, who: meta.who, pre: [raw()] });   /* 11/07 넣기 창 하나로 */
    if (b.dataset.lbcv != null) { meta.covers[+b.dataset.lbcv].set(raw()); return draw(); }
    if (b.dataset.lbe != null) return meta.extra[+b.dataset.lbe].click(i);
    if (b.dataset.lbz) return zReset();
    if (b.dataset.lbdl) return save();
    if (b.dataset.lbpos) return openPosEditor(srcs[i]);   /* 11/07 보이는 위치 */
    if (b.dataset.lbdel) { if (!confirm(`이 사진을 ${meta.delLabel || '빼기'} 할까요?\n(사진 파일은 저장소에 남아 있어요)`)) return; if (meta.del(i) !== false) { srcs.splice(i, 1); meta.raws?.splice(i, 1); meta.dates?.splice(i, 1); toast('뺐어요'); draw(); } return; }
    if (b.dataset.lbx) el.remove(); if (b.dataset.lbp) { i = (i + +b.dataset.lbp + srcs.length) % srcs.length; draw(); } };
  /* 11/07 확대: PC = 휠·더블클릭·끌기 / 폰 = 두 손가락·두 번 탭·한 손가락 이동 (확대 중엔 좌우 넘김 대신 이동) */
  el.addEventListener('wheel', e => { if (!e.target.closest('#lb > img')) return; e.preventDefault(); zAt(z * (e.deltaY < 0 ? 1.18 : 1 / 1.18), e.clientX, e.clientY); }, { passive: false });
  el.addEventListener('dblclick', e => { if (!e.target.closest('#lb > img')) return; z > 1 ? zReset() : zAt(2.5, e.clientX, e.clientY); });
  let pd = null; el.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || z <= 1 || !e.target.closest('#lb > img')) return; e.preventDefault(); pd = { x: e.clientX, y: e.clientY, tx, ty }; el.classList.add('panning'); });
  window.addEventListener('pointermove', e => { if (!pd) return; tx = pd.tx + e.clientX - pd.x; ty = pd.ty + e.clientY - pd.y; zApply(); });
  window.addEventListener('pointerup', () => { if (pd) { pd = null; el.classList.remove('panning'); } });
  let tch = null, lastTap = 0;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), mid = t => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  el.addEventListener('touchstart', e => { if (e.target.closest('button')) return; const t = e.touches;
    if (t.length === 2) { tch = { pinch: true, d0: dist(t), z0: z, moved: true }; return; }
    if (t.length === 1) { tch = { x0: t[0].clientX, y0: t[0].clientY, tx0: tx, ty0: ty, moved: false };
      const now = Date.now(); if (lastTap && now - lastTap.at < 300 && Math.hypot(lastTap.x - t[0].clientX, lastTap.y - t[0].clientY) < 30 && e.target.closest('#lb > img')) { e.preventDefault(); z > 1 ? zReset() : zAt(2.5, t[0].clientX, t[0].clientY); lastTap = 0; tch.moved = true; tch.dbl = true; } } }, { passive: false });   // 두 번 탭 = 앞 탭이 안 움직인 짧은 탭일 때만
  el.addEventListener('touchmove', e => { if (!tch) return; const t = e.touches;
    if (tch.pinch && t.length === 2) { e.preventDefault(); const [mx, my] = mid(t), nz = tch.z0 * dist(t) / tch.d0; zAt(nz, mx, my); return; }
    if (t.length === 1 && z > 1) { e.preventDefault(); tch.moved = true; tx = tch.tx0 + t[0].clientX - tch.x0; ty = tch.ty0 + t[0].clientY - tch.y0; zApply(); } }, { passive: false });
  el.addEventListener('touchend', e => { if (!tch) return; const c = tch; if (e.touches.length) { if (c.pinch && e.touches.length === 1) tch = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, tx0: tx, ty0: ty, moved: true }; return; } tch = null;
    const ce = e.changedTouches[0], still = Math.hypot(ce.clientX - c.x0, ce.clientY - c.y0) < 10; lastTap = !c.pinch && !c.dbl && still ? { at: Date.now(), x: ce.clientX, y: ce.clientY } : 0;
    if (c.pinch || c.moved || z > 1) return; const dx = ce.clientX - c.x0; if (Math.abs(dx) > 50 && srcs.length > 1) { i = (i + (dx < 0 ? 1 : -1) + srcs.length) % srcs.length; draw(); } });
  document.addEventListener('keydown', function k(ev) { if (!document.getElementById('lb')) return document.removeEventListener('keydown', k); if (ev.key === '+' || ev.key === '=') { const m = im(); const r = m?.getBoundingClientRect(); if (r) zAt(z * 1.3, r.left + r.width / 2, r.top + r.height / 2); return; } if (ev.key === '-') { const m = im(); const r = m?.getBoundingClientRect(); if (r) zAt(z / 1.3, r.left + r.width / 2, r.top + r.height / 2); return; } if (ev.key === '0') return zReset(); if (ev.key === 'Escape') el.remove(); if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { i = (i + (ev.key === 'ArrowRight' ? 1 : -1) + srcs.length) % srcs.length; draw(); } });
}
/* 11/07 사진 크게 보기 공통 meta — 방문 기록 */
function visitLbMeta(p, v, after) {
  const t = v.trip && S.db.trips.find(x => x.id === v.trip), raws = visitRaw(v);
  return { raws, date: v.date, who: v.who,
    covers: [{ label: '장소 대표', now: () => p.coverPhoto || familyPhotoRaw(p), set: ph => { p.coverPhoto = ph; markDirty(); after?.(); toast('장소 대표 사진으로 지정'); } },
      t && { label: '여행 표지', now: () => t.coverPhoto, set: ph => { t.coverPhoto = ph; markDirty(); toast(`「${tripName(t)}」 여행 표지로 지정`); } }],
    delLabel: '기록에서 빼기', del: k => { const ph = raws[k]; v.photos = visitRaw(v).filter(x => x !== ph); v.photo = v.photos[0] || null; if (p.coverPhoto === ph) delete p.coverPhoto; markDirty(); after?.(); } };
}

/* ---------------- 뷰 전환 ---------------- */
/* 11/05 폰 뒤로 가기: 한 번에 하나씩 닫기(사진 → 지도 크게 → 창 → 여행 상세 → 홈) · 홈에서 누르면 「나갈까요?」 */
function backStep() {
  const lb = $('#lb'); if (lb) { lb.remove(); return true; }
  const gp = $('#grplay'); if (gp) { gp.querySelector('[data-gp=x]')?.click(); if ($('#grplay')) gp.remove(); return true; }
  const lt = document.querySelector('.loctitle'); if (lt) { lt.remove(); return true; }
  if (S.tmFull) { S.tmFull = false; document.body.classList.remove('tm-full-on'); drawTravelCard(); return true; }
  if ($('#menu')) { closeMenu(); return true; }
  if (!$('#sheet').hidden) {
    if (S.sheetDirty && !confirm('작성 중인 내용이 있습니다. 창을 닫을까요?')) return true;
    const bk = $('#sheet-inner').querySelector('[data-act=back], .hd .back');   /* 창 안의 「‹ / 취소」 = 그 창이 정한 위 단계(상위 창 또는 닫기) */
    if (bk) { const before = $('#sheet-inner').innerHTML.length; S.sheetDirty = false; bk.click(); if ($('#sheet').hidden || $('#sheet-inner').innerHTML.length !== before) return true; }
    closeSheet(); return true; }
  if (S.view === 'trips' && S.trip) { S.trip = null; renderTrips(); return true; }
  if (S.view && S.view !== 'home') { showView('home'); return true; }
  return false;
}
function askExit() {
  if ($('#exitask')) return; const el = document.createElement('div'); el.id = 'exitask'; el.className = 'exitask';
  el.innerHTML = `<div class="ex-box"><img src="${asset('assets/mark-faces.png')}" alt=""><b>준준 TRIP을 나갈까요?</b><div class="ex-btns"><button data-ex="stay">계속 보기</button><button data-ex="go" class="pri">나가기</button></div></div>`;
  document.body.appendChild(el);
  el.onclick = e => { const b = e.target.closest('[data-ex]'); if (!b && e.target !== el) return; el.remove(); if (b?.dataset.ex === 'go') { S.exiting = true; history.back(); } else armGuard(); };
}
/* 크롬은 화면을 건드리지 않고 만든 뒤로 가기 기록은 건너뜀 → 가드는 「터치·클릭·키 입력 때」 다시 깔기 */
let guardOn = false;
function armGuard() { if (guardOn || S.exiting) return; try { history.pushState({ jj: 'guard' }, ''); guardOn = true; } catch {} }
function initBackNav() {
  try { history.replaceState({ jj: 'root' }, ''); } catch { return; }
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => window.addEventListener(ev, armGuard, { capture: true, passive: true }));
  window.addEventListener('popstate', () => {
    if (S.exiting) return; guardOn = false;
    const ex = $('#exitask'); if (ex) { ex.remove(); armGuard(); return; }
    if (backStep()) { armGuard(); return; }   /* 다음 터치 때 다시 깔리지만, 바로 한 번 더 깔아 둠 */
    askExit();   /* 지금은 root — 「나가기」면 한 번 더 뒤로 → 앱 종료 */
  });
}
/* 11/06 메뉴 탭을 누르면 그 탭의 첫 화면부터 (보던 여행 상세·열린 창 닫기) */
function navTo(v) {
  if (!$('#sheet').hidden) { if (S.sheetDirty && !confirm('작성 중인 내용이 있습니다. 창을 닫고 이동할까요?')) return; closeSheet(); }
  $('#lb')?.remove(); if (S.tmFull) { S.tmFull = false; document.body.classList.remove('tm-full-on'); }
  if (v === 'trips') S.trip = null;
  showView(v); window.scrollTo?.(0, 0); document.querySelector({ trips: '#view-trips', journal: '#view-journal', food: '#view-food', settings: '#view-settings', home: '#view-home' }[v] || '#main')?.scrollTo?.(0, 0);
}
/* 12/12 3D 지도는 앱 안 탭(iframe)으로 — 메뉴 그대로 두고 다른 탭으로 바로 이동 */
/* 12/13 장소 → 3D 지도: 연결표(index3d) 우선, 없으면 3D 지도 중심 1.5km 안의 가장 가까운 곳 */
function m3Of(p) { if (!p) return ''; const I = window.IDX3D || {}; if (I[p.id]) return I[p.id]; const L = window.SPOTLL3D; if (!L || p.lat == null) return '';
  let best = '', bd = 1.5; for (const [k, , la, lo] of L) { const d = Math.hypot((la - p.lat) * 111, (lo - p.lng) * 111 * Math.cos(p.lat * Math.PI / 180)); if (d < bd) { bd = d; best = k + '-b'; } } return best; }
function map3dLoad(hash) {
  const f = $('#map3d-frame'); if (!f) return;
  if (hash != null) S.m3h = hash;
  const h = S.m3h || 'korea-b';
  if (!f.src) { f.src = 'map/index.html?embed=1#' + h; return; }
  try { if (hash != null && f.contentWindow.location.hash !== '#' + h) f.contentWindow.location.hash = h; } catch (e) { f.src = 'map/index.html?embed=1#' + h; }
}
function open3D(hash) { map3dLoad(hash || 'korea-b'); navTo('map3d'); }
/* ---------------- 12/23 길찾기: 홈 카드 + 메뉴 화면 → 준준지도의 대중교통·걷기·자동차 길찾기로 바로 연결 ---------------- */
const RT_WORK = { n: '신라교역 (회사)', la: 37.56816, lo: 127.1596, k: 'w' };
const rtHome = () => { const b = (S.db?.bases || []).find(x => x.id === 'b_home') || {}; return { n: '우리 집', la: +b.lat || 37.5815, lo: +b.lng || 127.2131, k: 'h' }; };
const rtRec = () => LS.get('rtRec', []);
const rtFromName = () => S.rtFrom ? S.rtFrom.n.replace(' (회사)', '') : '내 위치';
const RT_MODE = [['tr', '🚇 대중교통'], ['wk', '🚶 걷기'], ['car', '🚗 자동차']];
const rtBtn = (o, ico, cls = '') => `<button type="button" class="${cls}" data-rto="${esc(JSON.stringify(o))}">${ico ? `<i>${ico}</i>` : ''}<span>${esc(o.n.replace(' (회사)', ''))}</span></button>`;
function rtCard(k) {
  const m = LS.get('rtMode', 'tr');
  return `<section class="rt-card ${k}" data-rt><div class="rt-h"><b>🧭 길찾기</b><div class="rt-md" role="group" aria-label="이동 방법">${RT_MODE.map(([v, t]) => `<button type="button" data-rm="${v}" class="${v === m ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <form class="rt-f"><button type="button" class="rt-from" data-rf title="출발지 바꾸기">📍 <span>${esc(rtFromName())}</span> ▾</button><em>→</em><input type="search" placeholder="${k === 'pc' ? '어디로 갈까요? 역 · 장소 · 주소' : '역 · 장소 · 주소'}" autocomplete="off" aria-label="도착지"><button class="rt-go">길찾기</button></form>
    <div class="rt-sg" hidden></div>
    <div class="rt-ch">${rtBtn(rtHome(), '🏠')}${rtBtn(RT_WORK, '🏢')}${rtRec().filter(o => o.k !== 'h' && o.n !== RT_WORK.n).slice(0, k === 'nav' ? 0 : 2).map(o => rtBtn(o, '🕘')).join('')}<button type="button" data-rs><i>🗺️</i><span>지하철 노선도</span></button></div></section>`;
}
/* 12/27 홈: 상식 퀴즈와 놀이 바로가기 (ZED: 기능이 어디 있는지 몰라서 못 씀) */
const PL_GO = [['🚄', '기차 여행', { a: 'kr', k: 'ktx' }], ['🛂', '지역 여권', { a: 'pass' }], ['🎨', '시·군 색칠', { a: 'kr', k: 'muni' }], ['🍎', '특산물 찾기', { a: 'kr', k: 'spec' }], ['🌸', '벚꽃·단풍', { a: 'kr', k: 'flo' }], ['🛣️', '휴게소', { a: 'kr', k: 'road' }], ['▶️', '여행 연대기', { a: 'tl' }], ['🎮', '전체 놀이', { a: 'menu' }]];
function plCard(k) {
  const t = window.JJTrivia ? JJTrivia.state() : null;
  return `<section class="pl-card ${k}" data-pl><button type="button" class="pl-q" data-plq><i>🧠</i><span><b>${t && t.done ? '상식 퀴즈' : '오늘의 상식 3문제'}</b><small>${t && t.done ? `오늘은 다 풀었어요 · ${t.st}일 연속` : `${t ? t.who + ' · ' : ''}가족이 같은 문제`}</small></span><em>풀기</em></button>
    <div class="pl-g">${PL_GO.map(([i, n], x) => `<button type="button" data-plg="${x}"><i>${i}</i><span>${n}</span></button>`).join('')}</div></section>`;
}
document.addEventListener('click', e => {
  const q = e.target.closest?.('[data-plq]'), g = e.target.closest?.('[data-plg]');
  if (q && window.JJTrivia) { if (JJTrivia.state().done) JJTrivia.open(); else JJTrivia.daily(); }
  else if (g) rtSend(PL_GO[+g.dataset.plg][2]);
});
window.addEventListener('jjtrivia', () => { document.querySelectorAll('[data-pl]').forEach(c => { c.outerHTML = plCard(c.classList.contains('pc') ? 'pc' : 'ph'); }); });
let RT_IX = null;
async function rtIndex() {
  if (RT_IX) return RT_IX; const A = [];
  try { const T = await (await fetch('map/transit.json')).json(), ln = {}; for (const l of T.L) for (const i of l.s) (ln[i] = ln[i] || new Set()).add(l.n.replace(/\(.*/, '')); T.S.forEach((x, i) => A.push({ n: x[0].endsWith('역') ? x[0] : x[0] + '역', la: x[1], lo: x[2], k: 'st', s: [...(ln[i] || [])].slice(0, 3).join(' · ') })); for (const t of T.T) A.push({ n: t[0], la: t[1], lo: t[2], k: 'tm', s: '버스터미널' }); for (const a of T.A) A.push({ n: a[0], la: a[1], lo: a[2], k: 'ap', s: '공항' }); } catch { return []; }
  return RT_IX = A;
}
const RT_ICO = { st: '🚇', tm: '🚍', ap: '✈️', p: '📍', b: '🏨', h: '🏠', w: '🏢', k: '🔎' };
async function rtLocal(q) {
  const t = q.replace(/\s+/g, '').toLowerCase(), sc = n => { const x = n.replace(/\s+/g, '').toLowerCase(), i = x.indexOf(t); return i < 0 ? 99 : (x === t ? -6 : x === t + '역' ? -5 : 0) + (i ? 2 : 0) + x.length * .04; }, L = [];
  for (const b of S.db.bases) if (b.lat) L.push({ n: b.name, la: +b.lat, lo: +b.lng, k: 'b', s: '저장한 거점' });
  for (const p of S.db.places) if (hasCoord(p)) L.push({ n: p.name, la: +p.lat, lo: +p.lng, k: 'p', s: `${kindLabel(p)} · ${areaOf(p)}` });
  return [...L, ...await rtIndex()].map(o => [sc(o.n), o]).filter(x => x[0] < 50).sort((a, b) => a[0] - b[0]).slice(0, 7).map(x => x[1]);
}
let rtSeq = 0;
async function rtSuggest(card, q) {
  const id = ++rtSeq, box = card.querySelector('.rt-sg'); q = q.trim(); if (!q) { box.hidden = true; box.innerHTML = ''; return []; }
  const draw = (L, busy) => { if (id !== rtSeq || !box.isConnected) return; box.hidden = false; box.innerHTML = L.map(o => `<button type="button" data-rto="${esc(JSON.stringify(o))}"><i>${RT_ICO[o.k] || '📍'}</i><span><b>${esc(o.n)}</b><small>${esc(o.s || '')}</small></span></button>`).join('') || `<p>${busy ? '찾는 중…' : '찾지 못했어요. 역 이름이나 다른 이름으로 찾아 보세요.'}</p>`; };
  const A = await rtLocal(q); draw(A, true); let K = []; try { if (await loadKakao(true)) K = (await kakaoSearch(q)).map(d => ({ n: d.name, la: d.lat, lo: d.lng, k: 'k', s: d.address })); } catch {}
  const all = [...A, ...K.filter(o => !A.some(a => a.n === o.n && Math.hypot(a.la - o.la, a.lo - o.lo) < .003))].slice(0, 10); draw(all, false); return all;
}
/* 준준지도로 넘기기: 이미 전국 지도가 열려 있으면 바로, 아니면 여는 동안 기억 */
async function rtSend(a, k = 'korea') {
  const f = $('#map3d-frame'); let cur = ''; try { cur = (f.contentWindow.location.hash || '').slice(1).replace(/-[bc]$/, ''); } catch (e) {}
  if (f.src && cur === k) f.contentWindow.postMessage({ ft3d: 'auto', auto: a }, location.origin); else { try { sessionStorage.setItem('ft3dAuto', JSON.stringify(a)); } catch (e) {} map3dLoad(k + '-b'); }
  navTo('map3d');
}
async function rtGo(to) {
  const mode = LS.get('rtMode', 'tr'), a = { a: 'nav', mode, to }; if (S.rtFrom) a.from = S.rtFrom;
  if (S.rtFrom && Math.hypot(S.rtFrom.la - to.la, S.rtFrom.lo - to.lo) < .0005) return toast('출발지와 도착지가 같아요');
  LS.set('rtRec', [to, ...rtRec().filter(o => o.n !== to.n)].slice(0, 8));
  let k = 'korea'; if (mode === 'wk') { const A = (await jjAreas()).filter(m => to.la > m[1] && to.la < m[2] && to.lo > m[3] && to.lo < m[4]).sort((x, y) => jjSpan(x) - jjSpan(y)); if (A[0]) k = A[0][0]; }   /* 걷기는 골목길이 있는 동네 지도에서 */
  rtSend(a, k);
}
document.addEventListener('click', e => {
  const c = e.target.closest && e.target.closest('[data-rt]'); if (!c) { if (!e.target.closest?.('.rt-sg')) $$('.rt-sg').forEach(b => { b.hidden = true; }); return; }
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.rm) { LS.set('rtMode', b.dataset.rm); $$('.rt-md button').forEach(x => x.classList.toggle('on', x.dataset.rm === b.dataset.rm)); return; }
  if (b.dataset.rto) return rtGo(JSON.parse(b.dataset.rto));
  if (b.dataset.rs != null) return rtSend({ a: 'smap' });
  if (b.dataset.rf != null) { e.stopPropagation(); const O = [['me', '📍 내 위치 (GPS)', !S.rtFrom], ['h', '🏠 우리 집', S.rtFrom?.k === 'h'], ['w', '🏢 회사', S.rtFrom?.n === RT_WORK.n], ...S.db.bases.filter(x => x.lat && x.id !== 'b_home').map(x => [x.id, '🏨 ' + esc(x.name), S.rtFrom?.n === x.name])]; pickMenu(b, O, v => { const x = S.db.bases.find(q => q.id === v); S.rtFrom = v === 'me' ? null : v === 'h' ? rtHome() : v === 'w' ? RT_WORK : { n: x.name, la: +x.lat, lo: +x.lng, k: 'b' }; $$('.rt-from span').forEach(q => { q.textContent = rtFromName(); }); }); }
});
document.addEventListener('input', e => { const c = e.target.closest?.('.rt-f'); if (!c) return; clearTimeout(S.rtT); const q = e.target.value; S.rtT = setTimeout(() => rtSuggest(c.closest('[data-rt]'), q), 220); });
document.addEventListener('submit', async e => { const c = e.target.closest?.('.rt-f'); if (!c) return; e.preventDefault(); const q = c.querySelector('input').value.trim(); if (!q) { c.querySelector('input').focus(); return toast('도착지를 적어 주세요'); } clearTimeout(S.rtT); const L = await rtSuggest(c.closest('[data-rt]'), q); if (L.length === 1 || (L[0] && L[0].n.replace(/역$/, '') === q.replace(/역$/, ''))) rtGo(L[0]); });
function renderNav() {
  const row = o => `<button type="button" class="rt-row" data-rto="${esc(JSON.stringify(o))}"><i>${RT_ICO[o.k] || '📍'}</i><span><b>${esc(o.n)}</b><small>${esc(o.s || '')}</small></span><em>›</em></button>`, P = p => ({ n: p.name, la: +p.lat, lo: +p.lng, k: 'p', s: `${kindLabel(p)} · ${areaOf(p)}` });
  const kr = o => o.la > 33 && o.la < 38.7 && o.lo > 124.5 && o.lo < 131, rec = rtRec(), wish = S.db.places.filter(p => p.wish && hasCoord(p)).map(P).filter(kr).slice(0, 8), bs = S.db.bases.filter(b => b.lat && b.id !== 'b_home').map(b => ({ n: b.name, la: +b.lat, lo: +b.lng, k: 'b', s: '저장한 거점' })).filter(kr);
  $('#view-nav').innerHTML = `<div class="rt-page"><h2>어디로 갈까요?</h2><p class="rt-sub">전국 지하철·기차와 걷는 길, 자동차 길을 찾아 준준지도에서 가는 과정까지 보여줘요. 시내버스 번호는 카카오맵으로 바로 이어져요.</p>${rtCard('nav')}
    <div class="rt-cols" data-rt><div><h3>최근에 찾은 곳</h3>${rec.map(row).join('') || '<p class="help">찾은 곳이 여기에 쌓여요.</p>'}</div><div><h3>자주 가는 곳</h3>${[{ ...rtHome(), s: '거점' }, { ...RT_WORK, s: '고덕비즈밸리' }, ...bs].map(row).join('')}</div>${wish.length ? `<div><h3>★ 가고싶다</h3>${wish.map(row).join('')}</div>` : ''}</div></div>`;
}
/* 12/23 찾기 지도 ↔ 준준지도 전환: 보고 있던 위치·크기 그대로 */
let JJAREA = null;
async function jjAreas() { if (!JJAREA) { try { JJAREA = await (await fetch('map/areas.json')).json(); } catch { return []; } } return JJAREA; }
const jjSpan = m => Math.max((m[2] - m[1]) * 111, (m[4] - m[3]) * 111 * Math.cos((m[1] + m[2]) / 2 * Math.PI / 180));
async function toJJMap() {
  const c = map.getCenter(), z = map.getZoom(), mpp = 156543 * Math.cos(c.lat * Math.PI / 180) / 2 ** z, km = Math.max(.35, map.getSize().y * mpp / 1000 / .728);   /* .728 = 준준지도 화면각(40도)에서 거리 대비 보이는 높이 */
  const A = await jjAreas(), inn = A.filter(m => c.lat > m[1] && c.lat < m[2] && c.lng > m[3] && c.lng < m[4]).sort((a, b) => jjSpan(a) - jjSpan(b));
  let pick = inn.find(m => km < Math.min(1.5 * jjSpan(m), .7 * Math.max(5.2, 1.3 * jjSpan(m)))) || (isKR3d(c.lat, c.lng) ? null : inn[inn.length - 1]);
  if (!pick) { if (isKR3d(c.lat, c.lng)) pick = ['korea', 33, 38.6, 124.5, 131]; else { let bd = 60; for (const m of A) { const d = Math.hypot(((m[1] + m[2]) / 2 - c.lat) * 111, ((m[3] + m[4]) / 2 - c.lng) * 100); if (d < bd) { bd = d; pick = m; } } if (!pick) return toast('이 지역은 아직 준준지도가 없어요'); } }
  const a = { a: 'cam', la: c.lat, lo: c.lng, km, d: [0, .78, .62] };
  if (!inn.includes(pick) && pick[0] !== 'korea') { a.la = (pick[1] + pick[2]) / 2; a.lo = (pick[3] + pick[4]) / 2; }
  const f = $('#map3d-frame'), h = pick[0] + '-b'; let cur = ''; try { cur = (f.contentWindow.location.hash || '').slice(1).replace(/-[bc]$/, ''); } catch (e) {}
  if (cur === pick[0]) f.contentWindow.postMessage({ ft3d: 'cam', cam: a }, '*');
  else { try { sessionStorage.setItem('ft3dAuto', JSON.stringify(a)); } catch (e) {} map3dLoad(h); }
  navTo('map3d');
}
/* 12/23 여행 계획 → 준준지도에서 일정 따라가 보기 */
const JJQ = { segs: null, i: 0, sim: null };
/* 12/24 여러 지도에 걸친 여행: 이어진 일정끼리 지도별로 묶어 차례로 넘어감 */
async function simJJ(sim) {
  if (sim.T) { await llLoad(); sim.L = tripStops(sim.T); delete sim.T; }
  const P = sim.L; if (P.length < 2) return toast('지도 위치가 있는 일정이 2곳 이상 있어야 해요');
  const A = await jjAreas(), inn = (m, p) => p.la > m[1] && p.la < m[2] && p.lo > m[3] && p.lo < m[4], small = (a, b) => jjSpan(a) - jjSpan(b);
  const hit = A.filter(m => P.every(p => inn(m, p))).sort(small)[0], kr = p => isKR3d(p.la, p.lo), dist = (a, b) => Math.hypot((a.la - b.la) * 111, (a.lo - b.lo) * 111 * Math.cos((a.la + b.la) / 2 * Math.PI / 180));
  let segs = []; const miss = new Set();
  if (hit) segs = [{ k: hit[0], L: P }]; else if (P.every(kr)) segs = [{ k: 'korea', L: P }];
  else {
    for (let i = 0; i < P.length;) {
      if (kr(P[i])) { let j = i; while (j < P.length && kr(P[j])) j++; const L = P.slice(i, j), uq = new Set(L.map(p => p.la + ',' + p.lo)).size, m = uq > 1 && A.filter(m => L.every(p => inn(m, p))).sort(small)[0]; const lk = segs[segs.length - 1], kk = m ? m[0] : 'korea'; if (lk && lk.kr && (lk.k === 'korea' || lk.k === kk)) lk.L.push(...L), lk.k = 'korea'; else segs.push({ k: kk, L, kr: 1 }); i = j; continue; }
      let best = null; for (const m of A) { if (!inn(m, P[i])) continue; let j = i; while (j < P.length && inn(m, P[j])) j++; if (!best || j > best.j || (j === best.j && jjSpan(m) < jjSpan(best.m))) best = { m, j }; }
      if (!best) { if (!/공항/.test(P[i].n)) miss.add(P[i].n); i++; continue; }
      const last = segs[segs.length - 1]; if (last && last.k === best.m[0]) last.L.push(...P.slice(i, best.j)); else segs.push({ k: best.m[0], L: P.slice(i, best.j) }); i = best.j;
    }
    if (!segs.some(s => !s.kr)) return toast('이 지역은 아직 준준지도가 없어요');
  }
  const NM = Object.fromEntries((await sp3dList()).map(([k, n]) => [k, n])); NM.korea = '한국';
  segs.forEach((s, i) => { const a = segs[i - 1], b = segs[i + 1]; s.nm = NM[s.k] || s.L[0].n; if (a) { const d = dist(a.L[a.L.length - 1], s.L[0]); s.intro = `${d > 250 ? '✈️' : '🚗'} ${a.L[a.L.length - 1].n} → ${s.L[0].n} · 약 ${Math.round(d).toLocaleString()}km`; } if (b) { const d = dist(s.L[s.L.length - 1], b.L[0]); s.nx = `${d > 250 ? '✈️' : '🚗'} ${NM[b.k] || b.L[0].n}`; } });
  if (miss.size) toast(`준준지도가 없는 곳은 건너뛰어요: ${[...miss].slice(0, 4).join(', ')}`);
  JJQ.sim = sim; JJQ.segs = segs; jjSeg(0); $('#sheet').hidden = true; showView('map3d');
}
function jjSeg(i) {
  const s = JJQ.segs && JJQ.segs[i]; if (!s) return; JJQ.i = i; const { L, ...o } = JJQ.sim, f = $('#map3d-frame');
  const a = { a: 'sim', ...o, L: s.L, seg: JJQ.segs.length > 1 ? { i, n: JJQ.segs.length, nm: s.nm, intro: s.intro || '', nx: s.nx || '' } : null }; let cur = ''; try { cur = (f.contentWindow.location.hash || '').slice(1).replace(/-[bc]$/, ''); } catch (e) {}
  if (cur === s.k) f.contentWindow.postMessage({ ft3d: 'sim', sim: a }, location.origin); else { try { sessionStorage.setItem('ft3dAuto', JSON.stringify(a)); } catch (e) {} map3dLoad(s.k + '-b'); }
}
window.addEventListener('message', e => { const d = e.data || {}; if (d.ft3d === 'simNext' && e.origin === location.origin) jjSeg(d.i); });
/* 여행 기록에 자주 나오는 공항 위치 */
const AIRP = [[/인천/, '인천공항', 37.4602, 126.4407], [/김해|부산/, '김해공항', 35.1795, 128.9382], [/김포/, '김포공항', 37.5587, 126.7945], [/제주/, '제주공항', 33.5071, 126.4929], [/괌|GUAM/i, '괌 국제공항', 13.4834, 144.797], [/수완나품|방콕/, '수완나품 공항', 13.69, 100.7501], [/돈므?앙|돈무앙/, '돈므앙 공항', 13.9126, 100.6068], [/깜란|캄란|나트랑/, '깜란 국제공항', 11.9982, 109.2193], [/노이바이|하노이/, '노이바이 공항', 21.2187, 105.8042], [/다낭/, '다낭 국제공항', 16.0439, 108.1994], [/시드니/, '시드니 공항', -33.9399, 151.1753]];
const airAt = it => { const s = `${it.place || ''} ${it.activity || ''}`; if (!/공항|출국|입국|이륙|착륙/.test(s)) return null; const r = AIRP.find(a => a[0].test(it.place || '')) || AIRP.find(a => a[0].test(it.activity || '')); return r && { name: r[1], lat: r[2], lng: r[3] }; };
let JJLL = null;
async function llLoad() { if (!JJLL) { try { JJLL = await (await fetch('map/marks_ll.json')).json(); } catch { JJLL = []; } } await sp3dList(); return JJLL; }
const kmAB = (a, b) => Math.hypot((a[0] - b[0]) * 111, (a[1] - b[1]) * 111 * Math.cos((a[0] + b[0]) / 2 * Math.PI / 180));
/* 해외 여행: 도시 둘레 250km 안의 이름만 인정(다른 나라 식당으로 잘못 이어지지 않게) */
const cityLL = t => { if (!t.country || t.country === 'KR' || !t.city) return null; const c = (S.sp3d || []).find(([k, n]) => n.includes(t.city)); return c ? [c[2], c[3]] : null; };
const nameAt = (it, c0) => { if (!JJLL || !c0) return null; const z = s => (s || '').toLowerCase().replace(/[\s'’.]+/g, ''), pl = z(it.place), tx = pl + '|' + z(it.activity); let b = null; for (const [k, n, la, lo] of JJLL) { const q = z(n); if (q.length < 3 || !tx.includes(q) || kmAB([la, lo], c0) > 250) continue; const w = q.length + (pl.includes(q) ? 40 : 0); if (!b || w > b.w) b = { w, name: n, lat: la, lng: lo }; } return b; };
const homeAt = it => /^(덕소|집|우리 ?집|자택)$/.test((it.place || '').trim()) ? (S.db.bases || []).find(x => x.id === 'b_home') : null;
const planStops = plan => plan.days.flatMap((d, di) => d.items.filter(it => it.kind !== 'move').map(it => { const p = it.place_id && placeById(it.place_id), ap = p && approxCoord(p), c = ap || (it.cand && hasCoord(it.cand) ? it.cand : it.kind === 'base' ? (plan.lodge && /숙소/.test(it.activity) ? plan.lodge : hasCoord(plan.home || S.base || {}) ? (plan.home || S.base) : null) : null); return c && { n: (p && p.name) || (it.cand && it.cand.name) || it.place || it.activity || '', la: +c.lat, lo: +c.lng, it: { day: `D${di + 1}`, time: it.time || '', activity: it.activity || '', place: it.place || '', note: '' } }; }).filter(Boolean));
const tripStops = (t, c0 = cityLL(t)) => t.items.filter(it => !/^이동/.test(it.activity || '')).map(it => { const base = /출발|귀가|복귀|숙소|체크인|체크아웃|공항/.test(it.activity || ''), m = it.place_id ? placeById(it.place_id) : (it.place && !base && matchPlace(it.place)), b = !m && base && !/공항/.test(it.activity || '') && S.db.bases.find(x => x.default_for === tripRegion(t)), h = homeAt(it), q = airAt(it), nr = x => x && hasCoord(x) && (!c0 || kmAB([+x.lat, +x.lng], c0) < 250) ? x : null, d = c0 && nameAt(it, c0), c = h && hasCoord(h) ? { ...h, name: '우리 집 (덕소)' } : q ? q : (it.place_id && nr(m)) || d || nr(m) || (/출발|귀가|복귀/.test(it.activity || '') && c0 ? null : nr(b)); return c && { n: c.name, la: +c.lat, lo: +c.lng, it: { day: it.day || '', time: it.time || '', activity: it.activity || '', place: it.place || '', note: it.note || '' } }; }).filter(Boolean);
function fromJJMap(d) {
  navTo('explore'); if (d.la == null) return;
  setTimeout(() => { map.invalidateSize(); const mpp = d.km * 1000 * .728 / Math.max(200, map.getSize().y); map.setView([d.la, d.lo], Math.max(4, Math.min(18, Math.round(Math.log2(156543 * Math.cos(d.la * Math.PI / 180) / mpp))))); }, 120);
}
document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[data-m3]'); if (a) { e.preventDefault(); if (typeof closeSheet === 'function' && !$('#sheet').hidden) closeSheet(); open3D(a.dataset.m3); } });
window.addEventListener('message', e => { const d = e.data || {}; if (d.ft3d === 'open' && d.id) { location.hash = 'p-' + d.id; } if (d.ft3d === 'newbiz' && e.origin === location.origin) { showView('trips'); openTripForm('biz'); } if (d.ft3d === 'flat' && e.origin === location.origin) fromJJMap(d); if (d.ft3d === 'plan' && e.origin === location.origin) { showView(d.back === 'plan' ? 'trips' : 'trips'); if (d.back === 'plan') $('#sheet').hidden = false; } });
function showView(v) {
  const sheetState = v === 'map' ? 'peek' : v === 'list' ? '' : null;
  if (v === 'map' || v === 'list') v = 'explore';
  S.view = v; S.returnTo = null;
  $$('#tabs button, #mobile-nav button, #set-btn').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  const pages = { home: '#view-home', explore: '#main', trips: '#view-trips', journal: '#view-journal', food: '#view-food', settings: '#view-settings', map3d: '#view-map3d', nav: '#view-nav' };
  if (v === 'nav') renderNav();
  if (v === 'map3d') map3dLoad();   /* 12/12 3D 지도 탭 */
  for (const [k, sel] of Object.entries(pages)) $(sel).classList.toggle('on', k === v);
  document.body.classList.toggle('at-home', v === 'home'); document.body.classList.toggle('at-explore', v === 'explore'); document.body.classList.toggle('at-trips', v === 'trips'); document.body.classList.toggle('at-settings', v === 'settings'); document.body.classList.toggle('at-journal', v === 'journal'); document.body.classList.toggle('at-food', v === 'food');
  if (v === 'explore') { setTimeout(() => map.invalidateSize(), 60); if (sheetState != null && $('#panel').setSheet) $('#panel').setSheet(sheetState); }
  if (v === 'home') { renderHome(); S.homeStale = false; } else fitPcHero();
  if (v === 'trips') renderTrips();
  if (v === 'settings') renderSettings();
  if (v === 'journal') openJournal({ page: true });
  if (v === 'food') openJournal({ page: true, food: true });   /* 11/08 음식 탭 */
  $(pages[v]).scrollTop = 0;
}

/* ---------------- 부트 ---------------- */
function bindOnce() {
  $('#tabs').onclick = e => { const b = e.target.closest('button'); if (b) navTo(b.dataset.view); };
  $('#mobile-nav').onclick = e => { const b = e.target.closest('button'); if (b) navTo(b.dataset.view); };
  initLayerMenu();
  { const t = $('#map-mode'); if (t) t.onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.m === 'jj') toJJMap(); }; }
  $('#set-btn').onclick = () => navTo('settings');   /* 11/08 설정 → 오른쪽 위 ⚙ */
  $('#base-btn').onclick = e => { e.stopPropagation(); baseMenu(e.currentTarget); };
  $('#base-chip').onclick = e => { e.stopPropagation(); baseMenu(e.currentTarget); };
  $('#q-pc').oninput = $('#q-hdr').oninput = e => { S.q = e.target.value; $('#q').value = S.q; renderList(); if (S.view !== 'explore' && S.q) showView('explore'); };
  $('#region-dd').onclick = e => { e.stopPropagation(); pickMenu(e.currentTarget, [...regionsInDb().map(([r, n]) => [r, `${regionLabel(r)} <small>${n}</small>`, S.region === r]), ['all', '전체 지역', S.region === 'all']], v => { S.region = v; LS.set('region', v); renderRegionChips(); renderTagChips(); const base = S.db.bases.find(x => x.default_for === v); if (base) setBase(base.id, true); renderList(); fitToVisible(); }); };
  $('#season-dd').onclick = e => { e.stopPropagation(); pickMenu(e.currentTarget, [...['봄', '여름', '가을', '겨울'].map(x => [x, x, S.flags.has(x)]), ['', '계절 무관', !['봄', '여름', '가을', '겨울'].some(x => S.flags.has(x))]], v => { ['봄', '여름', '가을', '겨울'].forEach(x => S.flags.delete(x)); if (v) S.flags.add(v); renderRegionChips(); renderList(); }); };
  const setKm = km => { S.radius = S.radius === km ? null : km; LS.set('radius', S.radius); $$('#km-pills button').forEach(b => b.classList.toggle('on', S.radius != null && +b.dataset.km <= S.radius)); $('#fab-km').textContent = S.radius ? S.radius + 'km' : 'km'; $('#fab-km').classList.toggle('on', !!S.radius); renderList(); };
  $('#km-pills').onclick = e => { const b = e.target.closest('button'); if (b) setKm(+b.dataset.km); };
  $('#fab-km').onclick = () => { const seq = [10, 30, 60, null]; const i = seq.indexOf(S.radius ?? null); S.radius = seq[(i + 1) % seq.length]; setKm(S.radius); S.radius = seq[(i + 1) % seq.length]; LS.set('radius', S.radius); $$('#km-pills button').forEach(b => b.classList.toggle('on', S.radius != null && +b.dataset.km <= S.radius)); $('#fab-km').textContent = S.radius ? S.radius + 'km' : 'km'; $('#fab-km').classList.toggle('on', !!S.radius); renderList(); };
  $('#fab-loc').onclick = () => { if (!navigator.geolocation) return toast('위치 사용 불가'); navigator.geolocation.getCurrentPosition(pos => { map.setView([pos.coords.latitude, pos.coords.longitude], 13); toast('내 위치로 이동'); }, () => toast('위치 권한 필요')); };
  $('#brand-btn').onclick = () => showView('home');
  initSheetDrag();
  document.addEventListener('click', e => {                     // 11d: 읽기 전용에서 잠긴 버튼 → 설정 › GitHub 토큰
    if (e.target.closest('[data-act=ro-token]')) { e.stopPropagation(); e.preventDefault(); goToken(); return; }
    if (!isRO()) return; const b = e.target.closest('.rw, .rw-chips .chip'); if (!b) return;
    e.stopPropagation(); e.preventDefault(); toast('읽기 전용 — GitHub 토큰을 넣으면 기록·저장 가능'); goToken();
  }, true);
  fetch('map/index3d.json').then(r => r.ok ? r.json() : {}).then(j => { window.IDX3D = j; }).catch(() => {});
  fetch('map/spots_ll.json').then(r => r.ok ? r.json() : []).then(j => { window.SPOTLL3D = j; }).catch(() => {});   // 12/11 3D 지도 연결표
  $('#add-btn').onclick = () => openPlaceForm(); $('#fab-add').onclick = () => openPlaceForm();
  $('#today-btn').onclick = () => todayPick();
  $$('#q, #q-pc, #q-hdr').forEach(i => { if (!i) return; i.setAttribute('enterkeyhint', 'search'); i.addEventListener('keydown', e => {   /* 11/07 결과 없을 때 엔터 = 국내·전 세계 새로 찾기 */
    if (e.key !== 'Enter') return; e.preventDefault();
    const run = () => { if (Date.now() - (S._qEnter || 0) < 600) return; S._qEnter = Date.now(); S.q = i.value; if (!S.q.trim()) return; $$('#q, #q-pc, #q-hdr').forEach(x => { if (x && x !== i) x.value = S.q; });
      if (S.view !== 'explore') showView('explore'); renderList(); const b = $('#list [data-act=newplace]'); if (b) { i.blur(); b.click(); } };
    if (e.isComposing || e.keyCode === 229) { i.addEventListener('compositionend', () => setTimeout(run, 0), { once: true }); setTimeout(run, 120); return; }   // 한글 조합 중 엔터도 한 번에
    run();
  }); });
  $('#q').oninput = e => { S.q = e.target.value; renderList(); if (S.view !== 'explore' && S.q) showView('explore'); };
  $('#sort').onchange = e => { S.sort = e.target.value; LS.set('sort', S.sort); renderList(); };
  $('#f-scope').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.scope = b.dataset.v; $$('#f-scope button').forEach(x => x.classList.toggle('on', x === b)); renderTagChips(); renderList(); };
  $('#f-tags').onclick = e => { const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); if (b.dataset.more) { S.tagsMore = !S.tagsMore; renderTagChips(); return; } const v = b.dataset.v; S.tags.has(v) ? S.tags.delete(v) : S.tags.add(v); renderTagChips(); renderList(); };
  $('#count-sub').onclick = () => { const seq = ['dist', 'rating', 'reviews', 'name']; S.sort = seq[(seq.indexOf(S.sort) + 1) % seq.length]; $('#sort').value = S.sort; LS.set('sort', S.sort); renderList(); };
  $('#f-region').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.region = b.dataset.v; LS.set('region', S.region); renderRegionChips(); renderTagChips(); const base = S.db.bases.find(x => x.default_for === S.region); if (base) setBase(base.id, true); renderList(); fitToVisible(); };
  $('#f-season').onclick = e => { const b = e.target.closest('button[data-v]'); if (!b || b.closest('#f-tags')) return; const v = b.dataset.v; S.flags.has(v) ? S.flags.delete(v) : S.flags.add(v); b.classList.toggle('on'); renderList(); };
  $('#list').onclick = e => { const eb = e.target.closest('.empty11 button, .newfind button'); if (eb) return emptyAct(eb.dataset.act); const r = e.target.closest('.row'); if (!r) return; const p = placeById(r.dataset.id); if (window.innerWidth > 860 && hasCoord(p)) { map.setView([p.lat, p.lng], Math.max(map.getZoom(), 12)); selectOnMap(r.dataset.id); } else openDetail(r.dataset.id); };
  // 바깥(어두운 영역) 클릭으로 닫기: 누른 곳·뗀 곳이 모두 바깥일 때만 (글자 드래그하다 바깥에서 떼면 안 닫힘) + 입력 중이면 확인
  let downBg = false;
  $('#sheet').addEventListener('pointerdown', e => { downBg = e.target.id === 'sheet'; });
  $('#sheet-inner').addEventListener('input', () => { S.sheetDirty = true; });
  $('#sheet').onclick = e => { const bg = e.target.id === 'sheet' && downBg; downBg = false; if (!bg) return;
    if (S.sheetDirty && !confirm('작성 중인 내용이 있습니다. 창을 닫을까요?')) return; closeSheet(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheet(); closeMenu(); } });
  window.addEventListener('resize', () => { map.invalidateSize(); { const m = window.innerWidth <= 860 ? 'phone' : 'pc'; if (S.view === 'home' && m !== S.homeMode) renderHome(); else fitPcHero(); } });
  window.addEventListener('hashchange', handleHash);
}
function boot(re) {
  S.sort = LS.get('sort', 'dist'); $('#sort').value = S.sort;
  S.radius = LS.get('radius', null); $$('#km-pills button').forEach(b => b.classList.toggle('on', S.radius != null && +b.dataset.km <= S.radius)); $('#fab-km').textContent = S.radius ? S.radius + 'km' : 'km';
  S.region = LS.get('region', 'domestic'); if (S.region !== 'all' && !S.db.places.some(p => p.region === S.region)) S.region = 'all';
  let baseId = LS.get('base') || S.db.bases.find(b => b.default_for === S.region)?.id;
  if (!re) {   /* 11/06 앱 열 때 항상: 해외 거점·해외 지역 필터 → 집(국내)으로 (해외는 필요할 때 직접 바꾸기 · ZED 결정) */
    const bs = S.db.bases.find(b => b.id === baseId), ovBase = bs && (bs.country || 'KR') !== 'KR', ovReg = !['all', 'domestic'].includes(S.region) && S.db.places.some(p => p.region === S.region && (p.country || 'KR') !== 'KR');
    if (ovBase || ovReg) { if (ovReg) { S.region = 'domestic'; LS.set('region', 'domestic'); } if (ovBase) baseId = S.db.bases.find(b => b.default_for === 'domestic')?.id || S.db.bases.find(b => (b.country || 'KR') === 'KR')?.id; }
  }
  renderRegionChips(); renderTagChips();
  setBase(baseId, true);
  renderList();
  if (!re) { fitToVisible(); showView(location.hash ? 'explore' : 'home'); }
  else { renderHome(); renderTrips(); renderSettings(); }
  if ((S.db.meta.kakaoKey || LS.get('kakaoJsMine', '')) && !OFFLINE) loadKakao(true);
  applyReadOnly();
  if (!re) handleHash();
}
async function checkNewVersion() {                                 // 11/07 새 버전 올라오면 자동으로 새로 열기 (폰 앱은 강력 새로고침이 없어서)
  try { if (OFFLINE) return; const cur = (document.querySelector('script[src*="app.js"]')?.src.match(/[?&]v=(\w+)/) || [])[1]; if (!cur) return;
    const h = await (await fetch('index.html?nc=' + Date.now(), { cache: 'no-store' })).text(), nv = (h.match(/app\.js\?v=(\w+)/) || [])[1];
    if (!nv || nv === cur || dirty || sessionStorage.getItem('ft.reloadTo') === nv) return; sessionStorage.setItem('ft.reloadTo', nv);
    location.replace(location.pathname + '?r=' + nv + location.hash); } catch {}
}
(async function main() {
  checkNewVersion(); applyTheme(); posWatch();   /* 11/07 사진 보이는 위치 */ initMap(); bindOnce(); initBackNav(); bindTripDrop(); fxObserve(); setTimeout(() => loadGeo(), 1500);   /* 나라 목록·국가 판별용 경계 미리 받기 */ matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { applyTheme(); S.homeStale = true; });
  window.JJ = { S, renderTrips, openPlanner, jjLeg, jjStops, jjChar, LS, openJjPicker, openVisitForm, placeById, openPosEditor, openTripEdit, openGrowthFilter, growthEnts, growthEntsAll, isBiz, openTripForm, openGrowth, openHowto, openGrowthPicker, growthPlay, growthShort, viaParse, tripRoute, enName, growthPickYear, openVisitGrowth, travelStats, tripWho, arcColorOf, tripTitle, regionLabel, openLivedForm, tieVisitTrip, draftStory, josa, openVisitForm, openDetail, openPlaceForm, openTripEdit, tripName, tripAuto, openJournal, shrinkVideo, get map() { return map; } };   // 콘솔 디버그용
  await load();
  boot(false);
})();
})();
