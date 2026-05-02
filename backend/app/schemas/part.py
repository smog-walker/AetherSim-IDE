from datetime import datetime

from pydantic import BaseModel, Field


class PartBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: str = Field(default="generic", max_length=50)
    model_path: str | None = Field(default=None, max_length=255)
    mass: float = Field(default=1.0, ge=0)
    physics: dict = Field(default_factory=dict)


class PartCreate(PartBase):
    pass


class PartUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    category: str | None = Field(default=None, max_length=50)
    model_path: str | None = Field(default=None, max_length=255)
    mass: float | None = Field(default=None, ge=0)
    physics: dict | None = None


class PartRead(PartBase):
    id: int
    created_at: datetime

    model_config = {"from_attributes": True}
