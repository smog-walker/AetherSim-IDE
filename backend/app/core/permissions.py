from fastapi import Header, HTTPException
from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.models.project_access import ProjectAccess

ROLE_WEIGHT = {"viewer": 1, "editor": 2, "owner": 3}


def _has_required_role(actual: str, required: str) -> bool:
    return ROLE_WEIGHT.get(actual, 0) >= ROLE_WEIGHT.get(required, 0)


def require_project_role(project_id: int, required_role: str, db: Session, user_config_id: int | None):
    acl_rows = (
        db.execute(select(ProjectAccess).where(ProjectAccess.project_id == project_id))
        .scalars()
        .all()
    )
    # 未配置权限时允许写入，便于初始化阶段开发
    if not acl_rows:
        return
    if user_config_id is None:
        raise HTTPException(status_code=403, detail="缺少 X-User-Config-Id 请求头")

    mapping = (
        db.execute(
            select(ProjectAccess).where(
                and_(
                    ProjectAccess.project_id == project_id,
                    ProjectAccess.user_config_id == user_config_id,
                )
            )
        )
        .scalars()
        .first()
    )
    if not mapping:
        raise HTTPException(status_code=403, detail="当前用户无项目权限")
    if not _has_required_role(mapping.role, required_role):
        raise HTTPException(status_code=403, detail=f"需要 {required_role} 权限，当前为 {mapping.role}")


def editor_role_header(x_user_config_id: int | None = Header(default=None)) -> int | None:
    return x_user_config_id
