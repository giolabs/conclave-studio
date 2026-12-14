use super::markdown::yaml_section;
use super::model::{Edge, Layer, Model};
use crate::doc::Doc;
use anyhow::{Context, Result, ensure};
use globset::{Glob, GlobSet, GlobSetBuilder};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Policy {
    version: u32,
    rules: Vec<RuleDeclaration>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RuleDeclaration {
    id: String,
    from: Layer,
    allow: Option<Vec<Layer>>,
    deny: Option<Vec<Layer>>,
}

pub struct Rule {
    source: Layer,
    scopes: GlobSet,
    allow: Option<Vec<Layer>>,
    deny: Option<Vec<Layer>>,
    conflict: Conflict,
}

#[derive(Debug, Clone, Serialize)]
pub struct Conflict {
    pub adr: String,
    pub rule: String,
    pub description: String,
}

impl Rule {
    pub(super) fn summary(&self) -> Conflict {
        self.conflict.clone()
    }
}

pub fn read(adr: &Doc) -> Result<Vec<Rule>> {
    let Some(policy) = yaml_section::<Policy>(&adr.text, "Architecture rules")? else {
        return Ok(vec![]);
    };
    let id = adr
        .id
        .as_deref()
        .context("Architecture rules require an ADR ID")?;
    ensure!(
        policy.version == 1,
        "{id}: unsupported architecture rule version"
    );
    let scopes = adr
        .fm("applies_to")
        .context("Architecture rules require applies_to")?;
    let mut builder = GlobSetBuilder::new();
    for scope in scopes
        .split(',')
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        builder.add(Glob::new(scope).with_context(|| format!("{id}: invalid scope {scope}"))?);
    }
    let scopes = builder.build()?;
    ensure!(
        !scopes.is_empty(),
        "{id}: architecture rules require at least one scope"
    );

    policy
        .rules
        .into_iter()
        .map(|rule| {
            ensure!(
                rule.allow.is_some() != rule.deny.is_some(),
                "{id} {}: use exactly one of allow or deny",
                rule.id
            );
            let description = adr
                .rules
                .iter()
                .find_map(|line| {
                    let rest = line.strip_prefix(&rule.id)?;
                    rest.starts_with([' ', ':']).then(|| line.to_owned())
                })
                .with_context(|| format!("{id}: missing {} in Rules", rule.id))?;
            Ok(Rule {
                source: rule.from,
                scopes: scopes.clone(),
                allow: rule.allow,
                deny: rule.deny,
                conflict: Conflict {
                    adr: id.into(),
                    rule: rule.id,
                    description,
                },
            })
        })
        .collect()
}

pub fn conflicts(edge: &Edge, rules: &[Rule]) -> Vec<Conflict> {
    let (Some(source), Some(target)) = (Layer::from_path(&edge.from), Layer::from_path(&edge.to))
    else {
        return vec![];
    };
    rules
        .iter()
        .filter(|rule| {
            rule.source == source
                && rule.scopes.is_match(&edge.from)
                && (rule
                    .allow
                    .as_ref()
                    .is_some_and(|allowed| !allowed.contains(&target))
                    || rule
                        .deny
                        .as_ref()
                        .is_some_and(|denied| denied.contains(&target)))
        })
        .map(|rule| rule.conflict.clone())
        .collect()
}

#[derive(Debug, Serialize)]
pub struct Violation {
    pub edge: Edge,
    pub conflict: Conflict,
}

pub fn violations(model: &Model, rules: &[Rule]) -> Vec<Violation> {
    model
        .edges
        .iter()
        .flat_map(|edge| {
            conflicts(edge, rules)
                .into_iter()
                .map(|conflict| Violation {
                    edge: edge.clone(),
                    conflict,
                })
        })
        .collect()
}
