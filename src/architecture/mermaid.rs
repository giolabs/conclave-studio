use super::model::Layer;
use super::spec::{Change, Diagram};
use std::collections::BTreeMap;

fn label(text: &str) -> String {
    let mut safe = String::new();
    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() || matches!(ch, '/' | '.' | '-' | '_' | ' ') {
            safe.push(ch);
        } else {
            safe.push_str(&format!("#{};", u32::from(ch)));
        }
    }
    safe
}

pub fn render(diagram: &Diagram) -> String {
    let mut source = String::from("flowchart LR\n");
    let ids = diagram
        .files
        .iter()
        .enumerate()
        .map(|(i, file)| (file.file.path.as_str(), i))
        .collect::<BTreeMap<_, _>>();
    for (group, layer) in Layer::ALL.into_iter().map(Some).chain([None]).enumerate() {
        let nodes = diagram
            .files
            .iter()
            .filter(|node| node.file.layer == layer)
            .collect::<Vec<_>>();
        if nodes.is_empty() {
            continue;
        }
        source.push_str(&format!(
            "  subgraph L{group}[\"{}\"]\n",
            layer.map_or("Unclassified", Layer::name)
        ));
        for node in nodes {
            let name = label(&node.file.path);
            let index = ids[node.file.path.as_str()];
            let change = match node.change {
                Change::Added => ":::added",
                Change::Modified => ":::modified",
                Change::Current => "",
            };
            source.push_str(&format!("    F{index}[\"{name}\"]{change}\n"));
        }
        source.push_str("  end\n");
    }
    let mut conflicting = Vec::new();
    for (index, item) in diagram.edges.iter().enumerate() {
        let from = ids[item.edge.from.as_str()];
        let to = ids[item.edge.to.as_str()];
        if item.conflicts.is_empty() {
            let arrow = if item.tasks.is_empty() { "-->" } else { "-.->" };
            source.push_str(&format!("  F{from} {arrow} F{to}\n"));
        } else {
            let rules = item
                .conflicts
                .iter()
                .map(|hit| hit.rule.as_str())
                .collect::<Vec<_>>()
                .join(" / ");
            source.push_str(&format!("  F{from} -. \"{}\" .-> F{to}\n", label(&rules)));
            conflicting.push(index.to_string());
        }
    }
    if !conflicting.is_empty() {
        source.push_str(&format!(
            "  linkStyle {} stroke:#e28363,stroke-width:2px\n",
            conflicting.join(",")
        ));
    }
    source.push_str("  classDef added fill:#29483a,stroke:#81b89b,color:#f3f5ef\n");
    source.push_str("  classDef modified fill:#493524,stroke:#ff9a57,color:#f3f5ef\n");
    source
}
