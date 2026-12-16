# Pokémon Dictionary — Web UI

정적 웹 UI(Vite + Vanilla JS)입니다. 빌드 결과물은 `dist/`이며, `.github/workflows/deploy.yml`이 `gh-pages` 브랜치의 `data/pokemons.json.gz`를 유지한 채(`keep_files: true`) `dist/`를 배포합니다.

## 기능

- **도감 검색**: `data/pokemons.json.gz`를 내려받아 `DecompressionStream('gzip')`으로 해제하고 IndexedDB에 ETag/버전과 함께 캐시합니다. ETag가 같으면 `If-None-Match` → `304`로 재검증만 합니다. 구형 브라우저(`DecompressionStream` 미지원)는 `data/pokemons.json` 평문 폴백을 시도하고, 없으면 안내 메시지를 보여 줍니다.
- **검색·필터·정렬**: 한국어/영어/일본어 이름, 도감 번호(`25`, `#25`), 타입, 특성, 기술(한/영/일 이름 + 슬러그) 검색. 18개 타입 필터, 즐겨찾기/수집 체크 필터, 도감번호/이름/종족값 정렬, 48마리씩 더 보기.
- **반응형 UI**: 390px 모바일 2열 그리드와 바텀 시트, 데스크톱 모달·그리드. 다크/라이트 모드 토글(브라우저에 기억).
- **상세 보기**: `official-artwork` 이미지, 종족값 바, 특성(숨겨진 특성 표시), 기술 목록(학습 방법 요약), 즐겨찾기/수집 체크, 보유 개체 목록.
- **보유 포켓몬 관리(로컬 즉시 저장)**: `localStorage`(`pd:state:v1`)에 즉시 저장합니다.
  - 닉네임, 위치 태그(`HOME`/`S/V`/`Z-A`/`GO` 프리셋 + 직접 입력), 레벨, 성별, 성격, 노력치 6종, 기술배치 4칸, 메모
  - 여러 개체 보유 가능, 수정·삭제. 보유 등록 시 수집 체크도 함께 표시됩니다.
- **GitHub 비공개 Gist 동기화**:
  - 설정에서 GitHub PAT를 입력하면 `https://api.github.com/gists`에서 전용 비공개 Gist(`pokemon-dictionary-state.json`, description `pokemon-dictionary-sync`)를 자동 탐색하고, 없으면 새로 만듭니다(`public: false`).
  - 로컬 변경은 1.2초 디바운스로 자동 업로드되고, 상단 **지금 동기화** 버튼으로 수동으로 원격과 비교·불러오기/저장할 수 있습니다.
  - 상태 배지: `미연결` / `동기화됨` / `동기화 중…` / `오프라인·오류`
  - 원격 Gist가 로컬보다 최신이면 덮어쓰기 전에 확인 모달을 띄우고 **병합**(보유 개체는 `uid` 기준, 같은 개체는 최근 수정본; 즐겨찾기·수집은 합집합) / **원격으로 덮어쓰기** / **로컬 유지(업로드)** / **나중에** 중 선택합니다. 새 기기(로컬 데이터 없음)에서는 확인 없이 원격을 그대로 받아옵니다.
  - PAT는 이 브라우저의 `localStorage`(`pd:githubToken`)에만 저장되며 `api.github.com` 외에는 전송하지 않습니다.
- **JSON 백업**: 보유·즐겨찾기·수집 체크를 JSON 파일로 내보내기/가져오기(가져오면 로컬 상태를 교체).

## PAT(토큰) 발급 — 최소 권한

- **Fine-grained PAT**: GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token → Account permissions → **Gists: Read and write**만 부여. 저장소 권한은 필요 없습니다.
- **Classic PAT**: Tokens (classic) → Generate new token (classic) → **`gist` 스코프만** 체크.
- 토큰은 Gist의 파일 하나(`pokemon-dictionary-state.json`)만 읽고 씁니다. 공용 기기에서는 사용 후 설정에서 **연결 해제**로 지우세요.

## 상태 데이터 구조

