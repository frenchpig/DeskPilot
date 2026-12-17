//! Integraciones del sistema compartidas por ambos clientes.
pub mod clipboard;
pub mod console;
pub mod attach;
pub mod fsx;
#[cfg(windows)]
pub mod job;
pub mod proc;
pub mod rand;
#[cfg(windows)]
pub mod winenv;
