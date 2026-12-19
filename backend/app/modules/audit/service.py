import hashlib
import json
from contextvars import ContextVar, Token
from datetime import UTC
from ipaddress import ip_address
from uuid import UUID

from fastapi import Request
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.db import utcnow
from app.modules.audit.models import AuditLog

GENESIS_HASH = "0" * 64
_AUDIT_CHAIN_LOCK_ID = 7340019
_VALID_SEVERITIES = frozenset({"INFO", "WARNING", "CRITICAL"})
_current_request: ContextVar[Request | None] = ContextVar("_current_request", default=None)


def set_current_request(request: Request | None) -> Token:
    return _current_request.set(request)


def reset_current_request(token: Token) -> None:
    _current_request.reset(token)


def extract_client_ip(request: Request | None) -> str | None:
    if request is None:
        return None
    host = request.client.host if request.client else "unknown"
    forwarded = request.headers.get("x-real-ip")
    if forwarded:
        try:
            peer = ip_address(host)
            if peer.is_private or peer.is_loopback:
                return forwarded.strip()[:64]
        except ValueError:
            pass
    return host[:64]


def extract_user_agent(request: Request | None) -> str | None:
    if request is None:
        return None
    ua = request.headers.get("user-agent", "").strip()
    return ua[:255] if ua else None


def _normalize_json(value: dict | None) -> dict | None:
    if value is None:
        return None
    return json.loads(json.dumps(value, default=str))


def compute_entry_hash(
    *,
    chain_seq: int,
    prev_hash: str,
    created_at,
    actor_user_id: UUID | None,
    entity_type: str,
    entity_id: UUID,
    action: str,
    severity: str,
    ip_address: str | None,
    before_json: dict | None,
    after_json: dict | None,
) -> str:
    canonical = json.dumps(
        {
            "chain_seq": chain_seq,
            "prev_hash": prev_hash,
            "created_at": created_at.astimezone(UTC).isoformat(timespec="microseconds"),
            "actor_user_id": str(actor_user_id) if actor_user_id else None,
            "entity_type": entity_type,
            "entity_id": str(entity_id),
            "action": action,
            "severity": severity,
            "ip_address": ip_address,
            "before": before_json,
            "after": after_json,
        },
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def record(
    db: Session,
    actor,
    entity_type: str,
    entity_id: UUID,
    action: str,
    before: dict | None = None,
    after: dict | None = None,
    *,
    request: Request | None = None,
    severity: str = "INFO",
) -> AuditLog:
    """Append an audit log entry linked to a tamper-evident SHA-256 hash chain."""
    sev = severity.upper() if severity.upper() in _VALID_SEVERITIES else "INFO"
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        db.execute(text(f"SELECT pg_advisory_xact_lock({_AUDIT_CHAIN_LOCK_ID})"))

    last = db.scalar(
        select(AuditLog)
        .where(AuditLog.chain_seq.is_not(None))
        .order_by(AuditLog.chain_seq.desc())
        .limit(1)
    )
    next_seq = (last.chain_seq + 1) if (last and last.chain_seq is not None) else 1
    prev_hash = last.entry_hash if (last and last.entry_hash) else GENESIS_HASH
    created = utcnow()
    actor_id = actor.id if actor is not None else None
    effective_request = request if request is not None else _current_request.get()
    ip_addr = extract_client_ip(effective_request)
    ua = extract_user_agent(effective_request)
    before_norm = _normalize_json(before)
    after_norm = _normalize_json(after)

    digest = compute_entry_hash(
        chain_seq=next_seq,
        prev_hash=prev_hash,
        created_at=created,
        actor_user_id=actor_id,
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        severity=sev,
        ip_address=ip_addr,
        before_json=before_norm,
        after_json=after_norm,
    )
    entry = AuditLog(
        actor_user_id=actor_id,
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        before_json=before_norm,
        after_json=after_norm,
        created_at=created,
        ip_address=ip_addr,
        user_agent=ua,
        severity=sev,
        chain_seq=next_seq,
        prev_hash=prev_hash,
        entry_hash=digest,
    )
    db.add(entry)
    db.flush()
    return entry


def verify_audit_chain(db: Session) -> dict:
    """Walk all chained audit_logs in order and verify SHA-256 continuity."""
    legacy_count = (
        db.scalar(
            select(func.count()).select_from(AuditLog).where(AuditLog.chain_seq.is_(None))
        )
        or 0
    )
    rows = list(
        db.scalars(
            select(AuditLog)
            .where(AuditLog.chain_seq.is_not(None))
            .order_by(AuditLog.chain_seq.asc())
        )
    )
    expected_prev = GENESIS_HASH
    expected_seq = 1
    latest_hash: str | None = None

    for row in rows:
        recomputed = compute_entry_hash(
            chain_seq=row.chain_seq,
            prev_hash=row.prev_hash or "",
            created_at=row.created_at,
            actor_user_id=row.actor_user_id,
            entity_type=row.entity_type,
            entity_id=row.entity_id,
            action=row.action,
            severity=row.severity,
            ip_address=row.ip_address,
            before_json=row.before_json,
            after_json=row.after_json,
        )
        if (
            row.chain_seq != expected_seq
            or row.prev_hash != expected_prev
            or row.entry_hash != recomputed
        ):
            return {
                "valid": False,
                "checked_count": len(rows),
                "legacy_unhashed_count": legacy_count,
                "first_broken_id": str(row.id),
                "first_broken_seq": row.chain_seq,
                "latest_hash": latest_hash,
            }
        expected_prev = row.entry_hash
        latest_hash = row.entry_hash
        expected_seq += 1

    return {
        "valid": True,
        "checked_count": len(rows),
        "legacy_unhashed_count": legacy_count,
        "first_broken_id": None,
        "first_broken_seq": None,
        "latest_hash": latest_hash,
    }
