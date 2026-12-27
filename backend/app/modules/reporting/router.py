from datetime import timedelta

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select

from app.core.db import utcnow
from app.core.security import Admin, CurrentUser, Db
from app.modules.audit.models import AuditLog
from app.modules.audit.service import verify_audit_chain
from app.modules.borrowing.models import Loan, LoanItem
from app.modules.borrowing.service import scoped
from app.modules.e2ee.models import E2eeMessage, E2eeUserKey
from app.modules.identity.models import RefreshSession, User
from app.modules.inventory.models import Equipment
from app.modules.iot_lab.models import IoTExperiment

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
    if user.role == "student":
        popular = popular.where(Loan.student_id == user.id)
    rows = db.execute(
        popular.group_by(Equipment.id, Equipment.name)
        .order_by(func.sum(LoanItem.quantity).desc(), Equipment.name)
        .limit(5)
    ).all()
    exp_query = select(func.count()).select_from(IoTExperiment)
    if user.role == "student":
        exp_query = exp_query.where(IoTExperiment.owner_id == user.id)
    return {
        "equipment_count": db.scalar(
            select(func.count()).select_from(Equipment).where(Equipment.deleted_at.is_(None))
        ),
        "available_units": db.scalar(
            select(
                func.coalesce(func.sum(Equipment.quantity_total - Equipment.quantity_reserved), 0)
            ).where(Equipment.deleted_at.is_(None))
        ),
        "iot_experiments_count": db.scalar(exp_query) or 0,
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
    if user.role == "student":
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
            .where(AuditLog.created_at >= since_24h, AuditLog.action == "AccessDenied")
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
    e2ee_enabled_users = (
        db.scalar(select(func.count()).select_from(E2eeUserKey)) or 0
    )
    e2ee_messages_total = (
        db.scalar(select(func.count()).select_from(E2eeMessage)) or 0
    )
    active_sessions = (
        db.scalar(
            select(func.count())
            .select_from(RefreshSession)
            .where(RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > now)
        )
        or 0
    )
    chain = verify_audit_chain(db)

    return {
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
    action: str | None = Query(None),
    q: str | None = Query(None, max_length=120),
):
    stmt = select(AuditLog, User.email, User.full_name).outerjoin(
        User, User.id == AuditLog.actor_user_id
    )
    count_stmt = select(func.count()).select_from(AuditLog).outerjoin(
        User, User.id == AuditLog.actor_user_id
    )

    filters = []
    if severity and severity.upper() in ("INFO", "WARNING", "CRITICAL"):
        filters.append(AuditLog.severity == severity.upper())
    if action and action.strip():
        filters.append(AuditLog.action == action.strip())
    if q and q.strip():
        escaped = (
            q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        )
        pattern = f"%{escaped}%"
        filters.append(
            or_(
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

    return {
        "items": [
            {
                "id": str(log.id),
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
