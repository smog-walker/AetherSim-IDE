import ast

from fastapi import APIRouter

from app.schemas.build import CodeCheckRequest, CodeCheckResult, CodeDiagnostic
from app.schemas.common import ApiResponse

router = APIRouter(prefix="/build", tags=["build"])


def _collect_diagnostics(code: str, file_label: str, required_func: str) -> list[CodeDiagnostic]:
    items: list[CodeDiagnostic] = []
    if not (code or "").strip():
        return items
    try:
        tree = ast.parse(code or "", filename=file_label)
    except SyntaxError as exc:
        items.append(
            CodeDiagnostic(
                file=file_label,
                severity="error",
                line=max(1, int(getattr(exc, "lineno", 1) or 1)),
                col=max(1, int(getattr(exc, "offset", 1) or 1)),
                message=str(exc.msg or "语法错误"),
            )
        )
        return items

    has_required = False
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name == required_func:
            has_required = True
            arg_count = len(node.args.args)
            if arg_count != 1:
                items.append(
                    CodeDiagnostic(
                        file=file_label,
                        severity="error",
                        line=max(1, int(getattr(node, "lineno", 1) or 1)),
                        col=max(1, int(getattr(node, "col_offset", 0) or 0) + 1),
                        message=f"函数 {required_func}(input) 必须且只能有 1 个参数",
                    )
                )
            break

    if not has_required:
        items.append(
            CodeDiagnostic(
                file=file_label,
                severity="error",
                line=1,
                col=1,
                message=f"缺少入口函数：{required_func}(input)",
            )
        )

    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            items.append(
                CodeDiagnostic(
                    file=file_label,
                    severity="error",
                    line=max(1, int(getattr(node, "lineno", 1) or 1)),
                    col=max(1, int(getattr(node, "col_offset", 0) or 0) + 1),
                    message="禁止使用 import（仿真/检查沙盒不支持导入外部模块）",
                )
            )

        if isinstance(node, (ast.Global, ast.Nonlocal)):
            items.append(
                CodeDiagnostic(
                    file=file_label,
                    severity="warning",
                    line=max(1, int(getattr(node, "lineno", 1) or 1)),
                    col=max(1, int(getattr(node, "col_offset", 0) or 0) + 1),
                    message="不建议使用 global/nonlocal（会导致状态不可控）",
                )
            )

        if isinstance(node, (ast.While, ast.For)):
            items.append(
                CodeDiagnostic(
                    file=file_label,
                    severity="warning",
                    line=max(1, int(getattr(node, "lineno", 1) or 1)),
                    col=max(1, int(getattr(node, "col_offset", 0) or 0) + 1),
                    message="循环可能导致卡死，建议保持每步计算为常量时间",
                )
            )

    return items


@router.post("/check", response_model=ApiResponse[CodeCheckResult])
def check_code(payload: CodeCheckRequest):
    diagnostics = []
    diagnostics.extend(_collect_diagnostics(payload.openmv_code, "openmv_step.py", "openmv_step"))
    diagnostics.extend(_collect_diagnostics(payload.stm32_code, "stm32_step.py", "stm32_step"))
    ok = not any(item.severity == "error" for item in diagnostics)
    return ApiResponse(
        message="ok" if ok else "code has errors",
        data=CodeCheckResult(diagnostics=diagnostics, ok=ok),
    )
