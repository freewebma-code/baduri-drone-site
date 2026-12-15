// 바두리 프로덕션 홈페이지 (Cloudflare Worker)
// 1) 예전 주소(workers.dev)나 www 로 들어오면 대표 주소 baduri.kr 로 보냅니다.
// 2) 관리자 화면(/admin) 로그인: GitHub 로그인을 대신 처리합니다 (/auth → GitHub → /callback).
//    필요한 열쇠 GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET 은 Cloudflare 설정(변수 및 암호)에 넣어 둡니다.
// 3) 나머지는 홈페이지 파일을 그대로 보여 줍니다.
const MAIN = 'baduri.kr';
const ORIGIN = 'https://' + MAIN;

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.hostname !== MAIN && (u.hostname.endsWith('.workers.dev') || u.hostname === 'www.' + MAIN)) {
      u.hostname = MAIN; u.protocol = 'https:'; u.port = '';
      return Response.redirect(u.toString(), 301);
    }
    if (u.pathname === '/auth') return auth(u, env);
    if (u.pathname === '/callback') return callback(req, u, env);
    return env.ASSETS.fetch(req);
  }
};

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
