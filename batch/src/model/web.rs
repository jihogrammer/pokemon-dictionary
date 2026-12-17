//! 배포용(ui/web) 데이터 형태.
//!
//! PokeAPI 상세 응답을 그대로 내보내면 `moves[].version_group_details`
//! (기술 하나에 버전 그룹 20여 개, 전체 66만 건)와 리소스 URL 때문에 JSON 이
//! 250MB 를 넘는다. iPhone Safari 는 이걸 gzip 해제 + JSON.parse 하는 순간
//! 메모리 부족으로 탭 프로세스가 죽고, "문제가 반복되어 이 웹페이지가 다시
//! 로드되었습니다" 를 띄우며 같은 화면을 무한히 다시 연다.
//!
//! 화면(ui/web)이 실제로 쓰는 값만 남긴다.
//!   - 기술: 이름 + (가장 낮은) 습득 레벨 + 습득 방법 목록(중복 제거)
//!   - 리소스: 이름만 (URL 은 화면에서 쓰지 않는다)
//!   - 종족값: base_stat 만 (노력치 effort 는 화면에 없다)
//!
//! 필드 이름은 그대로 두어 ui/web 코드가 두 형태(예전 캐시 포함)를 모두 읽는다.
//! 기대 효과: 264MB -> 약 9MB (gzip 4.1MB -> 약 0.5MB)

use serde::Serialize;

use super::pokemon::{Pokemon, PokemonCuration};

