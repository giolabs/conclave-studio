//! The init wizard as a TUI screen: same questions as `conclave init`, one per step.

use conclave::config::Config;
use conclave::detect::{self, Detection};
use ratatui::crossterm::event::{KeyCode, KeyEvent};
use std::path::Path;

pub enum Field {
    /// (value, label, hint), selected index.
    Select(Vec<(String, String, String)>, usize),
    /// (value, label, hint), cursor, checked.
    Multi(Vec<(String, String, String)>, usize, Vec<bool>),
    Text(String),
}

pub struct Question {
    pub key: &'static str,
    pub title: &'static str,
    pub help: &'static str,
    pub field: Field,
}

pub struct Wizard {
    pub det: Detection,
    pub markdown: usize,
    pub steps: Vec<Question>,
    pub cur: usize,
    cfg: Config,
}

pub enum Step {
    Continue,
    Cancel,
    Done(Box<Config>),
}

fn opts(items: &[(&str, &str, &str)]) -> Vec<(String, String, String)> {
    items.iter().map(|(v, l, h)| (v.to_string(), l.to_string(), h.to_string())).collect()
}

fn select(items: &[(&str, &str, &str)], initial: &str) -> Field {
    let o = opts(items);
    let i = o.iter().position(|x| x.0 == initial).unwrap_or(0);
    Field::Select(o, i)
}

impl Wizard {
    pub fn new(root: &Path) -> Wizard {
        let det = detect::run(root);
        let cfg = Config::defaults(&det.framework, det.stack.clone());
        let fw = if det.framework == "multiple" { "none" } else { det.framework.as_str() };
        let sources = opts(&[
            ("docs", "Versioned official docs", "Context7"),
            ("web", "Web search", ""),
            ("repo", "The repo", "code, lockfiles, git log"),
            ("github", "GitHub issues and PRs", ""),
            ("tracker", "Jira / Linear", ""),
        ]);
        let on = sources.iter().map(|s| cfg.sources.contains(&s.0)).collect();
        let steps = vec![
            Question {
                key: "framework",
                title: "Framework SDD",
                help: "Where specs live. If you already use one, conclave writes into its folder.",
                field: select(&[("none", "None", "docs/adr, docs/specs"), ("openspec", "OpenSpec", "openspec/"), ("spec-kit", "GitHub Spec Kit", ".specify/"), ("gsd", "GSD", ".planning/")], fw),
            },
            Question {
                key: "lang",
                title: "Language",
                help: "Prose language. Headings stay in English so SDD tools can parse them.",
                field: select(&[("en", "English", "default"), ("es", "Español", "Spanish")], &cfg.lang),
            },
            Question {
                key: "team_mode",
                title: "Team",
                help: "In team mode, the Team Leader accepts with `conclave accept`; everyone else proposes.",
                field: select(&[("solo", "Just me", ""), ("team", "A team", "deciders and approval via PR")], &cfg.team_mode),
            },
            Question { key: "adr_dir", title: "ADR folder", help: "Relative to the repo root.", field: Field::Text(cfg.adr_dir.clone()) },
            Question { key: "spec_dir", title: "Spec folder", help: "Relative to the repo root.", field: Field::Text(cfg.spec_dir.clone()) },
            Question { key: "sprint_dir", title: "Sprint folder", help: "Relative to the repo root.", field: Field::Text(cfg.sprint_dir.clone()) },
            Question { key: "sources", title: "Research sources", help: "What Claude may use for research. Space toggles.", field: Field::Multi(sources, 0, on) },
        ];
        Wizard { markdown: conclave::index::markdown_files(root).len(), det, steps, cur: 0, cfg }
    }

    fn apply(&mut self) {
        for q in &self.steps {
            match (&q.field, q.key) {
                (Field::Select(o, i), k) => {
                    let v = o[*i].0.clone();
                    match k {
                        "framework" => self.cfg.framework = v,
                        "lang" => self.cfg.lang = v,
                        _ => self.cfg.team_mode = v,
                    }
                }
                (Field::Text(t), k) => {
                    let v = t.trim().trim_end_matches('/').to_string();
                    match k {
                        "adr_dir" => self.cfg.adr_dir = v,
                        "spec_dir" => self.cfg.spec_dir = v,
                        _ => self.cfg.sprint_dir = v,
                    }
                }
                (Field::Multi(o, _, on), _) => self.cfg.sources = o.iter().zip(on).filter(|(_, b)| **b).map(|(x, _)| x.0.clone()).collect(),
            }
        }
    }

    pub fn on_key(&mut self, key: KeyEvent) -> Step {
        let last = self.cur + 1 == self.steps.len();
        let field = &mut self.steps[self.cur].field;
        match (key.code, field) {
            (KeyCode::Esc, _) if self.cur == 0 => return Step::Cancel,
            (KeyCode::Esc, _) => self.cur -= 1,
            (KeyCode::Enter, Field::Text(t)) if t.trim().is_empty() => {}
            (KeyCode::Enter, _) if last => {
                self.apply();
                return Step::Done(Box::new(self.cfg.clone()));
            }
            (KeyCode::Enter, _) => self.cur += 1,
            (KeyCode::Up, Field::Select(_, i)) | (KeyCode::Up, Field::Multi(_, i, _)) => *i = i.saturating_sub(1),
            (KeyCode::Down, Field::Select(o, i)) | (KeyCode::Down, Field::Multi(o, i, _)) => *i = (*i + 1).min(o.len() - 1),
            (KeyCode::Char(' '), Field::Multi(_, i, on)) => on[*i] = !on[*i],
            (KeyCode::Char('q'), Field::Select(..) | Field::Multi(..)) => return Step::Cancel,
            (KeyCode::Char(c), Field::Text(t)) => t.push(c),
            (KeyCode::Backspace, Field::Text(t)) => {
                t.pop();
            }
            _ => {}
        }
        Step::Continue
    }
}
