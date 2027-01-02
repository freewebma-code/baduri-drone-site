// 바두리 프로덕션 홈페이지 (Cloudflare Worker)
// 1) 예전 주소(workers.dev)나 www 로 들어오면 대표 주소 baduri.kr 로 보냅니다.
// 2) 관리자 화면(/admin) 로그인: GitHub 로그인을 대신 처리합니다 (/auth → GitHub → /callback).
//    필요한 열쇠 GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET 은 Cloudflare 설정(변수 및 암호)에 넣어 둡니다.
// 3) 나머지는 홈페이지 파일을 그대로 보여 줍니다.
// 5) lotto.baduri.kr (럭키로또 앱 홍보 페이지)는 lotto 폴더를 보여 줍니다. baduri.kr/lotto/ 로 오면 lotto.baduri.kr 로 보냅니다.
// 6) drone.baduri.kr/web 은 드론 비행구역 웹버전입니다. /api/notam 은 웹버전이 쓰는 항공고시보를 국토교통부 AIM에서 대신 받아 줍니다 (2분 동안 저장). /api/kma 는 앱과 웹이 쓰는 기상청 단기예보를 대신 받아 줍니다.
// 8) drone.baduri.kr 의 '인기 장소'(/api/spots)는 spots.js 가 맡습니다. 글은 D1, 사진은 KV에 둡니다. 관리자 화면(/admin)은 login.js 가 GitHub 로그인으로 본인인지 확인합니다.
// 7) saju.baduri.kr (바두리 도사 사주와 궁합)는 saju 폴더를 보여 줍니다. 입력한 생년월일은 서버로 오지 않습니다.
// 4) 손님이 홈페이지에 들어오면 사장님 핸드폰(ntfy 앱)으로 알림을 보냅니다.
//    Cloudflare 설정(변수 및 암호)에 NTFY_TOPIC 을 넣어 두면 켜지고, 지우면 꺼집니다.
//    Cloudflare 서버는 여러 곳이 함께 쓰는 주소라 ntfy 무료 한도에 걸리므로, ntfy 계정의 토큰을 NTFY_TOKEN(암호)으로 넣어 둡니다.
//    baduri.kr, saju, lotto, drone 네 사이트 모두 알리고, 알림 제목에 들어온 사이트의 이름과 주소가 뜹니다.
//    같은 손님은 사이트마다 30분에 한 번만 알리고, 검색 로봇 방문은 알리지 않습니다.
//    손님의 IP 주소는 baduri.kr 알림에만 들어갑니다. 나머지는 개인정보 안내에 맞춰 넣지 않습니다.
import { spots } from './spots.js';
import { isAdmin, login, MARK } from './login.js';

