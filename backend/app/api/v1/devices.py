from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.device import DeviceProfile
from app.schemas.common import ApiResponse, Pagination
from app.schemas.device import DeviceProfileCreate, DeviceProfileRead, DeviceProfileUpdate
from app.services.crud import create_entity, delete_entity, get_entity, list_entities, update_entity

router = APIRouter(prefix="/devices", tags=["devices"])


@router.get("", response_model=ApiResponse[dict])
def list_devices(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    items, total = list_entities(db, DeviceProfile, page, page_size)
    return ApiResponse(
        data={
            "items": [DeviceProfileRead.model_validate(item).model_dump() for item in items],
            "pagination": Pagination(page=page, page_size=page_size, total=total).model_dump(),
        }
    )


@router.post("", response_model=ApiResponse[DeviceProfileRead])
def create_device(payload: DeviceProfileCreate, db: Session = Depends(get_db)):
    device = create_entity(db, DeviceProfile, payload.model_dump())
    return ApiResponse(message="设备配置创建成功", data=DeviceProfileRead.model_validate(device))


@router.put("/{device_id}", response_model=ApiResponse[DeviceProfileRead])
def update_device(device_id: int, payload: DeviceProfileUpdate, db: Session = Depends(get_db)):
    device = get_entity(db, DeviceProfile, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="设备配置不存在")
    updated = update_entity(db, device, payload.model_dump(exclude_none=True))
    return ApiResponse(message="设备配置更新成功", data=DeviceProfileRead.model_validate(updated))


@router.delete("/{device_id}", response_model=ApiResponse[None])
def remove_device(device_id: int, db: Session = Depends(get_db)):
    device = get_entity(db, DeviceProfile, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="设备配置不存在")
    delete_entity(db, device)
    return ApiResponse(message="设备配置删除成功", data=None)
