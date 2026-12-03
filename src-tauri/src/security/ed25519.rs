//! [OPTIMASI-20] Pure-Rust RFC 8032 Ed25519 signing & verification using Sha512.
//! Arithmetic adapted cleanly from NaCl/TweetNaCl radix-2^16 extended Edwards coordinates.

use rand::RngCore;
use sha2::{Digest, Sha512};
use zeroize::Zeroizing;

type Gf = [i64; 16];

const GF0: Gf = [0; 16];
const GF1: Gf = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const D: Gf = [
    0x78a3, 0x1359, 0x4dca, 0x75eb, 0xd8ab, 0x4141, 0x0a4d, 0x0070, 0xe898, 0x7779, 0x4079, 0x8cc7,
    0xfe73, 0x2b6f, 0x6cee, 0x5203,
];
const D2: Gf = [
    0xf159, 0x26b2, 0x9b94, 0xebd6, 0xb156, 0x8283, 0x149a, 0x00e0, 0xd130, 0xeef3, 0x80f2, 0x198e,
    0xfce7, 0x56df, 0xd9dc, 0x2406,
];
const BX: Gf = [
    0xd51a, 0x8f25, 0x2d60, 0xc956, 0xa7b2, 0x9525, 0xc760, 0x692c, 0xdc5c, 0xfdd6, 0xe231, 0xc0a4,
    0x53fe, 0xcd6e, 0x36d3, 0x2169,
];
const BY: Gf = [
    0x6658, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666,
    0x6666, 0x6666, 0x6666, 0x6666,
];
const I_SQRT_M1: Gf = [
    0xa0b0, 0x4a0e, 0x1b27, 0xc4ee, 0xe478, 0xad2f, 0x1806, 0x2f43, 0xd7a7, 0x3dfb, 0x0099, 0x2b4d,
    0xdf0b, 0x4fc1, 0x2480, 0x2b83,
];

const ORDER_L: [u64; 32] = [
    0xed, 0xd3, 0xf5, 0x5c, 0x1a, 0x63, 0x12, 0x58, 0xd6, 0x9c, 0xf7, 0xa2, 0xde, 0xf9, 0xde, 0x14,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x10,
];

fn car25519(o: &mut Gf) {
    for i in 0..16 {
        o[i] += 1i64 << 16;
        let c = o[i] >> 16;
        o[i] -= c << 16;
        if i == 15 {
            o[0] += 38 * (c - 1);
        } else {
            o[i + 1] += c - 1;
        }
    }
}

fn sel25519(p: &mut Gf, q: &mut Gf, b: i64) {
    let c = !(b - 1);
    for i in 0..16 {
        let t = c & (p[i] ^ q[i]);
        p[i] ^= t;
        q[i] ^= t;
    }
}

fn add_gf(a: &Gf, b: &Gf) -> Gf {
    let mut o = GF0;
    for i in 0..16 {
        o[i] = a[i] + b[i];
    }
    o
}

fn sub_gf(a: &Gf, b: &Gf) -> Gf {
    let mut o = GF0;
    for i in 0..16 {
        o[i] = a[i] - b[i];
    }
    o
}

fn mul_gf(a: &Gf, b: &Gf) -> Gf {
    let mut t = [0i64; 31];
    for i in 0..16 {
        for j in 0..16 {
            t[i + j] += a[i] * b[j];
        }
    }
    for i in 0..15 {
        t[i] += 38 * t[i + 16];
    }
    let mut o = GF0;
    o.copy_from_slice(&t[..16]);
    car25519(&mut o);
    car25519(&mut o);
    o
}

fn sqr_gf(a: &Gf) -> Gf {
    mul_gf(a, a)
}

fn inv25519(i: &Gf) -> Gf {
    let mut c = *i;
    for a in (0..=253).rev() {
        c = sqr_gf(&c);
        if a != 2 && a != 4 {
            c = mul_gf(&c, i);
        }
    }
    c
}

fn pow2523(i: &Gf) -> Gf {
    let mut c = *i;
    for a in (0..=250).rev() {
        c = sqr_gf(&c);
        if a != 1 {
            c = mul_gf(&c, i);
        }
    }
    c
}

fn pack25519(n: &Gf) -> [u8; 32] {
    let mut m = GF0;
    let mut t = *n;
    car25519(&mut t);
    car25519(&mut t);
    car25519(&mut t);
    for _ in 0..2 {
        m[0] = t[0] - 0xffed;
        for i in 1..15 {
            m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1);
            m[i - 1] &= 0xffff;
        }
        m[15] = t[15] - 0x7fff - ((m[14] >> 16) & 1);
        let b = (m[15] >> 16) & 1;
        m[14] &= 0xffff;
        sel25519(&mut t, &mut m, 1 - b);
    }
    let mut o = [0u8; 32];
    for i in 0..16 {
        o[2 * i] = (t[i] & 0xff) as u8;
        o[2 * i + 1] = ((t[i] >> 8) & 0xff) as u8;
    }
    o
}

