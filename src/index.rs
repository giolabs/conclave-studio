//! Local memory: every markdown file of the repo, parsed, kept in a B-tree and
//! serialized to `.conclave/memory.idx`. It never leaves the machine (no network code here)
//! and it is a cache: delete it and `conclave scan` rebuilds it from the markdown.

use crate::config::INDEX_FILE;
use crate::doc::{self, Doc};
use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;

const MAGIC: &[u8; 8] = b"CNCLIDX1";
pub const FORMAT_VERSION: u32 = 1;

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Index {
    pub format: u32,
    /// path → parsed document.
    pub docs: BTreeMap<String, Doc>,
    /// term → (path, weight). Weight counts occurrences, title/id hits count triple.
    pub terms: BTreeMap<String, Vec<(String, u32)>>,
}

#[derive(Debug, Serialize)]
pub struct Hit {
    pub path: String,
    pub id: Option<String>,
    pub title: Option<String>,
    pub score: u32,
    pub snippet: String,
}

pub fn tokens(text: &str) -> impl Iterator<Item = String> + '_ {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|t| t.chars().count() >= 2)
        .map(|t| t.to_lowercase())
}

const SKIP_DIRS: &[&str] = &[".git", "node_modules", "target", "dist", "build", "vendor", ".next", ".conclave"];

/// Every .md under root, honoring .gitignore. Hidden dirs are included so
/// `.claude/rules` and `.specify` are read; heavy dirs are skipped.
pub fn markdown_files(root: &Path) -> Vec<std::path::PathBuf> {
    let mut out: Vec<_> = ignore::WalkBuilder::new(root)
        .hidden(false)
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            !(e.file_type().map(|t| t.is_dir()).unwrap_or(false) && SKIP_DIRS.contains(&name.as_ref()))
        })
        .build()
        .flatten()
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .map(|e| e.into_path())
        .filter(|p| p.extension().map(|x| x.eq_ignore_ascii_case("md")).unwrap_or(false))
        .collect();
    out.sort();
    out
}

impl Index {
    pub fn build(root: &Path) -> Result<Index> {
        let mut idx = Index { format: FORMAT_VERSION, ..Default::default() };
        for p in markdown_files(root) {
            let rel = p.strip_prefix(root).unwrap_or(&p).to_string_lossy().replace('\\', "/");
            let raw = match std::fs::read_to_string(&p) {
                Ok(r) => r,
                Err(_) => continue, // not UTF-8: skip rather than index garbage
            };
            idx.add(doc::parse(&rel, &raw));
        }
        Ok(idx)
    }

    fn add(&mut self, d: Doc) {
        let mut counts: BTreeMap<String, u32> = BTreeMap::new();
        for t in tokens(&d.text) {
            *counts.entry(t).or_default() += 1;
        }
        let head = format!("{} {}", d.id.clone().unwrap_or_default(), d.title.clone().unwrap_or_default());
        for t in tokens(&head) {
            *counts.entry(t).or_default() += 3;
        }
        for (t, n) in counts {
            self.terms.entry(t).or_default().push((d.path.clone(), n));
        }
        self.docs.insert(d.path.clone(), d);
    }

    pub fn save(&self, root: &Path) -> Result<()> {
        let path = root.join(INDEX_FILE);
        std::fs::create_dir_all(path.parent().unwrap())?;
        let mut bytes = MAGIC.to_vec();
        bytes.extend(bincode::serialize(self)?);
        let tmp = path.with_extension("idx.tmp");
        std::fs::write(&tmp, bytes)?;
        std::fs::rename(&tmp, &path)?;
        Ok(())
    }

    pub fn load(root: &Path) -> Result<Index> {
        let path = root.join(INDEX_FILE);
        let bytes = std::fs::read(&path).with_context(|| format!("no index at {} — run `conclave scan`", path.display()))?;
        if bytes.len() < MAGIC.len() || &bytes[..MAGIC.len()] != MAGIC {
            bail!("{} is not a conclave index — run `conclave scan`", path.display());
        }
        let idx: Index = bincode::deserialize(&bytes[MAGIC.len()..]).context("corrupt index — run `conclave scan`")?;
        if idx.format != FORMAT_VERSION {
            bail!("index from another version — run `conclave scan`");
        }
        Ok(idx)
    }

    /// Load the index, rebuilding it when missing or stale-format.
    pub fn load_or_build(root: &Path) -> Result<Index> {
        match Index::load(root) {
            Ok(i) => Ok(i),
            Err(_) => {
                let i = Index::build(root)?;
                i.save(root)?;
                Ok(i)
            }
        }
    }

    pub fn search(&self, query: &str, limit: usize) -> Vec<Hit> {
        let q: Vec<String> = tokens(query).collect();
        let mut scores: BTreeMap<&str, u32> = BTreeMap::new();
        for t in &q {
            if let Some(post) = self.terms.get(t) {
                for (path, w) in post {
                    *scores.entry(path.as_str()).or_default() += w;
                }
            }
        }
        let mut hits: Vec<Hit> = scores
            .into_iter()
            .map(|(path, score)| {
                let d = &self.docs[path];
                let snippet = d
                    .text
                    .lines()
                    .find(|l| {
                        let ll = l.to_lowercase();
                        q.iter().any(|t| ll.contains(t.as_str()))
                    })
                    .unwrap_or("")
                    .trim()
                    .chars()
                    .take(160)
                    .collect();
                Hit { path: path.to_string(), id: d.id.clone(), title: d.title.clone(), score, snippet }
            })
            .collect();
        hits.sort_by(|a, b| b.score.cmp(&a.score).then(a.path.cmp(&b.path)));
        hits.truncate(limit);
        hits
    }

    pub fn of_kind(&self, kind: doc::Kind) -> Vec<&Doc> {
        let mut v: Vec<&Doc> = self.docs.values().filter(|d| d.kind == Some(kind)).collect();
        v.sort_by(|a, b| a.id.cmp(&b.id));
        v
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_search() {
        let dir = std::env::temp_dir().join(format!("conclave-idx-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("docs/adr")).unwrap();
        std::fs::create_dir_all(dir.join("node_modules/x")).unwrap();
        std::fs::write(dir.join("docs/adr/ADR-0001-payments.md"), "---\nkind: adr\nid: ADR-0001\n---\n# ADR-0001: Payments with Stripe\n\nWe use Stripe to charge customers.\n").unwrap();
        std::fs::write(dir.join("README.md"), "# Project\n\nNothing about payments here, just a mention of stripe.\n").unwrap();
        std::fs::write(dir.join("node_modules/x/README.md"), "# stripe stripe stripe\n").unwrap();

        let idx = Index::build(&dir).unwrap();
        assert_eq!(idx.docs.len(), 2, "node_modules must be skipped");
        idx.save(&dir).unwrap();
        let back = Index::load(&dir).unwrap();
        let hits = back.search("Stripe", 5);
        assert_eq!(hits[0].path, "docs/adr/ADR-0001-payments.md");
        assert_eq!(hits.len(), 2);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rejects_foreign_file() {
        let dir = std::env::temp_dir().join(format!("conclave-idx-bad-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".conclave")).unwrap();
        std::fs::write(dir.join(INDEX_FILE), b"hello").unwrap();
        assert!(Index::load(&dir).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
