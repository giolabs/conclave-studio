use anyhow::{Context, Result, bail};
use serde::de::DeserializeOwned;
use std::path::Path;

/// Top-level headings with their bodies. Headings written in fenced examples are ignored.
pub fn sections(text: &str, prefix: &str) -> Vec<(String, String)> {
    let mut result = Vec::new();
    let mut section: Option<(String, String)> = None;
    let mut fence = None;
    for line in text.lines() {
        let marker = fence_marker(line);
        if let Some((open, size)) = fence {
            if marker
                .is_some_and(|(kind, count, rest)| kind == open && count >= size && rest.is_empty())
            {
                fence = None;
            }
        } else if let Some((kind, size, _)) = marker {
            fence = Some((kind, size));
        } else if let Some(heading) = line.strip_prefix(prefix) {
            if let Some(previous) = section.replace((heading.trim().to_owned(), String::new())) {
                result.push(previous);
            }
            continue;
        }
        if let Some((_, body)) = &mut section {
            body.push_str(line);
            body.push('\n');
        }
    }
    result.extend(section);
    result
}

fn fence_marker(line: &str) -> Option<(char, usize, &str)> {
    let line = line.trim();
    let marker = line.chars().next().filter(|ch| matches!(ch, '`' | '~'))?;
    let size = line
        .bytes()
        .take_while(|byte| *byte == marker as u8)
        .count();
    (size >= 3).then(|| (marker, size, line[size..].trim()))
}

pub fn yaml_section<T: DeserializeOwned>(text: &str, heading: &str) -> Result<Option<T>> {
    let sections = sections(text, "## ");
    let mut bodies = sections
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case(heading));
    let Some((_, body)) = bodies.next() else {
        return Ok(None);
    };
    anyhow::ensure!(bodies.next().is_none(), "Duplicate {heading} section");
    let mut yaml = None;
    let mut open = None;
    for line in body.lines() {
        if let Some((marker, length, rest)) = fence_marker(line) {
            match open {
                Some((kind, size, _)) if marker == kind && length >= size && rest.is_empty() => {
                    open = None
                }
                None => {
                    let is_yaml =
                        rest.eq_ignore_ascii_case("yaml") || rest.eq_ignore_ascii_case("yml");
                    if is_yaml {
                        anyhow::ensure!(yaml.is_none(), "{heading} must contain one YAML block");
                        yaml = Some(String::new());
                    }
                    open = Some((marker, length, is_yaml));
                }
                _ => {}
            }
            continue;
        }
        if open.is_some_and(|(_, _, is_yaml)| is_yaml)
            && let Some(block) = &mut yaml
        {
            block.push_str(line);
            block.push('\n');
        }
    }
    if open.is_some_and(|(_, _, is_yaml)| is_yaml) {
        bail!("Unclosed YAML block in {heading}");
    }
    let block = yaml.with_context(|| format!("Expected a fenced YAML block in {heading}"))?;
    serde_yaml::from_str(&block)
        .map(Some)
        .with_context(|| format!("Invalid {heading} YAML"))
}

pub fn persist(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;
    let parent = path
        .parent()
        .context("expected a file with a parent directory")?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    if let Ok(current) = path.metadata() {
        file.as_file().set_permissions(current.permissions())?;
    }
    file.as_file_mut().write_all(bytes)?;
    file.persist(path)
        .with_context(|| format!("save {}", path.display()))?;
    Ok(())
}