fn unpack25519(n: &[u8; 32]) -> Gf {
    let mut o = GF0;
    for i in 0..16 {
        o[i] = (n[2 * i] as i64) + ((n[2 * i + 1] as i64) << 8);
    }
    o[15] &= 0x7fff;
    o
}

fn par25519(a: &Gf) -> u8 {
    let d = pack25519(a);
    d[0] & 1
}

fn neq25519(a: &Gf, b: &Gf) -> bool {
    pack25519(a) != pack25519(b)
}

#[derive(Clone, Copy)]
struct Pt([Gf; 4]); // X, Y, Z, T

fn add_pt(p: &Pt, q: &Pt) -> Pt {
    let a = mul_gf(&sub_gf(&p.0[1], &p.0[0]), &sub_gf(&q.0[1], &q.0[0]));
    let b = mul_gf(&add_gf(&p.0[1], &p.0[0]), &add_gf(&q.0[1], &q.0[0]));
    let c = mul_gf(&mul_gf(&p.0[3], &q.0[3]), &D2);
    let d = add_gf(&mul_gf(&p.0[2], &q.0[2]), &mul_gf(&p.0[2], &q.0[2]));
    let e = sub_gf(&b, &a);
    let f = sub_gf(&d, &c);
    let g = add_gf(&d, &c);
    let h = add_gf(&b, &a);
    Pt([
        mul_gf(&e, &f),
        mul_gf(&h, &g),
        mul_gf(&g, &f),
        mul_gf(&e, &h),
    ])
}

fn cswap_pt(p: &mut Pt, q: &mut Pt, b: i64) {
    for i in 0..4 {
        sel25519(&mut p.0[i], &mut q.0[i], b);
    }
}

fn scalarmult_pt(q_in: &Pt, s: &[u8; 32]) -> Pt {
    let mut p = Pt([GF0, GF1, GF1, GF0]);
    let mut q = *q_in;
    for i in (0..256).rev() {
        let b = ((s[i >> 3] >> (i & 7)) & 1) as i64;
        cswap_pt(&mut p, &mut q, b);
        q = add_pt(&q, &p);
        p = add_pt(&p, &p);
        cswap_pt(&mut p, &mut q, b);
    }
    p
}

fn scalarbase(s: &[u8; 32]) -> Pt {
    let q = Pt([BX, BY, GF1, mul_gf(&BX, &BY)]);
    scalarmult_pt(&q, s)
}

fn pack_pt(p: &Pt) -> [u8; 32] {
    let zi = inv25519(&p.0[2]);
    let tx = mul_gf(&p.0[0], &zi);
    let ty = mul_gf(&p.0[1], &zi);
    let mut r = pack25519(&ty);
    r[31] ^= par25519(&tx) << 7;
    r
}

fn unpack_neg_pt(p: &[u8; 32]) -> Option<Pt> {
    let y = unpack25519(p);
    let num = sub_gf(&sqr_gf(&y), &GF1);
    let den = add_gf(&mul_gf(&D, &sqr_gf(&y)), &GF1);
    let den2 = sqr_gf(&den);
    let den4 = sqr_gf(&den2);
    let den6 = mul_gf(&den4, &den2);
    let num_den3 = mul_gf(&num, &mul_gf(&den2, &den));
    let mut x = mul_gf(&num_den3, &pow2523(&mul_gf(&num, &mul_gf(&den6, &den))));

    let mut chk = mul_gf(&sqr_gf(&x), &den);
    if neq25519(&chk, &num) {
        x = mul_gf(&x, &I_SQRT_M1);
    }
    chk = mul_gf(&sqr_gf(&x), &den);
    if neq25519(&chk, &num) {
        return None;
    }
    if par25519(&x) == (p[31] >> 7) {
        x = sub_gf(&GF0, &x);
    }
    let t = mul_gf(&x, &y);
    Some(Pt([x, y, GF1, t]))
}

fn mod_l(x: &mut [i64; 64]) -> [u8; 32] {
    for i in (32..64).rev() {
        let mut carry = 0i64;
        for j in (i - 32)..(i - 12) {
            x[j] += carry - 16 * x[i] * (ORDER_L[j - (i - 32)] as i64);
            carry = (x[j] + 128) >> 8;
            x[j] -= carry << 8;
        }
        x[i - 12] += carry;
        x[i] = 0;
    }
    let mut carry = 0i64;
    for j in 0..32 {
        x[j] += carry - (x[31] >> 4) * (ORDER_L[j] as i64);
        carry = x[j] >> 8;
        x[j] &= 255;
    }
    for j in 0..32 {
        x[j] -= carry * (ORDER_L[j] as i64);
    }
    for i in 0..32 {
        x[i + 1] += x[i] >> 8;
    }
    let mut r = [0u8; 32];
    for i in 0..32 {
        r[i] = (x[i] & 255) as u8;
    }
    r
}

fn reduce(r_64: &[u8; 64]) -> [u8; 32] {
    let mut x = [0i64; 64];
    for i in 0..64 {
        x[i] = r_64[i] as i64;
    }
    mod_l(&mut x)
}

