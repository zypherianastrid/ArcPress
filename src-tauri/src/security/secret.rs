use std::fmt;
use zeroize::{Zeroize, ZeroizeOnDrop};

/// Zeroize-backed secret wrapper that never leaks plaintext in Debug logs.
#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct SecretString {
    inner: String,
}

impl SecretString {
    pub fn new(value: String) -> Self {
        Self { inner: value }
    }

    pub fn expose(&self) -> &str {
        &self.inner
    }

    pub fn is_empty(&self) -> bool {
        self.inner.is_empty()
    }
}

impl fmt::Debug for SecretString {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SecretString([REDACTED])")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_debug_output() {
        let secret = SecretString::new("super-secret-password".into());
        let formatted = format!("{:?}", secret);
        assert!(!formatted.contains("super-secret-password"));
        assert!(formatted.contains("REDACTED"));
    }
}
