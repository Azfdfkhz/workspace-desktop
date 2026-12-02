//! Application PIN (4-8 digits) + Recovery Code (Argon2id, hashes only) with persistent rate limiting.
use crate::state::{now, AppState, CmdError, CmdResult};
use argon2::password_hash::{
    rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString,
};
use argon2::Argon2;
use rand::Rng;

pub const PIN_MIN: usize = 4;
pub const PIN_MAX: usize = 8;

pub fn hash_sync(secret: &str) -> CmdResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(secret.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| CmdError::internal(format!("hash: {e}")))
}

fn verify_sync(secret: &str, hash: &str) -> bool {
    match PasswordHash::new(hash) {
        Ok(p) => Argon2::default()
            .verify_password(secret.as_bytes(), &p)
            .is_ok(),
        Err(_) => false,
    }
}

pub async fn hash(secret: String) -> CmdResult<String> {
    tauri::async_runtime::spawn_blocking(move || hash_sync(&secret))
        .await
        .map_err(CmdError::internal)?
}

async fn verify(secret: String, hash: String) -> CmdResult<bool> {
    tauri::async_runtime::spawn_blocking(move || verify_sync(&secret, &hash))
        .await
        .map_err(CmdError::internal)
}

/// XXXX-XXXX-XXXX-XXXX, unambiguous alphabet.
pub fn generate_recovery_code() -> String {
    const A: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::thread_rng();
    let raw: Vec<char> = (0..16)
        .map(|_| A[rng.gen_range(0..A.len())] as char)
        .collect();
    raw.chunks(4)
        .map(|c| c.iter().collect::<String>())
        .collect::<Vec<_>>()
        .join("-")
}

pub fn normalize_recovery(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_uppercase()
}

pub fn lockout_remaining(st: &AppState) -> u64 {
    let s = st.security.lock().unwrap();
    (s.lockout_until - now()).max(0) as u64
}

fn locked_err(secs: u64) -> CmdError {
    let mut e = CmdError::new(
        "locked_out",
        format!("Terlalu banyak percobaan. Coba lagi dalam {secs} detik."),
    );
    e.seconds = Some(secs);
    e
}

fn on_failure(st: &AppState, what: &str) -> CmdError {
    let (count, rem) = {
        let mut s = st.security.lock().unwrap();
        s.fail_count += 1;
        if s.fail_count >= 5 {
            let exp = (s.fail_count - 5).min(5);
            let d = (30u64 << exp).min(900);
            s.lockout_until = now() + d as i64;
        }
        (s.fail_count, (s.lockout_until - now()).max(0) as u64)
    };
    st.save_security();
    st.log("WARN", &format!("{what} salah (percobaan ke-{count})"));
    if rem > 0 {
        locked_err(rem)
    } else {
        let left = 5u32.saturating_sub(count);
        let mut e = CmdError::new(
            "bad_password",
            format!("{what} salah. Sisa percobaan sebelum dikunci: {left}"),
        );
        e.remaining = Some(left);
        e
    }
}

fn on_success(st: &AppState) {
    {
        let mut s = st.security.lock().unwrap();
        s.fail_count = 0;
        s.lockout_until = 0;
    }
    st.save_security();
}

/// Verifies the Application Password with rate limiting.
pub async fn check_password(st: &AppState, password: String) -> CmdResult<()> {
    let rem = lockout_remaining(st);
    if rem > 0 {
        return Err(locked_err(rem));
    }
    let hash = st
        .security
        .lock()
        .unwrap()
        .pw_hash
        .clone()
        .ok_or_else(|| CmdError::new("not_ready", "Aplikasi belum disetup"))?;
    if verify(password, hash).await? {
        on_success(st);
        Ok(())
    } else {
        Err(on_failure(st, "PIN"))
    }
}

pub async fn check_recovery(st: &AppState, code: String) -> CmdResult<()> {
    let rem = lockout_remaining(st);
    if rem > 0 {
        return Err(locked_err(rem));
    }
    let hash = st
        .security
        .lock()
        .unwrap()
        .recovery_hash
        .clone()
        .ok_or_else(|| CmdError::new("bad_password", "Recovery code tidak tersedia"))?;
    if verify(normalize_recovery(&code), hash).await? {
        on_success(st);
        Ok(())
    } else {
        Err(on_failure(st, "Recovery code"))
    }
}

/// The Application Password is now a numeric PIN. Only *new* PINs are validated here; `check_password`
/// accepts any string so a legacy (non-numeric) password still unlocks until it is changed.
pub fn validate_new_password(p: &str) -> CmdResult<()> {
    let n = p.chars().count();
    if !p.chars().all(|c| c.is_ascii_digit()) || !(PIN_MIN..=PIN_MAX).contains(&n) {
        return Err(CmdError::new(
            "validation",
            format!("PIN harus {PIN_MIN}-{PIN_MAX} angka"),
        ));
    }
    if is_weak_pin(p) {
        return Err(CmdError::new(
            "validation",
            "PIN terlalu mudah ditebak (angka berulang atau berurutan)",
        ));
    }
    Ok(())
}

/// Rejects 0000 / 1111 and straight sequences like 1234 or 9876.
fn is_weak_pin(p: &str) -> bool {
    let d: Vec<i32> = p.bytes().map(|b| (b as i32) - (b'0' as i32)).collect();
    d.windows(2).all(|w| w[0] == w[1])
        || d.windows(2).all(|w| w[1] - w[0] == 1)
        || d.windows(2).all(|w| w[0] - w[1] == 1)
}

/// Stores a new password + fresh recovery code. Returns the plaintext code (shown once).
pub async fn set_credentials(st: &AppState, password: String) -> CmdResult<String> {
    validate_new_password(&password)?;
    let code = generate_recovery_code();
    let pw_hash = hash(password).await?;
    let rec_hash = hash(normalize_recovery(&code)).await?;
    {
        let mut s = st.security.lock().unwrap();
        s.pw_hash = Some(pw_hash);
        s.recovery_hash = Some(rec_hash);
        s.setup_done = true;
        s.fail_count = 0;
        s.lockout_until = 0;
    }
    st.save_security();
    Ok(code)
}

pub async fn set_password_only(st: &AppState, password: String) -> CmdResult<()> {
    validate_new_password(&password)?;
    let h = hash(password).await?;
    st.security.lock().unwrap().pw_hash = Some(h);
    st.save_security();
    Ok(())
}

pub async fn new_recovery(st: &AppState) -> CmdResult<String> {
    let code = generate_recovery_code();
    let h = hash(normalize_recovery(&code)).await?;
    st.security.lock().unwrap().recovery_hash = Some(h);
    st.save_security();
    Ok(code)
}
