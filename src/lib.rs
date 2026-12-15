//! The conclave core: documents, templates, lint, the local memory index and exports.
//!
//! The `conclave` CLI and Conclave Studio both link this crate (ADR-0003, R-0003-1).

// The command line and the TUI name the crate the way other crates do.
extern crate self as conclave;

pub mod architecture;
pub mod cli;
pub mod config;
pub mod detect;
pub mod docmap;
pub mod doc;
pub mod export;
pub mod grey;
pub mod import;
pub mod index;
pub mod lint;
pub mod templates;
pub mod verify;
pub mod workflow;
