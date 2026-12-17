# Pokémon Dictionary — Web UI

정적 웹 UI(Vite + Vanilla JS)입니다. 빌드 결과물은 `dist/`이며, `.github/workflows/deploy.yml`이 `gh-pages` 브랜치의 `data/pokemons.json.gz`를 유지한 채(`keep_files: true`) `dist/`를 배포합니다.

## 기능

- **HOME 보관 가능 폼만 남긴 도감**: 배치가 내려준 `data/pokemons.json.gz`(PokeAPI 전체 1,351개 엔트리)를 그대로 읽되, 화면에 올리기 전에 `src/lib/forms.js` 정책으로 **Pokémon HOME 에 보관 가능한 영구 폼**만 남깁니다. 메가진화·원시회귀·거다이맥스(G-Max)·무한맥스·토템 폼·ORAS 코스프레 피카츄·레츠고 파트너 피카츄/이브이·배틀 전용 폼(칼날·제노·스쿨·벗겨진모습 등)과 같은 개체를 두 번 세게 되는 미니어 코어 상태를 제외해 **1,169마리**(기본 1,025 + 영구 폼 144)가 표시됩니다. **거다이맥스는 별도 엔트리가 아니라 종의 속성**이라, G-Max 엔트리에서 종 목록을 뽑아 `canGmax` 플래그로 남기고 보유 개체의 토글로 기록합니다.
- **도감 검색**: `data/pokemons.json.gz`(배치가 만든 **배포용 형태**, JSON 약 8MB·gzip 약 0.46MB)를 내려받아 `DecompressionStream('gzip')`으로 해제하고 IndexedDB에 ETag/버전과 함께 캐시합니다. ETag가 같으면 `If-None-Match` → `304`로 재검증만 합니다. 구형 브라우저(`DecompressionStream` 미지원)는 `data/pokemons.json` 평문 폴백을 시도하고, 없으면 안내 메시지를 보여 줍니다.
- **iOS Safari 메모리 보호**: 예전 배포는 PokeAPI 상세를 그대로 담아 JSON 이 264MB 였고, iPhone Safari 가 gzip 해제·파싱 중 탭 프로세스를 죽여 **"문제가 반복되어 이 웹페이지가 다시 로드되었습니다"** 가 반복됐습니다. 지금은 ① 배치가 화면이 쓰는 값만 내보내고(기술 습득 정보를 `learn = { level, methods[] }` 한 줄로), ② `src/lib/gzip.js` 가 해제하면서 크기를 세어 **48MB** 를 넘으면 파싱 전에 멈추며, ③ IndexedDB 캐시에 `schema`(=`DATA_SCHEMA` 2)를 붙여 예전 거대 캐시는 쓰지 않고 지웁니다. 기술 습득 정보는 `learn`·`version_group_details` 두 형태 모두 읽습니다.
- **검색·필터·정렬**: 한국어/영어/일본어 이름, **한글 초성**(`ㅍㅋㅊ` → 피카츄, 캡 피카츄 포함), 도감 번호(`25`, `#25`), 타입, 특성, 기술(한/영/일 이름 + 슬러그) 검색. **타입 필터는 최대 2개**(1개는 해당 타입 포함, 2개는 두 타입을 모두 가진 포켓몬만, 세 번째를 고르면 먼저 고른 타입이 빠짐)이며 **`전체`** 버튼이 모든 타입 선택을 해제합니다. 즐겨찾기/수집 체크 필터, 도감번호/이름/종족값 정렬. **무한 스크롤 + 윈도우 가상화**: ‘더 보기’ 버튼 없이 스크롤만으로 이어지고, 화면 주변 행(위아래 2행 버퍼)만 DOM에 두며 창 밖으로 나간 카드는 이미지 비트맵과 함께 해제합니다. 위/아래 여백으로 전체 스크롤 높이를 유지하고 카드 높이를 일정하게 예약해 스크롤 중 레이아웃 이동·흰 화면 깜빡임이 없습니다. 검색 결과처럼 60마리 이하의 작은 목록은 한 번에 그립니다.
- **반응형 UI**: 아이폰 390px 2열 그리드·바텀 시트, **아이패드 미니 744px 3열**, **맥북 1280px+ 5~6열** 그리드. `env(safe-area-inset-*)`로 노치·홈 인디케이터 여백을 반영합니다. 다크/라이트 모드 토글(브라우저에 기억).
- **PWA**: `manifest.webmanifest`(standalone, 아이콘 192/512 + maskable), `apple-touch-icon`(180), `apple-mobile-web-app-*` 메타로 아이폰·아이패드 홈 화면에 앱처럼 추가됩니다. `sw.js`는 앱 셸을 캐시해 오프라인에서도 열리고, **`api.github.com`은 캐시하지 않습니다**(보유 데이터는 항상 최신). 포켓몬 데이터 파일(`data/pokemons*`)도 SW 캐시에서 빼고 기존 IndexedDB 캐시가 담당합니다.
- **상세 보기**: `official-artwork` 이미지, 종족값 바, 특성(숨겨진 특성 표시), 기술 목록(학습 방법 요약), 즐겨찾기/수집 체크, **사이즈 마커**, 보유 개체 목록.
- **보유 포켓몬 관리(로컬 즉시 저장)**: `localStorage`(`pd:state:v1`)에 즉시 저장합니다.
  - 닉네임, 레벨, 성별, 성격, 보관 위치 태그(`HOME`/`S/V`/`Z-A`/`GO`/`챔피언스` 프리셋 + 직접 입력)
  - **개체 특성 토글**: 우두머리(α), 거다이맥스(가능한 종만 활성), 이로치
  - **노력치(EV) 6스탯**: 스탯당 0~252·**합계 510 제한**(입력하는 즉시 `합계 N / 510` 표시, 초과 시 저장 거부), 물리/특수/내구 등 빠른 프리셋
  - **개체값(IV) 6스탯 0~31**: `6V`·`5V(특공0)`·`5V(공격0)`·`4V`·`0V` 빠른 프리셋과 `6V/5V` 요약 표시
  - 기술 4칸(해당 종이 배울 수 있는 기술을 datalist 로 제안), 메모
  - 여러 개체 보유 가능, 수정·삭제. 보유 등록 시 수집 체크도 함께 표시됩니다.
