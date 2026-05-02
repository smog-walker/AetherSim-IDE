from fastapi import APIRouter

from app.schemas.common import ApiResponse

router = APIRouter(prefix="/system", tags=["system"])


@router.get("/status", response_model=ApiResponse[dict])
def get_system_status():
    return ApiResponse(
        data={
            "simulation_fps_target": 60,
            "sensor_latency_target_ms": 5,
            "supported_platforms": ["windows", "macos", "linux"],
            "supported_protocols": ["uart", "i2c", "spi", "can", "ethernet", "wifi", "bluetooth"],
        }
    )


@router.get("/roadmap", response_model=ApiResponse[list[dict]])
def get_roadmap():
    return ApiResponse(
        data=[
            {"stage": "基础框架", "duration": "3个月"},
            {"stage": "功能完善", "duration": "6个月"},
            {"stage": "生态建设", "duration": "6个月"},
            {"stage": "商业化", "duration": "3个月"},
        ]
    )
