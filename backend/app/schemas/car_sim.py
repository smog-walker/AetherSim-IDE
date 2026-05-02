from datetime import datetime

from pydantic import BaseModel, Field


class CarSimStart(BaseModel):
    project_id: int
    openmv_code: str = Field(default="")
    stm32_code: str = Field(default="")
    dt_ms: int = Field(default=50, ge=10, le=200)
    target_x_mm: float = 1500
    target_y_mm: float = 0


class CarPose(BaseModel):
    x_mm: float
    y_mm: float
    heading_rad: float


class CarPwm(BaseModel):
    left: float
    right: float


class CarHistoryPoint(BaseModel):
    tick: int
    x_mm: float
    y_mm: float
    heading_rad: float
    left_pwm: float
    right_pwm: float
    distance_mm: float


class CarSimSessionRead(BaseModel):
    id: str
    project_id: int
    running: bool
    tick: int
    dt_ms: int
    target_x_mm: float
    target_y_mm: float
    pose: CarPose
    pwm: CarPwm
    openmv_error: str | None = None
    stm32_error: str | None = None
    logs: list[str]
    history: list[CarHistoryPoint]
    created_at: datetime


class CarSimStep(BaseModel):
    count: int = Field(default=1, ge=1, le=200)


class CarSimTarget(BaseModel):
    target_x_mm: float
    target_y_mm: float
