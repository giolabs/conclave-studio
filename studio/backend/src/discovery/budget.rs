//! Execution budget for one Discovery. The persisted counters span CLI sessions.
use crate::team::Runtime;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, path::PathBuf, time::Instant};

pub const TOKEN_LIMIT: u64 = 3_000_000;
pub const START_MS: u64 = 30 * 60 * 1000;
pub const EXTENSION_MS: u64 = 15 * 60 * 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Hold {
    Time,
    Tokens,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Budget {
    pub active_ms: u64,
    pub limit_ms: u64,
    pub tokens: u64,
    pub cached: u64,
    pub reported: bool,
    #[serde(default)]
    pub waiting_for_user: bool,
    pub hold: Option<Hold>,
}

impl Default for Budget {
    fn default() -> Self {
        Self {
            active_ms: 0,
            limit_ms: START_MS,
            tokens: 0,
            cached: 0,
            reported: false,
            waiting_for_user: false,
            hold: None,
        }
    }
}

impl Budget {
    fn enforce(&mut self) {
        self.hold = if self.tokens >= TOKEN_LIMIT {
            Some(Hold::Tokens)
        } else if self.active_ms >= self.limit_ms {
            Some(Hold::Time)
        } else {
            None
        };
    }

    pub fn can_start(&self) -> anyhow::Result<()> {
        if self.hold.is_some() || self.tokens >= TOKEN_LIMIT || self.active_ms >= self.limit_ms {
            anyhow::bail!("Discovery has reached its execution budget.")
        }
        Ok(())
    }

    pub fn extend_time(&mut self) -> anyhow::Result<()> {
        anyhow::ensure!(
            self.hold == Some(Hold::Time),
            "Discovery is not paused for its time limit."
        );
        self.limit_ms = self.limit_ms.saturating_add(EXTENSION_MS);
        self.enforce();
        Ok(())
    }
}

#[derive(Debug, Clone)]
pub struct Config {
    pub root: PathBuf,
    pub budget: Budget,
}

pub struct Meter {
    root: PathBuf,
    budget: Budget,
    samples: Samples,
    updated: Instant,
    saved: Budget,
    saved_at: Instant,
    active: bool,
}

impl Meter {
    pub fn new(config: Config) -> Self {
        let now = Instant::now();
        Self {
            root: config.root,
            saved: config.budget.clone(),
            budget: config.budget,
            samples: Samples::default(),
            updated: now,
            saved_at: now,
            active: true,
        }
    }

    pub fn update(
        &mut self,
        active: bool,
        waiting_for_user: bool,
        force: bool,
    ) -> anyhow::Result<Option<Hold>> {
        let now = Instant::now();
        let elapsed = self.updated.elapsed();
        // Preserve sub-millisecond time across bursts of events.
        let ms = elapsed.as_millis().min(u64::MAX as u128) as u64;
        self.updated += std::time::Duration::from_millis(ms);
        if self.active {
            self.budget.active_ms = self.budget.active_ms.saturating_add(ms);
        }
        self.budget.enforce();
        self.budget.waiting_for_user = waiting_for_user;
        let hold = self.budget.hold;
        let changed = self.active != active
            || self.budget.tokens != self.saved.tokens
            || self.budget.cached != self.saved.cached
            || self.budget.reported != self.saved.reported
            || self.budget.waiting_for_user != self.saved.waiting_for_user;
        self.active = active;
        if self.budget != self.saved
            && (force || changed || hold.is_some() || self.saved_at.elapsed().as_secs() >= 1)
        {
            super::recovery::update(&self.root, |saved| {
                saved.budget = self.budget.clone();
                Ok(())
            })?;
            self.saved = self.budget.clone();
            self.saved_at = now;
        }
        Ok(hold)
    }

    pub fn observe(&mut self, runtime: Runtime, line: &str) {
        let Ok(msg) = serde_json::from_str::<Value>(line) else {
            return;
        };
        let Some((tokens, cached)) = self.samples.observe(runtime, &msg) else {
            return;
        };
        self.budget.reported = true;
        self.budget.tokens = self.budget.tokens.saturating_add(tokens);
        self.budget.cached = self.budget.cached.saturating_add(cached);
    }
}

#[derive(Default)]
struct Samples {
    codex: (u64, u64),
    claude: HashMap<String, (u64, u64)>,
}

fn delta(previous: &mut (u64, u64), now: (u64, u64)) -> (u64, u64) {
    let added = (
        now.0.saturating_sub(previous.0),
        now.1.saturating_sub(previous.1),
    );
    *previous = (previous.0.max(now.0), previous.1.max(now.1));
    added
}

impl Samples {
    fn observe(&mut self, runtime: Runtime, msg: &Value) -> Option<(u64, u64)> {
        let get = |value: &Value, key: &str| value[key].as_u64();
        match runtime {
            Runtime::Codex if msg["method"] == "thread/tokenUsage/updated" => {
                let t = &msg["params"]["tokenUsage"]["total"];
                let input = get(t, "inputTokens")?;
                let cached = get(t, "cachedInputTokens")?.min(input);
                let output = get(t, "outputTokens")?;
                Some(delta(
                    &mut self.codex,
                    ((input - cached).saturating_add(output), cached),
                ))
            }
            Runtime::Claude if msg["type"] == "assistant" => {
                let m = &msg["message"];
                let usage = &m["usage"];
                let tokens = get(usage, "input_tokens")?
                    .saturating_add(get(usage, "cache_creation_input_tokens").unwrap_or(0))
                    .saturating_add(get(usage, "output_tokens")?);
                let cached = get(usage, "cache_read_input_tokens").unwrap_or(0);
                let id = m["id"].as_str()?;
                Some(delta(
                    self.claude.entry(id.into()).or_default(),
                    (tokens, cached),
                ))
            }
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn codex_uses_total_deltas_without_cached_input() {
        let mut s = Samples::default();
        let report = json!({"method":"thread/tokenUsage/updated","params":{"tokenUsage":{"total":{
            "inputTokens":3_000_015,"cachedInputTokens":3_000_000,"outputTokens":12,"reasoningOutputTokens":8
        }}}});
        assert_eq!(s.observe(Runtime::Codex, &report), Some((27, 3_000_000)));
        assert_eq!(s.observe(Runtime::Codex, &report), Some((0, 0)));
    }

    #[test]
    fn claude_counts_cache_writes_and_deduplicates_message_usage() {
        let mut s = Samples::default();
        let report = json!({"type":"assistant","message":{"id":"msg","usage":{
            "input_tokens":20,"output_tokens":12,"cache_creation_input_tokens":100,"cache_read_input_tokens":3000000
        }}});
        assert_eq!(s.observe(Runtime::Claude, &report), Some((132, 3_000_000)));
        assert_eq!(s.observe(Runtime::Claude, &report), Some((0, 0)));
    }

    #[test]
    fn waiting_does_not_advance_the_budget_and_tokens_cannot_be_overridden() {
        use std::time::Duration;
        let root = tempfile::tempdir().unwrap();
        let mut m = Meter::new(Config {
            root: root.path().into(),
            budget: Budget {
                active_ms: START_MS - 100,
                cached: TOKEN_LIMIT * 2,
                ..Budget::default()
            },
        });
        m.active = false;
        m.updated -= Duration::from_secs(5);
        assert_eq!(m.update(true, false, true).unwrap(), None);
        assert_eq!(m.budget.active_ms, START_MS - 100);
        m.updated -= Duration::from_millis(100);
        assert_eq!(m.update(true, false, false).unwrap(), Some(Hold::Time));
        assert_eq!(
            super::super::recovery::load(root.path())
                .unwrap()
                .budget
                .hold,
            Some(Hold::Time)
        );
        m.budget.tokens = TOKEN_LIMIT;
        assert_eq!(m.update(false, false, false).unwrap(), Some(Hold::Tokens));
        assert!(m.budget.extend_time().is_err());
    }
}
