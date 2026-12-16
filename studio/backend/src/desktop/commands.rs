//! One command contract generates the adapters for both desktop transports.

macro_rules! commands {
    ($adapter:ident) => {
        $adapter! {
            () repo_path[repo]() -> Result<Option<String>, String>;
            (async) repo_files[repo](checkout: String) -> Result<Vec<explorer::Entry>, String>;
            (async) repo_file_preview[repo](checkout: String, path: String) -> Result<explorer::Preview, String>;
            (async) repo_document_path[repo](checkout: String, id: String) -> Result<Option<String>, String>;
            (async) repo_reveal_file[repo](checkout: String, path: String) -> Result<(), String>;
            (async) repo_document_language[repo]() -> Result<Option<String>, String>;
            (async) reveal_repo_config[repo]() -> Result<(), String>;
            (async) open_repo[app, repo, runs, live](path: String) -> Result<Board, String>;
            (async) init_repo[repo](options: Option<InitOptions>) -> Result<Board, String>;
            (async) init_preview[repo](options: InitOptions) -> Result<InitPreview, String>;
            () onboarding_state[app]() -> Result<OnboardingState, String>;
            (async) onboarding_tools[]() -> Result<Vec<ToolCheck>, String>;
            (async) repo_inspect[](path: String) -> Result<RepoInfo, String>;
            (async) studio_account_status[app]() -> Result<account::Status, String>;
            (async) studio_account_start[app](provider: account::Provider) -> Result<account::Device, String>;
            (async) studio_account_open[app]() -> Result<(), String>;
            (async) studio_account_poll[app]() -> Result<account::Poll, String>;
            (async) studio_account_cancel[app]() -> Result<(), String>;
            () onboarding_finish[app, repo](import_previous: bool) -> Result<Vec<Project>, String>;
            () repo_list[app]() -> Result<Vec<Project>, String>;
            () repo_close[app, repo, runs, live]() -> Result<Vec<Project>, String>;
            () repo_forget[app](path: String) -> Result<Vec<Project>, String>;
            (async) board_snapshot[repo]() -> Result<Option<Board>, String>;
            (async) inbox_items[repo]() -> Result<Vec<InboxItem>, String>;
            (async) convert_scan[repo]() -> Result<convert::Scan, String>;
            () convert_dismiss[repo]() -> Result<(), String>;
            (async) convert_run[app, repo, runs, live](path: String) -> Result<convert::Progress, String>;
            (async) document_view[repo](id: String) -> Result<DocumentView, String>;
            () document_diff[repo](path: String, commit: String) -> Result<String, String>;
            (async) architecture_preview[repo](id: String) -> Result<architecture::Preview, String>;
            (async) architecture_attach[repo](id: String) -> Result<(), String>;
            (async) architecture_request_changes[repo](target: architecture::review::ReviewTarget, note: String) -> Result<(), String>;
            (async) architecture_propose_revision[repo](target: architecture::review::ReviewTarget) -> Result<String, String>;
            (async) roadmap_plan[repo]() -> Result<Option<roadmap::ProductPlan>, String>;
            (async) slop_status[app, repo]() -> Result<slop::Status, String>;
            (async) slop_scan[app, repo](scope: slop::Scope) -> Result<slop::Report, String>;
            (async) slop_detail[app, repo](file: String, line: usize, rule: String) -> Result<slop::Detail, String>;
            (async) slop_add_guidance[app, repo](rule: String) -> Result<Option<String>, String>;
            (async) security_workspace[repo]() -> Result<security::Workspace, String>;
            (async) security_import[repo](scope: security::Scope, raw: String, checkout: String) -> Result<security::Report, String>;
            (async) documents[repo]() -> Result<Vec<library::DocRow>, String>;
            (async) search[repo](query: String) -> Result<Vec<library::SearchHit>, String>;
            () answer_question[repo](id: String, line: usize, key: char, note: Option<String>) -> Result<(), String>;
            () resolve_grey_zone[repo](id: String, line: usize, field: Option<String>, text: String) -> Result<(), String>;
            () answer_in_words[repo](id: String, line: usize, words: String) -> Result<(), String>;
            () request_changes[repo](id: String, note: String) -> Result<(), String>;
            () run_check[repo](id: String) -> Result<Vec<Outcome>, String>;
            (async) accept[app, repo](id: String) -> Result<Option<String>, String>;
            () team_list[repo]() -> Result<Vec<BotDef>, String>;
            () team_save[repo](def: BotDef) -> Result<BotDef, String>;
            () worktrees[repo]() -> Result<Vec<Worktree>, String>;
            () worktree_remove[repo](role: Role, task: String) -> Result<(), String>;
            () bot_replay[live]() -> Result<Vec<Envelope>, String>;
            (async) bot_history[repo]() -> Result<Vec<history::Entry>, String>;
            () set_ui_language[](lang: String) -> Result<(), String>;
            () assign_task[app, repo, runs](task: String, role: Role) -> Result<(), String>;
            (async) doc_map[repo]() -> Result<conclave::docmap::DocMap, String>;
            () projects_dir[]() -> Result<String, String>;
            (async) project_create[](parent: String, name: String, git_init: bool) -> Result<String, String>;
            () discovery_start[app, repo, runs](brief: Brief) -> Result<(), String>;
            (async) discovery_availability[repo]() -> Result<discovery::recovery::Status, String>;
            (async) discovery_check_agents[repo](runtime: Option<team::Runtime>) -> Result<discovery::recovery::Status, String>;
            () discovery_resume[app, repo, runs](runtime: team::Runtime, brief: Option<Brief>) -> Result<(), String>;
            () design_start[app, repo, runs](brief: DesignBrief) -> Result<(), String>;
            () design_continue[app, repo, runs, live]() -> Result<(), String>;
            (async) design_prompt[repo](path: String) -> Result<String, String>;
            () design_tools[]() -> Result<design::Tools, String>;
            (async) design_state[repo]() -> Result<DesignState, String>;
            (async) design_image[repo](path: String) -> Result<String, String>;
            (async) discovery_state[repo]() -> Result<DiscoveryState, String>;
            () next_actions[repo](proposals: Vec<Proposal>) -> Result<Vec<Planned>, String>;
            () dispatch_action[app, repo, runs](action: Action, runner: Option<Role>, remember: bool) -> Result<Role, String>;
            () run_bot[app, repo, runs](role: Role, prompt: String, asked: Option<history::Asked>) -> Result<(), String>;
            () continue_bot[app, repo, runs, live](role: Role, prompt: String) -> Result<(), String>;
            () stop_bot[runs](role: Role) -> Result<(), String>;
            () set_paused[runs](role: Option<Role>, paused: bool) -> Result<(), String>;
            () team_models[repo, plans]() -> Result<ModelsView, String>;
            () team_use_template[repo, plans](template: Template) -> Result<ModelsView, String>;
            () team_models_save[repo, plans](settings: TeamModels) -> Result<ModelsView, String>;
            () guard_keep_full[repo, plans]() -> Result<ModelsView, String>;
            (async) codex_model_list[]() -> Result<Vec<CodexModel>, String>;
            (async) setup_check[]() -> Result<Vec<RuntimeCheck>, String>;
            (async) setup_fix[](runtime: team::Runtime) -> Result<Option<String>, String>;
            (async) requirements_check[app, repo]() -> Result<Vec<Requirement>, String>;
            (async) install_plan[](tool_id: String) -> Result<Plan, String>;
            (async) install_run[app, repo, job](tool_id: String, method: String) -> Result<bool, String>;
            () install_stop[job]() -> Result<(), String>;
            (async) install_terminal[repo](tool_id: String, method: Option<String>) -> Result<String, String>;
            () install_log[app]() -> Result<String, String>;
            () log_error[](message: String) -> Result<(), String>;
            (async) logs_open[app]() -> Result<String, String>;
            (async) open_link[](url: String) -> Result<(), String>;
            (async) repair_changes[repo]() -> Result<Vec<Change>, String>;
            (async) repair_apply[repo](ids: Vec<String>) -> Result<Vec<String>, String>;
            () approve[runs](role: Role, request_id: String, approve: bool) -> Result<(), String>;
            () answer_questions[repo, runs, live](role: Role, request_id: String, answers: serde_json::Map<String, serde_json::Value>) -> Result<(), String>;
        }
    };
}

macro_rules! desktop_arg {
    ($desktop:ident, app) => { $desktop.clone() };
    ($desktop:ident, $state:ident) => { &$desktop.0.$state };
}
