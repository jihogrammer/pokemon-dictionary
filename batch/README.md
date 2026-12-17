# Batch - Pokemon Dictionary

PokeAPI 에서 포켓몬 전체(1,351 엔트리)를 받아 도감 데이터(`data/pokemons.json`)를 만드는 Rust 배치.

```shell
cd batch
cargo run --release     # data/pokemons.json 생성 (전체 수집, 수 분 소요)
cargo test              # 모델·폼 규칙·배포 데이터 형태 테스트
```

## 배포 데이터 형태 (화면이 읽는 것만)

PokeAPI 상세 응답을 그대로 내보내면 `moves[].version_group_details`(기술 하나에 버전 그룹
20여 개, 전체 66만 건)와 리소스 URL 때문에 JSON 이 **264MB** 가 된다. iPhone Safari 는
이걸 gzip 해제 + `JSON.parse` 하는 순간 메모리 부족으로 탭 프로세스를 죽이고, 같은 화면을
다시 열다 또 죽어 **"문제가 반복되어 이 웹페이지가 다시 로드되었습니다"** 를 띄운다.

그래서 `src/model/web.rs` 가 화면(`ui/web`)이 실제로 쓰는 값만 남긴다.

| 항목 | 원본 | 배포 |
| --- | --- | --- |
| 기술 | `moves[].version_group_details[]` (66만 건) | `moves[].learn = { level, methods[] }` 한 줄 |
| 리소스 | `{ name, url }` | `{ name }` |
| 종족값 | `{ base_stat, effort, stat }` | `{ base_stat, stat }` |
| 크기 | 264MB (gzip 4.1MB) | 약 8MB (gzip 0.46MB) |

```jsonc
{
  "id": 25, "name": "pikachu", "height": 4, "weight": 60,
  "types": [{ "slot": 1, "type": { "name": "electric" } }],
  "abilities": [{ "slot": 1, "ability": { "name": "static" }, "is_hidden": false }],
  "stats": [{ "base_stat": 35, "stat": { "name": "hp" } }],
  "moves": [{ "move": { "name": "thunder-shock" }, "learn": { "level": 1, "methods": ["level-up"] } }],
  "sprites": { "front_default": "…", "other": { "official-artwork": { "front_default": "…", "front_shiny": "…" } } },
  "species": { "name": "pikachu" }
}
```

필드 이름은 그대로 두었기 때문에 `ui/web` 은 이 형태와 예전 형태를 모두 읽는다.
형태가 크게 바뀌면 `web.rs` 의 `WEB_SCHEMA_VERSION` 과 `ui/web/src/lib/data.js` 의
`DATA_SCHEMA` 를 함께 올린다(기기에 남은 예전 캐시를 버리는 기준).

## 폼 정책

수집한 데이터는 저장소 루트의 **`shared/form_curation.json`** 규칙을 거친다.
같은 파일을 `ui/web` 도 읽으므로, 배치가 만든 데이터와 예전 데이터가 화면에서 같은 모습이 된다.

- `exclude` — 도감에서 빼는 폼(메가진화·거다이맥스·토템·코스프레·라이드 폼·지가르데 파워컨스트럭트 등).
  거다이맥스는 빼면서 기본 종에 `canGmax` 를 남긴다.
- `merge` — 기본 종으로 합치는 폼. `kind: "form"` 은 폼 선택지(모자 피카츄·마기아나·자루도),
  `kind: "ability"` 는 특수 특성(유대변화·마이페이스)으로 남긴다.
- `formNames` / `baseNames` — 화면에 보여줄 한국어 폼명.

적용 결과는 각 엔트리의 `curation` 필드에 담긴다.

```jsonc
{
  "name": "pikachu",
  "curation": {
    "displayName": "피카츄",
    "forms": [
      { "id": "original-cap", "label": "오리지널캡", "slug": "pikachu-original-cap",
        "artwork": "https://…/official-artwork/10094.png" }
    ]
  }
}
```

규칙 파일 경로는 `POKEMON_CURATION` 환경 변수로 바꿀 수 있고, 없으면
`../shared/form_curation.json` → `shared/form_curation.json` → 바이너리에 포함된 사본 순으로 찾는다.
