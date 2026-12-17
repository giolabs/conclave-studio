//! Conclave Studio backend (ADR-0003): bot runtimes, the `BotEvent` stream and the pipeline.
//!
//! Each runtime adapter turns its CLI's output into [`event::BotEvent`]s, so the UI never
//! knows which runtime produced an event (R-0003-4).

#[cfg(any(feature = "app", feature = "electron"))]
pub mod account;
pub mod actions;
pub mod board;
pub mod bridge;
pub mod claude_adapter;
pub mod convert;
pub mod document;
pub mod codex_adapter;
pub mod codex_protocol;
pub mod design;
#[cfg(any(feature = "app", feature = "electron"))]
pub mod desktop;
pub mod discovery;
pub mod dispatch;
pub mod event;
#[cfg(any(feature = "app", feature = "electron", test))]
mod explorer;
pub mod grey_review;
pub mod assignment;
pub mod git_base;
pub mod history;
pub mod impact;
pub mod inbox;
pub mod install;
pub mod onboarding;
pub mod library;
pub mod logs;
pub mod models;
pub mod pipeline;
pub mod projects;
pub mod repair;
pub mod replay;
pub mod requirements;
pub mod roadmap;
pub mod route;
pub mod runner;
pub mod scrum;
pub mod security;
pub mod setup;
pub mod slop;
pub mod team;
mod task_scope;
#[cfg(any(test, feature = "app", feature = "electron"))]
mod branch_review;
pub mod upgrade;
pub mod worktree;
