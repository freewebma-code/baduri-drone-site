// 드론 비행구역 '인기 장소' 서버. 글은 D1(SPOTS_DB), 사진은 KV(SPOTS_PHOTOS)에 둔다.
// 필요한 암호 SPOTS_SECRET 은 Cloudflare 설정에만 둔다. 비밀번호와 기기 번호를 알아볼 수 없게 바꿀 때 쓴다.
// 관리자 주소는 부르는 쪽이 본인 확인을 마치고 admin: true 를 넘겨야만 열린다.
const H36 = 36e5, DAY = 24 * H36, ME = '/admin/api/';
export const HIDE_AT = 3, TRY = 5, LOCK = 10 * 60e3, ENOUGH = 3, PHOTOS = 3, PHOTO_MAX = 400e3;
export const WHYS = ['광고나 도배', '욕설이나 비방', '얼굴이나 개인정보', '군사시설이 찍힘', '비행하면 안 되는 곳', '다른 이유'];
/** 한 인터넷 주소에서 할 수 있는 횟수 [횟수, 시간] */
const LIMIT = { place: [5, DAY], comment: [30, H36], star: [60, H36], report: [20, H36], pass: [40, H36] };

class Stop extends Error { constructor(status, text) { super(text); this.status = status; } }
const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function mark(env, kind, v) {
  const k = await crypto.subtle.importKey('raw', enc.encode(env.SPOTS_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(kind + ':' + v)));
}
/** 비밀번호는 되돌릴 수 없게 바꿔 둔다. 서버 암호를 섞으므로 표만 새어 나가서는 맞혀 볼 수 없다 */
async function hash(env, pass, salt = hex(crypto.getRandomValues(new Uint8Array(16)))) {
  const k = await crypto.subtle.importKey('raw', enc.encode(await mark(env, 'pass', pass)), 'PBKDF2', false, ['deriveBits']);
  return salt + '.' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 30000 }, k, 256));
}
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return !d; };
/** 글에서 보이지 않는 글자를 빼고 길이를 본다 */
function words(v, name, min, max) {
  const s = String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length < min) throw new Stop(400, min > 1 ? `${name} ${min}자 이상으로 적어 주세요` : `${name} 적어 주세요`);
  if (s.length > max) throw new Stop(400, `${name} ${max}자까지 적을 수 있어요`);
  return s;
}
/** 글은 올리면 바로 보인다. 욕설이나 광고 주소가 든 것만 관리자가 먼저 본다. 막지 않고 미루기만 하므로 잘못 걸려도 글은 남는다 */
const RUDE = /씨발|씨팔|시발(?![점역])|시팔|ㅅㅂ|ㅆㅂ|병신|븅신|ㅂㅅ|지랄|ㅈㄹ|개새|새끼|좆|존나|졸라|ㅈㄴ|썅|미친[년놈]|걸레|창녀|섹스|야동|성인방|니애미|니미|느금|엠창|꺼져|죽어|뒤져|뒈져|짱깨|쪽바리|fuck|shit|bitch|porn|sex|https?:|www\.|\.(com|net|kr|io|me|ly)\b|카톡|텔레그램|010[\s-]?\d{4}/i;
export const rude = (...v) => v.some(s => RUDE.test(s) || RUDE.test(s.replace(/[\d_.,!?~^*@#\-]/g, '')));
const line = (v, name, min, max) => words(String(v ?? '').replace(/\s+/g, ' '), name, min, max);
const password = v => { const s = String(v ?? ''); if (s.length < 4 || s.length > 30) throw new Stop(400, '비밀번호를 4자 이상으로 적어 주세요'); return s; };
/** 사진에 숨은 정보(찍은 곳, 기기)를 지운다. 사진 파일이 아니면 null */
export function cleanJpeg(b) {
  if (b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const out = [b.subarray(0, 2)]; let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1]; if (m === 0xff) { i++; continue; }
    if (m === 0xda) {
      out.push(b.subarray(i));
      const all = new Uint8Array(out.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of out) { all.set(x, at); at += x.length; }
      return all;
    }
    const n = b[i + 2] << 8 | b[i + 3]; if (n < 2 || i + 2 + n > b.length) return null;
    if (!(m >= 0xe1 && m <= 0xef) && m !== 0xfe) out.push(b.subarray(i, i + 2 + n));
    i += 2 + n;
  }
  return null;
}
const TABLE = { place: 'places', comment: 'comments' };
const table = kind => Object.hasOwn(TABLE, kind) ? TABLE[kind] : (() => { throw new Stop(400, '잘못된 요청이에요'); })();
const key = (id, n) => `photo/${id}/${n}`, list = s => s ? s.split(',').map(Number) : [];

/** /api/spots 와 /admin/api 를 맡는다. 맡지 않는 주소면 null */
export async function spots(req, u, env, { admin = false } = {}) {
  const open = u.pathname === '/api/spots' || u.pathname.startsWith('/api/spots/'), own = u.pathname.startsWith(ME);
  if (!open && !own) return null;
  const cors = open ? { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Device', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '86400' } : {};
  const send = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors } });
  try {
    if (open && req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!env.SPOTS_DB || !env.SPOTS_PHOTOS || !env.SPOTS_SECRET) throw new Stop(503, '인기 장소를 준비하고 있어요');
    if (own) {
      // 다른 사이트가 관리자 대신 누르지 못하게 표시가 있는 요청만 받는다
      if (admin !== true) throw new Stop(403, '관리자만 볼 수 있어요');
      if (!u.pathname.startsWith(ME + 'photo/') && req.headers.get('X-Admin') !== '1') throw new Stop(403, '관리자만 볼 수 있어요');
      const r = await manage(req, u.pathname.slice(ME.length), env); return r instanceof Response ? r : send(200, r);
    }
    const r = await visitor(req, u.pathname.slice(11), env); return r instanceof Response ? r : send(200, r);
  } catch (e) {
    if (e instanceof Stop) return send(e.status, { error: e.message });
    console.log('spots', e.message); return send(500, { error: '잠시 뒤에 다시 해 주세요' });
  }
}
async function photo(env, id, n, cache) {
  const b = await env.SPOTS_PHOTOS.get(key(id, n), 'arrayBuffer'); if (!b) throw new Stop(404, '사진이 없어요');
  return new Response(b, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' } });
}
async function body(req) { try { const b = await req.json(); if (b && typeof b === 'object') return b; } catch { /* 아래에서 알린다 */ } throw new Stop(400, '잘못된 요청이에요'); }

async function visitor(req, path, env) {
  const db = env.SPOTS_DB, now = Date.now(), get = req.method === 'GET', part = path.split('/');
  if (get && part[0] === 'photo' && part.length === 3) {
    const p = await db.prepare("SELECT photos FROM places WHERE id = ? AND state = 'live'").bind(part[1]).first();
    if (!p || !list(p.photos).includes(+part[2])) throw new Stop(404, '사진이 없어요');
    return photo(env, part[1], +part[2], 'public, max-age=300');
  }
  const raw = req.headers.get('X-Device') || '', dev = /^[\w-]{20,64}$/.test(raw) ? await mark(env, 'dev', raw) : '';
  const who = async d => (await mark(env, 'who', d)).slice(0, 12); // 글쓴이를 가려 볼 수 있게 내보내는 번호. 기기 번호로 되돌릴 수 없다
  const avg = p => p.n >= ENOUGH ? Math.round(p.sum / p.n * 10) / 10 : null;
  const show = async p => ({ id: p.id, lat: p.lat, lon: p.lon, name: p.name, addr: p.addr, text: p.text, photos: p.state === 'live' ? list(p.photos) : [], nick: p.nick, who: await who(p.dev), t: p.t, n: p.n, avg: avg(p), c: p.c, mine: !!dev && p.dev === dev, wait: p.state !== 'live' });
  if (get && !path) {
    // 몇 명만 준 만점이 위로 가지 않게, 모두에게 3.5점 다섯 개가 있는 것으로 치고 줄 세운다
    const { results } = await db.prepare("SELECT * FROM places WHERE state = 'live' OR (dev = ? AND state = 'new') ORDER BY (17.5 + sum) / (5.0 + n) DESC, t DESC LIMIT 300").bind(dev || '-').all();
    return { list: await Promise.all(results.map(show)) };
  }
  if (get && part.length === 1) {
    const p = await db.prepare("SELECT * FROM places WHERE id = ? AND (state = 'live' OR (dev = ? AND state = 'new'))").bind(path, dev || '-').first();
    if (!p) throw new Stop(404, '지워졌거나 아직 공개되지 않은 장소예요');
    const { results } = await db.prepare("SELECT c.*, s.v FROM comments c LEFT JOIN stars s ON s.place = c.place AND s.dev = c.dev WHERE c.place = ? AND (c.state = 'live' OR (c.dev = ? AND c.state = 'new')) ORDER BY c.t LIMIT 500").bind(path, dev || '-').all();
    const my = dev ? await db.prepare('SELECT v FROM stars WHERE place = ? AND dev = ?').bind(path, dev).first() : null;
    const comments = await Promise.all(results.map(async c => ({ id: c.id, parent: c.parent, text: c.text, nick: c.nick, who: await who(c.dev), t: c.t, v: c.parent ? null : c.v, mine: !!dev && c.dev === dev, host: c.dev === p.dev, wait: c.state !== 'live' })));
    return { place: await show(p), comments, my: my?.v ?? 0 };
  }
  if (req.method !== 'POST') throw new Stop(405, '잘못된 요청이에요');
  if (!dev) throw new Stop(400, '이 기기에서는 글을 쓸 수 없어요');
  const from = await mark(env, 'ip' + Math.floor(now / DAY), req.headers.get('CF-Connecting-IP') || 'local');
  const count = async what => {
    const [max, span] = LIMIT[what];
    const r = await db.prepare('SELECT COUNT(*) AS n FROM hits WHERE who = ? AND what = ? AND t > ?').bind(from, what, now - span).first();
    if (r.n >= max) throw new Stop(429, '너무 많이 했어요. 나중에 다시 해 주세요');
    await db.batch([db.prepare('INSERT INTO hits (who, what, t) VALUES (?, ?, ?)').bind(from, what, now), db.prepare('DELETE FROM hits WHERE t < ?').bind(now - DAY)]);
  };
  const ban = async () => { if (await db.prepare('SELECT 1 FROM banned WHERE dev = ?').bind(dev).first()) throw new Stop(403, '글쓰기가 막힌 기기예요'); };
  const live = async id => { const p = await db.prepare("SELECT * FROM places WHERE id = ? AND state = 'live'").bind(id).first(); if (!p) throw new Stop(404, '지워졌거나 아직 공개되지 않은 장소예요'); return p; };

  if (!path) {
    if (+(req.headers.get('Content-Length') || 0) > PHOTOS * PHOTO_MAX + 2e4) throw new Stop(413, '사진이 너무 커요');
    let f; try { f = await req.formData(); } catch { throw new Stop(400, '잘못된 요청이에요'); }
    const lat = Number(f.get('lat') || NaN), lon = Number(f.get('lon') || NaN);
    if (!(lat > 32 && lat < 39 && lon > 124 && lon < 132.5)) throw new Stop(400, '우리나라 안의 장소만 올릴 수 있어요');
    const name = line(f.get('name'), '제목을', 2, 30), addr = line(f.get('addr'), '주소를', 0, 100), text = words(f.get('text'), '내용을', 2, 500), nick = line(f.get('nick'), '닉네임을', 1, 12), pass = password(f.get('pass'));
    const files = f.getAll('photo'); if (files.length > PHOTOS) throw new Stop(400, `사진은 ${PHOTOS}장까지 올릴 수 있어요`);
    const pics = [];
    for (const x of files) {
      if (typeof x === 'string' || x.size > PHOTO_MAX) throw new Stop(413, '사진이 너무 커요');
      const c = cleanJpeg(new Uint8Array(await x.arrayBuffer())); if (!c) throw new Stop(400, '사진 파일을 읽지 못했어요'); pics.push(c);
    }
    await ban(); await count('place');
    const id = crypto.randomUUID(), state = rude(name, text, nick) ? 'new' : 'live', drop = () => Promise.all(pics.map((_, i) => env.SPOTS_PHOTOS.delete(key(id, i))));
    try {
      await Promise.all(pics.map((p, i) => env.SPOTS_PHOTOS.put(key(id, i), p)));
      await db.prepare('INSERT INTO places (id, lat, lon, name, addr, text, photos, nick, pass, dev, state, t) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, +lat.toFixed(5), +lon.toFixed(5), name, addr, text, pics.map((_, i) => i).join(','), nick, await hash(env, pass), dev, state, now).run();
    } catch (e) { await drop().catch(() => {}); throw e; }
    return { id, wait: state === 'new' };
  }
  const b = await body(req);
  if (path === 'report') {
    const t = table(b.kind); if (!WHYS.includes(b.why)) throw new Stop(400, '신고 이유를 골라 주세요');
    const text = words(b.text, '자세한 사유를', 2, 300), x = await db.prepare(`SELECT * FROM ${t} WHERE id = ? AND state = 'live'`).bind(String(b.id)).first();
    if (!x) throw new Stop(404, '이미 지워졌거나 가려진 글이에요');
    if (x.dev === dev) throw new Stop(400, '내가 쓴 글은 신고 대신 지울 수 있어요');
    await count('report');
    const r = await db.prepare('INSERT OR IGNORE INTO reports (kind, id, dev, why, text, t) VALUES (?, ?, ?, ?, ?, ?)').bind(b.kind, x.id, dev, b.why, text, now).run();
    if (!r.meta.changes) throw new Stop(409, '이미 신고한 글이에요');
    await db.prepare(`UPDATE ${t} SET state = 'hidden' WHERE id = ? AND state = 'live' AND (SELECT COUNT(*) FROM reports WHERE kind = ? AND id = ?) >= ${HIDE_AT}`).bind(x.id, b.kind, x.id).run();
    if (b.kind === 'comment') await recount(db, x.place);
    return { ok: true };
  }
  if (path === 'edit' || path === 'delete') {
    const t = table(b.kind), x = await db.prepare(`SELECT * FROM ${t} WHERE id = ?`).bind(String(b.id)).first(); if (!x) throw new Stop(404, '이미 지워진 글이에요');
    const text = path === 'edit' ? words(b.text, '글을', 2, b.kind === 'place' ? 500 : 200) : '', pass = password(b.pass);
    if (x.lock > now) throw new Stop(429, '비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요');
    await count('pass');
    if (!same(await hash(env, pass, x.pass.split('.')[0]), x.pass)) {
      const end = x.miss + 1 >= TRY;
      await db.prepare(`UPDATE ${t} SET miss = ?, lock = ? WHERE id = ?`).bind(end ? 0 : x.miss + 1, end ? now + LOCK : 0, x.id).run();
      throw new Stop(403, end ? '비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요' : `비밀번호가 달라요. ${TRY - x.miss - 1}번 더 할 수 있어요`);
    }
    if (path === 'delete') { await remove(env, b.kind, x); return { ok: true }; }
    await ban();
    // 공개된 뒤에 내용을 바꿔치기하지 못하게 다시 확인받는다. 댓글은 바로 보이던 것이라 그대로 두되, 가려진 것은 풀리지 않는다
    const state = x.state === 'live' && rude(text, x.nick) ? 'new' : x.state; // 가려졌거나 확인을 기다리는 글은 고쳐도 저절로 풀리지 않는다
    await db.prepare(`UPDATE ${t} SET text = ?, state = ?, miss = 0 WHERE id = ?`).bind(text, state, x.id).run();
    if (b.kind === 'comment') await recount(db, x.place);
    return { ok: true, wait: state === 'new' };
  }
  if (part.length === 2 && part[1] === 'stars') {
    if (![1, 2, 3, 4, 5].includes(b.v)) throw new Stop(400, '별점을 골라 주세요');
    const p = await live(part[0]); if (p.dev === dev) throw new Stop(403, '내가 올린 장소에는 별점을 줄 수 없어요');
    await ban(); await count('star');
    await db.batch([
      db.prepare('INSERT INTO stars (place, dev, v, t) VALUES (?, ?, ?, ?) ON CONFLICT (place, dev) DO UPDATE SET v = excluded.v').bind(p.id, dev, b.v, now),
      db.prepare('UPDATE places SET n = (SELECT COUNT(*) FROM stars WHERE place = ?1), sum = (SELECT COALESCE(SUM(v), 0) FROM stars WHERE place = ?1) WHERE id = ?1').bind(p.id),
    ]);
    const q = await db.prepare('SELECT n, sum FROM places WHERE id = ?').bind(p.id).first();
    return { n: q.n, avg: avg(q), my: b.v };
  }
  if (part.length === 2 && part[1] === 'comments') {
    const text = words(b.text, '코멘트를', 2, 200), nick = line(b.nick, '닉네임을', 1, 12), pass = password(b.pass), p = await live(part[0]);
    if (b.parent && !await db.prepare("SELECT 1 FROM comments WHERE id = ? AND place = ? AND parent IS NULL AND state = 'live'").bind(String(b.parent), p.id).first()) throw new Stop(404, '이미 지워진 글이에요');
    await ban(); await count('comment');
    const id = crypto.randomUUID(), state = rude(text, nick) ? 'new' : 'live';
    await db.prepare('INSERT INTO comments (id, place, parent, text, nick, pass, dev, state, t) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, p.id, b.parent ? String(b.parent) : null, text, nick, await hash(env, pass), dev, state, now).run();
    await recount(db, p.id);
    return { id, wait: state === 'new' };
  }
  throw new Stop(404, '잘못된 요청이에요');
}
const recount = (db, id) => db.prepare("UPDATE places SET c = (SELECT COUNT(*) FROM comments WHERE place = ?1 AND parent IS NULL AND state = 'live') WHERE id = ?1").bind(id).run();
/** 정말로 지운다. 딸린 사진, 댓글, 별점, 신고도 남기지 않는다 */
async function remove(env, kind, x) {
  const db = env.SPOTS_DB, q = (s, ...v) => db.prepare(s).bind(...v);
  if (kind === 'place') {
    await Promise.all(list(x.photos).map(n => env.SPOTS_PHOTOS.delete(key(x.id, n))));
    await db.batch([q("DELETE FROM reports WHERE kind = 'comment' AND id IN (SELECT id FROM comments WHERE place = ?)", x.id), q('DELETE FROM comments WHERE place = ?', x.id), q('DELETE FROM stars WHERE place = ?', x.id), q("DELETE FROM reports WHERE kind = 'place' AND id = ?", x.id), q('DELETE FROM places WHERE id = ?', x.id)]);
  } else {
    await db.batch([q("DELETE FROM reports WHERE kind = 'comment' AND id IN (SELECT id FROM comments WHERE id = ?1 OR parent = ?1)", x.id), q('DELETE FROM comments WHERE id = ?1 OR parent = ?1', x.id)]);
    await recount(db, x.place);
  }
}

async function manage(req, path, env) {
  const db = env.SPOTS_DB, now = Date.now(), part = path.split('/');
  if (req.method === 'GET' && part[0] === 'photo' && part.length === 3) return photo(env, part[1], +part[2], 'private, no-store');
  if (req.method === 'GET' && path === 'list') {
    const all = async (s, ...v) => (await db.prepare(s).bind(...v).all()).results;
    const P = 'id, lat, lon, name, addr, text, photos, nick, state, t, n, sum', C = 'c.id, c.place, c.parent, c.text, c.nick, c.state, c.t, p.name, p.lat, p.lon';
    const [places, comments, reports, banned, rush] = await Promise.all([
      all(`SELECT ${P} FROM places ORDER BY t DESC LIMIT 500`), all(`SELECT ${C} FROM comments c JOIN places p ON p.id = c.place ORDER BY c.t DESC LIMIT 1000`),
      all('SELECT kind, id, why, text, t FROM reports ORDER BY t DESC LIMIT 1000'), all('SELECT dev AS id, nick, t FROM banned ORDER BY t DESC LIMIT 500'),
      all('SELECT place AS id, COUNT(*) AS n FROM stars WHERE t > ? GROUP BY place HAVING n >= 10', now - H36)]);
    return { places: places.map(p => ({ ...p, photos: list(p.photos) })), comments, reports, banned, rush };
  }
  if (req.method !== 'POST' || path !== 'act') throw new Stop(404, '잘못된 요청이에요');
  const b = await body(req);
  if (b.do === 'unban') { await db.prepare('DELETE FROM banned WHERE dev = ?').bind(String(b.id)).run(); return { ok: true }; }
  const t = table(b.kind), x = await db.prepare(`SELECT * FROM ${t} WHERE id = ?`).bind(String(b.id)).first(); if (!x) throw new Stop(404, '이미 지워진 글이에요');
  if (b.do === 'show') {
    await db.batch([db.prepare(`UPDATE ${t} SET state = 'live' WHERE id = ?`).bind(x.id), db.prepare('DELETE FROM reports WHERE kind = ? AND id = ?').bind(b.kind, x.id)]);
    if (b.kind === 'comment') await recount(db, x.place);
  } else if (b.do === 'drop' || b.do === 'ban') {
    if (b.do === 'ban') await db.prepare('INSERT OR REPLACE INTO banned (dev, nick, t) VALUES (?, ?, ?)').bind(x.dev, x.nick, now).run();
    await remove(env, b.kind, x);
  } else if (b.do === 'photo' && b.kind === 'place' && list(x.photos).includes(b.n)) {
    await env.SPOTS_PHOTOS.delete(key(x.id, b.n));
    await db.prepare('UPDATE places SET photos = ? WHERE id = ?').bind(list(x.photos).filter(n => n !== b.n).join(','), x.id).run();
  } else throw new Stop(400, '잘못된 요청이에요');
  return { ok: true };
}
