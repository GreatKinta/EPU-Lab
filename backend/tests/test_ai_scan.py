"""Tests for Smart Equipment Scanner: Gemini Vision, OpenCV QR/Barcode, DB match & EasyOCR fallback."""

from io import BytesIO

import httpx
import pytest
from PIL import Image
from sqlalchemy import func, select
from test_inventory import create

from app.core.config import get_settings
from app.modules.ai import provider, vision
from app.modules.ai import router as ai_router
from app.modules.ai import service as ocr_service
from app.modules.ai.schemas import DetectedCode
from app.modules.inventory.models import Equipment


def _png_bytes(color="white") -> bytes:
    buf = BytesIO()
    Image.new("RGB", (180, 120), color).save(buf, "PNG")
    return buf.getvalue()


@pytest.fixture(autouse=True)
def reset_scan_state(monkeypatch):
    ai_router._scan_attempts.clear()
    provider.reset_cooldowns()
    monkeypatch.setenv("AI_API_KEY", "")
    monkeypatch.setenv("AI_FALLBACK_API_KEYS", "")
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("AI_BASE_URL", "")
    get_settings.cache_clear()
    yield
    ai_router._scan_attempts.clear()
    provider.reset_cooldowns()
    get_settings.cache_clear()


def test_scan_requires_auth_staff_role_and_validates_image(client, accounts):
    assert (
        client.post(
            "/api/v1/ai/scan/equipment",
            files={"file": ("a.png", _png_bytes(), "image/png")},
        ).status_code
        == 401
    )
    # Students are not allowed to use equipment image/barcode scanning (staff/admin only)
    assert (
        client.post(
            "/api/v1/ai/scan/equipment",
            files={"file": ("a.png", _png_bytes(), "image/png")},
            headers=accounts["student"],
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/ai/scan/equipment",
            files={"file": ("bad.png", b"not-an-image", "image/png")},
            headers=accounts["staff"],
        ).status_code
        == 422
    )


