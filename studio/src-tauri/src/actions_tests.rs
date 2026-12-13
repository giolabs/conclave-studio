use super::*;

fn repo(name: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!("conclave-studio-actions-{name}-{}", std::process::id()));
    std::fs::create_dir_all(root.join(".conclave")).unwrap();
    root
}

fn manifest(text: &str) -> Manifest {
    toml::from_str(text).unwrap()
}

#[test]
fn manifest_maps_declared_commands_and_nothing_else() {
    let m = manifest("[commands.\"/conclave-dev\"]\naction = \"implement\"\nartifact = \"$1\"\n\n[commands.\"/conclave-close\"]\naction = \"close_sprint\"\n");
    let dev = m.action_for("/conclave-dev FS-005", Some(Role::Pm));
    assert_eq!((dev.kind, dev.artifact.as_deref(), dev.from), (ActionKind::Implement, Some("FS-005"), Some(Role::Pm)));
    assert_eq!(m.action_for("/conclave-close", None).kind, ActionKind::CloseSprint);
    let unknown = m.action_for("/deploy staging", None);
    assert_eq!((unknown.kind, unknown.command.as_deref()), (ActionKind::Unknown, Some("/deploy staging")));
    assert_eq!(m.action_for("/conclave-dev --loop", None).artifact.as_deref(), Some("--loop"));
}

#[test]
fn manifest_prefers_the_longest_command_and_keeps_accept_for_the_po() {
    let m = manifest("[commands.\"conclave new\"]\naction = \"capture_idea\"\n[commands.\"conclave new adr\"]\naction = \"write_adr\"\n[commands.\"conclave accept\"]\naction = \"review\"\n");
    assert_eq!(m.action_for("conclave new adr \"Cache\"", None).kind, ActionKind::WriteAdr);
    assert_eq!(m.action_for("conclave new idea x", None).kind, ActionKind::CaptureIdea);
    let accept = m.action_for("conclave accept ADR-0007", Some(Role::TechLead));
    assert_eq!((accept.kind, accept.artifact.as_deref()), (ActionKind::Accept, Some("ADR-0007")));
}

#[test]
fn manifest_rejects_unknown_kinds() {
    let root = repo("bad-manifest");
    std::fs::write(root.join(MANIFEST_FILE), "[commands.\"/ship\"]\naction = \"deploy\"\n").unwrap();
    let err = Manifest::load(&root).unwrap_err().to_string();
    std::fs::remove_dir_all(&root).unwrap();
    assert!(err.contains("not an action kind"), "{err}");
}

#[test]
fn areas_default_and_come_from_the_config() {
    let root = repo("areas");
    assert_eq!(areas(&root).unwrap(), DEFAULT_AREAS);
    std::fs::write(root.join(conclave::config::CONFIG_FILE), "version = 1\nareas = [\"api\", \"mobile\"]\n").unwrap();
    let listed = areas(&root).unwrap();
    std::fs::remove_dir_all(&root).unwrap();
    assert_eq!(listed, ["api", "mobile"]);
}

#[test]
fn remember_replaces_the_rule_for_the_same_kind_and_area() {
    let root = repo("rules");
    let rule = |bot| SavedRule { action: ActionKind::Implement, area: Some("mobile".into()), bot };
    remember(&root, rule(Role::Backend)).unwrap();
    remember(&root, rule(Role::Frontend)).unwrap();
    remember(&root, SavedRule { action: ActionKind::Review, area: None, bot: Role::Qa }).unwrap();
    let saved = rules(&root).unwrap();
    let refused = remember(&root, SavedRule { action: ActionKind::Accept, area: None, bot: Role::Qa });
    std::fs::remove_dir_all(&root).unwrap();
    assert_eq!(saved, [rule(Role::Frontend), SavedRule { action: ActionKind::Review, area: None, bot: Role::Qa }]);
    assert!(refused.is_err());
}

fn routing(cards: Vec<BoardCard>, manifest_text: &str) -> Routing {
    let team = crate::team::BOTS.into_iter().map(|role| Profile { role, handles: route::default_handles(role), owns: vec![] }).collect();
    Routing { team, rules: vec![], manifest: manifest(manifest_text), cards, renamed: Default::default() }
}

fn task(id: &str, area: Option<&str>) -> BoardCard {
    BoardCard { id: id.into(), title: "Task".into(), stage: Stage::Tasks, holder: Role::Po, implementer: None, status: None, grey_zones: 0, needs_you: true, area: area.map(str::to_string), command: None }
}

