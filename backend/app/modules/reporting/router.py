from datetime import timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import String, func, or_, select

from app.core.config import get_settings
from app.core.db import utcnow
from app.core.errors import AppError
from app.core.security import Admin, CurrentUser, Db
from app.lab import Record
from app.modules.audit.models import AuditLog
from app.modules.audit.service import record, verify_audit_chain
from app.modules.borrowing.models import Loan, LoanItem
from app.modules.borrowing.service import scoped
from app.modules.e2ee.models import E2eeMessage, E2eeUserKey
from app.modules.identity.models import RefreshSession, User
from app.modules.inventory.models import Equipment

router = APIRouter(tags=["reporting"])


@router.get("/dashboard/summary")
def summary(db: Db, user: CurrentUser):
    query = scoped(user)

    def count(states, overdue=False):
        q = query.where(Loan.status.in_(states))
        if overdue:
            q = q.where(Loan.due_at < utcnow())
        return db.scalar(select(func.count()).select_from(q.subquery()))

    popular = (
        select(Equipment.name, func.sum(LoanItem.quantity).label("quantity"))
        .join(LoanItem, LoanItem.equipment_id == Equipment.id)
        .join(Loan, Loan.id == LoanItem.loan_id)
        .where(Loan.status.in_(["APPROVED", "BORROWED", "RETURNED"]))
    )
    if getattr(user, "active_role", user.role) not in ("admin", "staff"):
        popular = popular.where(Loan.student_id == user.id)
    rows = db.execute(
        popular.group_by(Equipment.id, Equipment.name)
        .order_by(func.sum(LoanItem.quantity).desc(), Equipment.name)
        .limit(5)
    ).all()
    return {
        "equipment_count": db.scalar(
            select(func.count()).select_from(Equipment).where(Equipment.deleted_at.is_(None))
        ),
        "available_units": db.scalar(
            select(
                func.coalesce(func.sum(Equipment.quantity_total - Equipment.quantity_reserved), 0)
            ).where(Equipment.deleted_at.is_(None))
        ),
        "active_loans": count(["APPROVED", "BORROWED"]),
        "pending_loans": count(["PENDING"]),
        "overdue_loans": count(["BORROWED"], True),
        "returned_loans": count(["RETURNED"]),
        "recent_loans": [
            {"id": x.id, "code": x.code, "status": x.status, "due_at": x.due_at}
            for x in db.scalars(query.order_by(Loan.created_at.desc()).limit(5))
        ],
        "popular_equipment": [{"name": row.name, "quantity": row.quantity} for row in rows],
    }


