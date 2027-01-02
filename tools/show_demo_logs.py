"""Show a redacted subset of access and audit logs on the isolated demo only."""

import argparse
import re
import subprocess
from datetime import UTC, datetime, timedelta

REQUEST = re.compile(
    r'^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\.[0-9]+Z .*?"(GET|POST|DELETE) '
    r"(/api/v1/(?:lab/(?:share|open_shared)|security/(?:overview|alerts/[0-9a-f-]{36})"
    r'|auth/(?:refresh|sessions/[0-9a-f-]{36}))) HTTP/[0-9.]+" (200|401|403|409)\b'
)
ACTIONS = (
    "ProjectShared",
    "SharedProjectOpened",
    "ProjectShareRevoked",
    "LabAccessDenied",
    "AlertAssigned",
    "AlertResolved",
    "SessionRevoked",
)


def access_lines(lines):
    for line in lines:
        if m := REQUEST.match(line):
            stamp, method, path, status = m.groups()
            path = re.sub(r"/[0-9a-f-]{36}$", "/[id]", path)
            yield f"{stamp}Z  {method:6} {path:32}  {status}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--minutes", type=int, default=10, help="Look back 1 to 60 minutes")
    minutes = parser.parse_args().minutes
    if not 1 <= minutes <= 60:
        parser.error("Expected 1 to 60 minutes")
    since = (datetime.now(UTC) - timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%SZ")
    logs = subprocess.run(
        ["docker", "logs", "--timestamps", "--since", since, "epu_iot_test-backend-1"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=True,
    )
    print("HTTP / 5184 / UTC")
    for line in access_lines(logs.stdout.splitlines()):
        print(line)

    # Only server-generated timestamps, sequence numbers and known event labels.
    sql = """
    SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           chain_seq, action, severity,
           CASE WHEN action IN ('AlertAssigned','AlertResolved')
                THEN after_json->>'event_seq' END AS source_seq
    FROM audit_logs
    WHERE created_at >= :'cutoff'::timestamptz
    ORDER BY created_at, chain_seq;
    """
    result = subprocess.run(
        [
            "docker",
            "exec",
            "-i",
            "epu_iot_test-postgres-1",
            "sh",
            "-ec",
            'psql -X -At -v ON_ERROR_STOP=1 -v cutoff="$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
            "sh",
            since,
        ],
        input=sql,
        text=True,
        capture_output=True,
        encoding="utf-8",
        check=True,
    )
    print("\nAUDIT / UTC")
    for row in result.stdout.splitlines():
        when, seq, action, level, source = row.split("|")
        if action in ACTIONS and seq.isdigit() and level in ("INFO", "WARNING", "CRITICAL"):
            ref = f" -> #{source}" if source.isdigit() else ""
            print(f"{when}  #{seq:<6} {action:22} {level}{ref}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.CalledProcessError):
        raise SystemExit("Check Docker and the local epu_iot_test demo containers.") from None
