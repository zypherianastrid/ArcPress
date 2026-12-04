"""Generate deterministic QA test fixtures in qa/fixtures/."""

from __future__ import annotations

import hashlib
import zipfile
from pathlib import Path

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


def main() -> None:
    FIXTURES.mkdir(parents=True, exist_ok=True)
    sample_tree = FIXTURES / "sample_tree"
    (sample_tree / "sub").mkdir(parents=True, exist_ok=True)
    (sample_tree / "unicode dir αβγ").mkdir(parents=True, exist_ok=True)

    (sample_tree / "readme.txt").write_bytes(b"ArchivePeak QA fixture line 1\r\nLine 2 CRLF\r\n")
    (sample_tree / "empty.txt").write_bytes(b"")
    (sample_tree / "sub" / "config.json").write_text(
        '{"app":"ArchivePeak","version":"1.2.0","unicode":"Halo Dunia 🚀"}\n',
        encoding="utf-8",
    )
    (sample_tree / "sub" / "debug.log").write_text("ignored log entry\n", encoding="utf-8")
    (sample_tree / "unicode dir αβγ" / "file with spaces.txt").write_text(
        "Spaces and Unicode content: αβγ 🚀\n",
        encoding="utf-8",
    )
    (sample_tree / "bin_payload.bin").write_bytes(bytes((i * 37) & 0xFF for i in range(4096)))

    # sample.zip
    sample_zip = FIXTURES / "sample.zip"
    with zipfile.ZipFile(sample_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.comment = b"ArchivePeak QA initial comment"
        for p in sorted(sample_tree.rglob("*")):
            if p.is_file():
                zf.write(p, arcname=f"sample_tree/{p.relative_to(sample_tree).as_posix()}")

    # second zip for merge & batch extract
    extra_zip = FIXTURES / "extra.zip"
    with zipfile.ZipFile(extra_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("extra/notes.txt", "Extra archive payload for merge & batch QA.\r\n")

    # corrupt.zip
    (FIXTURES / "corrupt.zip").write_bytes(b"PK\x03\x04CORRUPTED_GARBAGE_PAYLOAD_12345")

    # CHECKSUMS.sha256 manifest
    sha_sample = hashlib.sha256(sample_zip.read_bytes()).hexdigest()
    sha_extra = hashlib.sha256(extra_zip.read_bytes()).hexdigest()
    (FIXTURES / "CHECKSUMS.sha256").write_text(
        f"{sha_sample}  sample.zip\n{sha_extra}  extra.zip\n",
        encoding="utf-8",
    )
    print(f"Fixtures created in {FIXTURES}")


if __name__ == "__main__":
    main()
