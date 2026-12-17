import logging
from threading import Lock
from time import monotonic

import httpx

logger = logging.getLogger(__name__)

_cooldown_lock = Lock()
_pair_cooldown: dict[tuple[str, str], float] = {}
_key_cooldown: dict[str, float] = {}

CONGESTED_COOLDOWN_SECONDS = 60.0
AUTH_ERROR_COOLDOWN_SECONDS = 300.0


def reset_cooldowns() -> None:
    with _cooldown_lock:
        _pair_cooldown.clear()
        _key_cooldown.clear()


def _split_csv(raw: str | None) -> list[str]:
    if not raw:
        return []
    out: list[str] = []
    for part in raw.replace("\n", ",").split(","):
        cleaned = part.strip()
        if cleaned and cleaned not in out:
            out.append(cleaned)
    return out


def get_api_keys(settings) -> list[str]:
    keys: list[str] = []
    for item in _split_csv(getattr(settings, "ai_api_key", "")) + _split_csv(
        getattr(settings, "ai_fallback_api_keys", "")
    ):
        if item not in keys:
            keys.append(item)
    return keys


def get_gemini_models(settings) -> list[str]:
    models: list[str] = []
    primary = (getattr(settings, "ai_model", "") or "").strip()
    if primary:
        models.append(primary)
    if not (getattr(settings, "ai_base_url", "") or "").strip():
        for m in _split_csv(getattr(settings, "ai_fallback_models", "")):
            if m not in models:
                models.append(m)
    return models


def llm_configured(settings) -> bool:
    if settings.ai_provider == "gemini":
        return bool(get_api_keys(settings))
    return bool(get_api_keys(settings) or settings.ai_base_url.strip())


def _is_cooled_down(key: str, model: str, now: float) -> bool:
    with _cooldown_lock:
        return _key_cooldown.get(key, 0.0) > now or _pair_cooldown.get((key, model), 0.0) > now


def _mark_cooldown(key: str, model: str, seconds: float, whole_key: bool = False) -> None:
    until = monotonic() + seconds
    with _cooldown_lock:
        if whole_key:
            _key_cooldown[key] = max(_key_cooldown.get(key, 0.0), until)
        else:
            _pair_cooldown[(key, model)] = max(_pair_cooldown.get((key, model), 0.0), until)


def extract_gemini_text(payload: dict) -> str:
    candidates = payload.get("candidates") or []
    if not candidates:
        return ""
    parts = (candidates[0].get("content") or {}).get("parts") or []
    texts = [
        str(part.get("text", ""))
        for part in parts
        if part.get("text") and not part.get("thought")
    ]
    return "\n".join(texts).strip()


