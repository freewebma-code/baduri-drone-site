# 바두리 프로덕션 홈페이지 — 관리자 모드 시작 안내

홈페이지를 인터넷에 올리고, `홈페이지주소/admin` 관리자 화면에서 포트폴리오를 직접 올리고 고칠 수 있게 하는 순서입니다.
처음 한 번만 하면 되고, 30~40분 정도 걸립니다. 모두 무료입니다.

```
GitHub (파일 보관함)  ──►  Netlify (홈페이지 공개)  ──►  /admin (관리자 화면)
```

- **GitHub**: 홈페이지 파일이 보관되는 곳. 관리자 화면에서 저장하면 여기에 자동 기록됩니다.
- **Netlify**: GitHub의 파일을 인터넷 주소로 공개해 주는 곳. 파일이 바뀌면 1~2분 안에 홈페이지에 반영됩니다.
- **관리자 로그인**: GitHub 계정으로 합니다. 저장소 주인(사장님)만 들어갈 수 있어요.

---

## 1단계. GitHub 가입과 저장소 만들기

1. https://github.com 에서 가입합니다.
2. 오른쪽 위 **+** → **New repository**.
3. Repository name: `baduri-drone-site` / **Public** 또는 **Private** 아무거나 / **Create repository**.
4. 만들어진 저장소 화면에서 **uploading an existing file** 을 눌러, 이 폴더 안의 다음 항목을 모두 끌어다 놓고 **Commit changes**:
   - `index.html`, `ADMIN-GUIDE.md`
   - `admin` 폴더, `data` 폴더, `images` 폴더
   - (`.claude` 폴더는 올리지 않아도 됩니다)

## 2단계. Netlify로 홈페이지 공개하기

1. https://app.netlify.com 에서 **GitHub로 가입**합니다.
2. **Add new project → Import an existing project → GitHub** → `baduri-drone-site` 선택.
3. 설정 화면에서 **Build command는 비워 두고**, **Publish directory는 `.`** (점 하나) → **Deploy**.
4. 잠시 뒤 `https://무언가.netlify.app` 주소가 생깁니다. **Project configuration → Change project name** 에서 `baduri-drone-site` 처럼 바꿀 수 있어요.

## 3단계. 관리자 로그인 연결 (GitHub OAuth)

1. GitHub 오른쪽 위 프로필 → **Settings → Developer settings → OAuth Apps → New OAuth App**
   - Application name: `바두리 관리자`
   - Homepage URL: 2단계의 홈페이지 주소 (예: `https://baduri-drone-site.netlify.app`)
   - Authorization callback URL: `https://api.netlify.com/auth/done`
2. **Register application** → **Client ID** 를 복사하고, **Generate a new client secret** 으로 비밀값도 복사합니다.
   - 비밀값은 이 화면에서 한 번만 보입니다. 다른 사람에게 보내거나 파일에 적지 마세요.
3. Netlify 프로젝트 화면 → **Project configuration → Access & security → OAuth → Install provider**
   - Provider: **GitHub**, 방금 복사한 Client ID와 Secret을 넣고 **Install**.

## 4단계. 설정 파일 두 줄 고치기

GitHub 저장소에서 `admin/config.yml` 을 열고 연필(✏️) 아이콘으로 수정합니다.

```yaml
repo: GITHUB아이디/baduri-drone-site      # ← 내 GitHub 아이디로
site_url: https://baduri-drone-site.netlify.app   # ← 2단계 주소로
display_url: https://baduri-drone-site.netlify.app
```

**Commit changes** 를 누르면 1~2분 뒤 반영됩니다.

## 5단계. 관리자 화면 쓰기

1. `https://내주소/admin` 접속 → **GitHub로 로그인**.
2. **포트폴리오 → 포트폴리오 목록** 을 엽니다.
3. **작업 추가** 를 눌러 제목, 촬영 분야, 촬영 시기(예: `2026.12`), 결과물 종류, 대표 사진, 설명을 적습니다.
   - 순서: 목록 위쪽에 있는 작업이 홈페이지에서도 먼저 보입니다. 끌어서 바꿀 수 있어요.
   - 사진: 가로 사진, 가로 1600px 이상, 2MB 이하가 좋습니다.
4. 오른쪽 위 **게시(Publish)** → 1~2분 뒤 홈페이지에 반영됩니다.
5. 수정·삭제도 같은 화면에서 합니다.

휴대폰 브라우저에서도 `/admin` 으로 들어가 현장에서 바로 올릴 수 있어요.

---

## (선택) 내 도메인 연결

`baduri.co.kr` 같은 주소를 쓰려면 가비아·후이즈 등에서 도메인을 산 뒤(연 2만 원 안팎),
Netlify **Domain management → Add a domain** 에서 안내하는 대로 연결하면 됩니다.
연결 후에는 4단계의 `site_url`·`display_url` 과 GitHub OAuth App의 Homepage URL도 새 주소로 바꿔 주세요.

## 참고

- 관리자 화면이 관리하는 파일: `data/portfolio.json` (포트폴리오 목록), `images/uploads/` (올린 사진).
- 첫 화면 문구, 촬영 분야 소개 등 다른 부분은 지금처럼 Claude에게 요청해 수정합니다.
- 홈페이지가 `data/portfolio.json` 을 못 읽는 경우에는 기본 작업 6개가 그대로 보입니다.
