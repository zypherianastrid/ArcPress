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

const CASCADE_MAGIC: &[u8; 6] = b"APVLT1";
const CASCADE_LAYER2_NONCE_LEN: usize = 24;
const CASCADE_MAC_LEN: usize = 32;

type CascadeKeys = (Zeroizing<[u8; KEY_LEN]>, Zeroizing<[u8; KEY_LEN]>);

fn derive_cascade_keys_argon2id(
    password: &SecretString,
    salt: &[u8; SALT_LEN],
) -> Result<CascadeKeys, ArchiveError> {
    let params = Params::new(19 * 1024, 2, 1, Some(KEY_LEN * 2))
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut full = Zeroizing::new([0u8; KEY_LEN * 2]);
    argon2
        .hash_password_into(password.expose().as_bytes(), salt, &mut *full)
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    let mut k_aes = Zeroizing::new([0u8; KEY_LEN]);
    let mut k_stream = Zeroizing::new([0u8; KEY_LEN]);
    k_aes.copy_from_slice(&full[..KEY_LEN]);
    k_stream.copy_from_slice(&full[KEY_LEN..]);
    Ok((k_aes, k_stream))
}

fn apply_blake3_stream(data: &mut [u8], key: &[u8; KEY_LEN], nonce: &[u8; CASCADE_LAYER2_NONCE_LEN]) {
    let mut hasher = blake3::Hasher::new_keyed(key);
    hasher.update(b"AP-CASCADE-STREAM-V1");
    hasher.update(nonce);
    let mut reader = hasher.finalize_xof();
    let mut pad = [0u8; 4096];
    for chunk in data.chunks_mut(pad.len()) {
        reader.fill(&mut pad[..chunk.len()]);
        for (b, k) in chunk.iter_mut().zip(pad.iter()) {
            *b ^= *k;
        }
    }
}

fn compute_cascade_mac(key: &[u8; KEY_LEN], authenticated_slice: &[u8]) -> [u8; CASCADE_MAC_LEN] {
    let mut hasher = blake3::Hasher::new_keyed(key);
    hasher.update(b"AP-CASCADE-MAC-V1");
    hasher.update(authenticated_slice);
    *hasher.finalize().as_bytes()
}

/// [OPTIMASI-20] Cascade Dual-Layer Vault Encryption:
/// Layer 1: AES-256-GCM; Layer 2: Independent BLAKE3-XOF keyed stream + Encrypt-then-MAC.
pub fn encrypt_cascade_vault(
    plaintext: &[u8],
    password: &SecretString,
) -> Result<Vec<u8>, ArchiveError> {
    let mut salt = [0u8; SALT_LEN];
    let mut nonce1 = [0u8; NONCE_LEN];
    let mut nonce2 = [0u8; CASCADE_LAYER2_NONCE_LEN];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce1);
    rand::thread_rng().fill_bytes(&mut nonce2);

    let (k_aes, k_stream) = derive_cascade_keys_argon2id(password, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&*k_aes)
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    let mut outer_ct = cipher
        .encrypt(Nonce::from_slice(&nonce1), plaintext)
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;

    apply_blake3_stream(&mut outer_ct, &k_stream, &nonce2);

    let mut out = Vec::with_capacity(
        CASCADE_MAGIC.len() + SALT_LEN + NONCE_LEN + CASCADE_LAYER2_NONCE_LEN + outer_ct.len() + CASCADE_MAC_LEN,
    );
    out.extend_from_slice(CASCADE_MAGIC);
    out.extend_from_slice(&salt);
    out.extend_from_slice(&nonce1);
    out.extend_from_slice(&nonce2);
    out.extend_from_slice(&outer_ct);

    let mac = compute_cascade_mac(&k_stream, &out);
    out.extend_from_slice(&mac);
    Ok(out)
}

/// Decrypts `.apvault` cascade-encrypted payload, checking Encrypt-then-MAC before inner AES-GCM.
pub fn decrypt_cascade_vault(
    payload: &[u8],
    password: &SecretString,
) -> Result<Vec<u8>, ArchiveError> {
    let header_len = CASCADE_MAGIC.len() + SALT_LEN + NONCE_LEN + CASCADE_LAYER2_NONCE_LEN;
    if payload.len() < header_len + 16 + CASCADE_MAC_LEN || &payload[..CASCADE_MAGIC.len()] != CASCADE_MAGIC {
        return Err(ArchiveError::IntegrityFailed(
            "Invalid or corrupted Cascade Vault header".into(),
        ));
    }
    let body_end = payload.len() - CASCADE_MAC_LEN;
    let body = &payload[..body_end];
    let expected_mac = &payload[body_end..];

    let mut salt = [0u8; SALT_LEN];
    salt.copy_from_slice(&payload[6..6 + SALT_LEN]);
    let nonce1 = Nonce::from_slice(&payload[6 + SALT_LEN..6 + SALT_LEN + NONCE_LEN]);
    let mut nonce2 = [0u8; CASCADE_LAYER2_NONCE_LEN];
    nonce2.copy_from_slice(&payload[6 + SALT_LEN + NONCE_LEN..header_len]);

    let (k_aes, k_stream) = derive_cascade_keys_argon2id(password, &salt)?;
    let actual_mac = compute_cascade_mac(&k_stream, body);
    // Constant-time comparison via fold XOR
    let diff = actual_mac
        .iter()
        .zip(expected_mac.iter())
        .fold(0u8, |acc, (a, b)| acc | (a ^ b));
    if diff != 0 {
        return Err(ArchiveError::WrongPassword);
    }

    let mut inner_ct = payload[header_len..body_end].to_vec();
    apply_blake3_stream(&mut inner_ct, &k_stream, &nonce2);

    let cipher = Aes256Gcm::new_from_slice(&*k_aes)
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    cipher
        .decrypt(nonce1, inner_ct.as_slice())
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

    #[test]
    fn cascade_vault_roundtrip_wrong_password_and_tamper_detection() {
        let secret = SecretString::new("BrankasCascade#99".into());
        let wrong = SecretString::new("Salah".into());
        let data = b"Sensitive archive vault bytes";

        let mut vault = encrypt_cascade_vault(data, &secret).expect("cascade encrypt");
        let plain = decrypt_cascade_vault(&vault, &secret).expect("cascade decrypt");
        assert_eq!(plain.as_slice(), data);

        assert!(matches!(
            decrypt_cascade_vault(&vault, &wrong),
            Err(ArchiveError::WrongPassword)
        ));

        // Flip ciphertext byte -> outer MAC must catch tampering cleanly
        let mid = vault.len() - 40;
        vault[mid] ^= 0x5A;
        assert!(matches!(
            decrypt_cascade_vault(&vault, &secret),
            Err(ArchiveError::WrongPassword)
        ));
    }
}
