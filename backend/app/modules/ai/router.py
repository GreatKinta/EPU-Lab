from collections import defaultdict, deque
from threading import Lock
from time import monotonic

from fastapi import APIRouter, File, UploadFile
from starlette.concurrency import run_in_threadpool

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import CurrentUser, Db, Staff
from app.infrastructure.files.storage import read_upload, validate_image
from app.modules.ai.chatbot import chat_reply, llm_configured
from app.modules.ai.schemas import ChatRequest, ChatResponse
from app.modules.ai.service import extract
from app.modules.ai.tools import quick_prompts_for

router = APIRouter(prefix="/ai", tags=["ai"])
_chat_attempts: dict[str, deque[float]] = defaultdict(deque)
_chat_lock = Lock()
CHAT_RATE_LIMIT = 20
CHAT_WINDOW_SECONDS = 60.0


def _enforce_chat_rate_limit(user_id: str) -> None:
    now = monotonic()
    with _chat_lock:
        bucket = _chat_attempts[user_id]
        while bucket and now - bucket[0] > CHAT_WINDOW_SECONDS:
            bucket.popleft()
        if len(bucket) >= CHAT_RATE_LIMIT:
            raise AppError(
                429,
                "CHAT_RATE_LIMITED",
                "Bạn đang gửi câu hỏi quá nhanh. Vui lòng thử lại sau ít giây.",
            )
        bucket.append(now)


@router.post("/ocr/equipment")
async def ocr_equipment(actor: Staff, file: UploadFile = File(...)):
    image = validate_image(await read_upload(file), file.content_type)
    return await run_in_threadpool(extract, image)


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