- **GitHub 비공개 Gist 동기화**:
  - 설정에서 GitHub PAT를 입력하면 `https://api.github.com/gists`에서 전용 비공개 Gist(`pokemon-dictionary-state.json`, description `pokemon-dictionary-sync`)를 자동 탐색하고, 없으면 새로 만듭니다(`public: false`).
  - 로컬 변경은 1.2초 디바운스로 자동 업로드되고, 상단 **지금 동기화** 버튼으로 수동으로 원격과 비교·불러오기/저장할 수 있습니다.
  - 상태 배지: `미연결` / `동기화됨` / `동기화 중…` / `오프라인·오류`
  - 원격 Gist가 로컬보다 최신이면 덮어쓰기 전에 확인 모달을 띄우고 **병합**(보유 개체는 `uid` 기준, 같은 개체는 최근 수정본; 즐겨찾기·수집은 합집합) / **원격으로 덮어쓰기** / **로컬 유지(업로드)** / **나중에** 중 선택합니다. 새 기기(로컬 데이터 없음)에서는 확인 없이 원격을 그대로 받아옵니다.
  - PAT는 이 브라우저의 `localStorage`(`pd:githubToken`)에만 저장되며 `api.github.com` 외에는 전송하지 않습니다.
- **사이즈 마커(Z-A 미니앱과 동일)**: 도감 번호(종)마다 **XS · S · M · L · XL · α(우두머리)** 6가지 크기를 `미기록 → 잡음 → 이로치 ★ → 미기록` 순으로 탭해 기록합니다(상세 모달의 `사이즈 n/6`). 목록 카드에는 항상 6칸짜리 마커 줄이 있어 상태는 색만 바뀌고, 그래서 무한 스크롤 가상화의 카드 높이(`--pd-card-h`)가 흔들리지 않습니다. 상태가 바뀌면 카드 DOM을 다시 만들지 않고 마커 클래스만 제자리에서 갱신합니다. 툴바의 **사이즈 필터**(기록 있음 / XS~α)와 결과 요약(`사이즈 N`)도 함께 제공합니다.
- **JSON 백업**: 보유·즐겨찾기·수집 체크·사이즈 마커를 JSON 파일로 내보내기/가져오기(가져오면 로컬 상태를 교체).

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
      "ivs": { "hp": 31, "attack": 31, "defense": 31, "specialAttack": 31, "specialDefense": 31, "speed": 31 },
      "alpha": false,
      "gmax": false,
      "shiny": true,
      "moves": ["10만볼트", "전광석화", "", ""],
      "memo": "출근길 레이드용",
      "updatedAt": "2026-12-16T14:00:00.000Z"
    }
  ],
  "favorites": [133],
  "caught": [25, 133],
  "sizes": {
    "25": { "xs": 1, "xl": 2, "alpha": 1 }
  }
}
```

`sizes` 는 도감 번호(문자열 키)마다 기록된 크기만 담습니다. 값은 **1 = 잡음, 2 = 이로치 ★** 이며, 기록이 지워져 비면 그 종 자체를 뺍니다. 이 필드가 없던 예전 Gist·백업 파일은 빈 값으로 읽고 오류 없이 동작하며, 병합할 때는 크기마다 더 큰 상태(1 < 2)를 남깁니다.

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

`tests/`의 Playwright 테스트는 `tests/fixtures/pokemons.sample.json`(17개 엔트리 샘플: 영구 폼·제외 폼 포함, 화면에는 13마리)을 gzip으로 압축해 `data/pokemons.json.gz` 요청을 route mock으로 가로채고, 외부 이미지·GitHub API(`https://api.github.com/**`)도 메모리 가짜 Gist 서버로 가로챕니다. 실제 토큰이나 네트워크 없이 다음을 검증합니다.

