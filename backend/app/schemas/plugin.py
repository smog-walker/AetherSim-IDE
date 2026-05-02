from datetime import datetime

from pydantic import BaseModel, Field


class PluginBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    version: str = Field(default="0.1.0", max_length=50)
    plugin_type: str = Field(default="generic", max_length=50)
    enabled: bool = True
    capabilities: dict = Field(default_factory=dict)


class PluginCreate(PluginBase):
    pass


class PluginUpdate(BaseModel):
    version: str | None = Field(default=None, max_length=50)
    plugin_type: str | None = Field(default=None, max_length=50)
    enabled: bool | None = None
    capabilities: dict | None = None


class PluginRead(PluginBase):
    id: int
    created_at: datetime

    model_config = {"from_attributes": True}
