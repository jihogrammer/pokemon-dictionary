mod curation;
mod fetch;
mod model;

use futures::StreamExt;
use std::fs;
use std::fs::File;
use std::io::BufWriter; // StreamExt 트레이트 임포트

use crate::curation::Curation;
use crate::model::pokemon::Pokemon;
use anyhow::Result;
use dotenv::dotenv;
use fetch::client::PokeApiClient; // PokemonDetail 제거 (사용 안 함)
use futures::stream::{self, TryStreamExt};
use log::{info, warn};

#[tokio::main]
async fn main() -> Result<()> {
    print_logo();
    dotenv().ok();

    env_logger::init();
    let client = PokeApiClient::new(5);

    let pokemon_list = client.fetch_pokemon_list(2000).await?;
    info!("Total pokemon in list: {}", pokemon_list.len());

    // 병렬 요청 + fail-fast
    let successful: Vec<Pokemon> = stream::iter(pokemon_list)
        .map(|resource| client.fetch_pokemon_detail(resource.url))
        .buffer_unordered(10)
        .try_collect()
        .await?;

    info!("Successfully fetched all {} details", successful.len());

    // 도감 폼 정책(shared/form_curation.json)을 데이터 단계에서 적용한다.
    // ui/web 도 같은 파일을 읽으므로, 여기서 걸러진 데이터와 예전 데이터가 화면에서 같은 모습이 된다.
    let curation = Curation::load_default()?;
    info!(
        "Form curation v{}: {} exclude rules, {} merge rules, {} form names, {} base names",
        curation.version,
        curation.exclude.len(),
        curation.merge.len(),
        curation.form_names.len(),
        curation.base_names.len()
    );

    for line in curation.summary_lines() {
        info!("curation {line}");
    }

    // 같은 폼을 빼면서 합치라고 하면 규칙이 모순이다 (합치기가 먼저 적용되므로 조용히 알린다).
    for rule in &curation.merge {
        if curation.is_excluded(&rule.slug) {
            warn!(
                "merge 대상 {} 이 exclude 규칙에도 걸립니다. merge 가 우선 적용됩니다.",
                rule.slug
            );
        }
    }

    let outcome = curation.apply(successful);
    let report = &outcome.report;
    info!(
        "Form curation applied: {} -> {} pokemon ({} excluded, {} merged, {} renamed)",
        report.raw,
        report.kept,
        report.excluded.len(),
        report.merged.len(),
        report.renamed
    );
    for (reason, count) in &report.by_reason {
        info!("  - excluded {reason}: {count}");
    }
    for merged in &report.merged {
        info!("  - merged {merged}");
    }

    fs::create_dir_all("data")?; // 없으면 생성, 있으면 무시
    let file = File::create("data/pokemons.json")?;
    let writer = BufWriter::new(file);
    serde_json::to_writer_pretty(writer, &outcome.data)?;

    Ok(())
}

fn print_logo() {
    println!("===================================");
    println!(" POKEMON DICTIONARY BATCH PIPELINE");
    println!("===================================");
}
