from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.ws import ws_manager

router = APIRouter()


@router.websocket("/ws/sim/{project_id}")
async def simulation_ws(websocket: WebSocket, project_id: int):
    await ws_manager.connect(websocket, project_id)
    await websocket.send_json(
        {"event": "connected", "project_id": project_id, "message": "simulation stream ready"}
    )
    try:
        while True:
            message = await websocket.receive_text()
            await websocket.send_json(
                {"event": "echo", "project_id": project_id, "message": message}
            )
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, project_id)
