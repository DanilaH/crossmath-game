"""Retrieve only verified original build-check APKs, never production keys."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile

root=Path(".ci-baselines")
specs=json.loads(Path("tools/ci/native-baselines.json").read_text())
apk=Path("native/android/app/build/outputs/apk/releaseCheck/app-releaseCheck.apk")
report=Path(".test-output/apk-verification/verification.json")
def check(name,spec):
    path=root/name
    data=json.loads((path/report).read_text())
    assert hashlib.sha256((path/apk).read_bytes()).hexdigest()==spec["sha"], "Baseline digest mismatch: "+name
    assert data["apkSha256"]==spec["sha"] and data["source"]==spec["source"], "Baseline source mismatch: "+name
    assert not data["debuggable"] and not data["productionSigner"] and not data["stablePlaytestSigner"] and data["releaseCandidate"]
    assert data["package"]=="com.danilah.crossmath.releasecheck"

archive_repo=os.getenv("BASELINE_ARCHIVE_REPO","")
archive_tag=os.getenv("BASELINE_ARCHIVE_TAG","crossmath-ci-baselines-v1")
env=os.environ.copy()
for name,spec in specs.items():
    if (root/name/apk).exists() or (root/name/report).exists():
        check(name,spec)
        print("Verified cached original baseline",name)
        continue
    with tempfile.TemporaryDirectory() as tmp:
        dest=Path(tmp)/("crossmath-baseline-"+name+".zip")
        if archive_repo:
            token=env.get("BASELINE_READ_TOKEN","")
            if not token: raise RuntimeError("Configure read-only BASELINE_READ_TOKEN for the private archive")
            private_env={**env,"GH_TOKEN":token}
            private=subprocess.check_output(["gh","repo","view",archive_repo,"--json","isPrivate","--jq",".isPrivate"],env=private_env,text=True).strip()
            if private!="true": raise RuntimeError("Baseline archive must be private")
            subprocess.run(["gh","release","download",archive_tag,"--repo",archive_repo,"--pattern",dest.name,"--dir",tmp],env=private_env,check=True)
        else:
            # Use the frozen artifact ID, not the newest file with a reused name.
            endpoint="/repos/"+os.environ["GITHUB_REPOSITORY"]+"/actions/artifacts/"+str(spec["artifact"])+"/zip"
            with dest.open("wb") as file:
                subprocess.run(["gh","api",endpoint],env=env,stdout=file,check=True)
        with ZipFile(dest) as z:
            for entry in (apk,report):
                key=entry.as_posix()
                if z.namelist().count(key)!=1: raise ValueError("Missing or duplicate baseline entry "+key)
                target=root/name/entry
                target.parent.mkdir(parents=True,exist_ok=True)
                target.write_bytes(z.read(key))
        check(name,spec)
        print("Verified exact original baseline",name)
