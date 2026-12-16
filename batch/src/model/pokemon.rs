use serde::{Deserialize, Serialize};

// 최상위 포켓몬 구조체
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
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
    // 폼 정책(shared/form_curation.json)을 적용한 결과.
    // 기본 종으로 합쳐진 폼의 선택지, 특수 특성, 한국어 폼 표기를 담는다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub curation: Option<PokemonCuration>,
}

/// 한 엔트리에 대한 폼 정책 적용 결과.
#[derive(Debug, Serialize, Deserialize, Clone, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PokemonCuration {
    /// 화면에 보여줄 한국어 이름(폼 표기 포함). 비어 있으면 ui/web 이 이름 데이터를 쓴다.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub display_name: String,
    /// 거다이맥스 가능 종인지. 거다이맥스 엔트리는 도감에서 빠지고 종의 속성으로 남는다.
    #[serde(default, skip_serializing_if = "is_false")]
    pub can_gmax: bool,
    /// 기본 종으로 합쳐진 폼 선택지(모자 피카츄·마기아나 500년 전의 색·아빠 자루도 등).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub forms: Vec<CurationForm>,
    /// 기본 종으로 합쳐진 특수 특성(유대변화·마이페이스).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub abilities: Vec<String>,
}

impl PokemonCuration {
    pub fn is_empty(&self) -> bool {
        self.display_name.is_empty()
            && !self.can_gmax
            && self.forms.is_empty()
            && self.abilities.is_empty()
    }
}

/// 기본 종으로 합쳐진 폼 하나.
#[derive(Debug, Serialize, Deserialize, Clone, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CurationForm {
    pub id: String,
    pub label: String,
    pub slug: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<String>,
}

fn is_false(value: &bool) -> bool {
    !*value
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
    // PokeAPI 응답의 키는 하이픈 표기인 "official-artwork" 이다.
    // rename 이 없으면 snake_case 필드명과 매칭되지 않아 항상 None 으로 버려진다.
    #[serde(default, rename = "official-artwork")]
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

#[cfg(test)]
mod tests {
    use super::*;

    // https://pokeapi.co/api/v2/pokemon/25 응답의 sprites 를 그대로 축약한 것.
    // 실제 응답은 sprites.other 아래에 "official-artwork" 라는 하이픈 키로 들어온다.
    const POKEMON_SPRITES_JSON: &str = r#"{
        "front_default": "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png",
        "other": {
            "official-artwork": {
                "front_default": "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/25.png",
                "front_shiny": "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/25.png"
            }
        }
    }"#;

    #[test]
    fn deserializes_official_artwork_from_hyphenated_key() {
        let sprites: PokemonSprites = serde_json::from_str(POKEMON_SPRITES_JSON).unwrap();
        let artwork = sprites
            .other
            .as_ref()
            .and_then(|other| other.official_artwork.as_ref())
            .expect("sprites.other.official-artwork 를 역직렬화하지 못했다");

        assert_eq!(
            artwork.front_default.as_deref(),
            Some("https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/25.png")
        );
        assert_eq!(
            artwork.front_shiny.as_deref(),
            Some("https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/25.png")
        );
    }

    #[test]
    fn serializes_official_artwork_back_to_hyphenated_key() {
        let sprites: PokemonSprites = serde_json::from_str(POKEMON_SPRITES_JSON).unwrap();
        let value = serde_json::to_value(&sprites).unwrap();

        assert!(
            value["other"]["official-artwork"]["front_default"].is_string(),
            "pokemons.json 도 PokeAPI 와 같은 official-artwork 키로 나가야 한다: {value}"
        );
        assert!(value["other"].get("official_artwork").is_none());
    }

    #[test]
    fn pokemon_deserializes_with_official_artwork() {
        // PokeAPI /pokemon/{id} 응답 중 이 모델이 쓰는 부분만 남긴 축약본.
        let json = r#"{
            "id": 25,
            "name": "pikachu",
            "height": 4,
            "weight": 60,
            "types": [{ "slot": 1, "type": { "name": "electric", "url": "https://pokeapi.co/api/v2/type/13/" } }],
            "sprites": {
                "front_default": "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png",
                "other": {
                    "official-artwork": {
                        "front_default": "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/25.png",
                        "front_shiny": "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/25.png"
                    }
                }
            }
        }"#;

        let pokemon: Pokemon = serde_json::from_str(json).unwrap();
        let artwork = pokemon
            .sprites
            .other
            .as_ref()
            .and_then(|other| other.official_artwork.as_ref())
            .expect("Pokemon 전체 역직렬화 후 official-artwork 가 비어 있다");

        assert_eq!(pokemon.id, 25);
        assert!(artwork.front_default.is_some());
    }

    #[test]
    fn missing_other_sprites_still_deserializes() {
        let sprites: PokemonSprites = serde_json::from_str(r#"{ "front_default": null }"#).unwrap();
        assert!(sprites.other.is_none());
    }
}
