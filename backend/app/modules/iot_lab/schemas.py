from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.iot_lab.templates import COMPONENTS_BY_CODE, TEMPLATES_BY_KEY

FilterAlgorithm = Literal["NONE", "MOVING_AVERAGE", "MEDIAN", "KALMAN_1D"]
FirmwareLanguage = Literal["arduino_cpp", "micropython"]


class SimulateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    template_key: str = Field(min_length=2, max_length=64)
    controller_code: str | None = Field(default=None, max_length=64)
    sensor_codes: list[str] | None = Field(default=None, max_length=6)
    actuator_codes: list[str] | None = Field(default=None, max_length=6)
    instrument_codes: list[str] | None = Field(default=None, max_length=6)
    algorithm: FilterAlgorithm = "MOVING_AVERAGE"
    compare_algorithm: FilterAlgorithm | None = None
    samples: int = Field(default=80, ge=20, le=160)
    window_size: int = Field(default=5, ge=3, le=15)
    kalman_q: float = Field(default=0.08, ge=0.0001, le=50.0)
    kalman_r: float = Field(default=2.5, ge=0.0001, le=500.0)
    threshold: float = Field(default=35.0, ge=-1000.0, le=10000.0)
    hysteresis: float = Field(default=2.0, ge=0.0, le=500.0)
    noise_std: float = Field(default=2.0, ge=0.0, le=150.0)
    spike_prob: float = Field(default=0.06, ge=0.0, le=0.35)
    seed: int = Field(default=2026, ge=1, le=999999)
    language: FirmwareLanguage = "arduino_cpp"

    @field_validator("template_key")
    @classmethod
    def check_template(cls, value: str) -> str:
        if value not in TEMPLATES_BY_KEY:
            raise ValueError("Bài thí nghiệm IoT không tồn tại")
        return value

    @field_validator("controller_code")
    @classmethod
    def check_controller(cls, value: str | None) -> str | None:
        if value is not None:
            comp = COMPONENTS_BY_CODE.get(value)
            if not comp or comp["role"] != "controller":
                raise ValueError("Mã bộ vi điều khiển không hợp lệ")
        return value

    @field_validator("sensor_codes", "actuator_codes", "instrument_codes")
    @classmethod
    def check_component_codes(cls, value: list[str] | None) -> list[str] | None:
        if value is not None:
            for code in value:
                if code not in COMPONENTS_BY_CODE:
                    raise ValueError(f"Mã linh kiện ảo không hợp lệ: {code}")
        return value


class ExperimentCreate(SimulateRequest):
    title: str = Field(min_length=3, max_length=200)
    notes: str | None = Field(default=None, max_length=2000)
    linked_loan_id: UUID | None = None
