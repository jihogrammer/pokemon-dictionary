mod curation;
mod fetch;
mod model;

use futures::StreamExt;
use std::fs;
use std::fs::File;
use std::io::BufWriter; // StreamExt 트레이트 임포트

use crate::curation::Curation;
use crate::model::pokemon::Pokemon;
use crate::model::web::to_web_dataset;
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

    // 화면(ui/web)은 PokeAPI 원본의 모든 필드를 쓰지 않는다.
    // 버전 그룹 상세(66만 건)를 그대로 내보내면 JSON 이 250MB 가 되어
    // iPhone Safari 가 메모리 부족으로 탭을 죽이고, 같은 화면을 다시 여는
    // 무한 리로드("문제가 반복되어 이 웹페이지가 다시 로드되었습니다")가 된다.
    let web = to_web_dataset(&outcome.data);
    let json = serde_json::to_vec(&web)?;
    info!(
        "Web payload: {} pokemon, {} bytes ({:.1} KB/pokemon)",
        web.len(),
        json.len(),
        if web.is_empty() {
            0.0
        } else {
            json.len() as f64 / web.len() as f64 / 1024.0
        }
    );

    fs::create_dir_all("data")?; // 없으면 생성, 있으면 무시
    let file = File::create("data/pokemons.json")?;
    let mut writer = BufWriter::new(file);
    // gzip 압축률을 위해 공백 없는 형태로 쓴다(사람이 읽는 파일이 아니다).
    std::io::Write::write_all(&mut writer, &json)?;
    std::io::Write::flush(&mut writer)?;

    Ok(())
}

fn print_logo() {
    println!("===================================");
    println!(" POKEMON DICTIONARY BATCH PIPELINE");
    println!("===================================");
}
