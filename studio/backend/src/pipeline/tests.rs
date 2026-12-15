use super::log::{HandoffLog, STUDIO_DIR, cards, waiting_for_po};
use super::*;

fn run(card: Card, steps: &[Step]) -> (Card, Vec<Handoff>) {
    let mut card = card;
    let mut log = Vec::new();
    for (i, step) in steps.iter().enumerate() {
        let (next, h) = advance(&card, step, 0, i as u64).unwrap_or_else(|e| panic!("{step:?} on {card:?}: {e}"));
        card = next;
        log.push(h);
    }
    (card, log)
}

#[test]
fn pipeline_moves_an_idea_to_an_accepted_adr_and_a_ready_spec() {
    let (adr, log) = run(Card::idea("IDEA-0014"), &[Step::Finished, Step::Finished]);
    assert_eq!((adr.stage, adr.holder), (Stage::Adr, Role::Po));
    let hops: Vec<_> = log.iter().map(|h| (h.from, h.to, h.stage)).collect();
    assert_eq!(hops, [(Role::Pm, Role::TechLead, Stage::Adr), (Role::TechLead, Role::Po, Stage::Adr)]);
    let (spec, _) = run(adr, &[Step::Accepted, Step::Finished, Step::Accepted]);
    assert_eq!((spec.stage, spec.holder), (Stage::Done, Role::Po));
}

#[test]
fn pipeline_takes_a_task_through_code_review_and_done() {
    let steps = [Step::Assigned { to: Role::Backend }, Step::Started, Step::Finished, Step::Finished, Step::Accepted];
    let (task, log) = run(Card::task("SPEC-0003", 2), &steps);
    assert_eq!(task.artifact, "SPEC-0003 · T2");
    assert_eq!((task.stage, task.holder, task.implementer), (Stage::Done, Role::Po, Some(Role::Backend)));
    let stages: Vec<_> = log.iter().map(|h| (h.to, h.stage)).collect();
    assert_eq!(stages, [(Role::Backend, Stage::Tasks), (Role::Backend, Stage::Code), (Role::Qa, Stage::Review), (Role::Po, Stage::Review), (Role::Po, Stage::Done)]);
}

#[test]
fn pipeline_sends_rejected_work_back_with_the_note() {
    let (adr, _) = run(Card::idea("IDEA-0001"), &[Step::Finished, Step::Finished]);
    let (back, h) = advance(&adr, &Step::ChangesRequested { note: "Compare Auth0 too".into() }, 0, 9).unwrap();
    assert_eq!((back.stage, back.holder), (Stage::Adr, Role::TechLead));
    assert_eq!(h.note.as_deref(), Some("Compare Auth0 too"));
    let (review, _) = run(Card::task("SPEC-0003", 1), &[Step::Assigned { to: Role::Frontend }, Step::Started, Step::Finished]);
    let (code, _) = advance(&review, &Step::ChangesRequested { note: "Scenario 2 fails".into() }, 0, 9).unwrap();
    assert_eq!((code.stage, code.holder), (Stage::Code, Role::Frontend));
}

#[test]
fn pipeline_blocks_forward_moves_with_grey_zones() {
    let (adr, _) = run(Card::idea("IDEA-0002"), &[Step::Finished]);
    let (waiting, _) = advance(&adr, &Step::Finished, 3, 0).expect("a TL can hand an ADR with open questions to the PO");
    assert_eq!(advance(&waiting, &Step::Accepted, 3, 0), Err(Refused::GreyZones(3)));
    assert_eq!(advance(&Card::idea("IDEA-0003"), &Step::Finished, 1, 0), Err(Refused::GreyZones(1)));
}

#[test]
fn pipeline_refuses_steps_out_of_order() {
    let idea = Card::idea("IDEA-0004");
    assert!(matches!(advance(&idea, &Step::Accepted, 0, 0), Err(Refused::NotAllowed { stage: Stage::Idea, .. })));
    let task = Card::task("SPEC-0003", 3);
    assert!(advance(&task, &Step::Assigned { to: Role::Qa }, 0, 0).is_err(), "QA does not implement tasks");
    assert!(advance(&task, &Step::Started, 0, 0).is_err(), "nobody is assigned yet");
    let (assigned, _) = run(task, &[Step::Assigned { to: Role::Designer }]);
    assert!(advance(&assigned, &Step::Accepted, 0, 0).is_err());
}

#[test]
fn pipeline_rebuilds_the_board_from_the_handoff_log() {
    let root = std::env::temp_dir().join(format!("conclave-studio-pipeline-{}", std::process::id()));
    let log = HandoffLog::open(&root).unwrap();
    let (_, adr_log) = run(Card::idea("IDEA-0005"), &[Step::Finished, Step::Finished]);
    let (_, task_log) = run(Card::task("SPEC-0003", 2), &[Step::Assigned { to: Role::Backend }, Step::Started]);
    for h in adr_log.iter().chain(&task_log) {
        log.append(h).unwrap();
    }
    std::fs::OpenOptions::new().append(true).open(root.join(STUDIO_DIR).join("events.jsonl")).and_then(|mut f| std::io::Write::write_all(&mut f, b"{\"type\":\"bot_event\",\"v\":1}\n")).unwrap();
    let read = log.handoffs().unwrap();
    assert_eq!(read, [adr_log, task_log].concat());
    let board = cards(&read);
    assert_eq!(board.len(), 2);
    assert_eq!(waiting_for_po(&board).iter().map(|c| c.artifact.as_str()).collect::<Vec<_>>(), ["IDEA-0005"]);
    assert!(board.contains(&Card { artifact: "SPEC-0003 · T2".into(), stage: Stage::Code, holder: Role::Backend, implementer: Some(Role::Backend) }));
    assert_eq!(std::fs::read_to_string(root.join(STUDIO_DIR).join(".gitignore")).unwrap().lines().last(), Some("*"));
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn pipeline_log_reports_broken_lines() {
    let root = std::env::temp_dir().join(format!("conclave-studio-pipeline-bad-{}", std::process::id()));
    let log = HandoffLog::open(&root).unwrap();
    assert!(log.handoffs().unwrap().is_empty(), "a missing log is empty");
    std::fs::write(root.join(STUDIO_DIR).join("events.jsonl"), "{not json\n").unwrap();
    assert!(log.handoffs().unwrap_err().to_string().contains(":1:"));
    std::fs::remove_dir_all(&root).unwrap();
}
