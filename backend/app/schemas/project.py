from datetime import datetime

from pydantic import BaseModel, Field


class ProjectBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    target_platform: str = Field(default="generic", max_length=50)


class ProjectCreate(ProjectBase):
    pass


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    target_platform: str | None = Field(default=None, max_length=50)


class ProjectRead(ProjectBase):
    id: int
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ProjectExport(BaseModel):
    project: ProjectRead
    exported_at: datetime
    schema_version: str = "1.0"


class ProjectImport(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    target_platform: str = Field(default="generic", max_length=50)


class ProjectPermissionAssign(BaseModel):
    user_config_id: int
    role: str = Field(default="viewer", pattern="^(viewer|editor|owner)$")


class ProjectPermissionRead(BaseModel):
    id: int
    project_id: int
    user_config_id: int
    role: str

    model_config = {"from_attributes": True}


class SceneObjectAssetRef(BaseModel):
    kind: str = Field(..., pattern="^(part|device|plugin)$")
    id: int


class SceneObjectAnchor(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    position: list[float] = Field(default_factory=lambda: [0, 0, 0], min_length=3, max_length=3)
    rotation: list[float] = Field(default_factory=lambda: [0, 0, 0], min_length=3, max_length=3)


class SceneObjectMount(BaseModel):
    parent_id: str
    parent_anchor: str = Field(default="origin", min_length=1, max_length=64)
    self_anchor: str = Field(default="origin", min_length=1, max_length=64)
    offset_pos: list[float] = Field(default_factory=lambda: [0, 0, 0], min_length=3, max_length=3)
    offset_rot: list[float] = Field(default_factory=lambda: [0, 0, 0], min_length=3, max_length=3)


class SceneObjectPayload(BaseModel):
    id: str
    name: str
    source_data: str
    position: list[float] = Field(default_factory=lambda: [0, 0, 0], min_length=3, max_length=3)
    rotation: list[float] = Field(default_factory=lambda: [0, 0, 0], min_length=3, max_length=3)
    scale: list[float] = Field(default_factory=lambda: [1, 1, 1], min_length=3, max_length=3)
    asset_ref: SceneObjectAssetRef | None = None
    parent_id: str | None = None
    anchors: list[SceneObjectAnchor] = Field(default_factory=list)
    mount: SceneObjectMount | None = None
    meta: dict = Field(default_factory=dict)


class ProjectScenePayload(BaseModel):
    unit: str = Field(default="mm", pattern="^(mm)$")
    objects: list[SceneObjectPayload] = Field(default_factory=list)
