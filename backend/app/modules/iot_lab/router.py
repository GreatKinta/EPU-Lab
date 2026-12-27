from collections import defaultdict, deque
from threading import Lock
from time import monotonic
from uuid import UUID, uuid4

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from app.core.errors import AppError
from app.core.security import CurrentUser, Db
from app.modules.audit.service import record
from app.modules.borrowing import service as borrowing
from app.modules.identity.models import User
from app.modules.inventory.models import Equipment
from app.modules.iot_lab.models import IoTExperiment
from app.modules.iot_lab.schemas import ExperimentCreate, SimulateRequest
from app.modules.iot_lab.simulator import run_simulation
from app.modules.iot_lab.templates import COMPONENT_CATALOG, LAB_TEMPLATES

router = APIRouter(prefix="/iot-lab", tags=["iot-lab"])
_sim_attempts: dict[str, deque[float]] = defaultdict(deque)
_sim_lock = Lock()
SIM_RATE_LIMIT = 60


def _check_sim_rate_limit(user_id: str) -> None:
    now = monotonic()
    with _sim_lock:
        bucket = _sim_attempts[user_id]
        while bucket and now - bucket[0] > 60.0:
            bucket.popleft()
        if len(bucket) >= SIM_RATE_LIMIT:
            raise AppError(
                429,
                "IOT_SIM_RATE_LIMITED",
                "Bạn chạy mô phỏng quá nhanh, vui lòng chờ vài giây rồi thử lại.",
            )
        bucket.append(now)


def _resolve_equipment_map(db) -> dict[str, Equipment]:
    """Map catalog codes (EQ-00xx) to live equipment records in PostgreSQL."""
    rows = list(db.scalars(select(Equipment).where(Equipment.deleted_at.is_(None))))
    by_code = {eq.code: eq for eq in rows}
    resolved: dict[str, Equipment] = {}
    for comp in COMPONENT_CATALOG:
        code = comp["code"]
        if code in by_code:
            resolved[code] = by_code[code]
            continue
        kw = comp.get("fallback_keyword", "").lower()
        if kw:
            match = next((eq for eq in rows if kw in eq.name.lower()), None)
            if match:
                resolved[code] = match
    return resolved


def _attach_inventory(comp: dict, eq_map: dict[str, Equipment]) -> dict:
    eq = eq_map.get(comp["code"])
    return {
        **comp,
        "equipment_id": str(eq.id) if eq else None,
        "equipment_code": eq.code if eq else comp["code"],
        "equipment_name": eq.name if eq else comp["label"],
        "image_path": eq.image_path if eq else None,
        "quantity_available": eq.quantity_available if eq else 0,
        "quantity_total": eq.quantity_total if eq else 0,
        "asset_value": str(eq.price) if eq else None,
        "in_inventory": eq is not None,
    }


def _present_experiment(db, exp: IoTExperiment, eq_map: dict[str, Equipment] | None = None) -> dict:
    owner = db.get(User, exp.owner_id)
    resolved_ids: list[str] = []
    if eq_map is None:
        eq_map = _resolve_equipment_map(db)
    for code in exp.equipment_codes or []:
        eq = eq_map.get(code)
        if eq:
            resolved_ids.append(str(eq.id))
    return {
        "id": exp.id,
        "code": exp.code,
        "owner_id": exp.owner_id,
        "owner_name": owner.full_name if owner else "Không xác định",
        "owner_student_code": owner.student_code if owner else None,
        "owner_email": owner.email if owner else None,
        "title": exp.title,
        "template_key": exp.template_key,
        "controller_code": exp.controller_code,
        "algorithm": exp.algorithm,
        "compare_algorithm": exp.compare_algorithm,
        "config": exp.config_json,
        "metrics": exp.metrics_json,
        "equipment_codes": exp.equipment_codes,
        "resolved_equipment_ids": resolved_ids,
        "generated_language": exp.generated_language,
        "generated_code": exp.generated_code,
        "notes": exp.notes,
        "linked_loan_id": exp.linked_loan_id,
        "created_at": exp.created_at,
        "updated_at": exp.updated_at,
    }


def _scoped_experiments(user):
    query = select(IoTExperiment)
    return query.where(IoTExperiment.owner_id == user.id) if user.role == "student" else query