def call_gemini(settings, payload: dict) -> tuple[str, str]:
    """Call Gemini API with instant key failover first, then stable fallback models."""
    base = (
        settings.ai_base_url.rstrip("/")
        if settings.ai_base_url.strip()
        else "https://generativelanguage.googleapis.com/v1beta"
    )
    keys = get_api_keys(settings)
    models = get_gemini_models(settings)
    if not keys or not models:
        raise RuntimeError("Chưa cấu hình API key hoặc model Gemini")

    # Build ordered attempt list: for each model, try healthy keys first -> instant key switch!
    now = monotonic()
    ordered_pairs = [(model, key) for model in models for key in keys]
    healthy = [(m, k) for (m, k) in ordered_pairs if not _is_cooled_down(k, m, now)]
    cooled = [(m, k) for (m, k) in ordered_pairs if _is_cooled_down(k, m, now)]
    attempts = healthy + cooled

    per_try_timeout = min(settings.ai_timeout_seconds, 10.0)
    last_error = "Không nhận được phản hồi từ Gemini API"

    with httpx.Client(timeout=per_try_timeout) as client:
        for model, api_key in attempts:
            url = f"{base}/models/{model}:generateContent"
            try:
                resp = client.post(url, headers={"x-goog-api-key": api_key}, json=payload)
            except httpx.TimeoutException:
                _mark_cooldown(api_key, model, CONGESTED_COOLDOWN_SECONDS)
                last_error = f"Model {model} phản hồi quá thời gian"
                logger.warning("Gemini timeout on model=%s; failing over to next key/model", model)
                continue
            except httpx.HTTPError:
                _mark_cooldown(api_key, model, CONGESTED_COOLDOWN_SECONDS)
                last_error = f"Lỗi kết nối mạng tới Gemini ({model})"
                continue

            if resp.status_code == 200:
                text = extract_gemini_text(resp.json())
                if text:
                    return text, model
                last_error = f"Model {model} trả về nội dung trống"
                continue
            if resp.status_code == 429:
                _mark_cooldown(api_key, model, CONGESTED_COOLDOWN_SECONDS, whole_key=True)
                last_error = "Gemini API tạm hết hạn mức lượt gọi (HTTP 429)"
                logger.warning("Gemini HTTP 429 on model=%s; switching API key immediately", model)
                continue
            if resp.status_code in (401, 403):
                _mark_cooldown(api_key, model, AUTH_ERROR_COOLDOWN_SECONDS, whole_key=True)
                last_error = "API key Gemini không hợp lệ hoặc bị từ chối quyền"
                logger.warning("Gemini auth error HTTP %s; switching API key", resp.status_code)
                continue
            if resp.status_code in (404, 500, 502, 503, 504):
                _mark_cooldown(api_key, model, CONGESTED_COOLDOWN_SECONDS)
                last_error = f"Model {model} tạm thời không khả dụng (HTTP {resp.status_code})"
                logger.warning("Gemini HTTP %s on model=%s; failing over", resp.status_code, model)
                continue
            raise RuntimeError(f"Gemini API trả mã lỗi HTTP {resp.status_code}")

    raise RuntimeError(last_error)


def call_openai_compatible(settings, payload: dict) -> tuple[str, str]:
    base = (
        settings.ai_base_url.rstrip("/")
        if settings.ai_base_url.strip()
        else "https://api.openai.com/v1"
    )
    url = f"{base}/chat/completions"
    keys = get_api_keys(settings) or [""]
    now = monotonic()
    healthy = [k for k in keys if not _is_cooled_down(k, settings.ai_model, now)]
    cooled = [k for k in keys if _is_cooled_down(k, settings.ai_model, now)]
    attempts = healthy + cooled

    per_try_timeout = min(settings.ai_timeout_seconds, 15.0)
    last_error = "Không nhận được phản hồi từ AI API"

    with httpx.Client(timeout=per_try_timeout) as client:
        for api_key in attempts:
            headers = {"Content-Type": "application/json"}
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"
            try:
                resp = client.post(url, headers=headers, json=payload)
            except httpx.TimeoutException:
                _mark_cooldown(api_key, settings.ai_model, CONGESTED_COOLDOWN_SECONDS)
                last_error = "AI API phản hồi quá thời gian"
                continue
            if resp.status_code == 200:
                choices = resp.json().get("choices") or []
                text = (
                    str((choices[0].get("message") or {}).get("content") or "").strip()
                    if choices
                    else ""
                )
                if text:
                    return text, settings.ai_model
                last_error = "AI API trả về nội dung trống"
                continue
            if resp.status_code == 429:
                _mark_cooldown(api_key, settings.ai_model, CONGESTED_COOLDOWN_SECONDS, whole_key=True)
                last_error = "AI API tạm hết hạn mức lượt gọi (HTTP 429)"
                continue
            if resp.status_code in (401, 403):
                _mark_cooldown(api_key, settings.ai_model, AUTH_ERROR_COOLDOWN_SECONDS, whole_key=True)
                last_error = "API key không hợp lệ hoặc bị từ chối quyền"
                continue
            if resp.status_code in (500, 502, 503, 504):
                _mark_cooldown(api_key, settings.ai_model, CONGESTED_COOLDOWN_SECONDS)
                last_error = f"AI API tạm thời không khả dụng (HTTP {resp.status_code})"
                continue
            raise RuntimeError(f"AI API trả mã lỗi HTTP {resp.status_code}")

    raise RuntimeError(last_error)
