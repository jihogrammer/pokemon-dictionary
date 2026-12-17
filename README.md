# Pokémon Dictionary 프로젝트 종합 설계 PLAN

## 1. 프로젝트 개요 및 목표

**프로젝트명**: pokemon-dictionary  
**저장소**: GitHub (github pages 호스팅)  
**목표**: 포켓몬 데이터 검색 서비스 (웹 + CLI)  
**핵심 가치**:

- 순수 JS 환경에서 역색인 기반 검색 엔진 직접 구현 (학습 목적)
- 다국어 지원 (한국어, 일본어, 영어)
- 기술/특성/타입/이름으로 검색 가능
- 데스크탑, 모바일, CLI 모두 유연하게 대응

**Manifesto**:

- 사용자 최상의 경험
- 오버 엔지니어링이라도 공간/시간 복잡도 개선 우선
- 새로운 기술/알고리즘 도입 두려워하지 않음

---

## 2. 기술 스택 결정 사항

| 영역                    | 기술                  | 이유                                      |
|-----------------------|---------------------|-----------------------------------------|
| **배치 데이터 수집 및 색인 생성** | Rust                | 단일 언어로 검색 엔진 코어와 통일, 성능 우수, WASM 컴파일 가능 |
| **검색 엔진 코어**          | Rust + WASM         | 고성능, 브라우저 및 Node.js에서 동일 코드 사용          |
| **웹 프론트엔드**           | React + Vite        | 컴포넌트 기반 UI, 빠른 개발, 반응형 디자인 용이           |
| **웹 검색 실행**           | Web Worker + WASM   | 메인 스레드 블로킹 방지, 검색 로직 격리                 |
| **클라이언트 저장소**         | IndexedDB           | 대용량 역색인 및 포켓몬 데이터 캐싱                    |
| **CLI 도구**            | Node.js + Rust WASM | Node.js 환경에서 동일 WASM 모듈 로드, 사용자 친화적 출력  |
| **CI/CD**             | GitHub Actions      | 배치 실행 → 데이터 생성 → GitHub Pages 배포        |
| **호스팅**               | GitHub Pages        | 정적 사이트 호스팅, 무료                          |

---

## 3. 전체 아키텍처 (텍스트 다이어그램)

```
[GitHub Actions 배치 워크플로우]
         │
         ▼ (주기적/수동 트리거)
┌─────────────────────┐
│  Rust 배치 파이프라인   │
│  - PokeAPI 호출      │
│  - 데이터 정제         │
│  - 역색인 구축         │
│    (한/영/일 2-gram)  │
└─────────────────────┘
         │
         ▼ (생성 결과물)
   pokemons.json, inverted_index.json, meta.json
         │
         ▼ (gh-pages 브랜치에 푸시)
┌──────────────────────────────────────────┐
│            GitHub Pages 정적 호스팅         │
│  /data/  (JSON 파일들)                     │
│  /web-ui/dist/ (React 빌드 결과물)          │
└──────────────────────────────────────────┘
         │
    ┌────┴─────────┬─────────────┐
    ▼              ▼             ▼
[웹 브라우저]    [Node.js CLI]    (향후 확장)
    │              │
    ▼              ▼
React UI      `podic` 명령어
    │              │
    ▼              ▼
Web Worker    Rust WASM 모듈
(Rust WASM)   (동일 모듈 로드)
    │              │
    ▼              ▼
IndexedDB 캐싱   터미널 출력
```

---

## 4. 단계별 마일스톤 (총 6개 Phase, 예상 8~12주)

