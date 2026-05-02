from datetime import datetime

from pydantic import BaseModel, Field


class SimulationRunCreate(BaseModel):
    project_id: int
    fps: float = Field(default=60, ge=0)
    sensor_latency_ms: float = Field(default=5, ge=0)


class SimulationRunUpdate(BaseModel):
    status: str | None = Field(default=None, max_length=20)
    fps: float | None = Field(default=None, ge=0)
    sensor_latency_ms: float | None = Field(default=None, ge=0)
    metrics: dict | None = None
    logs: list | None = None


class SimulationRunRead(BaseModel):
    id: int
    project_id: int
    status: str
    fps: float
    sensor_latency_ms: float
    metrics: dict
    logs: list
    created_at: datetime

    model_config = {"from_attributes": True}
