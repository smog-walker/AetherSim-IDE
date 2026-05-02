import math
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any


def _safe_builtins() -> dict[str, Any]:
    return {
        "abs": abs,
        "min": min,
        "max": max,
        "round": round,
        "float": float,
        "int": int,
    }


def _compile_logic(code: str, fn_name: str):
    namespace: dict[str, Any] = {}
    if not code.strip():
        return None, None
    try:
        exec(  # noqa: S102 - 本地仿真开发用，限制内建函数
            code,
            {"__builtins__": _safe_builtins(), "math": math},
            namespace,
        )
    except Exception as exc:
        return None, f"{fn_name} 编译失败: {exc}"
    fn = namespace.get(fn_name)
    if not callable(fn):
        return None, f"未找到函数 {fn_name}(input)"
    return fn, None


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


@dataclass
class CarState:
    x_mm: float = 0
    y_mm: float = 0
    heading_rad: float = 0
    left_pwm: float = 0
    right_pwm: float = 0


@dataclass
class CarSession:
    id: str
    project_id: int
    openmv_code: str
    stm32_code: str
    dt_ms: int
    target_x_mm: float
    target_y_mm: float
    created_at: datetime
    running: bool = True
    tick: int = 0
    state: CarState = field(default_factory=CarState)
    logs: list[str] = field(default_factory=list)
    history: list[dict[str, float]] = field(default_factory=list)
    openmv_error: str | None = None
    stm32_error: str | None = None


class CarRuntimeManager:
    def __init__(self):
        self.sessions: dict[str, CarSession] = {}

    def create_session(
        self,
        project_id: int,
        openmv_code: str,
        stm32_code: str,
        dt_ms: int,
        target_x_mm: float,
        target_y_mm: float,
    ) -> CarSession:
        session = CarSession(
            id=str(uuid.uuid4()),
            project_id=project_id,
            openmv_code=openmv_code,
            stm32_code=stm32_code,
            dt_ms=dt_ms,
            target_x_mm=target_x_mm,
            target_y_mm=target_y_mm,
            created_at=datetime.now(timezone.utc),
        )
        self.sessions[session.id] = session
        session.logs.append("car simulation session created")
        return session

    def get_session(self, session_id: str) -> CarSession | None:
        return self.sessions.get(session_id)

    def list_sessions(self) -> list[CarSession]:
        return list(self.sessions.values())

    def stop_session(self, session_id: str) -> CarSession | None:
        session = self.sessions.get(session_id)
        if not session:
            return None
        session.running = False
        session.logs.append("car simulation stopped")
        return session

    def set_target(self, session_id: str, target_x_mm: float, target_y_mm: float) -> CarSession | None:
        session = self.sessions.get(session_id)
        if not session:
            return None
        session.target_x_mm = float(target_x_mm)
        session.target_y_mm = float(target_y_mm)
        session.logs.append(f"target updated: x={round(session.target_x_mm,2)} y={round(session.target_y_mm,2)}")
        session.logs = session.logs[-200:]
        return session

    def _default_openmv(self, camera_offset_mm: float, distance_mm: float) -> dict[str, Any]:
        return {
            "target_visible": distance_mm < 5000,
            "target_offset_mm": camera_offset_mm,
        }

    def _default_stm32(self, target_offset_mm: float) -> dict[str, Any]:
        kp = 0.002
        turn = _clamp(target_offset_mm * kp, -0.8, 0.8)
        base = 0.45
        return {
            "left_pwm": _clamp(base - turn, -1, 1),
            "right_pwm": _clamp(base + turn, -1, 1),
        }

    def step_session(self, session_id: str, count: int = 1) -> tuple[CarSession | None, list[dict[str, Any]]]:
        session = self.sessions.get(session_id)
        if not session:
            return None, []

        events: list[dict[str, Any]] = []
        if not session.running:
            return session, events

        openmv_fn, openmv_err = _compile_logic(session.openmv_code, "openmv_step")
        stm32_fn, stm32_err = _compile_logic(session.stm32_code, "stm32_step")
        session.openmv_error = openmv_err
        session.stm32_error = stm32_err

        if openmv_err:
            session.logs.append(openmv_err)
        if stm32_err:
            session.logs.append(stm32_err)

        for _ in range(max(1, count)):
            dt_s = session.dt_ms / 1000
            state = session.state
            dx = session.target_x_mm - state.x_mm
            dy = session.target_y_mm - state.y_mm
            distance = math.sqrt(dx * dx + dy * dy)
            camera_offset_mm = dx
            sensor_input = {
                "camera_offset_mm": camera_offset_mm,
                "distance_mm": distance,
                "tick": session.tick,
                "dt_ms": session.dt_ms,
            }

            vision = self._default_openmv(camera_offset_mm, distance)
            if openmv_fn:
                try:
                    custom_out = openmv_fn(sensor_input)
                    if isinstance(custom_out, dict):
                        vision.update(custom_out)
                except Exception as exc:
                    session.logs.append(f"openmv_step 运行失败: {exc}")

            control_input = {
                "target_offset_mm": float(vision.get("target_offset_mm", camera_offset_mm)),
                "target_visible": bool(vision.get("target_visible", True)),
                "distance_mm": distance,
                "tick": session.tick,
                "dt_ms": session.dt_ms,
            }
            control = self._default_stm32(control_input["target_offset_mm"])
            if stm32_fn:
                try:
                    custom_ctrl = stm32_fn(control_input)
                    if isinstance(custom_ctrl, dict):
                        control.update(custom_ctrl)
                except Exception as exc:
                    session.logs.append(f"stm32_step 运行失败: {exc}")

            state.left_pwm = _clamp(float(control.get("left_pwm", 0)), -1, 1)
            state.right_pwm = _clamp(float(control.get("right_pwm", 0)), -1, 1)

            max_speed_mm_s = 1000
            max_turn_rad_s = 2.2
            linear_speed = ((state.left_pwm + state.right_pwm) / 2) * max_speed_mm_s
            angular_speed = (state.right_pwm - state.left_pwm) * max_turn_rad_s

            state.heading_rad += angular_speed * dt_s
            state.x_mm += math.cos(state.heading_rad) * linear_speed * dt_s
            state.y_mm += math.sin(state.heading_rad) * linear_speed * dt_s
            session.tick += 1

            point = {
                "tick": session.tick,
                "x_mm": round(state.x_mm, 2),
                "y_mm": round(state.y_mm, 2),
                "heading_rad": round(state.heading_rad, 4),
                "left_pwm": round(state.left_pwm, 4),
                "right_pwm": round(state.right_pwm, 4),
                "distance_mm": round(distance, 2),
            }
            session.history.append(point)
            session.history = session.history[-200:]
            session.logs.append(f"tick {session.tick}: pwm({point['left_pwm']}, {point['right_pwm']})")
            session.logs = session.logs[-200:]

            events.append(
                {
                    "event": "car_tick",
                    "session_id": session.id,
                    "project_id": session.project_id,
                    "tick": session.tick,
                    "pose": {
                        "x_mm": point["x_mm"],
                        "y_mm": point["y_mm"],
                        "heading_rad": point["heading_rad"],
                    },
                    "pwm": {"left": point["left_pwm"], "right": point["right_pwm"]},
                    "distance_mm": point["distance_mm"],
                }
            )

        return session, events


car_runtime = CarRuntimeManager()