| Phase       | 목표                       | 주요 산출물                                                | 예상 기간 |
|-------------|--------------------------|-------------------------------------------------------|-------|
| **Phase 0** | 환경 세팅 및 기초 구조            | 레포지토리, README, GitHub Actions 뼈대, 폴더 구조               | 1일    |
| **Phase 1** | 배치 파이프라인 (Rust)          | PokeAPI 데이터 수집 → pokemons.json, 역색인 생성 → gh-pages 업로드 | 1주    |
| **Phase 2** | 검색 엔진 코어 (Rust → WASM)   | `search-engine` 라이브러리, wasm-pack 빌드, 단위 테스트           | 1.5주  |
| **Phase 3** | 웹 프론트엔드 (React + Worker) | UI, Web Worker 연동, IndexedDB 캐싱, 검색 결과 표시             | 2주    |
| **Phase 4** | CLI 도구 (Node.js + WASM)  | `podic` 명령어, 검색 결과 포맷팅, npm 패키지화                      | 1주    |
| **Phase 5** | 고도화 및 최적화                | TF-IDF/BM25, 분할 역색인, 자동완성, 가상 스크롤                     | 2주    |
| **Phase 6** | 테스트, 문서화, 배포 완료          | 최종 배포, README 완성, 데모 링크                               | 1주    |

---

## 5. 상세 작업 항목 (TODO 리스트, 우선순위 P0~P2)

### Phase 0 (환경 세팅) - P0

- [X] GitHub 레포지토리 생성 (`pokemon-dictionary`)
- [X] `.gitignore` 작성 (target/, node_modules/, data/, pkg/, dist/)
- [X] `README.md` 초안 (프로젝트 비전, 구조 개요)
- [X] `.github/workflows/batch.yml` 템플릿 생성
- [X] `.github/workflows/deploy.yml` 템플릿 생성
- [X] 로컬 개발 폴더 구조 생성 (위 설계도 참고)

### Phase 1 (배치 파이프라인) - P0

- [X] `batch/` 디렉토리에 Rust 바이너리 프로젝트 초기화 (`Cargo.toml`)
- [X] 의존성 추가: `reqwest`, `serde`, `serde_json`, `tokio`, `anyhow`
- [X] PokeAPI 클라이언트 구현 (`fetcher/client.rs`)
    - [X] 포켓몬 목록 엔드포인트 호출 (`?limit=2000`)
    - [X] 각 포켓몬 상세 정보 비동기 병렬 호출 (레이트 리밋: 5req/s)
- [X] 데이터 모델 정의 (`model/pokemon.rs`) - 필드: id, name (각 언어), types, abilities, moves, stats 등
- [X] JSON 저장: `data/pokemons.json`
- [ ] 역색인 생성기 구현 (`indexer/inverted_index.rs`)
    - [ ] 토크나이저 모듈: 영어(공백/소문자), 한글/일본어(2-gram)
    - [ ] 각 포켓몬의 name, types, abilities, moves에서 토큰 추출
    - [ ] `HashMap<String, Vec<u32>>` 역색인 구축
    - [ ] `data/inverted_index.json` 저장
- [ ] 메타 정보 생성 (`data/meta.json`): 버전, 생성일, 문서 수, 토큰 수
- [ ] GitHub Actions `batch.yml` 작성
    - [ ] `actions/checkout@v3`
    - [ ] Rust 설치 (`rustup`, `stable`)
    - [ ] `cargo run --release` 실행
    - [ ] `actions/upload-artifact`로 `data/` 저장
    - [ ] `peaceiris/actions-gh-pages`로 `data/`를 `gh-pages` 브랜치에 푸시 (디렉토리 유지)
- [ ] 로컬 및 GitHub Actions에서 테스트 실행

### Phase 2 (검색 엔진 코어 Rust → WASM) - P0

