import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.ws import ws_manager
from app.core.permissions import editor_role_header, require_project_role
from app.db.session import get_db
from app.models.simulation import SimulationRun
from app.schemas.common import ApiResponse, Pagination
from app.schemas.simulation import SimulationRunCreate, SimulationRunRead, SimulationRunUpdate
from app.services.crud import create_entity, get_entity, update_entity

router = APIRouter(prefix="/simulations", tags=["simulations"])


@router.get("/history/stats", response_model=ApiResponse[dict])
def simulation_history_stats(
    project_id: int | None = Query(default=None, ge=1),
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    query = select(SimulationRun)
    if project_id is not None:
        query = query.where(SimulationRun.project_id == project_id)
    if status:
        query = query.where(SimulationRun.status == status)

    rows = db.execute(query).scalars().all()
    if not rows:
        return ApiResponse(
            data={
                "count": 0,
                "avg_fps": 0,
                "avg_sensor_latency_ms": 0,
                "status_breakdown": {},
            }
        )

    status_breakdown: dict[str, int] = {}
    for row in rows:
        status_breakdown[row.status] = status_breakdown.get(row.status, 0) + 1
    avg_fps = sum(item.fps for item in rows) / len(rows)
    avg_latency = sum(item.sensor_latency_ms for item in rows) / len(rows)
    return ApiResponse(
        data={
            "count": len(rows),
            "avg_fps": round(avg_fps, 2),
            "avg_sensor_latency_ms": round(avg_latency, 2),
            "status_breakdown": status_breakdown,
        }
    )


@router.get("/history/export.csv")
def export_simulation_history_csv(
    project_id: int | None = Query(default=None, ge=1),
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    query = select(SimulationRun)
    if project_id is not None:
        query = query.where(SimulationRun.project_id == project_id)
    if status:
        query = query.where(SimulationRun.status == status)
    rows = db.execute(query).scalars().all()

    stream = io.StringIO()
    writer = csv.writer(stream)
    writer.writerow(["id", "project_id", "status", "fps", "sensor_latency_ms", "created_at"])
    for item in rows:
        writer.writerow(
            [item.id, item.project_id, item.status, item.fps, item.sensor_latency_ms, item.created_at]
        )
    stream.seek(0)
    return StreamingResponse(
        iter([stream.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=simulation_history.csv"},
    )


@router.get("", response_model=ApiResponse[dict])
def list_simulations(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    project_id: int | None = Query(default=None, ge=1),
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    query = select(SimulationRun)
    if project_id is not None:
        query = query.where(SimulationRun.project_id == project_id)
    if status:
        query = query.where(SimulationRun.status == status)
    total = len(db.execute(query).scalars().all())
    items = (
        db.execute(query.offset((page - 1) * page_size).limit(page_size))
        .scalars()
        .all()
    )
    return ApiResponse(
        data={
            "items": [SimulationRunRead.model_validate(item).model_dump() for item in items],
            "pagination": Pagination(page=page, page_size=page_size, total=total).model_dump(),
        }
    )


@router.get("/{simulation_id}", response_model=ApiResponse[SimulationRunRead])
def get_simulation(simulation_id: int, db: Session = Depends(get_db)):
    simulation = get_entity(db, SimulationRun, simulation_id)
    if not simulation:
        raise HTTPException(status_code=404, detail="仿真任务不存在")
    return ApiResponse(data=SimulationRunRead.model_validate(simulation))


@router.post("", response_model=ApiResponse[SimulationRunRead])
async def create_simulation(
    payload: SimulationRunCreate,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    require_project_role(payload.project_id, "editor", db, x_user_config_id)
    simulation = create_entity(
        db,
        SimulationRun,
        {
            **payload.model_dump(),
            "status": "running",
            "metrics": {"cpu": 0, "gpu": 0, "memory": 0},
            "logs": ["simulation started"],
        },
    )
    await ws_manager.broadcast_to_project(
        simulation.project_id,
        {"event": "simulation_started", "simulation_id": simulation.id, "project_id": simulation.project_id}
    )
    return ApiResponse(message="仿真任务已启动", data=SimulationRunRead.model_validate(simulation))


@router.put("/{simulation_id}", response_model=ApiResponse[SimulationRunRead])
async def update_simulation(
    simulation_id: int,
    payload: SimulationRunUpdate,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    simulation = get_entity(db, SimulationRun, simulation_id)
    if not simulation:
        raise HTTPException(status_code=404, detail="仿真任务不存在")
    require_project_role(simulation.project_id, "editor", db, x_user_config_id)
    updated = update_entity(db, simulation, payload.model_dump(exclude_none=True))
    await ws_manager.broadcast_to_project(
        updated.project_id,
        {
            "event": "simulation_updated",
            "simulation_id": updated.id,
            "project_id": updated.project_id,
            "status": updated.status,
            "fps": updated.fps,
            "sensor_latency_ms": updated.sensor_latency_ms,
        }
    )
    return ApiResponse(message="仿真任务已更新", data=SimulationRunRead.model_validate(updated))


@router.post("/{simulation_id}/stop", response_model=ApiResponse[SimulationRunRead])
async def stop_simulation(
    simulation_id: int,
    db: Session = Depends(get_db),
    x_user_config_id: int | None = Depends(editor_role_header),
):
    simulation = get_entity(db, SimulationRun, simulation_id)
    if not simulation:
        raise HTTPException(status_code=404, detail="仿真任务不存在")
    require_project_role(simulation.project_id, "editor", db, x_user_config_id)
    updated = update_entity(
        db,
        simulation,
        {
            "status": "stopped",
            "logs": [*simulation.logs, "simulation stopped"],
        },
    )
    await ws_manager.broadcast_to_project(
        updated.project_id,
        {
            "event": "simulation_stopped",
            "simulation_id": updated.id,
            "project_id": updated.project_id,
            "status": updated.status,
        }
    )
    return ApiResponse(message="仿真任务已停止", data=SimulationRunRead.model_validate(updated))
