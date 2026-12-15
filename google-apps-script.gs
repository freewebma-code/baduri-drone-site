// 바두리 프로덕션 홈페이지 문의 접수 (Google Apps Script 웹 앱)
// 홈페이지 문의 양식이 보낸 내용을 아래 주소로 메일 보내 줍니다.
// 배포: 배포 > 새 배포 > 웹 앱, 다음 사용자로 실행 = 나, 액세스 권한 = 모든 사용자
const TO = 'freewebma@gmail.com';

function doPost(e) {
  let d = {};
  try { d = JSON.parse(e.postData.contents); } catch (x) { d = e.parameter || {}; }

  const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
  const subject = clip(d._subject || '홈페이지 촬영 문의', 150);
  const body = Object.keys(d)
    .filter(k => k.charAt(0) !== '_')
    .slice(0, 20)
    .map(k => clip(k, 40) + ': ' + clip(d[k], 3000))
    .join('\n\n');

  const opts = { name: '바두리 프로덕션 홈페이지' };
  const reply = clip(d._replyto, 200);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reply)) opts.replyTo = reply;

  MailApp.sendEmail(TO, subject, body + '\n\n— 홈페이지 문의 양식에서 보낸 메일입니다.', opts);
  return ContentService.createTextOutput(JSON.stringify({ ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}