- [ ] `search-engine/` 디렉토리에 Rust 라이브러리 프로젝트 생성 (`cargo new --lib`)
- [ ] `Cargo.toml` 설정: `cdylib` 타입, `wasm-bindgen`, `serde`, `serde_json`
- [ ] Phase 1의 토크나이저 코드를 이 라이브러리로 이식 (모듈화)
- [ ] 역색인 로더 구현: `inverted_index.json`을 파싱하여 `HashMap<String, Vec<u32>>` 유지
- [ ] 포켓몬 데이터 로더: `pokemons.json` 파싱하여 `Vec<Pokemon>` 유지
- [ ] 검색 함수 구현 (`searcher/mod.rs`)
    - [ ] `search(query: &str) -> Vec<SearchResult>`
    - [ ] 쿼리 토큰화 → 각 토큰에 대한 문서 ID 집합 (AND 연산)
    - [ ] 기본 점수 = 매칭된 토큰 수 (향후 scorer 플러그인 구조)
    - [ ] `SearchResult`는 문서 ID와 점수 포함
- [ ] WASM 바인딩 (`lib.rs`)
    - [ ] `#[wasm_bindgen]` pub fn init(data_path: &str) - 데이터 로드
    - [ ] `#[wasm_bindgen]` pub fn search(query: &str) -> JsValue (Vec<SearchResult> 반환)
- [ ] `wasm-pack build --target web` 실행 → `pkg/` 생성
- [ ] 단위 테스트 작성 (토크나이저, 검색 단순 일치)

### Phase 3 (웹 프론트엔드) - P0

- [ ] `web-ui/`에 React + Vite 프로젝트 생성 (`npm create vite@latest web-ui -- --template react`)
- [ ] 의존성 설치: `idb` (IndexedDB 래퍼), `react-virtualized` (선택)
- [ ] IndexedDB 유틸리티 구현 (`lib/db.js`)
    - [ ] `savePokemons(data)`, `loadPokemons()`
    - [ ] `saveInvertedIndex(data)`, `loadInvertedIndex()`
    - [ ] 초기 로드 시 `data/`에서 fetch 후 저장
- [ ] Web Worker 구현 (`workers/searchWorker.js`)
    - [ ] WASM 모듈 로드 (`/pkg/search_engine.js` 및 `.wasm`)
    - [ ] `init()` 호출 (IndexedDB에서 데이터 읽어와 WASM 내부에 로드)
    - [ ] 메시지 수신: `{ type: 'search', query }` → WASM 검색 → 결과 반환
- [ ] 커스텀 훅 `useSearchWorker.js`
    - [ ] 워커 생성 및 종료
    - [ ] 검색 요청 및 결과 상태 (loading, results, error)
- [ ] UI 컴포넌트 개발
    - [ ] `SearchBar` (디바운스 300ms)
    - [ ] `SearchFilters` (타입, 세대, 특성 - 체크박스 다중 선택)
    - [ ] `PokemonGrid` (반응형, 가상 스크롤은 Phase 5)
    - [ ] `PokemonCard` (이미지, 이름, 타입, 도감번호)
    - [ ] `PokemonModal` (상세 정보: 종족치, 특성, 기술, 진화)
- [ ] 스타일링: Tailwind CSS 또는 CSS Modules, 타입별 색상 시스템
- [ ] 반응형 디자인 (모바일: 1열, 태블릿: 2열, 데스크톱: 4열)
- [ ] GitHub Actions `deploy.yml` 작성
    - [ ] `web-ui/`에서 `npm run build`
    - [ ] `gh-pages` 브랜치에 `dist/`와 `data/` (Phase 1에서 업로드된 데이터 복사) 병합하여 푸시

### Phase 4 (CLI 도구) - P1

- [ ] `cli/` 디렉토리 생성 및 `npm init -y`
- [ ] `package.json`에 `bin: { "podic": "./bin/podic.js" }` 추가
- [ ] `bin/podic.js` 작성 (shebang, `commander`로 옵션 파싱)
- [ ] `lib/search.js` 구현
    - [ ] Node.js에서 WASM 로드 (`fs.readFileSync` + `WebAssembly.instantiate`)
    - [ ] `init()` 및 `search()` 함수 노출