const MAIN = 'baduri.kr';
const ORIGIN = 'https://' + MAIN;
const LOTTO = 'lotto.' + MAIN;
const DRONE = 'drone.' + MAIN;
const SAJU = 'saju.' + MAIN;
const SITES = { [MAIN]: '바두리 홈페이지', [SAJU]: '바두리 도사 사주', [LOTTO]: '럭키로또', [DRONE]: '드론 비행구역' };

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    // 옛 방식 주소(http://)로 들어오면 안전한 주소(https://)로 보냅니다.
    if (u.protocol === 'http:' && (u.hostname === MAIN || u.hostname === LOTTO || u.hostname === DRONE || u.hostname === SAJU)) {
      u.protocol = 'https:'; u.port = '';
      return Response.redirect(u.toString(), 301);
    }
    // 럭키로또 앱 홍보 페이지: lotto.baduri.kr 은 lotto 폴더의 파일을 보여 줍니다.
    if (u.hostname === LOTTO) {
      const a = new URL(u); a.pathname = '/lotto' + (u.pathname === '/' ? '/' : u.pathname);
      return visit(req, u, await env.ASSETS.fetch(new Request(a.toString(), req)), env, ctx);
    }
    if (u.pathname === '/lotto' || u.pathname.startsWith('/lotto/')) {
      return Response.redirect('https://' + LOTTO + (u.pathname.slice(6) || '/') + u.search, 301);
    }
    // 드론 비행구역 앱 홍보 페이지: drone.baduri.kr 은 drone 폴더의 파일을 보여 줍니다.
    if (u.hostname === DRONE) {
      if (u.pathname === '/api/notam') return notam(req, ctx);
      if (u.pathname === '/api/kma') return kma(req, u, env, ctx);
      if (u.pathname === '/api/spots' || u.pathname.startsWith('/api/spots/')) return spots(req, u, env);
      if (u.pathname === '/admin' || u.pathname === '/admin.html' || u.pathname.startsWith('/admin/')) {
        if (u.pathname.startsWith('/admin/api/')) return spots(req, u, env, { admin: await isAdmin(req, env) });
        const l = await login(req, u, env); if (l) return l;
        const r = await env.ASSETS.fetch(new Request(u.origin + '/drone/admin', req)), b = new Response(r.body, r);
        b.headers.set('Cache-Control', 'no-store'); b.headers.set('X-Robots-Tag', 'noindex'); b.headers.set('X-Frame-Options', 'DENY'); return b;
      }
      const a = new URL(u); a.pathname = '/drone' + u.pathname;
      const r = await env.ASSETS.fetch(new Request(a.toString(), req)), to = r.headers.get('Location');
      if (!to) return visit(req, u, r, env, ctx);
      const l = new URL(to, a); if (l.pathname.startsWith('/drone/')) l.pathname = l.pathname.slice(6); // 폴더 이름이 주소에 드러나지 않게
      return new Response(null, { status: r.status, headers: { Location: l.pathname + l.search } });
    }
    if (u.pathname === '/drone' || u.pathname.startsWith('/drone/')) {
      return Response.redirect('https://' + DRONE + (u.pathname.slice(6) || '/') + u.search, 301);
    }
    // 바두리 도사 사주와 궁합: saju.baduri.kr 은 saju 폴더의 파일을 보여 줍니다.
    if (u.hostname === SAJU) {
      const a = new URL(u); a.pathname = '/saju' + u.pathname;
      const r = await env.ASSETS.fetch(new Request(a.toString(), req)), to = r.headers.get('Location');
      if (!to) return visit(req, u, r, env, ctx);
      const l = new URL(to, a); if (l.pathname.startsWith('/saju/')) l.pathname = l.pathname.slice(5); // 폴더 이름이 주소에 드러나지 않게
      return new Response(null, { status: r.status, headers: { Location: l.pathname + l.search } });
    }
    if (u.pathname === '/saju' || u.pathname.startsWith('/saju/')) {
      return Response.redirect('https://' + SAJU + (u.pathname.slice(5) || '/') + u.search, 301);
    }
    if (u.hostname !== MAIN && (u.hostname.endsWith('.workers.dev') || u.hostname === 'www.' + MAIN)) {
      u.hostname = MAIN; u.protocol = 'https:'; u.port = '';
      return Response.redirect(u.toString(), 301);
    }
    if (u.pathname === '/auth') return auth(u, env);
    // 드론 관리자 로그인도 같은 주소로 돌아옵니다. 확인은 drone.baduri.kr 에서 합니다.
    if (u.pathname === '/callback' && u.searchParams.get('state')?.startsWith(MARK)) return new Response(null, { status: 302, headers: { Location: 'https://' + DRONE + '/admin/callback' + u.search, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    if (u.pathname === '/callback') return callback(req, u, env);
    if (u.pathname === '/__notify-test' && env.NTFY_TOPIC && u.searchParams.get('t') === env.NTFY_TOPIC) {
      const r = await notify(req, env);
      return new Response((r.headers.get('X-Token-Status') ? 'token=' + r.headers.get('X-Token-Status') + ' then ' : 'token-ok ') + r.status + ' ' + (await r.text()).slice(0, 300), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    return visit(req, u, await env.ASSETS.fetch(req), env, ctx);
  }
};

/* 드론 비행구역 웹버전의 항공고시보 ──────────────────────── */
// 브라우저는 AIM에 직접 물을 수 없어서 여기서 대신 받습니다. 누구에게나 같은 전국 자료라 위치는 받지도 남기지도 않습니다.
// 한 쪽이라도 빠지면 오류로 답합니다. 웹버전은 그때 '비행 가능'이라고 하지 않습니다.
const AIM = 'https://aim.koca.go.kr/xNotam/searchValidNotam.do';
const NOTAM_KEYS = ['SEQ', 'NOTAM_NO', 'QCODE', 'ECODE', 'FULL_TEXT', 'EFFECTIVESTART', 'EFFECTIVEEND'];
async function aimPage(now, p) {
  const day = t => new Date(t).toISOString().slice(0, 10);
  const q = new URLSearchParams({ sch_inorout: 'D', search_type: 'V', sch_from_date: day(now), sch_from_time: '0000', sch_to_date: day(now + 1728e5), sch_to_time: '2359', sch_series: '', sch_snow_series: '', sch_select: '', sch_elevation_min: '', sch_elevation_max: '', sch_airport: '', sch_full_text: '', sch_notam_no: '', ibpage: String(p) });
  for (const a of ['RP', 'RR', 'RT', 'RD']) q.append('sch_airspace', a);
  const r = await fetch(AIM, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: q.toString(), signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('AIM ' + r.status);
  const d = await r.json(); if (!Array.isArray(d.DATA)) throw new Error('AIM format');
  return d;
}
async function notam(req, ctx) {
  const answer = (status, body, cache) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' } });
  if (req.method !== 'GET') return answer(405, { error: 'GET only' }, 'no-store');
  const key = new Request('https://' + DRONE + '/api/notam'), hit = await caches.default.match(key);
  if (hit) return hit;
  try {
    const now = Date.now(), first = await aimPage(now, 1), total = +first.Total;
    if (!(total > 0) || !first.DATA.length) throw new Error('empty');
    const n = Math.ceil(total / first.DATA.length); if (n > 20) throw new Error('too many');
    const rest = await Promise.all(Array.from({ length: n - 1 }, (_, i) => aimPage(now, i + 2)));
    const all = new Map([first, ...rest].flatMap(x => x.DATA).map(r => [r.SEQ, Object.fromEntries(NOTAM_KEYS.map(k => [k, r[k]]))]));
    if (all.size < total) throw new Error('partial');
    const res = answer(200, { Total: all.size, DATA: [...all.values()] }, 'public, max-age=120');
    ctx.waitUntil(caches.default.put(key, res.clone()));
    return res;
  } catch (e) { console.log('notam', e.message); return answer(502, { error: '항공고시보를 받지 못했어요' }, 'no-store'); }
}

/* 드론 비행구역의 기상청 단기예보 ─────────────────────────── */
// 공공데이터포털 인증키(KMA_KEY)는 Cloudflare 설정(변수 및 암호)에만 둡니다. 앱과 웹은 5km 칸 번호(nx, ny)만 보내고, 여기서는 남기지 않습니다.
// 하루 1만 번 한도가 있어 같은 칸은 다음 발표 때까지 저장해 둔 것으로 답합니다. 못 받으면 앱은 다른 예보만으로 계산합니다.
const KMA = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst';
/** 발표는 2시부터 3시간마다. 10분 뒤부터 받을 수 있어 12분을 기다린다. back: 몇 번 앞 발표인지 */
function kmaBase(now, back) {
  const K = 324e5, H = 36e5, S = 3 * H, t = now + K - 72e4 - 2 * H, at = Math.floor(t / S) * S + 2 * H - back * S, d = new Date(at).toISOString();
  return { date: d.slice(0, 10).replaceAll('-', ''), time: d.slice(11, 13) + '00', next: Math.floor(t / S) * S + 5 * H + 72e4 - K };
}
async function kmaGet(key, b, nx, ny) {
  const k = /%[0-9a-f]{2}/i.test(key) ? key : encodeURIComponent(key);
  const r = await fetch(`${KMA}?serviceKey=${k}&dataType=JSON&pageNo=1&numOfRows=1500&base_date=${b.date}&base_time=${b.time}&nx=${nx}&ny=${ny}`, { signal: AbortSignal.timeout(3500) });
  const x = await r.text(); let d; try { d = JSON.parse(x).response; } catch { /* 오류는 XML로 오기도 한다 */ }
  const items = d?.body?.items?.item; if (!Array.isArray(items)) throw new Error('KMA ' + r.status + ' ' + (d?.header?.resultCode ?? ''));
  const hours = {}, at = { TMP: 0, WSD: 1, PTY: 2, POP: 3 };
  for (const i of items) if (i.category in at) { const v = Number(i.fcstValue), t = `${i.fcstDate.slice(0, 4)}-${i.fcstDate.slice(4, 6)}-${i.fcstDate.slice(6)}T${i.fcstTime.slice(0, 2)}:00`; (hours[t] ??= [null, null, null, null])[at[i.category]] = Number.isFinite(v) && Math.abs(v) < 900 ? v : null; }
  if (Object.keys(hours).length < 24) throw new Error('KMA partial');
  return hours;
}
async function kma(req, u, env, ctx) {
  // 앱은 주소가 달라서(capacitor://) 누구나 읽을 수 있게 둡니다. 공개 예보라 숨길 것이 없습니다
  const answer = (status, body, cache) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' } });
  if (req.method !== 'GET') return answer(405, { error: 'GET only' }, 'no-store');
  const n = k => /^\d{1,3}$/.test(u.searchParams.get(k) || '') ? +u.searchParams.get(k) : 0, nx = n('nx'), ny = n('ny');
  if (nx < 1 || nx > 149 || ny < 1 || ny > 253) return answer(400, { error: '예보 구역이 아니에요' }, 'no-store');
  if (!env.KMA_KEY) return answer(503, { error: '기상청 예보를 준비하고 있어요' }, 'no-store');
  const now = Date.now(), b = kmaBase(now, 0), id = new Request(`https://${DRONE}/api/kma?nx=${nx}&ny=${ny}&b=${b.date}${b.time}`), hit = await caches.default.match(id);
  const send = (body) => answer(200, body, 'public, max-age=600');
  if (hit) return send(await hit.json());
  // 마지막으로 받은 것도 9시간 남겨 둔다. 기상청이 가끔 멈출 때 기다리게 하지 않으려는 것
  const last = new Request(`https://${DRONE}/api/kma?nx=${nx}&ny=${ny}&last`);
  let back = 0;
  for (let n = 0; n < 2; n++) try {
    const x = kmaBase(now, back), body = { base: x.date + x.time, hours: await kmaGet(env.KMA_KEY.trim(), x, nx, ny) };
    // 새 발표가 늦어 앞 발표로 답했으면 10분만 저장한다
    const keep = back ? 600 : Math.max(60, Math.round((b.next - now) / 1000)), put = (k, sec) => caches.default.put(k, answer(200, body, 'public, max-age=' + sec));
    ctx.waitUntil(Promise.all([put(id, keep), put(last, 32400)]));
    return send(body);
  } catch (e) {
    console.log('kma', e.name === 'TimeoutError' ? 'timeout' : e.message.slice(0, 40));
    if (e.name !== 'TimeoutError') back = 1;
    const old = n || await caches.default.match(last); if (old && !n) return answer(200, await old.json(), 'public, max-age=60');
  }
  return answer(502, { error: '기상청 예보를 받지 못했어요' }, 'no-store');
}

/* 방문 알림 ─────────────────────────────────────────────── */
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|kakaotalk-scrap|yeti|daum|bingpreview|headless|lighthouse|monitor|curl|wget|python|go-http|axios|node-fetch|java\//i;
// 손님이 맞으면 알림을 보내고, 30분 동안 다시 알리지 않도록 표시(쿠키)를 남깁니다. 쿠키는 사이트마다 따로입니다.
function visit(req, u, res, env, ctx) {
  if (!env.NTFY_TOPIC || !isVisit(req, u, res)) return res;
  ctx.waitUntil(notify(req, env).catch(() => {}));
  const r = new Response(res.body, res);
  r.headers.append('Set-Cookie', 'bv=1; Path=/; Max-Age=1800; Secure; SameSite=Lax');
  return r;
}
function isVisit(req, u, res) {
  if (req.method !== 'GET' || (res.status !== 200 && res.status !== 304)) return false;
  if (u.pathname !== '/' && u.pathname !== '/index.html' && !(u.hostname === DRONE && u.pathname === '/web')) return false;
  if (!(req.headers.get('Accept') || '').includes('text/html')) return false;
  if (req.headers.get('Sec-Purpose') || req.headers.get('Purpose')) return false;   // 미리 불러오기는 제외
  const ua = req.headers.get('User-Agent') || '';
  if (!ua || BOT.test(ua)) return false;
  if (/(?:^|;\s*)bv=1/.test(req.headers.get('Cookie') || '')) return false;          // 30분 안에 다시 온 같은 손님
  return true;
}
function device(ua) {
  const os = /iPhone/.test(ua) ? '아이폰' : /iPad/.test(ua) ? '아이패드' : /Android/.test(ua) ? (/Mobile/.test(ua) ? '안드로이드폰' : '안드로이드 태블릿') : /Mac OS X/.test(ua) ? '맥 컴퓨터' : /Windows/.test(ua) ? '윈도우 컴퓨터' : '기타 기기';
  const app = /KAKAOTALK/i.test(ua) ? ' · 카카오톡 안에서' : /NAVER\(inapp/i.test(ua) ? ' · 네이버 앱 안에서' : /Instagram/i.test(ua) ? ' · 인스타그램 안에서' : /FBAN|FBAV/i.test(ua) ? ' · 페이스북 안에서' : '';
  return os + app;
}
function source(ref) {
  if (!ref) return '주소 직접 입력 · 즐겨찾기 · 앱 링크';
  let h = ''; try { h = new URL(ref).hostname; } catch { return '알 수 없음'; }
  if (h.endsWith('baduri.kr')) return '';
  if (/naver\./.test(h)) return '네이버';
  if (/google\./.test(h)) return '구글';
  if (/daum\.|kakao/.test(h)) return '다음·카카오';
  if (/youtube\.|youtu\.be/.test(h)) return '유튜브';
  if (/instagram\./.test(h)) return '인스타그램';
  if (/facebook\.|fb\./.test(h)) return '페이스북';
  if (/bing\./.test(h)) return '빙';
  return h;
}
const REGION = { 'Seoul': '서울', 'Busan': '부산', 'Daegu': '대구', 'Incheon': '인천', 'Gwangju': '광주', 'Daejeon': '대전', 'Ulsan': '울산', 'Sejong-si': '세종', 'Gyeonggi-do': '경기', 'Gangwon-do': '강원', 'Chungcheongbuk-do': '충북', 'Chungcheongnam-do': '충남', 'Jeollabuk-do': '전북', 'Jeonbuk-do': '전북', 'Jeollanam-do': '전남', 'Gyeongsangbuk-do': '경북', 'Gyeongsangnam-do': '경남', 'Jeju-do': '제주' };
const CITY = {"Iksan": "익산", "Jeonju": "전주", "Gunsan": "군산", "Gimje": "김제", "Wanju": "완주", "Jeongeup": "정읍", "Namwon": "남원", "Buan": "부안", "Gochang": "고창", "Imsil": "임실", "Sunchang": "순창", "Muju": "무주", "Jinan": "진안", "Jangsu": "장수", "Seoul": "서울", "Busan": "부산", "Daegu": "대구", "Incheon": "인천", "Gwangju": "광주", "Daejeon": "대전", "Ulsan": "울산", "Sejong": "세종", "Suwon": "수원", "Seongnam": "성남", "Goyang": "고양", "Yongin": "용인", "Bucheon": "부천", "Ansan": "안산", "Anyang": "안양", "Hwaseong": "화성", "Namyangju": "남양주", "Pyeongtaek": "평택", "Uijeongbu": "의정부", "Siheung": "시흥", "Paju": "파주", "Gimpo": "김포", "Gwangmyeong": "광명", "Hanam": "하남", "Osan": "오산", "Icheon": "이천", "Gunpo": "군포", "Cheongju": "청주", "Chungju": "충주", "Cheonan": "천안", "Asan": "아산", "Gongju": "공주", "Nonsan": "논산", "Boryeong": "보령", "Seosan": "서산", "Dangjin": "당진", "Mokpo": "목포", "Yeosu": "여수", "Suncheon": "순천", "Naju": "나주", "Gwangyang": "광양", "Changwon": "창원", "Gimhae": "김해", "Jinju": "진주", "Yangsan": "양산", "Geoje": "거제", "Tongyeong": "통영", "Pohang": "포항", "Gumi": "구미", "Gyeongju": "경주", "Andong": "안동", "Gyeongsan": "경산", "Chuncheon": "춘천", "Wonju": "원주", "Gangneung": "강릉", "Sokcho": "속초", "Jeju City": "제주", "Jeju": "제주", "Seogwipo": "서귀포"};
async function notify(req, env) {
  const ua = req.headers.get('User-Agent') || '';
  const cf = req.cf || {};
  const where = cf.country && cf.country !== 'KR' ? `해외(${cf.country})` : [...new Set([REGION[cf.region] || cf.region, CITY[cf.city] || cf.city].filter(Boolean))].join(' ') || '알 수 없음';
  const from = source(req.headers.get('Referer'));
  const time = new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' });
  const u = new URL(req.url), host = SITES[u.hostname] ? u.hostname : MAIN, addr = host + (host === DRONE && u.pathname === '/web' ? '/web' : '');
  const lines = [`${time} 손님이 ${addr} 에 들어왔어요`, `기기: ${device(ua)}`];
  if (host === MAIN) lines.push(`IP: ${req.headers.get('CF-Connecting-IP') || '알 수 없음'}`);
  if (from) lines.push(`들어온 곳: ${from}`);
  const body = JSON.stringify({ topic: env.NTFY_TOPIC, title: `${SITES[host]} 방문 (${addr})`, message: lines.join('\n'), tags: ['eyes'], priority: 4, click: 'https://' + addr });
  const send = auth => fetch('https://ntfy.sh/', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth ? { 'Authorization': 'Bearer ' + env.NTFY_TOKEN } : {}), body });
  if (!env.NTFY_TOKEN) return send(false);
  const r = await send(true);
  // 토큰이 만료·삭제되었으면(401/403) 토큰 없이 한 번 더 보내 봅니다.
  if (r.status !== 401 && r.status !== 403) return r;
  const r2 = await send(false);
  return new Response(await r2.text(), { status: r2.status, headers: { 'X-Token-Status': String(r.status) } });
}

function auth(u, env) {
  if (!env.GITHUB_CLIENT_ID) return page('error', '로그인 설정(GITHUB_CLIENT_ID)이 아직 없습니다.');
  const state = crypto.randomUUID();
  const gh = new URL('https://github.com/login/oauth/authorize');
  gh.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  gh.searchParams.set('redirect_uri', ORIGIN + '/callback');
  gh.searchParams.set('scope', u.searchParams.get('scope') || 'repo');
  gh.searchParams.set('state', state);
  return new Response(null, {
    status: 302,
    headers: {
      Location: gh.toString(),
      'Set-Cookie': `cms_state=${state}; Path=/callback; Max-Age=600; HttpOnly; Secure; SameSite=Lax`
    }
  });
}

async function callback(req, u, env) {
  const code = u.searchParams.get('code');
  const state = u.searchParams.get('state');
  const saved = (req.headers.get('Cookie') || '').match(/(?:^|;\s*)cms_state=([^;]+)/);
  if (!code || !state || !saved || saved[1] !== state) return page('error', '로그인 확인에 실패했습니다. 다시 시도해 주세요.');
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return page('error', '로그인 설정이 아직 없습니다.');
  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'baduri-cms-auth' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: ORIGIN + '/callback' })
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) return page('error', 'GitHub 로그인에 실패했습니다: ' + (j.error_description || j.error || r.status));
  return page('success', { token: j.access_token, provider: 'github' });
}

// 관리자 화면(Decap CMS) 로그인 창과 약속된 형식의 메시지를 주고받습니다. baduri.kr 화면에만 보냅니다.
function page(status, content) {
  const msg = 'authorization:github:' + status + ':' + JSON.stringify(typeof content === 'string' ? { message: content } : content);
  const text = status === 'success' ? '로그인되었습니다. 이 창은 자동으로 닫힙니다.' : String(content).replace(/</g, '&lt;');
  const html = `<!doctype html><meta charset="utf-8"><title>로그인</title><body style="font-family:sans-serif;padding:24px"><p>${text}</p>
<script>
(function () {
  var msg = ${JSON.stringify(msg)}, origin = ${JSON.stringify(ORIGIN)};
  if (!window.opener) return;
  function onMsg(e) {
    if (e.origin !== origin) return;
    window.opener.postMessage(msg, origin);
    window.removeEventListener('message', onMsg);
  }
  window.addEventListener('message', onMsg);
  window.opener.postMessage('authorizing:github', origin);
})();
</script>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': 'cms_state=; Path=/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
    }
  });
}
