"""Extract exact packaged web for the P4 browser acceptance matrix."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

KIT_GUIDANCE = "29ddd2881b941575b163d13358757331f8cecc50"
KIT_RUNTIME = "b1bf2026eda7dd68a5ccbc883946191e03d235af"
P3_SOURCE = "aa897c7ab97c7b6e58f84f0b9027973090a77ee2"
P3_APK = "bd3417b2423e2d27f6ff03db732ebc67f080944264cf30999221ee89f51bdb3a"
APK = "native/android/app/build/outputs/apk/releaseCheck/app-releaseCheck.apk"
REPORT = ".test-output/apk-verification/verification.json"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def extract(bundle, output, source, expected_sha=None):
    report = json.loads((bundle / REPORT).read_text())
    apk = bundle / APK
    digest = sha256(apk.read_bytes())
    if report["source"] != source or digest != report["apkSha256"] or expected_sha not in (None, digest):
        raise ValueError(f"Source or APK digest mismatch in {bundle}")
    if (report["kitRef"] != KIT_RUNTIME or not report["releaseCandidate"]
            or report["debuggable"] or report["productionSigner"]):
        raise ValueError(f"Wrong payload profile in {bundle}")
    hashes = {}
    prefix = "assets/public/"
    with ZipFile(apk) as archive:
        for entry in archive.infolist():
            if not entry.filename.startswith(prefix) or entry.is_dir():
                continue
            name = entry.filename.removeprefix(prefix)
            path = PurePosixPath(name)
            if name in hashes or path.is_absolute() or ".." in path.parts:
                raise ValueError(f"Invalid packaged path {name}")
            contents = archive.read(entry)
            hashes[name] = sha256(contents)
            target = output / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(contents)
    for name, digest_from_ci in report["webPayload"].items():
        if hashes[name] != digest_from_ci:
            raise ValueError(f"Packaged web differs from verification manifest at {name}")
    if "index.html" not in hashes or "native-build.json" not in hashes:
        raise ValueError("Missing packaged entry point")
    return {"source": source, "apkSha256": digest, "web": str(output), "files": hashes}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", required=True, type=Path)
    parser.add_argument("--source", required=True)
    parser.add_argument("--sha256")
    parser.add_argument("--baseline", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    evidence = {"kitVisualRevision": KIT_GUIDANCE,
                "candidate": extract(args.candidate, args.out / "candidate", args.source, args.sha256),
                "baseline": extract(args.baseline, args.out / "baseline", P3_SOURCE, P3_APK)}
    (args.out / "provenance.json").write_text(json.dumps(evidence, indent=2) + "\n")
