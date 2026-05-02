from app.api.v1.devices import router as devices_router
from fastapi import APIRouter

from app.api.v1.car_sim import router as car_sim_router
from app.api.v1.build import router as build_router
from app.api.v1.health import router as health_router
from app.api.v1.parts import router as parts_router
from app.api.v1.plugins import router as plugins_router
from app.api.v1.projects import router as projects_router
from app.api.v1.simulations import router as simulations_router
from app.api.v1.system import router as system_router
from app.api.v1.user_configs import router as user_configs_router
from app.api.v1.ws import router as ws_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(build_router)
api_router.include_router(car_sim_router)
api_router.include_router(projects_router)
api_router.include_router(parts_router)
api_router.include_router(devices_router)
api_router.include_router(plugins_router)
api_router.include_router(simulations_router)
api_router.include_router(user_configs_router)
api_router.include_router(system_router)
api_router.include_router(ws_router)
