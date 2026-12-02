use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use rand::RngCore;
use zeroize::Zeroizing;

use crate::error::ArchiveError;
use crate::security::SecretString;

const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
const KEY_LEN: usize = 32;

/// Derives a 256-bit key from `password` and `salt` using Argon2id and returns a zeroize-on-drop buffer.
pub fn derive_key_argon2id(
    password: &SecretString,
    salt: &[u8; SALT_LEN],
) -> Result<Zeroizing<[u8; KEY_LEN]>, ArchiveError> {
    let params = Params::new(19 * 1024, 2, 1, Some(KEY_LEN))
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = Zeroizing::new([0u8; KEY_LEN]);
    argon2
        .hash_password_into(password.expose().as_bytes(), salt, &mut *key)
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    Ok(key)
}

/// Encrypts arbitrary bytes with Argon2id key derivation + AES-256-GCM authenticated encryption.
/// Format: [16-byte salt][12-byte nonce][ciphertext + 16-byte GCM tag].
pub fn encrypt_bytes_aes256(
    plaintext: &[u8],
    password: &SecretString,
) -> Result<Vec<u8>, ArchiveError> {
    let mut salt = [0u8; SALT_LEN];
    let mut nonce_bytes = [0u8; NONCE_LEN];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce_bytes);

    let key = derive_key_argon2id(password, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&*key)
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext)
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;

    let mut out = Vec::with_capacity(SALT_LEN + NONCE_LEN + ciphertext.len());
    out.extend_from_slice(&salt);
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

/// Decrypts bytes encrypted with `encrypt_bytes_aes256`, returning `WrongPassword` on tag mismatch.
pub fn decrypt_bytes_aes256(
    payload: &[u8],
    password: &SecretString,
) -> Result<Vec<u8>, ArchiveError> {
    if payload.len() < SALT_LEN + NONCE_LEN + 16 {
        return Err(ArchiveError::IntegrityFailed(
            "Encrypted payload too short".into(),
        ));
    }

    let mut salt = [0u8; SALT_LEN];
    salt.copy_from_slice(&payload[..SALT_LEN]);
    let nonce = Nonce::from_slice(&payload[SALT_LEN..SALT_LEN + NONCE_LEN]);
    let ciphertext = &payload[SALT_LEN + NONCE_LEN..];

    let key = derive_key_argon2id(password, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&*key)
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;

    cipher
        .decrypt(nonce, ciphertext)
        .map_err(|_| ArchiveError::WrongPassword)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn argon2_aes256_gcm_roundtrip_and_wrong_password() {
        let secret = SecretString::new("RahasiaKuat#2026".into());
        let wrong = SecretString::new("SalahPassword".into());
        let data = b"ArchivePeak encrypted payload";

        let encrypted = encrypt_bytes_aes256(data, &secret).expect("encrypt");
        assert_ne!(encrypted.as_slice(), data);

        let decrypted = decrypt_bytes_aes256(&encrypted, &secret).expect("decrypt");
        assert_eq!(decrypted.as_slice(), data);

        let bad = decrypt_bytes_aes256(&encrypted, &wrong);
        assert!(matches!(bad, Err(ArchiveError::WrongPassword)));
    }
}
