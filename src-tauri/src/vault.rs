//! Remembers the Workspace refresh token in the OS credential store (Windows Credential Manager, macOS Keychain,
//! Secret Service / gnome-keyring on Linux) so that "PIN only" is enough after a restart.
//!
//! * Only the refresh token is stored — never the access token, the PIN or its hash.
//! * It is READ only after the local PIN was verified (see `commands::unlock` → `api::restore`).
//! * Every failure is silent and safe: no credential store => behaves like before (login screen after a restart).
//! * Explicit sign-out, a rejected refresh token and a local reset delete it.

use keyring::Entry;

const SERVICE: &str = "WorkspaceDesktop";
const ACCOUNT: &str = "workspace-session";

fn entry() -> Option<Entry> {
    Entry::new(SERVICE, ACCOUNT).ok()
}

/// Returns true when the token was stored.
pub fn save(refresh: &str) -> bool {
    entry().map(|e| e.set_password(refresh).is_ok()).unwrap_or(false)
}

pub fn load() -> Option<String> {
    entry()?.get_password().ok().filter(|s| !s.is_empty())
}

pub fn clear() {
    if let Some(e) = entry() {
        let _ = e.delete_credential();
    }
}
