from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.models.project import Project
from app.models.project_access import ProjectAccess
from app.models.project_scene import ProjectScene
from app.models.user_config import UserConfig
from app.core.permissions import editor_role_header, require_project_role
from app.db.session import get_db
from app.schemas.common import ApiResponse, Pagination
from app.schemas.project import (
    ProjectCreate,
    ProjectExport,
    ProjectPermissionAssign,
    ProjectPermissionRead,
    ProjectScenePayload,
    ProjectRead,
    ProjectUpdate,
)
from app.services.crud import create_entity, delete_entity, get_entity, list_entities, update_entity
from app.services.project_import import normalize_project_import_payload

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("", response_model=ApiResponse[dict])
def list_projects(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    items, total = list_entities(db, Project, page, page_size)
    payload = {
        "items": [ProjectRead.model_validate(item).model_dump() for item in items],
        "pagination": Pagination(page=page, page_size=page_size, total=total).model_dump(),
    }
    return ApiResponse(data=payload)


@router.get("/{project_id}", response_model=ApiResponse[ProjectRead])
def get_project(project_id: int, db: Session = Depends(get_db)):
    project = get_entity(db, Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")
    return ApiResponse(data=ProjectRead.model_validate(project))


@router.post("", response_model=ApiResponse[ProjectRead])
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)):
    project = create_entity(db, Project, payload.model_dump())
    return ApiResponse(message="项目创建成功", data=ProjectRead.model_validate(project))


@router.post("/import", response_model=ApiResponse[ProjectRead])
def import_project(payload: dict[str, Any], db: Session = Depends(get_db)):
    normalized = normalize_project_import_payload(payload)
    project = create_entity(db, Project, normalized.model_dump())
    return ApiResponse(message="项目导入成功", data=ProjectRead.model_validate(project))


@router.put("/{project_id}", response_model=ApiResponse[ProjectRead])
def update_project(
    project_id: int,
    payload: ProjectUpdate,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    require_project_role(project_id, "editor", db, x_user_config_id)
    project = get_entity(db, Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")
    updated = update_entity(db, project, payload.model_dump(exclude_none=True))
    return ApiResponse(message="项目更新成功", data=ProjectRead.model_validate(updated))


@router.delete("/{project_id}", response_model=ApiResponse[None])
def remove_project(
    project_id: int,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    require_project_role(project_id, "owner", db, x_user_config_id)
    project = get_entity(db, Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")
    delete_entity(db, project)
    return ApiResponse(message="项目删除成功", data=None)


@router.get("/{project_id}/export", response_model=ApiResponse[ProjectExport])
def export_project(project_id: int, db: Session = Depends(get_db)):
    project = get_entity(db, Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")
    return ApiResponse(
        data=ProjectExport(
            project=ProjectRead.model_validate(project),
            exported_at=datetime.now(timezone.utc),
        )
    )


@router.get("/{project_id}/permissions", response_model=ApiResponse[list[ProjectPermissionRead]])
def list_project_permissions(project_id: int, db: Session = Depends(get_db)):
    project = get_entity(db, Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")
    rows = (
        db.execute(select(ProjectAccess).where(ProjectAccess.project_id == project_id))
        .scalars()
        .all()
    )
    return ApiResponse(data=[ProjectPermissionRead.model_validate(row) for row in rows])


@router.post("/{project_id}/permissions", response_model=ApiResponse[ProjectPermissionRead])
def assign_project_permission(
    project_id: int,
    payload: ProjectPermissionAssign,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    require_project_role(project_id, "owner", db, x_user_config_id)
    project = get_entity(db, Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")
    user_config = get_entity(db, UserConfig, payload.user_config_id)
    if not user_config:
        raise HTTPException(status_code=404, detail="用户配置不存在")

    existing = (
        db.execute(
            select(ProjectAccess).where(
                and_(
                    ProjectAccess.project_id == project_id,
                    ProjectAccess.user_config_id == payload.user_config_id,
                )
            )
        )
        .scalars()
        .first()
    )
    if existing:
        existing.role = payload.role
        db.commit()
        db.refresh(existing)
        return ApiResponse(message="权限已更新", data=ProjectPermissionRead.model_validate(existing))

    item = create_entity(
        db,
        ProjectAccess,
        {
            "project_id": project_id,
            "user_config_id": payload.user_config_id,
            "role": payload.role,
        },
    )
    return ApiResponse(message="权限已分配", data=ProjectPermissionRead.model_validate(item))


@router.get("/{project_id}/scene", response_model=ApiResponse[ProjectScenePayload])
def get_project_scene(project_id: int, db: Session = Depends(get_db)):
    project = get_entity(db, Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")
    scene = (
        db.execute(select(ProjectScene).where(ProjectScene.project_id == project_id))
        .scalars()
        .first()
    )
    if not scene:
        return ApiResponse(data=ProjectScenePayload(unit="mm", objects=[]))
    return ApiResponse(data=ProjectScenePayload.model_validate(scene.scene_json))


@router.put("/{project_id}/scene", response_model=ApiResponse[ProjectScenePayload])
def save_project_scene(
    project_id: int,
    payload: ProjectScenePayload,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    require_project_role(project_id, "editor", db, x_user_config_id)
    project = get_entity(db, Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")
    scene = (
        db.execute(select(ProjectScene).where(ProjectScene.project_id == project_id))
        .scalars()
        .first()
    )
    if scene:
        scene.scene_json = payload.model_dump()
        db.commit()
        db.refresh(scene)
    else:
        scene = create_entity(
            db,
            ProjectScene,
            {"project_id": project_id, "scene_json": payload.model_dump()},
        )
    return ApiResponse(message="场景保存成功", data=ProjectScenePayload.model_validate(scene.scene_json))
