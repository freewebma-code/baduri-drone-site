// 바두리 프로덕션 홈페이지 (Cloudflare Worker)
// 1) 예전 주소(workers.dev)나 www 로 들어오면 대표 주소 baduri.kr 로 보냅니다.
// 2) 관리자 화면(/admin) 로그인: GitHub 로그인을 대신 처리합니다 (/auth → GitHub → /callback).
//    필요한 열쇠 GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET 은 Cloudflare 설정(변수 및 암호)에 넣어 둡니다.
// 3) 나머지는 홈페이지 파일을 그대로 보여 줍니다.
// 5) lotto.baduri.kr (럭키로또 앱 홍보 페이지)는 lotto 폴더를 보여 줍니다. baduri.kr/lotto/ 로 오면 lotto.baduri.kr 로 보냅니다.
// 6) drone.baduri.kr (드론 비행구역)는 drone 폴더를 보여 주고, /api/ 는 앱이 쓰는 지도·공역 자료를 대신 받아 줍니다 (암호 VWORLD_KEY).
// 4) 손님이 홈페이지에 들어오면 사장님 핸드폰(ntfy 앱)으로 알림을 보냅니다.
//    Cloudflare 설정(변수 및 암호)에 NTFY_TOPIC 을 넣어 두면 켜지고, 지우면 꺼집니다.
//    Cloudflare 서버는 여러 곳이 함께 쓰는 주소라 ntfy 무료 한도에 걸리므로, ntfy 계정의 토큰을 NTFY_TOKEN(암호)으로 넣어 둡니다.
//    같은 손님은 30분에 한 번만 알리고, 검색 로봇 방문은 알리지 않습니다. 알림에는 손님의 IP 주소가 들어갑니다.
const MAIN = 'baduri.kr';
const ORIGIN = 'https://' + MAIN;
const LOTTO = 'lotto.' + MAIN;
const DRONE = 'drone.' + MAIN;

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    // 옛 방식 주소(http://)로 들어오면 안전한 주소(https://)로 보냅니다.
    if (u.protocol === 'http:' && (u.hostname === MAIN || u.hostname === LOTTO || u.hostname === DRONE)) {
      u.protocol = 'https:'; u.port = '';
      return Response.redirect(u.toString(), 301);
    }
    // 럭키로또 앱 홍보 페이지: lotto.baduri.kr 은 lotto 폴더의 파일을 보여 줍니다 (방문 알림 없음).
    if (u.hostname === LOTTO) {
      const a = new URL(u); a.pathname = '/lotto' + (u.pathname === '/' ? '/' : u.pathname);
      return env.ASSETS.fetch(new Request(a.toString(), req));
    }
    if (u.pathname === '/lotto' || u.pathname.startsWith('/lotto/')) {
      return Response.redirect('https://' + LOTTO + (u.pathname.slice(6) || '/') + u.search, 301);
    }
    // 드론 비행구역 앱 홍보 페이지: drone.baduri.kr 은 drone 폴더의 파일을 보여 줍니다 (방문 알림 없음).
    if (u.hostname === DRONE) {
      if (u.pathname.startsWith('/api/')) return vworld(req, u, env, ctx);
      const a = new URL(u); a.pathname = '/drone' + u.pathname;
      const r = await env.ASSETS.fetch(new Request(a.toString(), req)), to = r.headers.get('Location');
      if (!to) return r;
      const l = new URL(to, a); if (l.pathname.startsWith('/drone/')) l.pathname = l.pathname.slice(6); // 폴더 이름이 주소에 드러나지 않게
      return new Response(null, { status: r.status, headers: { Location: l.pathname + l.search } });
    }
    if (u.pathname === '/drone' || u.pathname.startsWith('/drone/')) {
      return Response.redirect('https://' + DRONE + (u.pathname.slice(6) || '/') + u.search, 301);
    }
    if (u.hostname !== MAIN && (u.hostname.endsWith('.workers.dev') || u.hostname === 'www.' + MAIN)) {
      u.hostname = MAIN; u.protocol = 'https:'; u.port = '';
      return Response.redirect(u.toString(), 301);
    }
    if (u.pathname === '/auth') return auth(u, env);
    if (u.pathname === '/callback') return callback(req, u, env);
    if (u.pathname === '/__notify-test' && env.NTFY_TOPIC && u.searchParams.get('t') === env.NTFY_TOPIC) {
      const r = await notify(req, env);
      return new Response((r.headers.get('X-Token-Status') ? 'token=' + r.headers.get('X-Token-Status') + ' then ' : 'token-ok ') + r.status + ' ' + (await r.text()).slice(0, 300), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    const res = await env.ASSETS.fetch(req);
    if (env.NTFY_TOPIC && isVisit(req, u, res)) {
      ctx.waitUntil(notify(req, env).catch(() => {}));
      const r = new Response(res.body, res);
      r.headers.append('Set-Cookie', 'bv=1; Path=/; Max-Age=1800; Secure; SameSite=Lax');
      return r;
    }
    return res;
  }
};

