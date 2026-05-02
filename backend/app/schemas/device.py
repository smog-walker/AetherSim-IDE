from datetime import datetime

from pydantic import BaseModel, Field


class DeviceProfileBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    platform: str = Field(..., min_length=1, max_length=50)
    protocol: str = Field(default="uart", max_length=50)
    pin_map: dict = Field(default_factory=dict)
    build_config: dict = Field(default_factory=dict)


class DeviceProfileCreate(DeviceProfileBase):
    pass


class DeviceProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    platform: str | None = Field(default=None, min_length=1, max_length=50)
    protocol: str | None = Field(default=None, max_length=50)
    pin_map: dict | None = None
    build_config: dict | None = None


class DeviceProfileRead(DeviceProfileBase):
    id: int
    created_at: datetime

    model_config = {"from_attributes": True}
