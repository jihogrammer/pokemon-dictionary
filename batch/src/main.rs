mod fetch;
mod model;

use futures::StreamExt;
use std::fs;
use std::fs::File;
use std::io::BufWriter; // StreamExt 트레이트 임포트

use crate::model::pokemon::Pokemon;
use anyhow::Result;
use dotenv::dotenv;
use fetch::client::PokeApiClient; // PokemonDetail 제거 (사용 안 함)
use futures::stream::{self, TryStreamExt};
use log::info;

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

    fs::create_dir_all("data")?; // 없으면 생성, 있으면 무시
    let file = File::create("data/pokemons.json")?;
    let writer = BufWriter::new(file);
    serde_json::to_writer_pretty(writer, &successful)?;

    Ok(())
}

fn print_logo() {
    println!("===================================");
    println!(" POKEMON DICTIONARY BATCH PIPELINE");
    println!("===================================");
}
