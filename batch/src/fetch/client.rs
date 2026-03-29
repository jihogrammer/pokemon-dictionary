use anyhow::{Context, Result};
use futures::stream::{self, StreamExt};
use log::info;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;
use tokio::time;

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct NamedAPIResource {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct PokemonDetail {
    pub id: u32,
    pub name: String,
    #[serde(default)]
    pub names: Vec<PokemonName>,
    pub types: Vec<PokemonType>,
    pub abilities: Vec<PokemonAbility>,
    pub moves: Vec<PokemonMove>,
    pub stats: Vec<PokemonStat>,
    pub height: i32,
    pub weight: i32,
    pub sprites: PokemonSprites,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct PokemonName {
    pub name: String,
    pub language: NamedAPIResource,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct PokemonType {
    pub slot: i32,
    #[serde(rename = "type")]
    pub type_info: NamedAPIResource,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct PokemonAbility {
    pub slot: i32,
    pub ability: NamedAPIResource,
    pub is_hidden: bool,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct PokemonMove {
    pub r#move: NamedAPIResource,
    pub version_group_details: Vec<VersionGroupDetail>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct VersionGroupDetail {
    pub level_learned_at: i32,
    pub move_learn_method: NamedAPIResource,
    pub version_group: NamedAPIResource,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct PokemonStat {
    pub base_stat: i32,
    pub effort: i32,
    pub stat: NamedAPIResource,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct PokemonSprites {
    pub front_default: Option<String>,
    pub back_default: Option<String>,
}

struct RateLimiter {
    semaphore: Arc<Semaphore>,
    interval: Duration,
}

impl RateLimiter {
    fn new(requests_per_second: u32) -> Self {
        // 최대 동시 요청 수 = 1 (순차적으로 요청을 보내되, 속도 제한)
        // 하지만 병렬 요청을 허용하려면 동시성을 조절해야 함.
        // 여기서는 속도 제한만 걸고, 동시성은 buffer_unordered에서 관리.
        // 따라서 세마포어 없이 단순 sleep 방식이 더 간단함.
        Self {
            semaphore: Arc::new(Semaphore::new(1)),
            interval: Duration::from_secs_f64(1.0 / requests_per_second as f64),
        }
    }

    async fn acquire(&self) {
        // 세마포어로 동시에 하나의 요청만 통과시키고, 요청 간격으로 sleep
        let _permit = self.semaphore.acquire().await.unwrap();
        time::sleep(self.interval).await;
    }
}

pub struct PokeApiClient {
    http_client: Client,
    rate_limiter: RateLimiter,
}

impl PokeApiClient {
    pub fn new(requests_per_second: u32) -> Self {
        Self {
            http_client: Client::new(),
            rate_limiter: RateLimiter::new(requests_per_second),
        }
    }

    pub async fn fetch_pokemon_list(&self, limit: u32) -> Result<Vec<NamedAPIResource>> {
        let url = format!("https://pokeapi.co/api/v2/pokemon?limit={}", limit);
        info!("Fetching pokemon list from {}", url);
        let resp = self.http_client.get(&url).send().await?;
        let list: PokemonListResponse = resp.json().await?;
        info!("Total pokemon count: {}", list.count);
        Ok(list.results)
    }

    async fn fetch_pokemon_detail(&self, url: &str) -> Result<PokemonDetail> {
        log::debug!("Requesting: {}", url);

        // 속도 제한 적용
        self.rate_limiter.acquire().await;
        let resp = self.http_client.get(url).send().await?;
        log::debug!("Response status: {}", resp.status());

        let detail: PokemonDetail = resp
            .json()
            .await
            .with_context(|| format!("Failed to parse pokemon detail from {}", url))?;
        log::debug!("Parsed: {} (#{})", detail.name, detail.id);

        Ok(detail)
    }

    pub async fn fetch_many_details(
        &self,
        resources: &[NamedAPIResource],
        concurrency: usize,
    ) -> Vec<Result<PokemonDetail>> {
        let fetches = stream::iter(resources)
            .map(|res| self.fetch_pokemon_detail(&res.url))
            .buffer_unordered(concurrency);
        fetches.collect().await
    }
}

#[derive(Debug, Deserialize)]
struct PokemonListResponse {
    count: i32,
    results: Vec<NamedAPIResource>,
}
