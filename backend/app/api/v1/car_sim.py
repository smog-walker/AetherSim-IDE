from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.permissions import editor_role_header, require_project_role
from app.core.ws import ws_manager
from app.db.session import get_db
from app.models.project import Project
from app.schemas.car_sim import CarSimSessionRead, CarSimStart, CarSimStep, CarSimTarget
from app.schemas.common import ApiResponse
from app.services.car_runtime import CarSession, car_runtime
from app.services.crud import get_entity

router = APIRouter(prefix="/car-sim", tags=["car-sim"])


def _to_read(session: CarSession) -> CarSimSessionRead:
    return CarSimSessionRead(
        id=session.id,
        project_id=session.project_id,
        running=session.running,
        tick=session.tick,
        dt_ms=session.dt_ms,
        target_x_mm=session.target_x_mm,
        target_y_mm=session.target_y_mm,
        pose={
            "x_mm": round(session.state.x_mm, 2),
            "y_mm": round(session.state.y_mm, 2),
            "heading_rad": round(session.state.heading_rad, 4),
        },
        pwm={
            "left": round(session.state.left_pwm, 4),
            "right": round(session.state.right_pwm, 4),
        },
        logs=session.logs[-50:],
        history=session.history[-80:],
        openmv_error=session.openmv_error,
        stm32_error=session.stm32_error,
        created_at=session.created_at,
    )


@router.get("", response_model=ApiResponse[list[CarSimSessionRead]])
def list_car_sessions():
    items = [_to_read(item) for item in car_runtime.list_sessions()]
    return ApiResponse(data=items)


@router.post("/start", response_model=ApiResponse[CarSimSessionRead])
def start_car_sim(
    payload: CarSimStart,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    project = get_entity(db, Project, payload.project_id)
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")
    require_project_role(payload.project_id, "editor", db, x_user_config_id)
    session = car_runtime.create_session(
        project_id=payload.project_id,
        openmv_code=payload.openmv_code,
        stm32_code=payload.stm32_code,
        dt_ms=payload.dt_ms,
        target_x_mm=payload.target_x_mm,
        target_y_mm=payload.target_y_mm,
    )
    return ApiResponse(message="小车仿真会话已启动", data=_to_read(session))


@router.get("/{session_id}", response_model=ApiResponse[CarSimSessionRead])
def get_car_session(
    session_id: str,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    session = car_runtime.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="小车仿真会话不存在")
    require_project_role(session.project_id, "viewer", db, x_user_config_id)
    return ApiResponse(data=_to_read(session))


@router.post("/{session_id}/step", response_model=ApiResponse[CarSimSessionRead])
async def step_car_sim(
    session_id: str,
    payload: CarSimStep,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    session = car_runtime.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="小车仿真会话不存在")
    require_project_role(session.project_id, "editor", db, x_user_config_id)
    updated, events = car_runtime.step_session(session_id, payload.count)
    if not updated:
        raise HTTPException(status_code=404, detail="小车仿真会话不存在")
    for event in events:
        await ws_manager.broadcast_to_project(session.project_id, event)
    return ApiResponse(message="小车仿真步进完成", data=_to_read(updated))


@router.post("/{session_id}/stop", response_model=ApiResponse[CarSimSessionRead])
def stop_car_sim(
    session_id: str,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    session = car_runtime.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="小车仿真会话不存在")
    require_project_role(session.project_id, "editor", db, x_user_config_id)
    updated = car_runtime.stop_session(session_id)
    if not updated:
        raise HTTPException(status_code=404, detail="小车仿真会话不存在")
    return ApiResponse(message="小车仿真会话已停止", data=_to_read(updated))


@router.post("/{session_id}/target", response_model=ApiResponse[CarSimSessionRead])
def set_car_target(
    session_id: str,
    payload: CarSimTarget,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    session = car_runtime.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="小车仿真会话不存在")
    require_project_role(session.project_id, "editor", db, x_user_config_id)
    updated = car_runtime.set_target(session_id, payload.target_x_mm, payload.target_y_mm)
    if not updated:
        raise HTTPException(status_code=404, detail="小车仿真会话不存在")
    return ApiResponse(message="目标位置已更新", data=_to_read(updated))
