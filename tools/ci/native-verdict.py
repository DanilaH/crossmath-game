"""A successful runner and explicit measured PASS are independently mandatory."""
import json
import os
from pathlib import Path
out=Path(os.environ["QA_OUTPUT"])
out.mkdir(parents=True,exist_ok=True)
report=out/"report.json"
if not report.exists():
    report.write_text(json.dumps({"status":"NOT RUN","reason":"APK verification, emulator setup or runner failed before the report"})+"\n")
status=json.loads(report.read_text()).get("status","NOT RUN")
with open(os.environ["GITHUB_STEP_SUMMARY"],"a") as f:
    f.write("## Android "+os.environ["SCENARIO"]+" · **"+status+"**\n\nSee exact APK provenance, callbacks, saved state and frames.\n")
if status!="PASS": raise SystemExit(1)
