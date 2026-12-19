from collections import defaultdict, deque
from threading import Lock
from time import monotonic
from typing import Literal

from fastapi import APIRouter, File, Query, UploadFile
from starlette.concurrency import run_in_threadpool

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import CurrentUser, Db, Staff
from app.infrastructure.files.storage import read_upload, validate_image
from app.modules.ai.chatbot import chat_reply, llm_configured
from app.modules.ai.schemas import ChatRequest, ChatResponse, ScanResponse
from app.modules.ai.service import extract
from app.modules.ai.tools import quick_prompts_for
from app.modules.ai.vision import scan_equipment

router = APIRouter(prefix="/ai", tags=["ai"])
_chat_attempts: dict[str, deque[float]] = defaultdict(deque)
_scan_attempts: dict[str, deque[float]] = defaultdict(deque)
_chat_lock = Lock()
CHAT_RATE_LIMIT = 20
SCAN_RATE_LIMIT = 15
CHAT_WINDOW_SECONDS = 60.0


def _enforce_rate_limit(
    store: dict[str, deque[float]], user_id: str, limit: int, code: str, message: str
) -> None:
    now = monotonic()
    with _chat_lock:
        bucket = store[user_id]
        while bucket and now - bucket[0] > CHAT_WINDOW_SECONDS:
            bucket.popleft()
        if len(bucket) >= limit:
            raise AppError(429, code, message)
        bucket.append(now)


def _enforce_chat_rate_limit(user_id: str) -> None:
    _enforce_rate_limit(
        _chat_attempts,
        user_id,
        CHAT_RATE_LIMIT,
        "CHAT_RATE_LIMITED",
        "Bạn đang gửi câu hỏi quá nhanh. Vui lòng thử lại sau ít giây.",
    )


def _enforce_scan_rate_limit(user_id: str) -> None:
    _enforce_rate_limit(
        _scan_attempts,
        user_id,
        SCAN_RATE_LIMIT,
        "SCAN_RATE_LIMITED",
        "Bạn đang quét ảnh quá nhanh. Vui lòng thử lại sau ít giây.",
    )


@router.post("/ocr/equipment")
async def ocr_equipment(actor: Staff, file: UploadFile = File(...)):
    _enforce_scan_rate_limit(str(actor.id))
    image = validate_image(await read_upload(file), file.content_type)
    return await run_in_threadpool(extract, image)


@router.post("/scan/equipment", response_model=ScanResponse)
async def scan_equipment_endpoint(
    db: Db,
    user: CurrentUser,
    file: UploadFile = File(...),
    mode: Literal["auto", "vision", "barcode", "ocr"] = Query("auto"),
):
    _enforce_scan_rate_limit(str(user.id))
    image = validate_image(await read_upload(file), file.content_type)
    return await run_in_threadpool(scan_equipment, db, image, mode)


@router.get("/chat/status")
def chat_status(user: CurrentUser):
    settings = get_settings()
    return {
        "enabled": settings.ai_chat_enabled,
        "provider": settings.ai_provider,
        "model": settings.ai_model,
        "llm_configured": llm_configured(settings),
        "quick_prompts": quick_prompts_for(user),
    }


@router.post("/chat", response_model=ChatResponse)
async def chat(body: ChatRequest, db: Db, user: CurrentUser):
    settings = get_settings()
    if not settings.ai_chat_enabled:
        raise AppError(503, "AI_CHAT_DISABLED", "Trợ lý AI hiện đang tạm tắt.")
    _enforce_chat_rate_limit(str(user.id))
    return await run_in_threadpool(chat_reply, db, user, body)