@router.get("/audit/events")
def audit(
    db: Db, user: CurrentUser, page: int = Query(1, ge=1), page_size: int = Query(15, ge=1, le=100)
):
    query = select(AuditLog)
    role = getattr(user, "active_role", user.role)
    if role != "admin":
        query = query.where(AuditLog.entity_type != "incident")
        if role == "staff":
            query = query.where(
                or_(AuditLog.entity_type != "lab", AuditLog.actor_user_id == user.id)
            )
        else:
            query = query.where(AuditLog.actor_user_id == user.id)
    return {
        "items": [
            {
                "id": x.id,
                "entity_type": x.entity_type,
                "entity_id": x.entity_id,
                "action": x.action,
                "severity": x.severity,
                "ip_address": x.ip_address,
                "chain_seq": x.chain_seq,
                "entry_hash": x.entry_hash,
                "created_at": x.created_at,
                "before": x.before_json,
                "after": x.after_json,
            }
            for x in db.scalars(
                query.order_by(AuditLog.created_at.desc(), AuditLog.id)
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ],
        "total": db.scalar(select(func.count()).select_from(query.subquery())),
        "page": page,
        "page_size": page_size,
    }


@router.get("/security/overview")
def security_overview(db: Db, admin: Admin):
    now = utcnow()
    since_24h = now - timedelta(hours=24)

    failed_logins_24h = (
        db.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(
                AuditLog.created_at >= since_24h,
                AuditLog.action.in_(["LoginFailed", "TwoFactorFailed", "LoginBlockedLocked"]),
            )
        )
        or 0
    )
    critical_alerts_24h = (
        db.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(AuditLog.created_at >= since_24h, AuditLog.severity == "CRITICAL")
        )
        or 0
    )
    access_denied_24h = (
        db.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(
                AuditLog.created_at >= since_24h,
                AuditLog.action.in_(["AccessDenied", "LabAccessDenied"]),
            )
        )
        or 0
    )
    locked_users = list(
        db.scalars(
            select(User)
            .where(User.locked_until.is_not(None), User.locked_until > now)
            .order_by(User.locked_until.desc())
        )
    )
    total_users = db.scalar(select(func.count()).select_from(User)) or 0
    totp_enabled_users = (
        db.scalar(select(func.count()).select_from(User).where(User.totp_enabled.is_(True))) or 0
    )
    e2ee_enabled_users = db.scalar(select(func.count()).select_from(E2eeUserKey)) or 0
    e2ee_messages_total = db.scalar(select(func.count()).select_from(E2eeMessage)) or 0
    active_sessions = (
        db.scalar(
            select(func.count())
            .select_from(RefreshSession)
            .where(RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > now)
        )
        or 0
    )
    chain = verify_audit_chain(db)
    # Fixed 24-hour window, twelve adjacent 2-hour buckets.
    bucket = func.floor(func.extract("epoch", now - AuditLog.created_at) / 7200)
    timeline = [
        dict(at=(since_24h + timedelta(hours=2 * i)).isoformat(), total=0, alert=0, lab=0)
        for i in range(12)
    ]
    for offset, total, alert, lab in db.execute(
        select(
            bucket,
            func.count(),
            func.count().filter(AuditLog.severity.in_(["WARNING", "CRITICAL"])),
            func.count().filter(AuditLog.entity_type == "lab"),
        )
        .where(AuditLog.created_at > since_24h, AuditLog.created_at <= now)
        .group_by(bucket)
    ):
        timeline[11 - int(offset)].update(total=total, alert=alert, lab=lab)
    live = db.scalar(
        select(func.count())
        .select_from(Record)
        .where(
            Record.kind == "run",
            Record.data["stopped"].as_boolean().is_(False),
            Record.data["at"].astext > (now - timedelta(seconds=6)).isoformat(),
        )
    )
    lab_denials = db.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(AuditLog.action == "LabAccessDenied", AuditLog.created_at >= since_24h)
    )

    return {
        "checked_at": utcnow(),
        "login_policy": {
            "attempts": get_settings().max_failed_login_attempts,
            "minutes": get_settings().account_lockout_minutes,
        },
        "timeline": timeline,
        "live_runs": live,
        "lab_denials": lab_denials,
        "failed_logins_24h": failed_logins_24h,
        "critical_alerts_24h": critical_alerts_24h,
        "access_denied_24h": access_denied_24h,
        "active_sessions": active_sessions,
        "total_users": total_users,
        "totp_enabled_users": totp_enabled_users,
        "e2ee_enabled_users": e2ee_enabled_users,
        "e2ee_messages_total": e2ee_messages_total,
        "locked_accounts": [
            {
                "id": str(u.id),
                "email": u.email,
                "full_name": u.full_name,
                "role": u.role,
                "failed_login_attempts": u.failed_login_attempts,
                "locked_until": u.locked_until,
            }
            for u in locked_users
        ],
        "audit_chain": chain,
    }