/// ui/web 이 캐시(IndexedDB)를 버릴지 판단할 때 함께 쓰는 값.
pub const WEB_SCHEMA_VERSION: u32 = 2;

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct WebPokemon {
    pub id: u32,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_experience: Option<i32>,
    pub height: i32,
    pub weight: i32,
    pub types: Vec<WebType>,
    pub abilities: Vec<WebAbility>,
    pub stats: Vec<WebStat>,
    pub moves: Vec<WebMove>,
    pub sprites: WebSprites,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub species: Option<WebName>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub curation: Option<PokemonCuration>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct WebName {
    pub name: String,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct WebType {
    pub slot: i32,
    #[serde(rename = "type")]
    pub type_info: WebName,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct WebAbility {
    pub slot: i32,
    pub ability: WebName,
    pub is_hidden: bool,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct WebStat {
    pub base_stat: i32,
    pub stat: WebName,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct WebMove {
    #[serde(rename = "move")]
    pub move_info: WebName,
    pub learn: WebLearn,
}

/// 기술 하나를 배우는 방법을 한 줄로 접은 것.
#[derive(Debug, Serialize, Clone, PartialEq, Default)]
pub struct WebLearn {
    /// 레벨업으로 배우는 가장 낮은 레벨. 레벨업이 아니면 0.
    pub level: i32,
    /// "level-up" · "machine" · "egg" · "tutor" 같은 습득 방법(중복 없음).
    pub methods: Vec<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Default)]
pub struct WebSprites {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub front_default: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub other: Option<WebOtherSprites>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Default)]
pub struct WebOtherSprites {
    /// PokeAPI 응답과 같은 하이픈 키를 유지한다.
    #[serde(default, rename = "official-artwork", skip_serializing_if = "Option::is_none")]
    pub official_artwork: Option<WebOfficialArtwork>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Default)]
pub struct WebOfficialArtwork {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub front_default: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub front_shiny: Option<String>,
}

/// 습득 방법을 늘 같은 순서로 내보내 배치 결과가 흔들리지 않게 한다.
fn method_rank(method: &str) -> usize {
    match method {
        "level-up" => 0,
        "machine" => 1,
        "egg" => 2,
        "tutor" => 3,
        _ => 4,
    }
}

impl From<&Pokemon> for WebPokemon {
    fn from(pokemon: &Pokemon) -> Self {
        let moves = pokemon
            .moves
            .iter()
            .map(|entry| {
                let mut level = 0;
                let mut methods: Vec<String> = Vec::new();
                for detail in &entry.version_group_details {
                    let name = detail.move_learn_method.name.as_str();
                    if !name.is_empty() && !methods.iter().any(|existing| existing == name) {
                        methods.push(name.to_string());
                    }
                    let learned_at = detail.level_learned_at;
                    if learned_at > 0 && (level == 0 || learned_at < level) {
                        level = learned_at;
                    }
                }
                methods.sort_by(|a, b| {
                    method_rank(a)
                        .cmp(&method_rank(b))
                        .then_with(|| a.cmp(b))
                });
                WebMove {
                    move_info: WebName {
                        name: entry.r#move.name.clone(),
                    },
                    learn: WebLearn { level, methods },
                }
            })
            .collect();

        let sprites = WebSprites {
            front_default: pokemon.sprites.front_default.clone(),
            other: pokemon
                .sprites
                .other
                .as_ref()
                .and_then(|other| other.official_artwork.as_ref())
                .map(|artwork| WebOtherSprites {
                    official_artwork: Some(WebOfficialArtwork {
                        front_default: artwork.front_default.clone(),
                        front_shiny: artwork.front_shiny.clone(),
                    }),
                }),
        };

        WebPokemon {
            id: pokemon.id,
            name: pokemon.name.clone(),
            base_experience: pokemon.base_experience,
            height: pokemon.height,
            weight: pokemon.weight,
            types: pokemon
                .types
                .iter()
                .map(|entry| WebType {
                    slot: entry.slot,
                    type_info: WebName {
                        name: entry.type_info.name.clone(),
                    },
                })
                .collect(),
            abilities: pokemon
                .abilities
                .iter()
                .map(|entry| WebAbility {
                    slot: entry.slot,
                    ability: WebName {
                        name: entry.ability.name.clone(),
                    },
                    is_hidden: entry.is_hidden,
                })
                .collect(),
            stats: pokemon
                .stats
                .iter()
                .map(|entry| WebStat {
                    base_stat: entry.base_stat,
                    stat: WebName {
                        name: entry.stat.name.clone(),
                    },
                })
                .collect(),
            moves,
            sprites,
            species: pokemon.species.as_ref().map(|species| WebName {
                name: species.name.clone(),
            }),
            curation: pokemon.curation.clone(),
        }
    }
}

impl From<Pokemon> for WebPokemon {
    fn from(pokemon: Pokemon) -> Self {
        WebPokemon::from(&pokemon)
    }
}

/// 도감 전체를 배포용 형태로 바꾼다.
pub fn to_web_dataset(pokemon: &[Pokemon]) -> Vec<WebPokemon> {
    pokemon.iter().map(WebPokemon::from).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::pokemon::{
        NamedAPIResource, OfficialArtwork, OtherSprites, PokemonAbility, PokemonMove, PokemonSprites,
        PokemonStat, PokemonType, VersionGroupDetail,
    };

    fn resource(name: &str) -> NamedAPIResource {
        NamedAPIResource {
            name: name.to_string(),
            url: format!("https://pokeapi.co/api/v2/{name}/"),
        }
    }

    /// PokeAPI 응답처럼 기술 하나에 버전 그룹 상세가 여러 개 붙은 포켓몬.
    fn pokemon_with_move_history() -> Pokemon {
        let details: Vec<VersionGroupDetail> = (0..12)
            .map(|i| VersionGroupDetail {
                level_learned_at: if i % 4 == 0 { 5 } else if i % 4 == 1 { 12 } else { 0 },
                move_learn_method: resource(if i % 2 == 0 { "level-up" } else { "machine" }),
                version_group: resource("scarlet-violet"),
            })
            .collect();

        Pokemon {
            id: 25,
            name: "pikachu".to_string(),
            base_experience: Some(112),
            height: 4,
            weight: 60,
            types: vec![PokemonType {
                slot: 1,
                type_info: resource("electric"),
            }],
            abilities: vec![PokemonAbility {
                slot: 1,
                ability: resource("static"),
                is_hidden: false,
            }],
            moves: vec![PokemonMove {
                r#move: resource("thunder-shock"),
                version_group_details: details,
            }],
            stats: vec![PokemonStat {
                base_stat: 35,
                effort: 0,
                stat: resource("hp"),
            }],
            sprites: PokemonSprites {
                front_default: Some("https://raw.githubusercontent.com/pokemon/25.png".to_string()),
                other: Some(OtherSprites {
                    official_artwork: Some(OfficialArtwork {
                        front_default: Some(
                            "https://raw.githubusercontent.com/pokemon/other/official-artwork/25.png"
                                .to_string(),
                        ),
                        front_shiny: Some(
                            "https://raw.githubusercontent.com/pokemon/other/official-artwork/shiny/25.png"
                                .to_string(),
                        ),
                    }),
                }),
            },
            species: Some(resource("pikachu")),
            curation: None,
        }
    }

    #[test]
    fn folds_version_group_details_into_one_learn_row() {
        let web = WebPokemon::from(&pokemon_with_move_history());
        assert_eq!(web.moves.len(), 1);
        let learn = &web.moves[0].learn;
        assert_eq!(learn.level, 5, "가장 낮은 레벨업 레벨만 남긴다");
        assert_eq!(
            learn.methods,
            vec!["level-up".to_string(), "machine".to_string()],
            "습득 방법은 중복 없이 정해진 순서로 접는다"
        );
    }

    #[test]
    fn drops_urls_and_version_group_details() {
        let web = WebPokemon::from(&pokemon_with_move_history());
        let json = serde_json::to_string(&web).unwrap();
        assert!(!json.contains("version_group_details"));
        assert!(!json.contains("pokeapi.co"), "리소스 URL 은 화면에서 쓰지 않는다: {json}");
        assert!(!json.contains("effort"));
        // 화면이 읽는 값은 그대로 남는다.
        assert!(json.contains("\"official-artwork\""));
        assert!(json.contains("\"learn\":{\"level\":5,\"methods\":[\"level-up\",\"machine\"]}"));
    }

    #[test]
    fn shrinks_a_pokeapi_shaped_dataset_by_an_order_of_magnitude() {
        let mut data = Vec::new();
        for id in 1..=50u32 {
            let mut pokemon = pokemon_with_move_history();
            pokemon.id = id;
            // 기술 80개 × 버전 그룹 12개 = 960 상세 (실제 데이터와 비슷한 비율)
            pokemon.moves = (0..80)
                .map(|_| PokemonMove {
                    r#move: resource("tackle"),
                    version_group_details: pokemon_with_move_history().moves[0]
                        .version_group_details
                        .clone(),
                })
                .collect();
            data.push(pokemon);
        }

        let fat = serde_json::to_string(&data).unwrap().len();
        let slim = serde_json::to_string(&to_web_dataset(&data)).unwrap().len();
        assert!(
            slim * 10 < fat,
            "배포용 데이터가 충분히 작아야 한다 (원본 {fat} bytes, 배포 {slim} bytes)"
        );
    }

    #[test]
    fn keeps_curation_and_species_for_the_screen() {
        let mut pokemon = pokemon_with_move_history();
        pokemon.curation = Some(PokemonCuration {
            display_name: "피카츄 (오리지널캡)".to_string(),
            can_gmax: true,
            forms: Vec::new(),
            abilities: vec!["lightning-rod".to_string()],
        });
        let web = WebPokemon::from(&pokemon);
        let json = serde_json::to_value(&web).unwrap();
        assert_eq!(json["curation"]["displayName"], "피카츄 (오리지널캡)");
        assert_eq!(json["curation"]["canGmax"], true);
        assert_eq!(json["species"]["name"], "pikachu");
    }

    #[test]
    fn schema_version_is_bumped_for_the_new_payload() {
        // ui/web 은 이 값이 다른 캐시를 버리고 다시 받는다.
        assert_eq!(WEB_SCHEMA_VERSION, 2);
    }
}
