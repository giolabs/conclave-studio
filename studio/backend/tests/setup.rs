//! Setup check against fake CLIs (ADR-0003, question 3).

use conclave_studio::setup::check_program;
use conclave_studio::team::Runtime;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

/// A fake CLI: a shell script that answers `--version` and the status command.
fn fake(name: &str, status_body: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("conclave-setup-{name}-{}", std::process::id()));
    let script = format!("#!/bin/sh\nif [ \"$1\" = \"--version\" ]; then echo '9.9.9 (fake)'; exit 0; fi\n{status_body}\n");
    std::fs::write(&path, script).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    path
}

/// Writing a script while another test forks leaves it "text file busy": one fake at a time.
static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn check(runtime: Runtime, name: &str, status_body: &str) -> conclave_studio::setup::RuntimeCheck {
    let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let path = fake(name, status_body);
    let result = check_program(runtime, &path);
    std::fs::remove_file(&path).unwrap();
    result
}

#[test]
fn setup_reports_a_missing_cli_with_the_install_command() {
    let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let c = check_program(Runtime::Claude, std::path::Path::new("conclave-test-no-such-cli"));
    assert!(!c.installed && !c.ready());
    assert_eq!(c.detail.as_deref(), Some("claude CLI not found"));
    assert_eq!(c.fix.as_deref(), Some("curl -fsSL https://claude.ai/install.sh | bash"));
}

#[test]
fn setup_reads_claude_login_from_its_json_not_its_exit_code() {
    let out = check(Runtime::Claude, "claude-out", "echo '{\"loggedIn\": false, \"authMethod\": \"none\"}'; exit 0");
    assert!(out.installed && !out.logged_in);
    assert_eq!(out.version.as_deref(), Some("9.9.9 (fake)"));
    assert_eq!(out.detail.as_deref(), Some("Not logged in"));
    assert_eq!(out.fix.as_deref(), Some("claude auth login"));

    let signed_in = check(Runtime::Claude, "claude-in", "echo '{\"loggedIn\": true}'; exit 0");
    assert!(signed_in.ready());
    assert_eq!((signed_in.detail, signed_in.fix), (None, None));
}

#[test]
fn setup_reads_codex_login_from_its_exit_code() {
    let out = check(Runtime::Codex, "codex-out", "echo 'Not logged in' >&2; exit 1");
    assert!(out.installed && !out.logged_in);
    assert_eq!(out.detail.as_deref(), Some("Not logged in"));
    assert_eq!(out.fix.as_deref(), Some("codex login"));
    assert!(check(Runtime::Codex, "codex-in", "echo 'Logged in using ChatGPT'; exit 0").ready());
}

#[test]
fn setup_writes_a_terminal_script_only_the_user_can_run() {
    let dir = std::env::temp_dir().join(format!("conclave-setup-fix-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = conclave_studio::setup::write_fix_script(&dir, Runtime::Codex, "codex login").unwrap();
    assert_eq!(path.file_name().unwrap(), "conclave-studio-codex.command");
    let script = std::fs::read_to_string(&path).unwrap();
    assert!(script.starts_with("#!/bin/zsh -l\ncodex login\n"), "{script}");
    assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o700);
    std::fs::remove_dir_all(&dir).unwrap();
}
