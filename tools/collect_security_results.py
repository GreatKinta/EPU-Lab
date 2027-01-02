"""Collect aggregate results from isolated tests before building the admin UI."""

import json
import re
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run(*args):
    proc = subprocess.run(args, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    output = re.sub(r"\x1b\[[\d;]*m", "", proc.stdout.decode("utf-8", errors="replace"))
    if proc.returncode:
        print(output[-2500:])
        raise SystemExit(proc.returncode)
    return output


def main():
    # test_web_security.ps1 provisions a throwaway PostgreSQL container with no external network.
    backend = run(
        "powershell.exe", "-NoProfile", "-File", "scripts/test_web_security.ps1", "-WithOcr"
    )
    frontend = run(
        "docker",
        "run",
        "--rm",
        "-v",
        f"{ROOT / 'frontend'}:/app",
        "-v",
        "epu_iot_node:/app/node_modules",
        "-w",
        "/app",
        "node:24-bookworm-slim",
        "npm",
        "test",
    )
    simulator = run(sys.executable, "-B", "simulator/test_engine.py")
    if "skipped" in backend or "skipped" in frontend or "skipped" in simulator:
        raise SystemExit("Review skipped tests before updating the snapshot.")
    results = {
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
        "backend": int(re.search(r"(\d+) passed", backend)[1]),
        "frontend": int(re.search(r"Tests\s+(\d+) passed", frontend)[1]),
        "simulator": int(re.search(r"Ran (\d+) tests", simulator)[1]),
        "warnings": sum(map(int, re.findall(r"(\d+) warnings? in ", backend))),
    }
    print(results)
    dest = ROOT / "frontend/src/features/securityEvidence.json"
    dest.write_text(json.dumps(results, indent=2) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
