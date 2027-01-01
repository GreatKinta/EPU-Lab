import logging
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.core.config import get_settings
from app.core.db import engine
from app.core.errors import AppError
from app.lab import router as lab_router
from app.modules.ai.router import router as ai_router
from app.modules.audit.service import reset_current_request, set_current_request
from app.modules.borrowing.router import router as borrowing_router
from app.modules.contact.router import router as contact_router
from app.modules.e2ee.router import router as e2ee_router
from app.modules.identity.router import router as identity_router
from app.modules.inventory.router import router as inventory_router
from app.modules.reporting.router import router as reporting_router

settings = get_settings()
_is_dev = settings.app_env == "development"
app = FastAPI(
    title="EPU Lab API",
    version="0.2.0",
    docs_url="/docs" if _is_dev else None,
    redoc_url="/redoc" if _is_dev else None,
    openapi_url="/openapi.json" if _is_dev else None,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=[
        "Authorization",
        "Content-Type",
        "X-CSRF-Token",
        "X-Requested-With",
        "X-Lab-Role",
    ],
)


@app.middleware("http")
async def request_id(request: Request, call_next):
    req_token = set_current_request(request)
    try:
        response = await call_next(request)
    finally:
        reset_current_request(req_token)
    response.headers["X-Request-ID"] = str(uuid4())
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.exception_handler(AppError)
async def app_error(request, exc):
    return JSONResponse(
        status_code=exc.status,
        content={"code": exc.code, "message": exc.message, "details": exc.details},
    )


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    return JSONResponse(
        status_code=422,
        content={
            "code": "VALIDATION_ERROR",
            "message": "Dữ liệu không hợp lệ",
            "details": [
                {"field": ".".join(str(x) for x in e["loc"]), "message": e["msg"]}
                for e in exc.errors()
            ],
        },
    )


@app.exception_handler(IntegrityError)
async def conflict_error(request, exc):
    return JSONResponse(
        status_code=409,
        content={"code": "CONFLICT", "message": "Dữ liệu trùng hoặc vi phạm ràng buộc"},
    )


@app.exception_handler(SQLAlchemyError)
async def database_error(request, exc):
    logging.getLogger(__name__).error("Database operation failed: %s", type(exc).__name__)
    return JSONResponse(
        status_code=503,
        content={
            "code": "DATABASE_UNAVAILABLE",
            "message": "Cơ sở dữ liệu tạm thời không sẵn sàng",
        },
    )


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    logging.getLogger(__name__).exception(
        "Unhandled error on %s %s", request.method, request.url.path
    )
    return JSONResponse(
        status_code=500,
        content={
            "code": "INTERNAL_ERROR",
            "message": "Đã xảy ra lỗi hệ thống nội bộ, vui lòng thử lại sau",
        },
    )


@app.get("/api/v1/health", tags=["system"])
def health():
    return {"status": "ok", "service": "labchain"}


@app.get("/api/v1/ready", tags=["system"])
def ready():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1 FROM alembic_version"))
        return {"status": "ready", "database": "ok"}
    except SQLAlchemyError:
        return JSONResponse(
            status_code=503,
            content={"code": "NOT_READY", "message": "Database or migration unavailable"},
        )


app.include_router(lab_router, prefix="/api/v1")
app.include_router(identity_router, prefix="/api/v1")
app.include_router(inventory_router, prefix="/api/v1")
app.include_router(borrowing_router, prefix="/api/v1")
app.include_router(reporting_router, prefix="/api/v1")
app.include_router(ai_router, prefix="/api/v1")
app.include_router(contact_router, prefix="/api/v1")
app.include_router(e2ee_router, prefix="/api/v1")
