//! Rust backend for the Electron desktop shell.

fn main() -> anyhow::Result<()> {
    conclave_studio::desktop::initialize_process();
    conclave_studio::desktop::run_electron()
}
