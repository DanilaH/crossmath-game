"""Restrict Android QA evidence to the current process and presentation."""
import re


def process_event(line, pid):
    return re.match(rf"^\s*\d+\.\d+\s+{pid}\s+",line) is not None


def launch_events(trace, marker, pid, after=None, *, tag="CrossmathBannerCheck"):
    tail=trace.rpartition(marker)[2] if marker in trace else ""
    if after:
        tail=tail.rpartition(after)[2] if after in tail else ""
    return "\n".join(line for line in tail.splitlines()
                     if process_event(line,pid) or f"{tag}:" in line)
