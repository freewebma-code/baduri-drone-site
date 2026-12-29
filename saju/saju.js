// 사주팔자(만세력) 계산. 화면 코드와 분리되어 있어 나중에 앱으로 옮길 때 그대로 쓸 수 있다.
const Saju = (() => {
  const STEMS = [...'甲乙丙丁戊己庚辛壬癸'], STEMS_KO = [...'갑을병정무기경신임계'];
  const BRANCHES = [...'子丑寅卯辰巳午未申酉戌亥'], BRANCHES_KO = [...'자축인묘진사오미신유술해'];
  // 지지의 본기(대표 천간): 오행과 십성은 이것으로 본다
  const MAIN = [9, 5, 0, 1, 4, 2, 3, 5, 6, 7, 4, 8];
  const GODS = [['비견', '겁재'], ['식신', '상관'], ['편재', '정재'], ['편관', '정관'], ['편인', '정인']];
  const DAY = 864e5, mod = (a, n) => ((a % n) + n) % n, rad = d => d * Math.PI / 180;

  // 태양의 겉보기 황경(도). 오차 약 0.01도 = 절기 시각 약 15분
  function sunLon(ms) {
    const T = (ms / DAY + 2440587.5 + 69 / 86400 - 2451545) / 36525;
    const M = rad(357.52911 + 35999.05029 * T - 0.0001537 * T * T);
    const L = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
    const C = (1.914602 - 0.004817 * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
    return mod(L + C - 0.00569 - 0.00478 * Math.sin(rad(125.04 - 1934.136 * T)), 360);
  }
  // start 근처에서 황경이 target이 되는 순간
  function solveLon(target, start) {
    let t = start;
    for (let i = 0; i < 8; i++) t += (mod(target - sunLon(t) + 180, 360) - 180) * 365.2422 / 360 * DAY;
    return t;
  }

  // 한국 표준시 변경과 서머타임까지 반영해 현지 시각을 UTC로 바꾼다
  const seoul = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  function seoulWall(ms) {
    const p = Object.fromEntries(seoul.formatToParts(new Date(ms)).map(x => [x.type, +x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  function toUTC(y, m, d, h, mi) {
    const wall = Date.UTC(y, m - 1, d, h, mi);
    let t = wall - 9 * 36e5;
    for (let i = 0; i < 3; i++) t += wall - seoulWall(t);
    return t;
  }

  const dangi = new Intl.DateTimeFormat('en-US-u-ca-dangi', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
  function lunarToSolar(y, m, d, leap) {
    for (let i = 10; i < 90; i++) {
      const t = Date.UTC(y, m - 1, d + i), p = Object.fromEntries(dangi.formatToParts(new Date(t)).map(x => [x.type, x.value]));
      if (+p.relatedYear === y && parseInt(p.month) === m && /bis/.test(p.month) === !!leap && +p.day === d) {
        const s = new Date(t);
        return { y: s.getUTCFullYear(), m: s.getUTCMonth() + 1, d: s.getUTCDate() };
      }
    }
    return null;
  }

  const pillar = i => ({ i: mod(i, 60), s: mod(i, 10), b: mod(i, 12) });
  const find60 = (s, b) => { for (let i = 0; i < 60; i++) if (i % 10 === s && i % 12 === b) return i; };
  const dayPillar = (y, m, d) => pillar(Date.UTC(y, m - 1, d) / DAY + 2440588 + 49);
  const yearPillar = y => pillar(y - 4);
  const element = s => s >> 1;
  function god(me, other) {
    const r = mod(element(other) - element(me), 5);
    return { r, n: r * 2 + (me % 2 === other % 2 ? 0 : 1), name: GODS[r][me % 2 === other % 2 ? 0 : 1] };
  }

  // { y, m, d, h, mi, unknown, lunar, leap, sex: 'm' | 'f' }
  function calc(q) {
    let { y, m, d } = q;
    if (q.lunar) {
      const s = lunarToSolar(y, m, d, q.leap);
      if (!s) return { error: q.leap ? '그 해에는 해당하는 윤달 날짜가 없어요.' : '음력에 없는 날짜예요.' };
      ({ y, m, d } = s);
    } else if (new Date(Date.UTC(y, m - 1, d)).getUTCDate() !== d) return { error: '달력에 없는 날짜예요.' };
    const utc = toUTC(y, m, d, q.unknown ? 12 : q.h, q.unknown ? 0 : q.mi);
    const lon = sunLon(utc), mi = Math.floor(mod(lon - 315, 360) / 30);
    // 한 해는 입춘(황경 315도)에 바뀐다
    const sy = m <= 2 && lon > 270 && lon < 315 ? y - 1 : y, year = yearPillar(sy);
    const month = pillar(find60((year.s % 5 * 2 + 2 + mi) % 10, (mi + 2) % 12));
    // 서울의 평균 태양시(동경 127.5도 = UTC+8:30). 밤 11시(자시)에 날이 바뀐다
    const sun = new Date(utc + 8.5 * 36e5 + 36e5);
    let day, hour = null;
    if (q.unknown) day = dayPillar(y, m, d);
    else {
      day = dayPillar(sun.getUTCFullYear(), sun.getUTCMonth() + 1, sun.getUTCDate());
      const b = sun.getUTCHours() >> 1;
      hour = pillar(find60((day.s % 5 * 2 + b) % 10, b));
    }
    const count = [0, 0, 0, 0, 0];
    for (const p of [year, month, day, hour]) if (p) { count[element(p.s)]++; count[element(MAIN[p.b])]++; }
    // 대운: 양남음녀는 순행, 음남양녀는 역행
    const fwd = (year.s % 2 === 0) === (q.sex === 'm'), from = 315 + mi * 30, gap = mod(lon - 315, 30);
    const term = solveLon(mod(from + (fwd ? 30 : 0), 360), utc + (fwd ? 30 - gap : -gap) * DAY);
    const start = Math.max(1, Math.round(Math.abs(term - utc) / DAY / 3));
    const luck = Array.from({ length: 8 }, (_, k) => ({ age: start + k * 10, year: y + start + k * 10, ...pillar(month.i + (fwd ? k + 1 : -k - 1)) }));
    return { year, month, day, hour, count, luck, fwd, solar: { y, m, d } };
  }

  /* ---- 깊은 분석 ---- */
  // 지장간: [천간, 한 달 30일 가운데 맡는 날수], 마지막이 본기
  const HIDDEN = [[[8, 10], [9, 20]], [[9, 9], [7, 3], [5, 18]], [[4, 7], [2, 7], [0, 16]], [[0, 10], [1, 20]], [[1, 9], [9, 3], [4, 18]], [[4, 7], [6, 7], [2, 16]],
    [[2, 10], [5, 9], [3, 11]], [[3, 9], [1, 3], [5, 18]], [[4, 7], [8, 7], [6, 16]], [[6, 10], [7, 20]], [[7, 9], [3, 3], [4, 18]], [[4, 7], [0, 7], [8, 16]]];
  const STAGES = ['장생', '목욕', '관대', '건록', '제왕', '쇠', '병', '사', '묘', '절', '태', '양'];
  const BIRTH = [11, 6, 2, 9, 2, 9, 5, 0, 8, 3];
  const stage = (s, b) => STAGES[mod(s % 2 ? BIRTH[s] - b : b - BIRTH[s], 12)];
  const NOBLE = [[1, 7], [0, 8], [11, 9], [11, 9], [1, 7], [0, 8], [1, 7], [6, 2], [5, 3], [5, 3]];
  const SCHOLAR = [5, 6, 8, 9, 8, 9, 11, 0, 2, 3];
  const WONJIN = ['0,7', '1,6', '2,9', '3,8', '4,11', '5,10'];
  // 두 지지의 관계
  function branchRel(a, b) {
    const k = [Math.min(a, b), Math.max(a, b)], out = [];
    if ((a + b) % 12 === 1) out.push('육합');
    if (k[1] - k[0] === 6) out.push('충');
    if (a !== b && a % 4 === b % 4 && (a % 3 === 0 || b % 3 === 0)) out.push('반합');
    const p = k.join(); if (['2,5', '5,8', '2,8', '1,10', '7,10', '1,7', '0,3'].includes(p) || (a === b && [4, 6, 9, 11].includes(a))) out.push('형');
    if (WONJIN.includes(p)) out.push('원진');
    return out;
  }
  // 자리별 영향력(일간 제외 합 100). 월지가 가장 크다
  const W = { year: [10, 9], month: [12, 30], day: [0, 15], hour: [12, 12] };
  function analyze(r) {
    const me = r.day.s, my = element(me), keys = ['year', 'month', 'day', 'hour'].filter(k => r[k]);
    const score = Array(10).fill(0); let sum = 0;
    for (const k of keys) {
      const p = r[k], [ws, wb] = W[k]; score[p.s] += ws; sum += ws + wb;
      for (const [s, n] of HIDDEN[p.b]) score[s] += wb * n / 30;
    }
    const pct = score.map(v => v / sum * 100), gods = [0, 0, 0, 0, 0], el = [0, 0, 0, 0, 0];
    pct.forEach((v, s) => { gods[mod(element(s) - my, 5)] += v; el[element(s)] += v; });
    const elPct = el.map((v, i) => (v + (i === my ? 10 : 0)) / 1.1);
    const help = gods[0] + gods[4], level = help < 20 ? 0 : help < 38 ? 1 : help <= 50 ? 2 : help <= 70 ? 3 : 4;
    const isHelp = s => [0, 4].includes(mod(element(s) - my, 5));
    const season = isHelp(MAIN[r.month.b]), root = isHelp(MAIN[r.day.b]);
    // 조후: 겨울에는 불, 여름에는 물
    const mb = r.month.b, climate = [11, 0, 1].includes(mb) ? 1 : [5, 6, 7].includes(mb) ? 4 : null;
    // 억부 용신. g는 나를 기준으로 한 오행 관계(0 비겁, 1 식상, 2 재성, 3 관성, 4 인성)
    let g, h, why;
    const cg = climate === null ? -1 : mod(climate - my, 5), seen = n => keys.some(k => (k !== 'day' && mod(element(r[k].s) - my, 5) === n) || mod(element(MAIN[r[k].b]) - my, 5) === n);
    const PAIR = [[0, 4], [1, 2], [2, 1], [3, 2], [4, 0]];
    if (level > 2) { [g, h] = PAIR[[1, 2, 3].includes(cg) ? cg : gods[4] > gods[0] ? 2 : seen(3) ? 3 : 1]; why = 'strong'; }
    else if (level < 2 && [0, 4].includes(cg)) { [g, h] = PAIR[cg]; why = 'weak'; }
    else if (level < 2) { const m = [1, 2, 3].reduce((a, b) => gods[b] > gods[a] ? b : a); [g, h] = m === 2 ? [0, 4] : [4, 0]; why = 'weak'; }
    else { const e = climate ?? el.indexOf(Math.min(...el)); g = mod(e - my, 5); h = mod(g - 1, 5); why = climate === null ? 'even' : 'climate'; }
    const yong = (my + g) % 5, hee = (my + h) % 5, gi = (yong + 3) % 5;
    // 격국: 월지 지장간 가운데 천간에 드러난 것을 우선(본기부터), 없으면 본기
    const open = keys.filter(k => k !== 'day').map(k => r[k].s), hid = HIDDEN[mb].map(x => x[0]).reverse();
    const shown = hid.find(s => open.includes(s)), frame = god(me, shown ?? hid[0]).name;
    // 원국 안의 합과 충
    const rel = [];
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = r[keys[i]], b = r[keys[j]], d = Math.abs(a.s - b.s), at = [keys[i], keys[j]];
      if (d === 5) rel.push({ t: '천간합', at, x: [a.s, b.s] });
      if (d === 6 && Math.min(a.s, b.s) < 4) rel.push({ t: '천간충', at, x: [a.s, b.s] });
      for (const t of branchRel(a.b, b.b)) rel.push({ t, at, x: [a.b, b.b] });
    }
    const bs = keys.map(k => r[k].b), trio = [0, 1, 2, 3].filter(n => [n, n + 4, n + 8].every(b => bs.includes(b)));
    const start = r.day.i - r.day.i % 10, empty = [mod(start + 10, 12), mod(start + 11, 12)];
    const g4 = [r.year.b % 4, r.day.b % 4], sal = (map) => keys.filter(k => g4.some(x => map[x] === r[k].b));
    const stars = {
      도화: sal([9, 6, 3, 0]), 역마: sal([2, 11, 8, 5]), 화개: sal([4, 1, 10, 7]),
      천을귀인: keys.filter(k => NOBLE[me].includes(r[k].b)), 문창귀인: keys.filter(k => SCHOLAR[me] === r[k].b),
      공망: keys.filter(k => k !== 'day' && empty.includes(r[k].b)) };
    return { me, my, keys, gods, elPct, help, level, season, root, climate, yong, hee, gi, why, frame, shown: shown !== undefined, frameStem: shown ?? hid[0], rel, trio, empty, stars, stage: stage(me, r.day.b) };
  }
  // 들어오는 운(대운, 세운)이 용신에 맞는지: 양수면 순풍
  function wind(a, p) {
    const v = e => e === a.yong ? 2 : e === a.hee ? 1 : e === a.gi ? -2 : e === a.climate ? 1 : 0;
    return { s: v(element(p.s)), b: v(element(MAIN[p.b])) };
  }
  return { NOBLE, HIDDEN, analyze, wind, stage, branchRel, STEMS, STEMS_KO, BRANCHES, BRANCHES_KO, MAIN, calc, god, element, dayPillar, yearPillar, solveLon, toUTC };
})();
if (typeof module !== 'undefined') module.exports = Saju;
