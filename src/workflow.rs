//! Moving a document to its final status. Shared by `conclave accept` and the TUI;
//! both only call `promote` after a person confirmed in an interactive terminal (R-0001-3).

use crate::doc::{self, Doc, Kind};
use anyhow::{Context, Result};
use std::path::Path;

/// (from, to) status for the "a person approves this" step.
pub fn transition(kind: Kind) -> (&'static str, &'static str) {
    match kind {
        Kind::Idea => ("draft", "ready"),
        Kind::Adr => ("proposed", "accepted"),
        Kind::Spec => ("draft", "ready"),
        Kind::Sprint => ("planned", "active"),
    }
}

/// Rewrite the file with the final status (ADRs also get version 1.0.0 and the date).
pub fn promote(root: &Path, d: &Doc) -> Result<&'static str> {
    let kind = d.kind.context("the document has no `kind`")?;
    let (_, to) = transition(kind);
    let path = root.join(&d.path);
    let raw = std::fs::read_to_string(&path)?;
    let mut new = doc::set_frontmatter(&raw, "status", to);
    if kind == Kind::Adr {
        new = doc::set_frontmatter(&new, "version", "1.0.0");
        new = doc::set_frontmatter(&new, "accepted", &doc::today());
    }
    std::fs::write(&path, new)?;
    Ok(to)
}
