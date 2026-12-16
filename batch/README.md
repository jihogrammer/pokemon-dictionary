# Batch - Pokemon Dictionary

PokeAPI 에서 포켓몬 전체(1,351 엔트리)를 받아 도감 데이터(`data/pokemons.json`)를 만드는 Rust 배치.

```shell
cd batch
cargo run --release     # data/pokemons.json 생성 (전체 수집, 수 분 소요)
cargo test              # 모델·폼 규칙 테스트
```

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