fn s_is_canonical(s: &[u8; 32]) -> bool {
    for i in (0..32).rev() {
        let li = ORDER_L[i] as u8;
        if s[i] < li {
            return true;
        }
        if s[i] > li {
            return false;
        }
    }
    false
}

/// Generates a random Ed25519 32-byte seed and 32-byte public key.
pub fn generate_keypair() -> (Zeroizing<[u8; 32]>, [u8; 32]) {
    let mut seed = Zeroizing::new([0u8; 32]);
    rand::thread_rng().fill_bytes(&mut *seed);
    let pk = public_key_from_seed(&seed);
    (seed, pk)
}

pub fn public_key_from_seed(seed: &[u8; 32]) -> [u8; 32] {
    let mut d = Zeroizing::new(<[u8; 64]>::from(Sha512::digest(seed)));
    d[0] &= 248;
    d[31] &= 127;
    d[31] |= 64;
    let clamped: &[u8; 32] = d[0..32].try_into().unwrap();
    pack_pt(&scalarbase(clamped))
}

pub fn sign_message(msg: &[u8], seed: &[u8; 32]) -> [u8; 64] {
    let mut d = Zeroizing::new(<[u8; 64]>::from(Sha512::digest(seed)));
    d[0] &= 248;
    d[31] &= 127;
    d[31] |= 64;

    let pk = public_key_from_seed(seed);

    let mut r_hasher = Sha512::new();
    r_hasher.update(&d[32..64]);
    r_hasher.update(msg);
    let r_digest: [u8; 64] = r_hasher.finalize().into();
    let r = reduce(&r_digest);

    let big_r = pack_pt(&scalarbase(&r));

    let mut h_hasher = Sha512::new();
    h_hasher.update(big_r);
    h_hasher.update(pk);
    h_hasher.update(msg);
    let h_digest: [u8; 64] = h_hasher.finalize().into();
    let h = reduce(&h_digest);

    let mut x = [0i64; 64];
    for i in 0..32 {
        x[i] = r[i] as i64;
    }
    for i in 0..32 {
        for j in 0..32 {
            x[i + j] += (h[i] as i64) * (d[j] as i64);
        }
    }
    let big_s = mod_l(&mut x);

    let mut sig = [0u8; 64];
    sig[0..32].copy_from_slice(&big_r);
    sig[32..64].copy_from_slice(&big_s);
    sig
}

pub fn verify_signature(msg: &[u8], sig: &[u8; 64], pk: &[u8; 32]) -> bool {
    let r_bytes: &[u8; 32] = sig[0..32].try_into().unwrap();
    let s_bytes: &[u8; 32] = sig[32..64].try_into().unwrap();
    if !s_is_canonical(s_bytes) {
        return false;
    }
    let Some(neg_a) = unpack_neg_pt(pk) else {
        return false;
    };

    let mut h_hasher = Sha512::new();
    h_hasher.update(r_bytes);
    h_hasher.update(pk);
    h_hasher.update(msg);
    let h_digest: [u8; 64] = h_hasher.finalize().into();
    let h = reduce(&h_digest);

    let p1 = scalarmult_pt(&neg_a, &h);
    let p2 = scalarbase(s_bytes);
    let computed_r = pack_pt(&add_pt(&p1, &p2));
    computed_r == *r_bytes
}

pub fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

pub fn hex_to_fixed<const N: usize>(hex: &str) -> Result<[u8; N], String> {
    let trimmed = hex.trim();
    if trimmed.len() != N * 2 {
        return Err(format!("Expected {} hex chars, got {}", N * 2, trimmed.len()));
    }
    let mut out = [0u8; N];
    for i in 0..N {
        out[i] = u8::from_str_radix(&trimmed[i * 2..i * 2 + 2], 16)
            .map_err(|_| format!("Invalid hex at byte {i}"))?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ed25519_matches_rfc8032_section_7_1_vectors() {
        // RFC 8032 Section 7.1 TEST 1 (empty message)
        let seed1 = hex_to_fixed::<32>(
            "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
        )
        .unwrap();
        let pk1 = public_key_from_seed(&seed1);
        assert_eq!(
            bytes_to_hex(&pk1),
            "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
        );
        let sig1 = sign_message(b"", &seed1);
        assert_eq!(
            bytes_to_hex(&sig1),
            "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155\
             5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"
        );
        assert!(verify_signature(b"", &sig1, &pk1));
        assert!(!verify_signature(b"x", &sig1, &pk1));

        // RFC 8032 Section 7.1 TEST 2 (message = 0x72)
        let seed2 = hex_to_fixed::<32>(
            "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
        )
        .unwrap();
        let pk2 = public_key_from_seed(&seed2);
        assert_eq!(
            bytes_to_hex(&pk2),
            "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c"
        );
        let sig2 = sign_message(&[0x72], &seed2);
        assert_eq!(
            bytes_to_hex(&sig2),
            "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da\
             085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"
        );
        assert!(verify_signature(&[0x72], &sig2, &pk2));
    }
}
