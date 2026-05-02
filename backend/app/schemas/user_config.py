from datetime import datetime

from pydantic import BaseModel, Field


class UserConfigBase(BaseModel):
    username: str = Field(..., min_length=1, max_length=80)
    preferences: dict = Field(default_factory=dict)
    license_tier: str = Field(default="community", max_length=50)
    cloud_sync_enabled: bool = False


class UserConfigCreate(UserConfigBase):
    pass


class UserConfigUpdate(BaseModel):
    preferences: dict | None = None
    license_tier: str | None = Field(default=None, max_length=50)
    cloud_sync_enabled: bool | None = None


class UserConfigRead(UserConfigBase):
    id: int
    created_at: datetime

    model_config = {"from_attributes": True}
