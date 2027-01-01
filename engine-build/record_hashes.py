#!/usr/bin/env python3
"""Write the built engine's SHA-256 hashes into PROVENANCE.md's table."""
import hashlib
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROVENANCE = HERE / "PROVENANCE.md"

text = PROVENANCE.read_text()
for artifact in ("public/momwire.js", "public/momwire.wasm"):
    digest = hashlib.sha256((HERE.parent / artifact).read_bytes()).hexdigest()
    row = re.compile(rf"^\| `{re.escape(artifact)}` \|.*$", re.MULTILINE)
    text, count = row.subn(f"| `{artifact}` | `{digest}` |", text)
    if count != 1:
        raise SystemExit(f"PROVENANCE.md needs exactly one table row for {artifact}")
PROVENANCE.write_text(text)
