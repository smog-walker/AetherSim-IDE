from fastapi import WebSocket


class WebSocketManager:
    def __init__(self):
        self.active_connections: dict[int, list[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, project_id: int):
        await websocket.accept()
        if project_id not in self.active_connections:
            self.active_connections[project_id] = []
        self.active_connections[project_id].append(websocket)

    def disconnect(self, websocket: WebSocket, project_id: int | None = None):
        if project_id is not None:
            project_connections = self.active_connections.get(project_id, [])
            if websocket in project_connections:
                project_connections.remove(websocket)
            if not project_connections and project_id in self.active_connections:
                del self.active_connections[project_id]
            return

        stale_project_ids: list[int] = []
        for pid, connections in self.active_connections.items():
            if websocket in connections:
                connections.remove(websocket)
            if not connections:
                stale_project_ids.append(pid)
        for pid in stale_project_ids:
            del self.active_connections[pid]

    async def broadcast_to_project(self, project_id: int, payload: dict):
        stale_connections: list[WebSocket] = []
        for connection in self.active_connections.get(project_id, []):
            try:
                await connection.send_json(payload)
            except Exception:
                stale_connections.append(connection)
        for connection in stale_connections:
            self.disconnect(connection, project_id)

    async def broadcast(self, payload: dict):
        project_id = payload.get("project_id")
        if isinstance(project_id, int):
            await self.broadcast_to_project(project_id, payload)
            return

        for pid in list(self.active_connections.keys()):
            await self.broadcast_to_project(pid, payload)


ws_manager = WebSocketManager()
