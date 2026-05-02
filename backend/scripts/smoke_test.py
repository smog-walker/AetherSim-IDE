import json
import time
import urllib.error
import urllib.request

BASE_URL = "http://127.0.0.1:8000"


def request_json(method: str, path: str, body: dict | None = None) -> dict:
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(
        url=f"{BASE_URL}{path}",
        method=method,
        headers=headers,
        data=data,
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            text = resp.read().decode("utf-8")
            return json.loads(text) if text else {}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"{method} {path} failed: HTTP {exc.code} {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"{method} {path} failed: {exc}") from exc


def assert_true(condition: bool, message: str):
    if not condition:
        raise AssertionError(message)


def main():
    print("== AetherSim Backend Smoke Test ==")
    project_name = f"smoke-{int(time.time())}"

    health = request_json("GET", "/api/v1/health")
    assert_true(health.get("status") == "ok", "健康检查失败")
    print("[OK] health")

    created = request_json(
        "POST",
        "/api/v1/projects",
        {
            "name": project_name,
            "description": "smoke test project",
            "target_platform": "car",
        },
    )
    project = created.get("data", {})
    project_id = project.get("id")
    assert_true(isinstance(project_id, int), "项目创建失败，未返回 project id")
    print(f"[OK] create project #{project_id}")

    scene_payload = {
        "unit": "mm",
        "objects": [
            {
                "id": "smoke-car",
                "name": "Smoke Car",
                "source_data": "primitive:chassis",
                "position": [0, 100, 0],
                "rotation": [0, 0, 0],
                "scale": [350, 90, 500],
            }
        ],
    }
    request_json("PUT", f"/api/v1/projects/{project_id}/scene", scene_payload)
    scene_read = request_json("GET", f"/api/v1/projects/{project_id}/scene")
    assert_true(scene_read.get("data", {}).get("unit") == "mm", "场景读取 unit 异常")
    assert_true(len(scene_read.get("data", {}).get("objects", [])) == 1, "场景对象数量异常")
    print("[OK] save/read scene")

    simulation = request_json(
        "POST",
        "/api/v1/simulations",
        {"project_id": project_id, "fps": 60, "sensor_latency_ms": 4},
    )
    simulation_id = simulation.get("data", {}).get("id")
    assert_true(isinstance(simulation_id, int), "创建仿真任务失败")
    request_json("POST", f"/api/v1/simulations/{simulation_id}/stop")
    print(f"[OK] start/stop simulation #{simulation_id}")

    car_session = request_json(
        "POST",
        "/api/v1/car-sim/start",
        {
            "project_id": project_id,
            "openmv_code": (
                "def openmv_step(input):\n"
                "    return {'target_visible': True, 'target_offset_mm': input['camera_offset_mm']}\n"
            ),
            "stm32_code": (
                "def stm32_step(input):\n"
                "    return {'left_pwm': 0.2, 'right_pwm': 0.2}\n"
            ),
            "dt_ms": 50,
            "target_x_mm": 1000,
            "target_y_mm": 0,
        },
    )
    session_id = car_session.get("data", {}).get("id")
    assert_true(isinstance(session_id, str) and len(session_id) > 0, "创建小车会话失败")
    stepped = request_json("POST", f"/api/v1/car-sim/{session_id}/step", {"count": 3})
    tick = stepped.get("data", {}).get("tick")
    assert_true(isinstance(tick, int) and tick >= 3, "小车步进失败")
    request_json("POST", f"/api/v1/car-sim/{session_id}/stop")
    print(f"[OK] start/step/stop car session {session_id}")

    print("== Smoke test passed ==")


if __name__ == "__main__":
    main()