- [ ] 출력 포매터 (`lib/formatter.js`): JSON, 테이블, 사람이 읽기 쉬운 텍스트
- [ ] CLI 사용법: `podic -s '피카츄'` (기본 테이블 출력), `podic -s '피카츄' --json` (JSON)
- [ ] 로컬에서 `npm link`로 테스트

### Phase 5 (고도화 및 최적화) - P1/P2

- [ ] **랭킹 알고리즘 발전**
    - [ ] TF-IDF 구현 (문서 빈도 정보 필요, 배치에서 df 계산)
    - [ ] BM25 구현
    - [ ] (선택) 벡터 검색 (임베딩은 PokeAPI에 없으므로 자체 생성?)
- [ ] **성능 최적화**
    - [ ] 역색인 분할 저장: 첫 글자별로 파일 분할 (예: `idx_a.json`, `idx_b.json`...)
    - [ ] 검색 시 쿼리 첫 글자에 해당하는 파일만 로드
    - [ ] 워커에서 검색 결과 캐싱 (LRU, 100개)
- [ ] **자동완성** (검색어 입력 시 추천)
    - [ ] 별도의 접두사 트라이(Trie) 구축 (Rust WASM에 추가)
- [ ] **가상 스크롤** (React `react-window` 적용)
- [ ] **다국어 검색 개선**: 사용자 언어 선택 UI, 해당 언어 필드 우선 검색
- [ ] **즐겨찾기 기능** (localStorage)

### Phase 6 (테스트, 문서화, 최종 배포) - P1

- [ ] Rust 단위 테스트 (`cargo test`)
- [ ] React 컴포넌트 테스트 (Jest + React Testing Library) - 선택
- [ ] CLI 통합 테스트 (스크립트)
- [ ] GitHub Actions 워크플로우 최종 점검
    - [ ] `batch.yml`이 main 브랜치 push 또는 schedule로 실행
    - [ ] `deploy.yml`이 배치 완료 후 실행되도록 `workflow_run` 설정
- [ ] `README.md` 완성:
    - 프로젝트 설명, 기술 스택
    - 웹 데모 링크 (GitHub Pages)
    - CLI 설치 및 사용법 (`npm install -g ./cli` 또는 npx)
    - 개발자 가이드 (로컬 실행 방법)
- [ ] 라이선스 (MIT)
- [ ] 최종 배포 확인 및 버그 트래킹

---

## 6. 확정된 폴더 구조

```
pokemon-dictionary/
├── .github/workflows/
│   ├── batch.yml
│   └── deploy.yml
├── batch/
│   ├── Cargo.toml
│   ├── src/
│   │   ├── main.rs
│   │   ├── fetch/
│   │   ├── indexer/
│   │   ├── model/
│   │   └── output/
├── search-engine/
│   ├── Cargo.toml
│   ├── src/
│   │   ├── lib.rs
│   │   ├── tokenizer/
│   │   ├── index/
│   │   ├── searcher/
│   │   └── utils.rs
│   └── pkg/ (gitignored)
├── web-ui/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── workers/
│   │   ├── hooks/
│   │   ├── lib/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
├── cli/
│   ├── bin/
│   │   └── podic.js
│   ├── lib/
│   │   ├── search.js
│   │   └── formatter.js
│   ├── package.json
│   └── README.md
├── ui/
│   └── web/               # 정적 웹 UI (Vite, 빌드 산출물 dist/)
├── shared/
│   └── form_curation.json # 폼 정책 단일 규칙 (batch 와 ui/web 가 같이 읽는다)
├── data/ (gitignored, but generated in CI)
├── scripts/
│   ├── run-batch-local.sh
│   └── build-wasm.sh
├── docs/
├── .gitignore
├── README.md
└── LICENSE
```

---

## 6-1. 폼 정책 단일 규칙 (`shared/form_curation.json`)

PokeAPI 는 폼을 별도 엔트리로 내려준다(전체 1,351개). 이 중 Pokémon HOME 에 보관할 수
있는 모습만 도감에 남기고, 같은 개체를 두 번 세게 되는 엔트리는 기본 종으로 합친다.
그 규칙을 한 파일에 모아 **Rust batch 와 ui/web 이 같은 파일을 읽는다.**

