use super::*;
use crate::pipeline::Stage;

fn team() -> Vec<Profile> {
    BOTS.into_iter().map(|role| Profile { role, handles: default_handles(role), owns: vec![] }).collect()
}

fn act(kind: ActionKind, artifact: Option<&str>, area: Option<&str>) -> Action {
    Action { artifact: artifact.map(str::to_string), area: area.map(str::to_string), ..Action::new(kind) }
}

fn card(id: &str, stage: Stage, holder: Role, implementer: Option<Role>, area: Option<&str>) -> BoardCard {
    BoardCard { id: id.into(), title: String::new(), stage, holder, implementer, status: None, grey_zones: 0, needs_you: holder == Role::Po, area: area.map(str::to_string), command: None }
}

fn bot_of(route: &Route) -> Option<Role> {
    match route.runner {
        Runner::Bot { role, .. } => Some(role),
        _ => None,
    }
}

fn candidates(route: &Route) -> Vec<Role> {
    match &route.runner {
        Runner::Choose { candidates } => candidates.iter().map(|c| c.role).collect(),
        _ => vec![],
    }
}

#[test]
fn route_follows_the_rules_in_order() {
    use ActionKind::*;
    use Role::*;
    let team = team();
    let task = card("SPEC-0003 · T1", Stage::Tasks, Po, None, Some("web"));
    let coding = card("SPEC-0003 · T2", Stage::Code, Backend, Some(Backend), None);
    let review = card("SPEC-0003 · T3", Stage::Review, Po, Some(Frontend), None);
    let cases: Vec<(Action, Option<&BoardCard>, Option<Role>, Rule)> = vec![
        (act(Accept, Some("ADR-0007"), None), None, None, Rule::PoOnly),
        (act(Implement, Some("SPEC-0003 · T2"), None), Some(&coding), Some(Backend), Rule::StateMachine),
        (act(Implement, Some("SPEC-0003 · T3"), None), Some(&review), Some(Frontend), Rule::Implementer),
        (act(Implement, Some("SPEC-0003 · T1"), None), Some(&task), Some(Frontend), Rule::Area),
        (act(Implement, Some("FS-005"), Some("api")), None, Some(Backend), Rule::Area),
        (act(WriteSpec, Some("ADR-0007"), None), None, Some(TechLead), Rule::Capability),
        (act(Review, None, None), None, Some(Qa), Rule::Capability),
        (act(CaptureIdea, None, None), None, Some(Pm), Rule::Capability),
        (act(Implement, None, None), None, None, Rule::PoPicks),
        (act(Unknown, None, None), None, None, Rule::PoPicks),
    ];
    for (action, card, want, rule) in cases {
        let got = route(&action, card, &team, &[]);
        assert_eq!((bot_of(&got), got.rule), (want, rule), "{action:?}");
        assert!(!got.reason.is_empty());
    }
}

#[test]
fn route_never_sends_the_pos_decisions_to_a_bot() {
    for kind in [ActionKind::Accept, ActionKind::RequestChanges, ActionKind::Answer] {
        let got = route(&act(kind, Some("ADR-0007"), None), None, &team(), &[]);
        let document = if kind == ActionKind::Answer { None } else { Some("ADR-0007".to_string()) };
        assert_eq!(got.runner, Runner::Po { document });
        assert!(resolve(&got, &act(kind, None, None), Some(Role::Qa)).is_err());
    }
}

#[test]
fn route_asks_the_po_with_no_default() {
    let got = route(&act(ActionKind::Implement, Some("FS-005"), None), None, &team(), &[]);
    assert_eq!(candidates(&got), [Role::Backend, Role::Frontend, Role::Designer]);
    let unknown = route(&act(ActionKind::Unknown, None, None), None, &team(), &[]);
    assert_eq!(candidates(&unknown), BOTS);
    assert!(resolve(&got, &act(ActionKind::Implement, None, None), None).is_err(), "no pick, no run");
}

#[test]
fn route_uses_a_saved_rule_only_when_the_data_cant_decide() {
    let rules = [SavedRule { action: ActionKind::Implement, area: Some("mobile".into()), bot: Role::Frontend }];
    let mobile = route(&act(ActionKind::Implement, None, Some("mobile")), None, &team(), &rules);
    assert_eq!((bot_of(&mobile), mobile.rule), (Some(Role::Frontend), Rule::Saved));
    let api = route(&act(ActionKind::Implement, None, Some("api")), None, &team(), &rules);
    assert_eq!((bot_of(&api), api.rule), (Some(Role::Backend), Rule::Area), "the area wins over a saved rule");
    let pm_codes = [SavedRule { action: ActionKind::Implement, area: None, bot: Role::Pm }];
    assert_eq!(route(&act(ActionKind::Implement, None, None), None, &team(), &pm_codes).rule, Rule::PoPicks, "only coding bots write code");
}

#[test]
fn route_matches_owned_paths() {
    let mut team = team();
    team[3].owns = vec!["web/**".into()];
    let action = Action { paths: vec!["web/src/App.tsx".into()], ..act(ActionKind::Implement, None, None) };
    let got = route(&action, None, &team, &[]);
    assert_eq!((bot_of(&got), got.rule), (Some(Role::Frontend), Rule::Owns));
}

#[test]
fn route_offers_a_choice_when_an_area_has_two_bots() {
    let mut team = team();
    team[2].handles.push(Handle { kind: ActionKind::Implement, area: Some("web".into()) });
    let got = route(&act(ActionKind::Implement, None, Some("web")), None, &team, &[]);
    assert_eq!(candidates(&got), [Role::Backend, Role::Frontend]);
}

#[test]
fn coding_runs_in_a_worktree_named_after_the_artifact() {
    let got = route(&act(ActionKind::Implement, Some("FS-005"), Some("api")), None, &team(), &[]);
    assert_eq!(got.runner, Runner::Bot { role: Role::Backend, worktree: Some("FS-005".into()) });
    let spec = route(&act(ActionKind::WriteSpec, Some("ADR-0007"), None), None, &team(), &[]);
    assert_eq!(spec.runner, Runner::Bot { role: Role::TechLead, worktree: None });
}

#[test]
fn resolve_applies_the_pos_pick() {
    let action = act(ActionKind::Implement, Some("FS-005"), Some("api"));
    let routed = route(&action, None, &team(), &[]);
    assert_eq!(resolve(&routed, &action, None).unwrap(), (Runner::Bot { role: Role::Backend, worktree: Some("FS-005".into()) }, false));
    assert!(resolve(&routed, &action, Some(Role::Frontend)).unwrap().1, "an override is flagged");
    assert!(resolve(&routed, &action, Some(Role::Pm)).is_err(), "the PM doesn't write code");
}

#[test]
fn handles_parse_and_reject_the_pos_kinds() {
    assert_eq!(Handle::parse("implement:api").unwrap(), Handle { kind: ActionKind::Implement, area: Some("api".into()) });
    assert_eq!(Handle::parse("review").unwrap().to_string(), "review");
    assert!(Handle::parse("accept").is_err());
    assert!(Handle::parse("deploy").is_err());
}