@router.get("/templates")
def list_templates(db: Db, user: CurrentUser):
    eq_map = _resolve_equipment_map(db)
    components = [_attach_inventory(c, eq_map) for c in COMPONENT_CATALOG]
    comp_by_code = {c["code"]: c for c in components}
    templates = []
    for tpl in LAB_TEMPLATES:
        all_codes = [
            tpl["controller_code"],
            *tpl["sensor_codes"],
            *tpl["actuator_codes"],
            *tpl["instrument_codes"],
        ]
        kit = [comp_by_code[c] for c in all_codes if c in comp_by_code]
        templates.append({**tpl, "kit": kit})
    return {"templates": templates, "components": components}


@router.post("/simulate")
def simulate(body: SimulateRequest, db: Db, user: CurrentUser):
    _check_sim_rate_limit(str(user.id))
    result = run_simulation(body.model_dump())
    eq_map = _resolve_equipment_map(db)
    result["resolved_kit"] = [
        {
            "catalog_code": code,
            "equipment_id": str(eq_map[code].id) if code in eq_map else None,
            "code": eq_map[code].code if code in eq_map else code,
            "name": eq_map[code].name if code in eq_map else code,
            "quantity_available": eq_map[code].quantity_available if code in eq_map else 0,
            "asset_value": str(eq_map[code].price) if code in eq_map else None,
        }
        for code in result["equipment_codes"]
    ]
    return result


@router.get("/experiments")
def list_experiments(
    db: Db,
    user: CurrentUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=50),
):
    query = _scoped_experiments(user)
    eq_map = _resolve_equipment_map(db)
    items = db.scalars(
        query.order_by(IoTExperiment.created_at.desc(), IoTExperiment.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return {
        "items": [_present_experiment(db, exp, eq_map) for exp in items],
        "total": db.scalar(select(func.count()).select_from(query.subquery())),
        "page": page,
        "page_size": page_size,
    }


@router.post("/experiments", status_code=201)
def create_experiment(body: ExperimentCreate, db: Db, user: CurrentUser):
    _check_sim_rate_limit(str(user.id))
    if body.linked_loan_id is not None:
        borrowing.get_loan(db, body.linked_loan_id, user)
    payload = body.model_dump()
    sim = run_simulation(payload)
    config_snapshot = {
        k: payload[k]
        for k in (
            "template_key",
            "controller_code",
            "sensor_codes",
            "actuator_codes",
            "instrument_codes",
            "algorithm",
            "compare_algorithm",
            "samples",
            "window_size",
            "kalman_q",
            "kalman_r",
            "threshold",
            "hysteresis",
            "noise_std",
            "spike_prob",
            "seed",
            "language",
        )
    }
    config_snapshot["controller_code"] = sim["controller_code"]
    exp = IoTExperiment(
        code=f"EXP-{uuid4().hex[:8].upper()}",
        owner_id=user.id,
        title=body.title.strip(),
        template_key=body.template_key,
        controller_code=sim["controller_code"],
        algorithm=body.algorithm,
        compare_algorithm=body.compare_algorithm,
        config_json=config_snapshot,
        metrics_json=sim["metrics"],
        equipment_codes=sim["equipment_codes"],
        generated_language=sim["generated_language"],
        generated_code=sim["generated_code"],
        notes=body.notes.strip() if body.notes else None,
        linked_loan_id=body.linked_loan_id,
    )
    db.add(exp)
    db.flush()
    record(
        db,
        user,
        "iot_experiment",
        exp.id,
        "IoTExperimentCreated",
        after={
            "code": exp.code,
            "template_key": exp.template_key,
            "algorithm": exp.algorithm,
            "filtered_rmse": sim["metrics"]["filtered_rmse"],
            "noise_reduction_pct": sim["metrics"]["noise_reduction_pct"],
        },
    )
    return _present_experiment(db, exp)


@router.get("/experiments/{experiment_id}")
def get_experiment(experiment_id: UUID, db: Db, user: CurrentUser):
    exp = db.scalar(_scoped_experiments(user).where(IoTExperiment.id == experiment_id))
    if not exp:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy nhật ký thí nghiệm")
    return _present_experiment(db, exp)


@router.delete("/experiments/{experiment_id}", status_code=204)
def delete_experiment(experiment_id: UUID, db: Db, user: CurrentUser):
    exp = db.scalar(_scoped_experiments(user).where(IoTExperiment.id == experiment_id))
    if not exp:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy nhật ký thí nghiệm")
    record(
        db,
        user,
        "iot_experiment",
        exp.id,
        "IoTExperimentDeleted",
        before={"code": exp.code, "title": exp.title, "algorithm": exp.algorithm},
    )
    db.delete(exp)
    db.flush()
