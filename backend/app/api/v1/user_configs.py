from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.user_config import UserConfig
from app.schemas.common import ApiResponse, Pagination
from app.schemas.user_config import UserConfigCreate, UserConfigRead, UserConfigUpdate
from app.services.crud import create_entity, get_entity, list_entities, update_entity

router = APIRouter(prefix="/user-configs", tags=["user-configs"])


@router.get("", response_model=ApiResponse[dict])
def list_user_configs(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    items, total = list_entities(db, UserConfig, page, page_size)
    return ApiResponse(
        data={
            "items": [UserConfigRead.model_validate(item).model_dump() for item in items],
            "pagination": Pagination(page=page, page_size=page_size, total=total).model_dump(),
        }
    )


@router.post("", response_model=ApiResponse[UserConfigRead])
def create_user_config(payload: UserConfigCreate, db: Session = Depends(get_db)):
    try:
        item = create_entity(db, UserConfig, payload.model_dump())
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="用户名已存在")
    return ApiResponse(message="用户配置创建成功", data=UserConfigRead.model_validate(item))


@router.get("/{config_id}", response_model=ApiResponse[UserConfigRead])
def get_user_config(config_id: int, db: Session = Depends(get_db)):
    item = get_entity(db, UserConfig, config_id)
    if not item:
        raise HTTPException(status_code=404, detail="用户配置不存在")
    return ApiResponse(data=UserConfigRead.model_validate(item))


@router.put("/{config_id}", response_model=ApiResponse[UserConfigRead])
def update_user_config(config_id: int, payload: UserConfigUpdate, db: Session = Depends(get_db)):
    item = get_entity(db, UserConfig, config_id)
    if not item:
        raise HTTPException(status_code=404, detail="用户配置不存在")
    updated = update_entity(db, item, payload.model_dump(exclude_none=True))
    return ApiResponse(message="用户配置更新成功", data=UserConfigRead.model_validate(updated))