```jsonc
{
  "exclude": [
    { "id": "mega", "label": "메가진화", "contains": ["-mega"] },
    { "id": "ride", "label": "라이드 폼", "slugs": ["koraidon-limited-build"] }
  ],
  "merge": [
    { "slug": "pikachu-original-cap", "into": "pikachu", "kind": "form",
      "formId": "original-cap", "label": "오리지널캡" },
    { "slug": "greninja-battle-bond", "into": "greninja", "kind": "ability",
      "ability": "battle-bond", "label": "유대변화" }
  ],
  "formNames": { "floette-eternal": "플라엣테 (영원의 꽃)" },
  "baseNames": { "lycanroc-midday": "루가루암 (한낮의 모습)" }
}
```

- **exclude**: `slugs`(정확히) / `suffixes`(`-gmax`) / `contains`(`-mega`) 중 하나로 판정한다.
  거다이맥스는 종의 속성이므로 빼면서 기본 종에 `canGmax` 플래그를 남긴다.
- **merge**: `kind: "form"` 은 기본 종의 **폼 선택지**로, `kind: "ability"` 는 **특수 특성**으로
  남긴다. 모자 피카츄 8종 · 유대변화 개굴닌자 · 마이페이스 암멍이 · 500년 전의 색 마기아나 ·
  아빠 자루도가 여기에 해당한다.
- **formNames / baseNames**: 화면에 보여줄 한국어 표기. 값에 영어가 남지 않도록 테스트가 검사한다.

batch 는 이 규칙을 적용한 뒤 `curation` 필드(표시 이름·`canGmax`·폼 선택지·특수 특성)를
각 엔트리에 붙여 `pokemons.json` 을 만든다. ui/web 은 같은 규칙을 로드 시점에도 적용하므로,
아직 정리되지 않은 예전 데이터나 방금 수집한 데이터 모두 같은 도감이 된다.

파일은 PokeAPI 응답을 그대로 옮기지 않고 화면이 쓰는 값만 담는다(`batch/src/model/web.rs`).
`moves[].version_group_details`(전체 66만 건)를 그대로 담으면 JSON 이 264MB 가 되어
iPhone Safari 가 메모리 부족으로 탭을 죽이고 "문제가 반복되어 이 웹페이지가 다시 로드되었습니다"
가 반복된다. 지금은 기술 습득 정보를 `learn = { level, methods[] }` 한 줄로 접어 약 8MB
(gzip 0.46MB)로 내보낸다.

```bash
cd batch && cargo test                 # 규칙 파싱·필터·병합·한국어 표기 검사
cd ui/web && npx playwright test       # 화면 정책·한국어 폼명·폼 선택 테스트
```

---

## 7. GitHub Actions 워크플로우 명세

### `batch.yml` (트리거: push to main, workflow_dispatch, schedule - 주 1회)

```yaml
name: Batch Indexing
on:
  push:
    branches: [ main ]
    paths: [ 'batch/**', 'search-engine/**' ]
  schedule:
    - cron: '0 0 * * 0'  # 일요일 00:00
  workflow_dispatch:
jobs:
  build-and-run:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions-rs/toolchain@v1
        with: { toolchain: stable, default: true }
      - name: Run batch
        run: cd batch && cargo run --release
      - name: Upload data artifact
        uses: actions/upload-artifact@v3
        with:
          name: pokemon-data
          path: data/
      - name: Deploy to gh-pages (data only)
        uses: peaceiris/actions-gh-pages@v3
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          publish_branch: gh-pages
          publish_dir: ./data
          destination_dir: data
          keep_files: true
```

### `deploy.yml` (트리거: batch.yml 완료 후 또는 web-ui 변경 시)

