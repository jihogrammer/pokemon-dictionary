//! 폼 정책 규칙 파일(shared/form_curation.json)을 읽어
//! 데이터 수집 결과에 같은 필터·병합·한국어 폼명을 적용한다.
//!
//! ui/web 의 src/lib/forms.js 와 같은 파일을 읽으므로, 배치가 만든 데이터와
//! 아직 정리되지 않은 예전 데이터가 화면에서 같은 모습이 된다.
//!
//!   exclude   : 도감에서 빼는 폼 (slugs / suffixes / contains)
//!   merge     : 기본 종으로 합치는 폼 (form = 폼 선택, ability = 특수 특성)
//!   formNames : 남은 폼의 한국어 표기
//!   baseNames : 성별·색·품종 차이를 이름에 드러내야 하는 기본 종의 표기

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};
use serde::Deserialize;

use crate::model::pokemon::{CurationForm, Pokemon};

/// 규칙 파일을 찾지 못했을 때 쓰는, 저장소에 함께 들어 있는 사본.
const EMBEDDED_CURATION: &str = include_str!("../../shared/form_curation.json");

pub const ENV_CURATION_PATH: &str = "POKEMON_CURATION";

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Curation {
    pub version: u32,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub exclude: Vec<ExcludeRule>,
    #[serde(default)]
    pub merge: Vec<MergeRule>,
    #[serde(default)]
    pub form_names: BTreeMap<String, String>,
    #[serde(default)]
    pub base_names: BTreeMap<String, String>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ExcludeRule {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub slugs: Vec<String>,
    #[serde(default)]
    pub suffixes: Vec<String>,
    #[serde(default)]
    pub contains: Vec<String>,
}

impl ExcludeRule {
    fn matches(&self, slug: &str) -> bool {
        self.slugs.iter().any(|candidate| candidate == slug)
            || self
                .suffixes
                .iter()
                .any(|suffix| !suffix.is_empty() && slug.ends_with(suffix.as_str()))
            || self
                .contains
                .iter()
                .any(|part| !part.is_empty() && slug.contains(part.as_str()))
    }
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MergeRule {
    pub slug: String,
    #[serde(default)]
    pub id: u32,
    pub into: String,
    #[serde(default)]
    pub into_id: u32,
    pub kind: MergeKind,
    #[serde(default)]
    pub form_id: Option<String>,
    #[serde(default)]
    pub ability: Option<String>,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MergeKind {
    Form,
    Ability,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExcludedEntry {
    pub slug: String,
    pub id: u32,
    pub reason: String,
    pub label: String,
}

#[derive(Debug, Default, Clone)]
pub struct CurationReport {
    pub raw: usize,
    pub kept: usize,
    pub excluded: Vec<ExcludedEntry>,
    pub by_reason: BTreeMap<String, usize>,
    pub merged: Vec<String>,
    pub renamed: usize,
}

#[derive(Debug, Clone)]
pub struct CurationOutcome {
    pub data: Vec<Pokemon>,
    pub report: CurationReport,
}

impl Curation {
    pub fn parse(text: &str) -> Result<Self> {
        let curation: Curation = serde_json::from_str(text)
            .context("폼 규칙 파일(form_curation.json)을 해석하지 못했습니다")?;
        if curation.exclude.is_empty() && curation.merge.is_empty() {
            return Err(anyhow!("폼 규칙 파일에 exclude/merge 규칙이 없습니다"));
        }
        Ok(curation)
    }

    /// 저장소에 함께 들어 있는 규칙 사본. 파일을 찾지 못할 때의 폴백이다.
    pub fn embedded() -> Result<Self> {
        Self::parse(EMBEDDED_CURATION)
    }

    /// 규칙 파일을 찾아 읽는다.
    ///
    /// 1) `POKEMON_CURATION` 환경 변수 경로
    /// 2) 현재 디렉터리 기준 `../shared/form_curation.json`, `shared/form_curation.json`
    /// 3) 컴파일 시점에 포함한 사본
    pub fn load_default() -> Result<Self> {
        if let Ok(path) = std::env::var(ENV_CURATION_PATH) {
            if !path.trim().is_empty() {
                return Self::load(Path::new(path.trim()));
            }
        }
        for candidate in default_candidates() {
            if candidate.is_file() {
                return Self::load(&candidate);
            }
        }
        Self::embedded()
    }

    pub fn load(path: &Path) -> Result<Self> {
        let text = fs::read_to_string(path)
            .with_context(|| format!("폼 규칙 파일을 읽지 못했습니다: {}", path.display()))?;
        Self::parse(&text).with_context(|| format!("폼 규칙 파일: {}", path.display()))
    }

    /// 규칙 파일 내용을 로그로 남길 때 쓰는 한 줄 요약들.
    pub fn summary_lines(&self) -> Vec<String> {
        let mut lines = vec![format!(
            "rules v{} (updated {})",
            self.version, self.updated_at
        )];
        if !self.description.is_empty() {
            lines.push(self.description.clone());
        }
        for rule in &self.exclude {
            lines.push(format!(
                "exclude [{}] {} — {}",
                rule.id, rule.label, rule.description
            ));
        }
        for rule in &self.merge {
            lines.push(format!(
                "merge {} (#{}) -> {} (#{}) [{}] {}",
                rule.slug, rule.id, rule.into, rule.into_id, rule.label, rule.note
            ));
        }
        lines
    }

    pub fn exclusion(&self, slug: &str) -> Option<&ExcludeRule> {
        self.exclude.iter().find(|rule| rule.matches(slug))
    }

    pub fn is_excluded(&self, slug: &str) -> bool {
        self.exclusion(slug).is_some()
    }

    pub fn merge_for(&self, slug: &str) -> Option<&MergeRule> {
        self.merge.iter().find(|rule| rule.slug == slug)
    }

    pub fn display_name(&self, slug: &str) -> Option<&str> {
        self.form_names
            .get(slug)
            .or_else(|| self.base_names.get(slug))
            .map(String::as_str)
            .filter(|name| !name.is_empty())
    }

    /// 수집한 전체 데이터에 폼 정책을 적용한다.
    pub fn apply(&self, all: Vec<Pokemon>) -> CurationOutcome {
        let raw = all.len();
        let mut report = CurationReport {
            raw,
            ..CurationReport::default()
        };

        let mut merged_sources: HashMap<String, Pokemon> = HashMap::new();
        let mut gmax_species: HashSet<String> = HashSet::new();
        let mut kept: Vec<Pokemon> = Vec::with_capacity(raw);

        for pokemon in all {
            if self.merge_for(&pokemon.name).is_some() {
                merged_sources.insert(pokemon.name.clone(), pokemon);
                continue;
            }
            if let Some(rule) = self.exclusion(&pokemon.name) {
                if rule.id == "gmax" {
                    if let Some(species) = pokemon.species.as_ref() {
                        gmax_species.insert(species.name.clone());
                    }
                }
                *report.by_reason.entry(rule.id.clone()).or_insert(0) += 1;
                report.excluded.push(ExcludedEntry {
                    slug: pokemon.name.clone(),
                    id: pokemon.id,
                    reason: rule.id.clone(),
                    label: rule.label.clone(),
                });
                continue;
            }
            kept.push(pokemon);
        }

        let mut index: HashMap<String, usize> = HashMap::with_capacity(kept.len());
        for (position, pokemon) in kept.iter_mut().enumerate() {
            index.insert(pokemon.name.clone(), position);

            let mut curation = pokemon.curation.take().unwrap_or_default();
            if curation.display_name.is_empty() {
                if let Some(name) = self.display_name(&pokemon.name) {
                    curation.display_name = name.to_string();
                    report.renamed += 1;
                }
            }
            if gmax_species.contains(&pokemon.name)
                || pokemon
                    .species
                    .as_ref()
                    .is_some_and(|species| gmax_species.contains(&species.name))
            {
                curation.can_gmax = true;
            }
            if !curation.is_empty() {
                pokemon.curation = Some(curation);
            }
        }

        for rule in &self.merge {
            let Some(source) = merged_sources.get(&rule.slug) else {
                continue;
            };
            let Some(&position) = index.get(&rule.into) else {
                continue;
            };
            let target = &mut kept[position];
            let mut curation = target.curation.take().unwrap_or_default();
            match rule.kind {
                MergeKind::Ability => {
                    if let Some(ability) = rule.ability.as_ref() {
                        if !curation
                            .abilities
                            .iter()
                            .any(|existing| existing == ability)
                        {
                            curation.abilities.push(ability.clone());
                        }
                    }
                }
                MergeKind::Form => {
                    let form_id = rule.form_id.clone().unwrap_or_else(|| rule.slug.clone());
                    if !curation.forms.iter().any(|form| form.id == form_id) {
                        curation.forms.push(CurationForm {
                            id: form_id,
                            label: rule.label.clone(),
                            slug: rule.slug.clone(),
                            artwork: artwork_of(source),
                        });
                    }
                }
            }
            if !curation.is_empty() {
                target.curation = Some(curation);
            }
            report.merged.push(rule.slug.clone());
        }

        report.kept = kept.len();
        CurationOutcome { data: kept, report }
    }
}

fn artwork_of(pokemon: &Pokemon) -> Option<String> {
    pokemon
        .sprites
        .other
        .as_ref()
        .and_then(|other| other.official_artwork.as_ref())
        .and_then(|art| {
            art.front_default
                .clone()
                .or_else(|| art.front_shiny.clone())
        })
        .or_else(|| pokemon.sprites.front_default.clone())
}

fn default_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(current) = std::env::current_dir() {
        candidates.push(current.join("../shared/form_curation.json"));
        candidates.push(current.join("shared/form_curation.json"));
    }
    // 소스 트리 기준 경로(테스트/개발 편의).
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../shared/form_curation.json"));
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("shared/form_curation.json"));
    candidates
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::pokemon::PokemonSprites;

    fn pokemon(id: u32, name: &str, species: &str) -> Pokemon {
        Pokemon {
            id,
            name: name.to_string(),
            species: Some(crate::model::pokemon::NamedAPIResource {
                name: species.to_string(),
                url: String::new(),
            }),
            sprites: PokemonSprites::default(),
            ..Pokemon::default()
        }
    }

    fn dataset() -> Vec<Pokemon> {
        vec![
            pokemon(25, "pikachu", "pikachu"),
            pokemon(10094, "pikachu-original-cap", "pikachu"),
            pokemon(10095, "pikachu-hoenn-cap", "pikachu"),
            pokemon(658, "greninja", "greninja"),
            pokemon(10116, "greninja-battle-bond", "greninja"),
            pokemon(744, "rockruff", "rockruff"),
            pokemon(10151, "rockruff-own-tempo", "rockruff"),
            pokemon(801, "magearna", "magearna"),
            pokemon(10147, "magearna-original", "magearna"),
            pokemon(10061, "floette-eternal", "floette"),
            pokemon(10126, "lycanroc-midnight", "lycanroc"),
            pokemon(10152, "lycanroc-dusk", "lycanroc"),
            pokemon(6, "charizard", "charizard"),
            pokemon(10034, "charizard-mega-x", "charizard"),
            pokemon(10196, "charizard-gmax", "charizard"),
            pokemon(1007, "koraidon", "koraidon"),
            pokemon(10264, "koraidon-limited-build", "koraidon"),
            pokemon(10268, "miraidon-low-power-mode", "miraidon"),
            pokemon(10118, "zygarde-10-power-construct", "zygarde"),
            pokemon(10181, "zygarde-10", "zygarde"),
        ]
    }

    fn curation() -> Curation {
        Curation::embedded().expect("저장소의 shared/form_curation.json 을 읽지 못했다")
    }

    #[test]
    fn embedded_file_parses_with_expected_rules() {
        let curation = curation();
        assert!(curation
            .merge
            .iter()
            .any(|rule| rule.slug == "pikachu-original-cap"));
        assert!(curation.is_excluded("charizard-mega-x"));
        assert!(!curation.is_excluded("charizard"));
        assert!(curation
            .summary_lines()
            .iter()
            .any(|line| line.contains("exclude [mega]")));
        assert_eq!(
            curation.display_name("floette-eternal"),
            Some("플라엣테 (영원의 꽃)")
        );
    }

    #[test]
    fn excludes_mega_gmax_ride_and_power_construct() {
        let outcome = curation().apply(dataset());
        let slugs: Vec<&str> = outcome.data.iter().map(|p| p.name.as_str()).collect();
        for excluded in [
            "charizard-mega-x",
            "charizard-gmax",
            "koraidon-limited-build",
            "miraidon-low-power-mode",
            "zygarde-10-power-construct",
        ] {
            assert!(!slugs.contains(&excluded), "{excluded} 는 빠져야 한다");
        }
        assert!(slugs.contains(&"koraidon"));
        assert!(slugs.contains(&"zygarde-10"));
        assert!(slugs.contains(&"floette-eternal"));
        assert!(slugs.contains(&"lycanroc-midnight"));
        assert!(slugs.contains(&"lycanroc-dusk"));
    }

    #[test]
    fn merges_cap_pikachu_into_forms_and_abilities_into_species() {
        let outcome = curation().apply(dataset());
        let slugs: Vec<&str> = outcome.data.iter().map(|p| p.name.as_str()).collect();
        assert!(!slugs.contains(&"pikachu-original-cap"));
        assert!(!slugs.contains(&"greninja-battle-bond"));
        assert!(!slugs.contains(&"rockruff-own-tempo"));

        let pikachu = outcome
            .data
            .iter()
            .find(|p| p.name == "pikachu")
            .expect("피카츄");
        let forms = &pikachu.curation.as_ref().expect("피카츄 curation").forms;
        assert_eq!(forms.len(), 2);
        assert_eq!(forms[0].label, "오리지널캡");
        assert_eq!(forms[0].id, "original-cap");

        let greninja = outcome
            .data
            .iter()
            .find(|p| p.name == "greninja")
            .expect("개굴닌자");
        assert_eq!(
            greninja
                .curation
                .as_ref()
                .expect("개굴닌자 curation")
                .abilities,
            vec!["battle-bond".to_string()]
        );

        let rockruff = outcome
            .data
            .iter()
            .find(|p| p.name == "rockruff")
            .expect("암멍이");
        assert_eq!(
            rockruff
                .curation
                .as_ref()
                .expect("암멍이 curation")
                .abilities,
            vec!["own-tempo".to_string()]
        );
    }

    #[test]
    fn gmax_is_kept_as_a_species_flag() {
        let outcome = curation().apply(dataset());
        let charizard = outcome
            .data
            .iter()
            .find(|p| p.name == "charizard")
            .expect("리자몽");
        assert!(
            charizard
                .curation
                .as_ref()
                .expect("리자몽 curation")
                .can_gmax
        );
    }

    #[test]
    fn korean_display_names_have_no_latin_letters() {
        let curation = curation();
        for (slug, name) in curation.form_names.iter().chain(curation.base_names.iter()) {
            assert!(
                !name.chars().any(|ch| ch.is_ascii_alphabetic()),
                "폼 이름에 영어가 남아 있다: {slug} => {name}"
            );
            assert!(!name.trim().is_empty(), "폼 이름이 비어 있다: {slug}");
        }
    }

    #[test]
    fn every_display_name_is_applied_to_matching_entries() {
        let curation = curation();
        let outcome = curation.apply(dataset());
        for pokemon in &outcome.data {
            if let Some(expected) = curation.display_name(&pokemon.name) {
                let actual = pokemon
                    .curation
                    .as_ref()
                    .map(|curation| curation.display_name.as_str())
                    .unwrap_or("");
                assert_eq!(
                    actual, expected,
                    "표시 이름이 붙지 않았다: {}",
                    pokemon.name
                );
            }
        }
    }

    #[test]
    fn report_counts_exclusions_by_reason() {
        let outcome = curation().apply(dataset());
        assert_eq!(outcome.report.raw, 20);
        assert_eq!(outcome.report.kept, 10);
        assert_eq!(outcome.report.merged.len(), 5);
        assert_eq!(outcome.report.by_reason.get("gmax"), Some(&1));
        assert_eq!(outcome.report.by_reason.get("mega"), Some(&1));
        assert_eq!(outcome.report.by_reason.get("ride"), Some(&2));
        assert_eq!(outcome.report.by_reason.get("power-construct"), Some(&1));
    }
}
