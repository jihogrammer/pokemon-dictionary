use crate::model::pokemon::*;
use anyhow::{Context, Result};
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

    pub async fn fetch_pokemon_detail(&self, url: String) -> Result<Pokemon> {
        log::debug!("Requesting: {}", url);

        // 속도 제한 적용
        self.rate_limiter.acquire().await;
        let resp = self.http_client.get(&url).send().await?;
        log::debug!("Response status: {}", resp.status());

        let detail: Pokemon = resp
            .json()
            .await
            .with_context(|| format!("Failed to parse pokemon detail from {}", url))
            .map_err(|e| {
                log::error!("JSON parse error for {}: {}", url, e);
                e
            })?;
        log::debug!("Parsed: {} (#{})", detail.name, detail.id);

        Ok(detail)
    }
}

#[derive(Debug, Deserialize)]
struct PokemonListResponse {
    count: i32,
    results: Vec<NamedAPIResource>,
}