def test_barcode_mode_matches_existing_equipment_by_code_and_uuid(client, accounts, monkeypatch):
    eq = create(
        client,
        accounts,
        code="SCAN-QR-01",
        name="Cảm biến siêu âm HC-SR04",
        product_type="Cảm biến",
        quantity_total=5,
    )

    # 1. Match by equipment code decoded from barcode/QR (staff/admin)
    monkeypatch.setattr(
        vision,
        "decode_barcodes",
        lambda img: [DetectedCode(format="QR_CODE", value="scan-qr-01")],
    )
    res = client.post(
        "/api/v1/ai/scan/equipment?mode=barcode",
        files={"file": ("qr.png", _png_bytes(), "image/png")},
        headers=accounts["staff"],
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["mode_used"] == "barcode"
    assert body["existing_match"]["id"] == eq["id"]
    assert body["existing_match"]["code"] == "SCAN-QR-01"
    assert body["suggestions"]["name"] == "Cảm biến siêu âm HC-SR04"
    assert body["requires_confirmation"] is True

    # 2. Match by EPU Lab equipment URL containing UUID
    monkeypatch.setattr(
        vision,
        "decode_barcodes",
        lambda img: [DetectedCode(format="QR_CODE", value=f"http://localhost:5173/equipment/{eq['id']}")],
    )
    res_url = client.post(
        "/api/v1/ai/scan/equipment?mode=barcode",
        files={"file": ("qr2.png", _png_bytes(), "image/png")},
        headers=accounts["staff"],
    )
    assert res_url.status_code == 200
    assert res_url.json()["existing_match"]["id"] == eq["id"]


def test_gemini_vision_returns_specs_without_autosave_and_falls_back_to_ocr(
    client, accounts, db, monkeypatch
):
    create(client, accounts, code="CAT-SEED", product_type="Vi điều khiển")
    monkeypatch.setenv("AI_API_KEY", "test-vision-key")
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("AI_MODEL", "gemini-flash-lite-latest")
    get_settings.cache_clear()
    monkeypatch.setattr(vision, "decode_barcodes", lambda img: [])

    captured = {}

    class FakeVisionClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, headers=None, json=None):
            captured["headers"] = headers
            captured["parts"] = json["contents"][0]["parts"]
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "text": (
                                            '{"name":"Arduino Uno R3","code_candidate":"ARD-UNO-R3",'
                                            '"product_type":"Vi điều khiển","unit":"cái",'
                                            '"description":"Bo mạch vi điều khiển ATmega328P 5V, 14 chân Digital I/O.",'
                                            '"raw_text":"UNO R3","confidence":0.94}'
                                        )
                                    }
                                ]
                            }
                        }
                    ]
                },
            )

    monkeypatch.setattr(httpx, "Client", FakeVisionClient)
    before_count = db.scalar(select(func.count()).select_from(Equipment))

    res = client.post(
        "/api/v1/ai/scan/equipment?mode=auto",
        files={"file": ("board.png", _png_bytes("teal"), "image/png")},
        headers=accounts["staff"],
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["mode_used"] == "vision"
    assert body["suggestions"]["name"] == "Arduino Uno R3"
    assert body["suggestions"]["code_candidate"] == "ARD-UNO-R3"
    assert body["suggestions"]["product_type"] == "Vi điều khiển"
    assert body["suggestions"]["unit"] == "cái"
    assert "ATmega328P" in body["suggestions"]["description"]
    assert body["requires_confirmation"] is True
    assert captured["headers"]["x-goog-api-key"] == "test-vision-key"
    assert any("inlineData" in p for p in captured["parts"])
    # Verify NO automatic DB write occurred
    assert db.scalar(select(func.count()).select_from(Equipment)) == before_count

    # Upstream 429 quota error -> graceful fallback to EasyOCR
    class FakeQuotaClient(FakeVisionClient):
        def post(self, url, headers=None, json=None):
            return httpx.Response(429, json={"error": {"message": "Quota exceeded"}})

    monkeypatch.setattr(httpx, "Client", FakeQuotaClient)
    monkeypatch.setattr(get_settings(), "ocr_enabled", True)
    monkeypatch.setattr(
        ocr_service,
        "recognize",
        lambda image: [
            {"text": "Đồng hồ Fluke 117", "confidence": 0.91},
            {"text": "Model: FLK-117", "confidence": 0.89},
        ],
    )
    fb = client.post(
        "/api/v1/ai/scan/equipment?mode=auto",
        files={"file": ("label.png", _png_bytes(), "image/png")},
        headers=accounts["staff"],
    )
    assert fb.status_code == 200, fb.text
    fb_body = fb.json()
    assert fb_body["mode_used"] == "ocr"
    assert fb_body["suggestions"]["code_candidate"] == "FLK-117"
    assert "EasyOCR" in fb_body["warning"]


def test_scan_rate_limit(client, accounts, monkeypatch):
    monkeypatch.setattr(vision, "decode_barcodes", lambda img: [])
    monkeypatch.setattr(ai_router, "SCAN_RATE_LIMIT", 2)
    ai_router._scan_attempts.clear()
    for _ in range(2):
        assert (
            client.post(
                "/api/v1/ai/scan/equipment?mode=barcode",
                files={"file": ("a.png", _png_bytes(), "image/png")},
                headers=accounts["staff"],
            ).status_code
            == 200
        )
    limited = client.post(
        "/api/v1/ai/scan/equipment?mode=barcode",
        files={"file": ("a.png", _png_bytes(), "image/png")},
        headers=accounts["staff"],
    )
    assert limited.status_code == 429 and limited.json()["code"] == "SCAN_RATE_LIMITED"


def test_vision_instant_key_failover_on_429(client, accounts, monkeypatch):
    monkeypatch.setenv("AI_API_KEY", "vision-key-1-429")
    monkeypatch.setenv("AI_FALLBACK_API_KEYS", "vision-key-2-ok")
    monkeypatch.setenv("AI_MODEL", "gemini-3.1-flash-lite")
    get_settings.cache_clear()
    monkeypatch.setattr(vision, "decode_barcodes", lambda img: [])

    seen_keys: list[str] = []

    class FakeVisionFailover:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, headers=None, json=None):
            key = headers["x-goog-api-key"]
            seen_keys.append(key)
            if key == "vision-key-1-429":
                return httpx.Response(429, json={"error": {"message": "Rate limit"}})
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "text": (
                                            '{"name":"Laptop Dell","code_candidate":"DELL-LAT",'
                                            '"product_type":"Tin học","unit":"chiếc",'
                                            '"description":"Laptop Dell phòng Lab","raw_text":"DELL","confidence":0.95}'
                                        )
                                    }
                                ]
                            }
                        }
                    ]
                },
            )

    monkeypatch.setattr(httpx, "Client", FakeVisionFailover)
    res = client.post(
        "/api/v1/ai/scan/equipment?mode=auto",
        files={"file": ("laptop.png", _png_bytes(), "image/png")},
        headers=accounts["staff"],
    )
    assert res.status_code == 200, res.text
    assert res.json()["mode_used"] == "vision"
    assert res.json()["suggestions"]["name"] == "Laptop Dell"
    assert seen_keys == ["vision-key-1-429", "vision-key-2-ok"]
