mod fetch;

use anyhow::Result;
use dotenv::dotenv;
use fetch::client::{NamedAPIResource, PokeApiClient}; // PokemonDetail 제거 (사용 안 함)
use log::{info, warn};

#[tokio::main]
async fn main() -> Result<()> {
    print_logo();
    dotenv().ok();

    env_logger::init();
    let client = PokeApiClient::new(5);

    let pokemon_list: Vec<NamedAPIResource> = client.fetch_pokemon_list(2000).await?;
    info!("Total pokemon in list: {}", pokemon_list.len());

    let details = client.fetch_many_details(&pokemon_list, 10).await;
    let mut successful = Vec::new();
    for (i, res) in details.into_iter().enumerate() {
        match res {
            Ok(detail) => successful.push(detail),
            Err(e) => warn!("Failed to fetch {}: {}", pokemon_list[i].name, e),
        }
    }
    info!("Successfully fetched {} details", successful.len());

    Ok(())
}

fn print_logo() {
    println!("===================================");
    println!(" POKEMON DICTIONARY BATCH PIPELINE");
    println!("===================================");
}