/* 드론 비행구역 앱의 지도·공역 중계 ──────────────────────── */
// 앱은 키 없이 여기로 묻고, 여기서 V-World 인증키(Cloudflare 암호 VWORLD_KEY)를 붙여 대신 물어봅니다.
// 앱이 쓰는 요청만 받고, 위치나 검색어는 기록하지 않습니다.
const VW = 'https://api.vworld.kr/req/';
const VW_LAYERS = /^LT_C_(AIS(PRHC|CTRC|RESC|DNGC|ATZC|UAC|ALTC)|WGISNPGUG)$/;
const VW_KINDS = {
  data: { fixed: { service: 'data', request: 'GetFeature', geometry: 'true', attribute: 'true', crs: 'EPSG:4326' }, pass: { data: VW_LAYERS, size: /^\d{1,4}$/, page: /^\d{1,2}$/, geomFilter: /^BOX\([-\d.,]{7,90}\)$/ }, keep: 600 },
  address: { fixed: { service: 'address', request: 'getAddress', crs: 'epsg:4326', type: 'both' }, pass: { point: /^[\d.]{1,20},[\d.]{1,20}$/ }, keep: 0 },
  search: { fixed: { service: 'search', request: 'search', crs: 'EPSG:4326', page: '1' }, pass: { size: /^\d{1,2}$/, query: /^.{1,80}$/, type: /^(place|address)$/, category: /^(road|parcel)$/ }, keep: 0, optional: ['category'] },
};
const APP_ORIGIN = /^(capacitor:\/\/localhost|https?:\/\/localhost(:\d+)?)$/;
async function vworld(req, u, env, ctx) {
  const from = req.headers.get('Origin') || '';
  const head = { 'Access-Control-Allow-Origin': APP_ORIGIN.test(from) ? from : 'https://' + DRONE, 'Vary': 'Origin', 'X-Content-Type-Options': 'nosniff' };
  const fail = (status, code, text) => new Response(JSON.stringify({ response: { status: 'ERROR', error: { code, text } } }), { status, headers: { ...head, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (req.method !== 'GET') return fail(405, 'METHOD', '받지 않는 요청이에요');
  const tile = u.pathname.match(/^\/api\/tile\/(Base|Satellite|Hybrid)\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})$/);
  const name = u.pathname.slice(5), kind = Object.hasOwn(VW_KINDS, name) ? VW_KINDS[name] : null;
  if (!tile && !kind) return fail(404, 'NOT_FOUND_PATH', '없는 주소예요');
  // 한 사람이 너무 많이 쓰면 잠시 쉬게 합니다.
  const limit = tile ? env.VW_TILE_LIMIT : env.VW_DATA_LIMIT, who = req.headers.get('CF-Connecting-IP') || '';
  if (limit && !(await limit.limit({ key: who })).success) return fail(429, 'BUSY', '요청이 너무 많아요. 잠시 뒤에 다시 해 주세요');
  const key = env.VWORLD_KEY || 'NONE'; // 암호를 넣기 전에는 V-World가 INVALID_KEY로 답한다
  let target, keep;
  if (tile) {
    const [, layer, z, y, x] = tile;
    if (+z < 6 || +z > 19) return fail(400, 'BAD_TILE', '없는 지도 조각이에요');
    keep = 7 * 86400;
    target = `${VW}wmts/1.0.0/${encodeURIComponent(key)}/${layer}/${z}/${y}/${x}.${layer === 'Satellite' ? 'jpeg' : 'png'}`;
  } else {
    const q = new URLSearchParams({ version: '2.0', format: 'json', errorFormat: 'json', ...kind.fixed });
    for (const [k, ok] of Object.entries(kind.pass)) {
      const v = u.searchParams.get(k);
      if (v === null && kind.optional?.includes(k)) continue;
      if (v === null || !ok.test(v)) return fail(400, 'BAD_' + k.toUpperCase(), '잘못된 요청이에요');
      q.set(k, v);
    }
    keep = kind.keep;
    u.search = q.toString(); // 저장할 때 쓰는 이름에는 키를 넣지 않는다
    q.set('key', key); q.set('domain', env.VWORLD_DOMAIN || 'http://localhost');
    target = `${VW}${name}?${q}`;
  }
  const saved = new Request(u.origin + u.pathname + u.search), hit = keep && await caches.default.match(saved);
  const give = r => { const h = new Headers(r.headers); for (const [k, v] of Object.entries(head)) h.set(k, v); return new Response(r.body, { status: r.status, headers: h }); };
  if (hit) return give(hit);
  let r, body;
  try { r = await fetch(target, { signal: AbortSignal.timeout(25000) }); body = await r.arrayBuffer(); }
  catch { return fail(504, 'UPSTREAM', '지도 서버가 답하지 않아요'); }
  const type = r.headers.get('Content-Type') || '';
  if (tile && !(r.ok && type.startsWith('image/'))) return fail(502, 'TILE', '지도 조각을 받지 못했어요');
  let good = r.ok;
  if (!tile) {
    let j; try { j = JSON.parse(new TextDecoder().decode(body)); } catch { return fail(502, 'BAD', '지도 서버의 답을 읽지 못했어요'); }
    good = r.ok && j?.response?.status === 'OK'; // 잘못된 답은 저장하지 않는다
    const e = j?.response?.error; if (j?.response?.status === 'ERROR') return fail(502, String(e?.code || 'BAD'), String(e?.text || '알 수 없는 응답이에요').replaceAll(key, ''));
  }
  const out = new Response(body, { status: 200, headers: { 'Content-Type': tile ? type : 'application/json; charset=utf-8', 'Cache-Control': good && keep ? 'public, max-age=' + keep : 'no-store' } });
  if (good && keep) ctx.waitUntil(caches.default.put(saved, out.clone()));
  return give(out);
}

/* 방문 알림 ─────────────────────────────────────────────── */
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|kakaotalk-scrap|yeti|daum|bingpreview|headless|lighthouse|monitor|curl|wget|python|go-http|axios|node-fetch|java\//i;
function isVisit(req, u, res) {
  if (req.method !== 'GET' || (res.status !== 200 && res.status !== 304)) return false;
  if (u.pathname !== '/' && u.pathname !== '/index.html') return false;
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
  const lines = [`${time} 손님이 홈페이지에 들어왔어요`, `기기: ${device(ua)}`, `IP: ${req.headers.get('CF-Connecting-IP') || '알 수 없음'}`];
  if (from) lines.push(`들어온 곳: ${from}`);
  const body = JSON.stringify({ topic: env.NTFY_TOPIC, title: '바두리 홈페이지 방문', message: lines.join('\n'), tags: ['eyes'], priority: 4, click: ORIGIN });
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
