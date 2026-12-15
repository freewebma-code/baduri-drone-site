// 예전 주소(workers.dev)나 www 로 들어오면 대표 주소 baduri.kr 로 보내고, 나머지는 홈페이지 파일을 그대로 보여 줍니다.
const MAIN = 'baduri.kr';
export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.hostname !== MAIN && (u.hostname.endsWith('.workers.dev') || u.hostname === 'www.' + MAIN)) {
      u.hostname = MAIN; u.protocol = 'https:'; u.port = '';
      return Response.redirect(u.toString(), 301);
    }
    return env.ASSETS.fetch(req);
  }
};