1. HOME 폼 정책(메가·G-Max·코스프레·토템 제외, 영구 폼 유지, G-Max 종 플래그), 한/영/일 이름·**초성**·번호·특성·기술 검색, **2타입 필터와 `전체` 초기화**, 정렬, 상세 보기(일러스트·종족값·특성·기술)
2. 보유 포켓몬 등록: EV 프리셋·합계 510 초과 거부, IV 6V/5V 프리셋, 우두머리·거다이맥스(종 가능 여부 검증)·이로치, 수정·삭제, JSON 내보내기/가져오기(예전 백업 하위 호환)
3. IndexedDB 캐시와 ETag(`If-None-Match` → `304`) 재검증
4. 비공개 Gist 생성·자동 디바운스 업로드·다른 기기(새 context)에서 같은 PAT로 불러오기, 상태 배지(미연결/동기화 중/동기화됨/오프라인·오류)
5. 원격이 최신일 때 확인 모달: 병합·원격 덮어쓰기·나중에·로컬 유지
6. 390px 아이폰·744px 아이패드 미니·1440px 맥북에서 가로 넘침 0, JS 에러 0, 그리드 열 수, EV/IV 폼 조작
7. PWA: manifest·아이콘(192/512/180)·`sw.js` 200 응답과 내용(GitHub API 캐시 제외), iOS 메타 태그
8. **배포용 데이터 형태**(`tests/fixtures/pokemons.slim.sample.json`, `learn` 한 줄): 검색·상세의 `Lv.`/습득 방법·타입 필터가 같은 결과인지
9. **예전 거대 캐시 무효화**: 형태 버전(`schema`)이 없는 IndexedDB 캐시는 버리고 네트워크에서 다시 받는지
10. **메모리 보호**: 해제 크기가 48MB 를 넘는 데이터를 만나도 탭이 죽지 않고 오류 화면(다시 시도)을 보여 주는지
11. **사이즈 마커**(`tests/sizes.spec.js`): 상세 모달의 XS·S·M·L·XL·α 토글(미기록→잡음→이로치→해제), 카드 마커 갱신과 **카드 DOM 재사용**, 가상화 카드 높이·스크롤 위치 유지, 사이즈 필터·요약, 사이즈 필드가 없는 예전 Gist/백업 하위 호환과 병합(1 < 2), 잘못된 값 정규화

## 배포 메모

- `base: './'`라서 GitHub Pages 하위 경로(`/pokemon-dictionary/`)와 Cloudflare Pages 루트(`/`) 모두에서 동작합니다.
- `deploy.yml`은 `ui/web/package.json`이 있으면 `npm ci` → `npm run build` → `ui/web/dist`를 `gh-pages`에 `keep_files: true`로 배포합니다. (`deploy.yml` 경로 트리거는 `ui/web/**` 푸시 시 동작합니다.)
- **`pokemon-dictionary` 저장소가 Private + 무료 플랜이면 GitHub Pages는 404입니다.** GitHub Pages로 공개하려면 저장소를 Public으로 전환해야 하고, 비공개를 유지하려면 Cloudflare Pages 같은 별도 정적 호스팅에 이 `dist/`를 연결해야 합니다.
- Gist 동기화는 정적 호스팅 위치와 무관하게 브라우저에서 `api.github.com`으로 직접 동작합니다.