```json
{
  "version": 1,
  "updatedAt": "2026-12-16T14:00:00.000Z",
  "owned": [
    {
      "uid": "uuid",
      "speciesId": 25,
      "nickname": "스파크",
      "location": "HOME",
      "level": 50,
      "gender": "male",
      "nature": "명랑",
      "evs": { "hp": 0, "attack": 0, "defense": 0, "specialAttack": 0, "specialDefense": 0, "speed": 252 },
      "moves": ["10만볼트", "전광석화", "", ""],
      "memo": "출근길 레이드용",
      "updatedAt": "2026-12-16T14:00:00.000Z"
    }
  ],
  "favorites": [133],
  "caught": [25, 133]
}
```

## 개발

Node.js 20+ (Vite 6).

```bash
cd ui/web
npm ci
npm run dev      # http://127.0.0.1:5173/
npm run build    # dist/ 생성 (base: './')
npm run preview
```

### 데이터

- 배포 시에는 `gh-pages` 브랜치의 `data/pokemons.json.gz`를 그대로 사용합니다(워크플로가 `data/`를 유지).
- 로컬 개발 서버는 아래 위치 중 하나에 `pokemons.json.gz`가 있으면 `/data/pokemons.json.gz`로 서빙합니다(둘 다 없으면 테스트의 route mock이나 수동 파일 배치가 필요합니다).
  - `ui/web/.cache/pokemons.json.gz`
  - `ui/web/public/data/pokemons.json.gz`
  - `work/_pd_inspect/pokemons.json.gz` (저장소 밖 작업용 경로)
- `src/data/names.json`은 PokeAPI CSV에서 생성한 한/영/일 이름표이며 커밋되어 있습니다. 다시 만들려면:
  ```bash
  node scripts/build-names.mjs --data=/path/to/pokemons.json.gz
  ```
  (CSV는 `node_modules/.cache/pd-csv/`에 내려받아 재사용합니다. `--csv-dir=DIR`로 이미 받은 CSV 폴더를 지정할 수 있습니다.)

## 테스트

```bash
npx playwright install chromium   # 최초 1회
npm test
```

`tests/`의 Playwright 테스트는 `tests/fixtures/pokemons.sample.json`(12마리 샘플)을 gzip으로 압축해 `data/pokemons.json.gz` 요청을 route mock으로 가로채고, 외부 이미지·GitHub API(`https://api.github.com/**`)도 메모리 가짜 Gist 서버로 가로챕니다. 실제 토큰이나 네트워크 없이 다음을 검증합니다.

1. 샘플 데이터 로딩, 한/영/일 이름·번호·특성·기술 검색, 타입 필터, 정렬, 상세 보기(일러스트·종족값·특성·기술)
2. 보유 포켓몬 등록(유효성 검증 포함)·수정·삭제, JSON 내보내기/가져오기
3. IndexedDB 캐시와 ETag(`If-None-Match` → `304`) 재검증
4. 비공개 Gist 생성·자동 디바운스 업로드·다른 기기(새 context)에서 같은 PAT로 불러오기, 상태 배지(미연결/동기화 중/동기화됨/오프라인·오류)
5. 원격이 최신일 때 확인 모달: 병합·원격 덮어쓰기·나중에·로컬 유지
6. 390px 모바일에서 홈·검색·상세 바텀시트·보유 폼·설정의 가로 넘침 0, JS 에러 0

## 배포 메모

- `base: './'`라서 GitHub Pages 하위 경로(`/pokemon-dictionary/`)와 Cloudflare Pages 루트(`/`) 모두에서 동작합니다.
- `deploy.yml`은 `ui/web/package.json`이 있으면 `npm ci` → `npm run build` → `ui/web/dist`를 `gh-pages`에 `keep_files: true`로 배포합니다. (`deploy.yml` 경로 트리거는 `ui/web/**` 푸시 시 동작합니다.)
- **`pokemon-dictionary` 저장소가 Private + 무료 플랜이면 GitHub Pages는 404입니다.** GitHub Pages로 공개하려면 저장소를 Public으로 전환해야 하고, 비공개를 유지하려면 Cloudflare Pages 같은 별도 정적 호스팅에 이 `dist/`를 연결해야 합니다.
- Gist 동기화는 정적 호스팅 위치와 무관하게 브라우저에서 `api.github.com`으로 직접 동작합니다.
