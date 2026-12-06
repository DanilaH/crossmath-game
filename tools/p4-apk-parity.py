"""Require lossless APK payload equivalence across test signing identities."""
import argparse
import hashlib
import json
import re
from pathlib import Path
from zipfile import ZipFile


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def content(path):
    with ZipFile(path) as apk:
        names = [entry.filename for entry in apk.infolist() if not entry.is_dir()]
        if len(set(names)) != len(names):
            raise ValueError(f"Duplicated entries in {path.name}")
        signature = re.compile(r"^META-INF/(?:MANIFEST\.MF|[^/]+\.(?:SF|RSA|DSA|EC)|SIG-[^/]+)$", re.I)
        return {name: hashlib.sha256(apk.read(name)).hexdigest() for name in names if not signature.fullmatch(name)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("resigned", type=Path)
    args = parser.parse_args()
    original = content(args.original)
    resigned = content(args.resigned)
    different = [entry for entry in sorted(original.keys() | resigned.keys()) if original.get(entry) != resigned.get(entry)]
    if not original or different:
        raise SystemExit(f"APK payload mismatch: {different[:12]}")
    print(json.dumps({"originalSha256": sha(args.original), "resignedSha256": sha(args.resigned),
                      "matchingNonSignatureEntries": len(original), "allEntriesMatch": True}, indent=2))
