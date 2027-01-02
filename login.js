// 인기 장소 관리자 로그인. 바두리 홈페이지 관리자 화면에서 쓰던 GitHub 로그인을 함께 쓴다. 저장소 주인 계정 하나만 들어온다.
// 흐름: drone/admin/login → GitHub → baduri.kr/callback(등록된 주소) → drone/admin/callback → drone/admin
// GitHub 표는 누구인지 한 번 묻고 바로 버린다. 들어온 뒤에는 SPOTS_SECRET으로 서명한 쿠키로 30일 동안 확인한다.
const OWNER = 359242797, DAYS = 30, CB = 'https://baduri.kr/callback', HOME = 'https://drone.baduri.kr/admin';
export const MARK = 'drone.'; // 이 글자로 시작하는 state는 드론 관리자 로그인이다
const enc = new TextEncoder(), cookie = (req, name) => (req.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1) || '';
const keyOf = env => crypto.subtle.importKey('raw', enc.encode(env.SPOTS_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const say = exp => enc.encode(`admin:${OWNER}:${exp}`), put = (n, v, age) => `${n}=${v}; Path=/admin; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
export async function isAdmin(req, env, now = Date.now()) {
  try {
    if (!env.SPOTS_SECRET) return false;
    const m = /^(\d{13})\.([0-9a-f]{64})$/.exec(cookie(req, '__Secure-spots')); if (!m || +m[1] <= now || +m[1] > now + DAYS * 864e5 + 6e4) return false;
    return await crypto.subtle.verify('HMAC', await keyOf(env), Uint8Array.from(m[2].match(/../g), h => parseInt(h, 16)), say(m[1]));
  } catch { return false; }
}
const page = (status, text, set = []) => {
  const h = new Headers({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' }); for (const c of set) h.append('Set-Cookie', c);
  return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>인기 장소 관리</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1f4f5;color:#101418;font-family:-apple-system,'IBM Plex Sans KR',sans-serif;word-break:keep-all}main{width:min(360px,calc(100% - 40px))}h1{font-size:26px;margin:0}p{font-size:16px;line-height:25px;color:#55606a}a{display:block;padding:17px;border-radius:14px;background:#101418;color:#fff;font-size:17px;font-weight:600;text-align:center;text-decoration:none}</style><main><h1>인기 장소 관리</h1><p>${text}</p><a href="/admin/login">GitHub로 로그인</a></main></html>`, { status, headers: h });
};
/** 로그인에 쓰는 주소를 맡는다. 맡지 않으면 null */
export async function login(req, u, env) {
  if (u.pathname === '/admin/login') {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.SPOTS_SECRET) return page(503, '로그인 설정이 아직 없어요.');
    const state = MARK + crypto.randomUUID(), gh = new URL('https://github.com/login/oauth/authorize');
    gh.search = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: CB, state, allow_signup: 'false' });
    return new Response(null, { status: 302, headers: { Location: gh.toString(), 'Cache-Control': 'no-store', 'Set-Cookie': put('__Secure-spots-state', state, 600) } });
  }
  if (u.pathname === '/admin/callback') {
    const code = u.searchParams.get('code'), state = u.searchParams.get('state'), saved = cookie(req, '__Secure-spots-state'), clear = put('__Secure-spots-state', '', 0);
    if (!code || !state?.startsWith(MARK) || state !== saved) return page(400, '로그인을 마치지 못했어요. 다시 눌러 주세요.', [clear]);
    try {
      const r = await fetch('https://github.com/login/oauth/access_token', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'drone-spots-admin' }, body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: CB }) });
      const { access_token: t } = await r.json(); if (!t) return page(400, 'GitHub 로그인을 확인하지 못했어요. 다시 눌러 주세요.', [clear]);
      const a = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + t, Accept: 'application/vnd.github+json', 'User-Agent': 'drone-spots-admin' } }), who = a.ok ? await a.json() : {};
      if (who.id !== OWNER) return page(403, '이 계정은 관리자가 아니에요. 홈페이지를 관리하는 GitHub 계정으로 로그인해 주세요.', [clear]);
      const exp = Date.now() + DAYS * 864e5, sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', await keyOf(env), say(exp)))].map(x => x.toString(16).padStart(2, '0')).join('');
      const h = new Headers({ Location: HOME, 'Cache-Control': 'no-store' }); h.append('Set-Cookie', put('__Secure-spots', `${exp}.${sig}`, DAYS * 86400)); h.append('Set-Cookie', clear);
      return new Response(null, { status: 302, headers: h });
    } catch (e) { console.log('admin login', e.message); return page(502, 'GitHub에 연결하지 못했어요. 잠시 뒤에 다시 눌러 주세요.', [clear]); }
  }
  if (u.pathname === '/admin' || u.pathname === '/admin/' || u.pathname === '/admin.html') return await isAdmin(req, env) ? null : page(401, '관리자만 들어올 수 있어요. 홈페이지를 관리하는 GitHub 계정으로 로그인해 주세요.');
  return null;
}
