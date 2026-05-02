from typing import Any

from fastapi import HTTPException

from app.schemas.project import ProjectImport

SUPPORTED_SCHEMA_VERSIONS = {"1.0", "0.9"}


def normalize_project_import_payload(raw: dict[str, Any]) -> ProjectImport:
    schema_version = str(raw.get("schema_version", "1.0"))
    if schema_version not in SUPPORTED_SCHEMA_VERSIONS:
        raise HTTPException(status_code=400, detail=f"不支持的 schema_version: {schema_version}")

    # 兼容导出结构 {project:{...}, schema_version:"1.0"} 与旧结构直接平铺
    candidate = raw.get("project", raw)

    # 兼容旧字段名 platform -> target_platform
    if "target_platform" not in candidate and "platform" in candidate:
        candidate["target_platform"] = candidate["platform"]

    try:
        return ProjectImport.model_validate(candidate)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"导入数据校验失败: {exc}") from exc