@router.get("/security/audit")
def security_audit(
    db: Db,
    admin: Admin,
    page: int = Query(1, ge=1),
    page_size: int = Query(15, ge=1, le=100),
    severity: str | None = Query(None),
    scope: Literal["lab", "alerts", "all"] = "all",
    action: str | None = Query(None),
    q: str | None = Query(None, max_length=120),
):
    stmt = select(AuditLog, User.email, User.full_name).outerjoin(
        User, User.id == AuditLog.actor_user_id
    )
    count_stmt = (
        select(func.count())
        .select_from(AuditLog)
        .outerjoin(User, User.id == AuditLog.actor_user_id)
    )

    filters = []
    if scope == "lab":
        filters.append(AuditLog.entity_type == "lab")
    elif scope == "alerts":
        filters.append(AuditLog.severity.in_(["WARNING", "CRITICAL"]))
    if severity and severity.upper() in ("INFO", "WARNING", "CRITICAL"):
        filters.append(AuditLog.severity == severity.upper())
    if action and action.strip():
        filters.append(AuditLog.action == action.strip())
    if q and q.strip():
        escaped = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        filters.append(
            or_(
                AuditLog.entity_id.cast(String).ilike(pattern, escape="\\"),
                AuditLog.action.ilike(pattern, escape="\\"),
                AuditLog.ip_address.ilike(pattern, escape="\\"),
                AuditLog.entity_type.ilike(pattern, escape="\\"),
                User.email.ilike(pattern, escape="\\"),
                User.full_name.ilike(pattern, escape="\\"),
            )
        )

    for cond in filters:
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    rows = db.execute(
        stmt.order_by(AuditLog.created_at.desc(), AuditLog.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    total = db.scalar(count_stmt) or 0
    updates = {}
    alert_ids = [row[0].id for row in rows if row[0].severity in ("WARNING", "CRITICAL")]
    if alert_ids:
        stmt = (
            select(AuditLog, User.full_name)
            .outerjoin(User, User.id == AuditLog.actor_user_id)
            .where(AuditLog.entity_type == "incident", AuditLog.entity_id.in_(alert_ids))
            .order_by(AuditLog.chain_seq.desc())
        )
        for update, actor in db.execute(stmt):
            updates.setdefault(
                update.entity_id,
                dict(status=update.after_json["status"], by=actor, at=update.created_at),
            )

    return {
        "items": [
            {
                "id": str(log.id),
                "incident": updates.get(log.id),
                "actor_email": email,
                "actor_name": full_name,
                "entity_type": log.entity_type,
                "entity_id": str(log.entity_id),
                "action": log.action,
                "severity": log.severity,
                "ip_address": log.ip_address,
                "user_agent": log.user_agent,
                "chain_seq": log.chain_seq,
                "prev_hash": log.prev_hash,
                "entry_hash": log.entry_hash,
                "before": log.before_json,
                "after": log.after_json,
                "created_at": log.created_at,
            }
            for log, email, full_name in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/security/audit/verify")
def verify_security_audit(db: Db, admin: Admin):
    return verify_audit_chain(db)


class AlertDecision(BaseModel):
    status: Literal["investigating", "resolved"]


@router.post("/security/alerts/{alert_id}")
def handle_alert(alert_id: UUID, body: AlertDecision, db: Db, admin: Admin):
    # Keep the original audit row immutable. Append each transition instead.
    event = db.scalar(select(AuditLog).where(AuditLog.id == alert_id).with_for_update())
    if not event or event.severity not in ("WARNING", "CRITICAL"):
        raise AppError(404, "NOT_FOUND", "Không tìm thấy cảnh báo")
    last = db.scalar(
        select(AuditLog)
        .where(AuditLog.entity_type == "incident", AuditLog.entity_id == alert_id)
        .order_by(AuditLog.chain_seq.desc())
        .limit(1)
    )
    expected = "resolved" if last else "investigating"
    if body.status != expected or (last and last.after_json["status"] == "resolved"):
        raise AppError(409, "STATUS_CHANGED", "Trạng thái đã thay đổi, hãy làm mới")
    record(
        db,
        admin,
        "incident",
        alert_id,
        "AlertResolved" if last else "AlertAssigned",
        after={"status": body.status, "event_seq": event.chain_seq},
    )
    return {"status": body.status}
