import base64
import json
import logging
import re
from io import BytesIO
from uuid import UUID

import httpx
from PIL import Image
from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.errors import AppError
from app.modules.ai.provider import call_gemini, call_openai_compatible, llm_configured
from app.modules.ai.schemas import (
    DetectedCode,
    ExistingEquipmentMatch,
    ScanResponse,
    ScanSuggestions,
)
from app.modules.ai.service import extract as ocr_extract
from app.modules.inventory.models import Equipment

logger = logging.getLogger(__name__)
UUID_RE = re.compile(
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
)
VALID_CODE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")


def sanitize_code(raw: str | None) -> str | None:
    if not raw or not isinstance(raw, str):
        return None
    cleaned = re.sub(r"\s+", "-", raw.strip())
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "", cleaned).strip("._-")
    if not cleaned:
        return None
    cleaned = cleaned[:80]
    return cleaned if VALID_CODE_RE.match(cleaned) else None


def decode_barcodes(image: Image.Image) -> list[DetectedCode]:
    """Decode QR codes and 1D barcodes using OpenCV if installed; safe no-op in minimal CI."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return []

    rgb = np.array(image.convert("RGB"))
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    enhanced = cv2.equalizeHist(gray)

    found: list[DetectedCode] = []
    seen: set[tuple[str, str]] = set()

    def _add(fmt: str, val: str):
        text = str(val or "").strip()
        if not text:
            return
        key = (fmt, text)
        if key not in seen:
            seen.add(key)
            found.append(DetectedCode(format=fmt, value=text))

    # 1. QR Code detection (try original BGR, then enhanced grayscale)
    try:
        qr = cv2.QRCodeDetector()
        for frame in (bgr, enhanced):
            ok, decoded_info, *_ = qr.detectAndDecodeMulti(frame)
            if ok and decoded_info:
                for val in decoded_info:
                    _add("QR_CODE", val)
                if found:
                    break
            single, *_ = qr.detectAndDecode(frame)
            if single:
                _add("QR_CODE", single)
                break
    except Exception:
        logger.debug("QR detection skipped due to OpenCV error", exc_info=True)

    # 2. 1D Barcode detection (EAN-13, EAN-8, UPC-A, UPC-E, Code128, etc.)
    try:
        if hasattr(cv2, "barcode") and hasattr(cv2.barcode, "BarcodeDetector"):
            bc = cv2.barcode.BarcodeDetector()
            for frame in (bgr, enhanced):
                res = bc.detectAndDecodeWithType(frame)
                if isinstance(res, tuple) and len(res) >= 3 and res[0]:
                    decoded_info, decoded_types = res[1], res[2]
                    for idx, val in enumerate(decoded_info or ()):
                        fmt = (
                            str(decoded_types[idx]).strip()
                            if decoded_types and idx < len(decoded_types) and decoded_types[idx]
                            else "BARCODE"
                        )
                        _add(fmt, val)
                    if any(x.format != "QR_CODE" for x in found):
                        break
    except Exception:
        logger.debug("Barcode detection skipped due to OpenCV error", exc_info=True)

    return found


def find_existing_equipment(
    db, detected_codes: list[DetectedCode], code_candidate: str | None = None
) -> ExistingEquipmentMatch | None:
    candidates: list[str] = [c.value for c in detected_codes]
    if code_candidate:
        candidates.append(code_candidate)

    for raw in candidates:
        value = raw.strip()
        if not value:
            continue
        # Check UUID match (e.g., QR linking to /equipment/<uuid> or raw ProductID)
        uuid_match = UUID_RE.search(value)
        if uuid_match:
            try:
                eq = db.scalar(
                    select(Equipment).where(
                        Equipment.id == UUID(uuid_match.group(0)),
                        Equipment.deleted_at.is_(None),
                    )
                )
                if eq:
                    return _to_match(eq)
            except ValueError:
                pass
        # Check exact case-insensitive equipment code match
        eq = db.scalar(
            select(Equipment).where(
                func.lower(Equipment.code) == value.lower(),
                Equipment.deleted_at.is_(None),
            )
        )
        if eq:
            return _to_match(eq)
    return None


def _to_match(eq: Equipment) -> ExistingEquipmentMatch:
    return ExistingEquipmentMatch(
        id=str(eq.id),
        code=eq.code,
        name=eq.name,
        product_type=eq.product_type,
        quantity_available=eq.quantity_available,
        quantity_total=eq.quantity_total,
        unit=eq.unit,
        price=str(eq.price),
        description=eq.description,
    )


def _encode_jpeg_b64(image: Image.Image) -> str:
    copy = image.convert("RGB")
    copy.thumbnail((1280, 1280))
    buf = BytesIO()
    copy.save(buf, format="JPEG", quality=85, optimize=True)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _vision_prompt(product_types: list[str], detected_codes: list[DetectedCode]) -> str:
    types_hint = ", ".join(product_types[:20]) if product_types else "Vi điều khiển, Cảm biến, Đo lường, Dụng cụ, Nguồn điện"
    codes_hint = (
        ", ".join(f"{c.format}: {c.value}" for c in detected_codes)
        if detected_codes
        else "Chưa phát hiện mã vạch/QR bằng OpenCV"
    )
    return (
        "Bạn là hệ thống AI Vision hỗ trợ nhập kho thiết bị phòng thí nghiệm điện tử / CNTT (EPU Lab).\n"
        "Hãy quan sát kỹ hình ảnh (có thể là ảnh sản phẩm/thiết bị vật lý thật, vỏ hộp, tem nhãn hoặc mã vạch) "
        "và trả về DUY NHẤT một đối tượng JSON hợp lệ theo đúng schema sau (không bọc markdown):\n"
        "{\n"
        '  "name": "Tên thiết bị rõ ràng bằng tiếng Việt hoặc tên kỹ thuật chuẩn (VD: Arduino Uno R3, Cảm biến siêu âm HC-SR04, Đồng hồ vạn năng số Fluke 117), tối đa 200 ký tự, null nếu ảnh không phải thiết bị",\n'
        '  "code_candidate": "Mã thiết bị gợi ý ngắn gọn chỉ gồm chữ, số, dấu . _ - (ưu tiên mã vạch/QR hoặc Model/S/N thấy trên ảnh; nếu là ảnh sản phẩm thật không có mã in sẵn có thể gợi ý mã model chuẩn như ARD-UNO-R3 hoặc HC-SR04), tối đa 80 ký tự, null nếu không rõ",\n'
        '  "product_type": "Phân loại phù hợp nhất (ưu tiên chọn trong danh sách hiện có của kho nếu khớp)",\n'
        '  "unit": "Đơn vị tính phù hợp bằng tiếng Việt thường (cái, bộ, chiếc, cuộn...)",\n'
        '  "description": "Tóm tắt thông số kỹ thuật thực tế & công dụng của thiết bị bằng tiếng Việt ngắn gọn (điện áp, giao tiếp, chức năng chính, lưu ý sử dụng phòng Lab)",\n'
        '  "raw_text": "Các chữ/ký hiệu/mã chính nhìn thấy trên ảnh (nếu có, chuỗi rỗng nếu ảnh chỉ có vật thể)",\n'
        '  "confidence": 0.0\n'
        "}\n"
        f"- Danh sách phân loại hiện có trong EPU Lab: {types_hint}\n"
        f"- Mã QR/Barcode đã giải mã từ ảnh: {codes_hint}\n"
        "- Nếu ảnh có chữ/mã vạch/QR rõ ràng, hãy ưu tiên đọc chính xác chữ/mã đó. "
        "Không bịa số serial ngẫu nhiên. Đặt confidence trong khoảng 0.0 đến 1.0."
    )


def _parse_json_payload(raw: str) -> dict:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        text = text[start : end + 1]
    data = json.loads(text)
    if not isinstance(data, dict):
        raise ValueError("Vision response is not a JSON object")
    return data


def _call_gemini_vision(
    settings, image: Image.Image, product_types: list[str], detected_codes: list[DetectedCode]
) -> tuple[dict, str]:
    b64 = _encode_jpeg_b64(image)
    prompt = _vision_prompt(product_types, detected_codes)
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": prompt},
                    {"inlineData": {"mimeType": "image/jpeg", "data": b64}},
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0.2,
            "maxOutputTokens": 700,
            "responseMimeType": "application/json",
        },
    }
    text, model = call_gemini(settings, payload)
    return _parse_json_payload(text), f"Gemini Vision ({model})"


def _call_openai_vision(
    settings, image: Image.Image, product_types: list[str], detected_codes: list[DetectedCode]
) -> tuple[dict, str]:
    b64 = _encode_jpeg_b64(image)
    prompt = _vision_prompt(product_types, detected_codes)
    payload = {
        "model": settings.ai_model,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                ],
            }
        ],
        "temperature": 0.2,
        "max_tokens": 700,
    }
    text, model = call_openai_compatible(settings, payload)
    return _parse_json_payload(text), f"AI Vision ({model})"


def _first_valid_barcode(detected_codes: list[DetectedCode]) -> str | None:
    for item in detected_codes:
        if not UUID_RE.search(item.value):
            code = sanitize_code(item.value)
            if code:
                return code
    return None


def _run_ocr_fallback(
    db, image: Image.Image, detected_codes: list[DetectedCode], reason: str | None = None
) -> ScanResponse:
    try:
        ocr = ocr_extract(image)
        sug = ocr["suggestions"]
        code = _first_valid_barcode(detected_codes) or sanitize_code(sug.get("code_candidate"))
        existing = find_existing_equipment(db, detected_codes, code)
        warning = (
            f"{reason} Đã chuyển sang đọc chữ cục bộ (EasyOCR). Kiểm tra lại trước khi lưu."
            if reason
            else ocr["warning"]
        )
        return ScanResponse(
            engine=ocr["engine"] + (" + OpenCV Barcode/QR" if detected_codes else ""),
            mode_used="ocr",
            raw_text=ocr["raw_text"],
            confidence=ocr["confidence"],
            detected_codes=detected_codes,
            existing_match=existing,
            suggestions=ScanSuggestions(
                name=existing.name if existing and not sug.get("name") else sug.get("name"),
                code_candidate=existing.code if existing else code,
                product_type=existing.product_type if existing else None,
                unit=existing.unit if existing else None,
                description=sug.get("description") or (existing.description if existing else None),
            ),
            requires_confirmation=True,
            warning=warning,
        )
    except AppError:
        existing = find_existing_equipment(db, detected_codes)
        code = existing.code if existing else _first_valid_barcode(detected_codes)
        if existing or detected_codes:
            return ScanResponse(
                engine="OpenCV Barcode/QR",
                mode_used="fallback",
                raw_text="\n".join(f"{c.format}: {c.value}" for c in detected_codes),
                confidence=1.0 if detected_codes else None,
                detected_codes=detected_codes,
                existing_match=existing,
                suggestions=ScanSuggestions(
                    name=existing.name if existing else None,
                    code_candidate=code,
                    product_type=existing.product_type if existing else None,
                    unit=existing.unit if existing else None,
                    description=existing.description if existing else None,
                ),
                requires_confirmation=True,
                warning=(
                    f"{reason} Đã giữ lại kết quả giải mã mã vạch/QR."
                    if reason
                    else "Đã giải mã mã vạch/QR. Kiểm tra và bổ sung thông tin trước khi lưu."
                ),
            )
        raise


def scan_equipment(db, image: Image.Image, mode: str = "auto") -> ScanResponse:
    settings = get_settings()
    detected_codes = decode_barcodes(image) if mode != "ocr" else []

    # 1. Barcode / QR-only fast mode
    if mode == "barcode":
        existing = find_existing_equipment(db, detected_codes)
        code = existing.code if existing else _first_valid_barcode(detected_codes)
        raw_text = "\n".join(f"{c.format}: {c.value}" for c in detected_codes)
        if existing:
            warning = f"Đã khớp thiết bị có sẵn trong kho ({existing.code} · còn {existing.quantity_available}/{existing.quantity_total} {existing.unit})."
        elif detected_codes:
            warning = "Đã giải mã mã vạch/QR. Mã chưa có trong kho — bạn có thể điền thêm thông số hoặc quét ở chế độ AI Vision."
        else:
            warning = "Không phát hiện mã vạch hoặc mã QR rõ nét trong ảnh. Thử đưa mã gần hơn hoặc chuyển sang chế độ Tự động (AI Vision)."
        return ScanResponse(
            engine="OpenCV Barcode/QR",
            mode_used="barcode",
            raw_text=raw_text,
            confidence=1.0 if detected_codes else None,
            detected_codes=detected_codes,
            existing_match=existing,
            suggestions=ScanSuggestions(
                name=existing.name if existing else None,
                code_candidate=code,
                product_type=existing.product_type if existing else None,
                unit=existing.unit if existing else None,
                description=existing.description if existing else None,
            ),
            requires_confirmation=True,
            warning=warning,
        )

    # 2. Pure OCR mode
    if mode == "ocr":
        return _run_ocr_fallback(db, image, [])

    # 3. Auto / Vision mode: Gemini Vision (or OpenAI-compatible Vision) + EasyOCR fallback
    if llm_configured(settings):
        product_types = list(
            db.scalars(
                select(Equipment.product_type)
                .where(Equipment.deleted_at.is_(None))
                .distinct()
                .order_by(Equipment.product_type.asc())
            )
        )
        try:
            if settings.ai_provider == "gemini":
                data, engine = _call_gemini_vision(settings, image, product_types, detected_codes)
            else:
                data, engine = _call_openai_vision(settings, image, product_types, detected_codes)

            code = _first_valid_barcode(detected_codes) or sanitize_code(
                data.get("code_candidate")
            )
            existing = find_existing_equipment(db, detected_codes, code)
            name = str(data.get("name") or "").strip()[:200] or (
                existing.name if existing else None
            )
            product_type = str(data.get("product_type") or "").strip()[:100] or (
                existing.product_type if existing else None
            )
            unit = str(data.get("unit") or "").strip()[:30] or (
                existing.unit if existing else None
            )
            description = str(data.get("description") or "").strip()[:10000] or (
                existing.description if existing else None
            )
            raw_text = str(data.get("raw_text") or "").strip()
            if detected_codes:
                code_lines = "\n".join(f"{c.format}: {c.value}" for c in detected_codes)
                raw_text = f"{code_lines}\n{raw_text}".strip()
            conf_raw = data.get("confidence")
            try:
                confidence = max(0.0, min(1.0, round(float(conf_raw), 4))) if conf_raw is not None else None
            except (TypeError, ValueError):
                confidence = None

            warning = (
                f"Mã khớp với thiết bị đang có trong kho ({existing.code}). Kiểm tra trước khi lưu để tránh tạo trùng."
                if existing
                else "Gợi ý thông số được tạo bằng AI Vision. Vui lòng kiểm tra và chỉnh sửa trước khi lưu."
            )
            return ScanResponse(
                engine=engine + (" + OpenCV Barcode/QR" if detected_codes else ""),
                mode_used="vision",
                raw_text=raw_text,
                confidence=confidence,
                detected_codes=detected_codes,
                existing_match=existing,
                suggestions=ScanSuggestions(
                    name=name,
                    code_candidate=existing.code if existing else code,
                    product_type=product_type,
                    unit=unit,
                    description=description,
                ),
                requires_confirmation=True,
                warning=warning,
            )
        except httpx.TimeoutException:
            logger.warning("AI Vision upstream timeout; falling back to EasyOCR")
            return _run_ocr_fallback(
                db, image, detected_codes, "Kết nối AI Vision bị quá thời gian."
            )
        except Exception as exc:
            logger.warning("AI Vision failed (%s); falling back to EasyOCR", type(exc).__name__)
            return _run_ocr_fallback(db, image, detected_codes, f"AI Vision tạm gián đoạn ({exc}).")

    # LLM not configured -> fallback cleanly to EasyOCR + OpenCV Barcode/QR
    return _run_ocr_fallback(db, image, detected_codes)