#[test]
fn plan_routes_proposals_and_waiting_tasks() {
    let r = routing(vec![task("SPEC-0003 · T1", Some("web"))], "[commands.\"/conclave-dev\"]\naction = \"implement\"\nartifact = \"$1\"\narea = \"api\"\n");
    let proposals = [
        Proposal { from: Role::Pm, action: None, command: Some("/conclave-dev FS-005".into()) },
        Proposal { from: Role::TechLead, action: Some(Action { artifact: Some("ADR-0007".into()), ..Action::new(ActionKind::WriteSpec) }), command: None },
    ];
    let planned = plan(&r, &proposals);
    let bots: Vec<_> = planned.iter().map(|p| match &p.route.runner {
        Runner::Bot { role, worktree } => (Some(*role), worktree.clone()),
        _ => (None, None),
    }).collect();
    assert_eq!(bots, [(Some(Role::Backend), Some("FS-005".into())), (Some(Role::TechLead), None), (Some(Role::Frontend), Some("SPEC-0003 · T1".into()))]);
    assert_eq!(planned[1].action.from, Some(Role::TechLead));
}

#[test]
fn decide_logs_the_override_and_hands_off_conclave_tasks() {
    let root = repo("decide");
    let r = routing(vec![task("SPEC-0003 · T1", Some("web"))], "");
    let action = Action { artifact: Some("SPEC-0003 · T1".into()), ..Action::new(ActionKind::Implement) };
    let d = decide(&root, &r, &action, Some(Role::Backend), true, 7).unwrap();
    assert_eq!((d.entry.bot, d.entry.rule, d.entry.overridden, d.task.as_deref()), (Role::Backend, Rule::Area, true, Some("SPEC-0003 · T1")));
    log(&root, &d.entry).unwrap();
    let line = std::fs::read_to_string(log_path(&root).unwrap()).unwrap();
    let saved = rules(&root).unwrap();
    std::fs::remove_dir_all(&root).unwrap();
    assert!(line.contains("\"override\":true") && line.contains("\"rule\":\"area\""), "{line}");
    assert_eq!(saved, [SavedRule { action: ActionKind::Implement, area: Some("web".into()), bot: Role::Backend }]);
    let po_root = repo("decide-po");
    let po = decide(&po_root, &r, &Action::new(ActionKind::Accept), None, false, 1);
    std::fs::remove_dir_all(&po_root).unwrap();
    assert!(po.is_err());
}

#[test]
fn prompt_is_the_command_or_the_action_in_words() {
    let with_command = Action { command: Some("/conclave-dev FS-005".into()), ..Action::new(ActionKind::Implement) };
    assert_eq!(prompt(&with_command), "/conclave-dev FS-005");
    let spec = Action { artifact: Some("ADR-0007".into()), why: Some("It was accepted".into()), ..Action::new(ActionKind::WriteSpec) };
    assert_eq!(prompt(&spec), "Write the spec for ADR-0007.\n\nWhy: It was accepted");
}

#[test]
fn plan_folds_a_suggested_command_into_the_story_it_starts() {
    let story = |id: &str| BoardCard { command: Some(format!("/conclave-dev {id}")), ..task(id, Some("infra")) };
    let r = routing(vec![story("FS-001"), story("FS-005")], "");
    let planned = plan(&r, &[Proposal { from: Role::Pm, action: None, command: Some("/conclave-dev FS-005".into()) }, Proposal { from: Role::Pm, action: None, command: Some("/conclave-close".into()) }]);
    assert_eq!(planned.len(), 3, "the command and the story are one step");
    assert_eq!(planned[2].action.artifact.as_deref(), Some("FS-001"), "the proposed story comes first");
    assert_eq!(planned[0].action.kind, ActionKind::Unknown);
    let fs = &planned[1];
    assert_eq!((fs.action.from, fs.action.command.as_deref()), (Some(Role::Pm), Some("/conclave-dev FS-005")));
    assert_eq!(fs.route.runner, Runner::Bot { role: Role::Backend, worktree: Some("FS-005".into()) });
    let root = repo("story");
    let d = decide(&root, &r, &fs.action, None, false, 1).unwrap();
    std::fs::remove_dir_all(&root).unwrap();
    assert_eq!(d.task, None, "a plugin's story has no conclave handoffs");
    assert_eq!(prompt(&fs.action), "/conclave-dev FS-005");
}

#[test]
fn a_proposal_with_an_id_a_conversion_replaced_opens_the_new_document() {
    let mut r = routing(vec![], "");
    r.renamed.insert("ADR-001".into(), "ADR-0001".into());
    let action = Action { artifact: Some("ADR-001".into()), ..Action::new(ActionKind::Accept) };
    let planned = plan(&r, &[Proposal { from: Role::TechLead, action: Some(action), command: None }]);
    assert_eq!(planned[0].action.artifact.as_deref(), Some("ADR-0001"));
}
