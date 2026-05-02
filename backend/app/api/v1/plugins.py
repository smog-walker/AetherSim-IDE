from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.plugin import PluginRecord
from app.schemas.common import ApiResponse, Pagination
from app.schemas.plugin import PluginCreate, PluginRead, PluginUpdate
from app.services.crud import create_entity, delete_entity, get_entity, list_entities, update_entity

router = APIRouter(prefix="/plugins", tags=["plugins"])


@router.get("", response_model=ApiResponse[dict])
def list_plugins(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    items, total = list_entities(db, PluginRecord, page, page_size)
    return ApiResponse(
        data={
            "items": [PluginRead.model_validate(item).model_dump() for item in items],
            "pagination": Pagination(page=page, page_size=page_size, total=total).model_dump(),
        }
    )


@router.post("", response_model=ApiResponse[PluginRead])
def create_plugin(payload: PluginCreate, db: Session = Depends(get_db)):
    plugin = create_entity(db, PluginRecord, payload.model_dump())
    return ApiResponse(message="插件创建成功", data=PluginRead.model_validate(plugin))


@router.put("/{plugin_id}", response_model=ApiResponse[PluginRead])
def update_plugin(plugin_id: int, payload: PluginUpdate, db: Session = Depends(get_db)):
    plugin = get_entity(db, PluginRecord, plugin_id)
    if not plugin:
        raise HTTPException(status_code=404, detail="插件不存在")
    updated = update_entity(db, plugin, payload.model_dump(exclude_none=True))
    return ApiResponse(message="插件更新成功", data=PluginRead.model_validate(updated))


@router.delete("/{plugin_id}", response_model=ApiResponse[None])
def remove_plugin(plugin_id: int, db: Session = Depends(get_db)):
    plugin = get_entity(db, PluginRecord, plugin_id)
    if not plugin:
        raise HTTPException(status_code=404, detail="插件不存在")
    delete_entity(db, plugin)
    return ApiResponse(message="插件删除成功", data=None)
