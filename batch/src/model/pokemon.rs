use serde::{Deserialize, Serialize};

// 최상위 포켓몬 구조체
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Pokemon {
    pub id: u32,
    pub name: String,
    #[serde(default)]
    pub base_experience: Option<i32>,
    #[serde(default)]
    pub height: i32,
    #[serde(default)]
    pub weight: i32,
    #[serde(default)]
    pub types: Vec<PokemonType>,
    #[serde(default)]
    pub abilities: Vec<PokemonAbility>,
    #[serde(default)]
    pub moves: Vec<PokemonMove>,
    #[serde(default)]
    pub stats: Vec<PokemonStat>,
    #[serde(default)]
    pub sprites: PokemonSprites,
    #[serde(default)]
    pub species: Option<NamedAPIResource>,
}

// 타입 정보
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct PokemonType {
    pub slot: i32,
    #[serde(rename = "type")]
    pub type_info: NamedAPIResource,
}

// 특성 정보
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct PokemonAbility {
    pub slot: i32,
    pub ability: NamedAPIResource,
    pub is_hidden: bool,
}

// 기술 정보 (레벨업/기계 등 모든 방법 포함)
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct PokemonMove {
    pub r#move: NamedAPIResource,
    #[serde(default)]
    pub version_group_details: Vec<VersionGroupDetail>,
}

// 기술 습득 방법 상세
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct VersionGroupDetail {
    pub level_learned_at: i32,
    pub move_learn_method: NamedAPIResource,
    pub version_group: NamedAPIResource,
}

// 종족치
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct PokemonStat {
    pub base_stat: i32,
    pub effort: i32,
    pub stat: NamedAPIResource,
}

// 스프라이트 (공식 아트워크 포함)
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct PokemonSprites {
    pub front_default: Option<String>,
    #[serde(default)]
    pub other: Option<OtherSprites>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct OtherSprites {
    #[serde(default)]
    pub official_artwork: Option<OfficialArtwork>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct OfficialArtwork {
    pub front_default: Option<String>,
    pub front_shiny: Option<String>,
}

// 공통 API 리소스 (이름 + URL)
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct NamedAPIResource {
    pub name: String,
    pub url: String,
}
