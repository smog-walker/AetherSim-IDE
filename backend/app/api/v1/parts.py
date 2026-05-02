from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.part import Part
from app.schemas.common import ApiResponse, Pagination
from app.schemas.part import PartCreate, PartRead, PartUpdate
from app.services.crud import create_entity, delete_entity, get_entity, list_entities, update_entity

router = APIRouter(prefix="/parts", tags=["parts"])


@router.get("", response_model=ApiResponse[dict])
def list_parts(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    items, total = list_entities(db, Part, page, page_size)
    return ApiResponse(
        data={
            "items": [PartRead.model_validate(item).model_dump() for item in items],
            "pagination": Pagination(page=page, page_size=page_size, total=total).model_dump(),
        }
    )


@router.post("", response_model=ApiResponse[PartRead])
def create_part(payload: PartCreate, db: Session = Depends(get_db)):
    part = create_entity(db, Part, payload.model_dump())
    return ApiResponse(message="零件创建成功", data=PartRead.model_validate(part))


@router.put("/{part_id}", response_model=ApiResponse[PartRead])
def update_part(part_id: int, payload: PartUpdate, db: Session = Depends(get_db)):
    part = get_entity(db, Part, part_id)
    if not part:
        raise HTTPException(status_code=404, detail="零件不存在")
    updated = update_entity(db, part, payload.model_dump(exclude_none=True))
    return ApiResponse(message="零件更新成功", data=PartRead.model_validate(updated))


@router.delete("/{part_id}", response_model=ApiResponse[None])
def remove_part(part_id: int, db: Session = Depends(get_db)):
    part = get_entity(db, Part, part_id)
    if not part:
        raise HTTPException(status_code=404, detail="零件不存在")
    delete_entity(db, part)
    return ApiResponse(message="零件删除成功", data=None)