```yaml
name: Deploy Web UI
on:
  workflow_run:
    workflows: [ "Batch Indexing" ]
    types: [ completed ]
  push:
    paths: [ 'web-ui/**' ]
    branches: [ main ]
jobs:
  build-web:
    runs-on: ubuntu-latest
    if: ${{ github.event.workflow_run.conclusion == 'success' || github.event_name == 'push' }}
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with: { node-version: 18 }
      - name: Build React
        run: |
          cd web-ui
          npm ci
          npm run build
      - name: Download data artifact (if from workflow_run)
        if: github.event_name == 'workflow_run'
        uses: actions/download-artifact@v3
        with:
          name: pokemon-data
          path: web-ui/dist/data
      - name: Deploy to gh-pages
        uses: peaceiris/actions-gh-pages@v3
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          publish_branch: gh-pages
          publish_dir: ./web-ui/dist
          keep_files: true
```

---

## 8. 성능 및 확장성 고려사항

- **역색인 크기**: 예상 5~10만 토큰, 1000마리 포켓몬 → JSON 약 5~10MB. 분할 저장으로 초기 로드 최소화.
- **IndexedDB 저장**: 첫 방문 시 데이터 저장, 이후에는 캐시 사용 → 네트워크 요청 1회로 감소.
- **Web Worker**: 검색 중에도 UI 반응성 유지.
- **WASM 메모리**: Rust에서 메모리 효율적 관리, 필요시 `wee_alloc` 사용.
- **CLI 성능**: Node.js에서 WASM 로드는 빠르지만, 대량 검색 시 배치 처리는 고려하지 않음 (단일 쿼리).
- **추후 확장**: 벡터 검색을 위해 임베딩 생성하려면 외부 임베딩 API 필요. 그 전까지는 BM25로 충분.

---

## 9. 위험 요소 및 대응 방안

| 위험                            | 영향           | 대응                                        |
|-------------------------------|--------------|-------------------------------------------|
| PokeAPI 응답 지연 또는 제한           | 배치 실패        | 재시도 로직(3회), 요청 간 딜레이(0.2초)                |
| GitHub Actions 빌드 시간 초과 (6시간) | 전체 데이터 수집 실패 | 포켓몬 수 1000여마리, 병렬 호출로 1시간 이내 가능           |
| WASM 메모리 초과 (브라우저)            | 페이지 크래시      | 역색인 분할 로드, `memory` 설정 최적화                |
| IndexedDB 할당량 초과 (일부 브라우저)    | 캐싱 실패        | 폴백: 매번 네트워크에서 fetch                       |
| Node.js CLI에서 WASM 로드 실패      | CLI 미작동      | `@wasmer/wasmfs` 사용 또는 `eval` 방식          |
| 다국어 토크나이저 성능 저하               | 검색 느림        | 2-gram 대신 형태소 분석기는 도입하지 않고, 간단한 n-gram 유지 |

---

## 10. 다음 행동 제안

1. **즉시 실행**: Phase 0 (환경 세팅) 및 Phase 1 (배치 파이프라인) 병행 시작.
    - GitHub 레포지토리 생성 후 `batch/` 디렉토리에서 PokeAPI 호출 테스트.
    - 간단한 JSON 저장만 먼저 구현하고 역색인은 단순 버전으로 진행.

2. **주차별 목표** (예시 1주차)
    - 월-수: Phase 0 + Phase 1 배치 기본 구현 (목록 수집)
    - 목-금: 상세 정보 수집 및 역색인 생성
    - 토-일: GitHub Actions에서 실행 및 gh-pages 푸시 확인

3. **학습 병행**: Rust, WASM, React Web Worker 개념을 모르는 경우, 각 Phase 시작 전에 최소한의 튜토리얼 수행 (예: Rust로 JSON 파싱, wasm-bindgen 예제)

4. **문서화 습관**: 모든 결정사항은 `docs/decisions.md`에 기록, API 응답 예제는 `docs/api-examples.md`에 저장
