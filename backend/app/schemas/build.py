from pydantic import BaseModel, Field


class CodeCheckRequest(BaseModel):
    openmv_code: str = Field(default="", description="OpenMV 逻辑代码（Python）")
    stm32_code: str = Field(default="", description="STM32 逻辑代码（当前为 Python 逻辑函数占位）")


class CodeDiagnostic(BaseModel):
    file: str
    severity: str = Field(default="error", pattern="^(error|warning|info)$")
    line: int = Field(default=1, ge=1)
    col: int = Field(default=1, ge=1)
    message: str


class CodeCheckResult(BaseModel):
    diagnostics: list[CodeDiagnostic] = Field(default_factory=list)
    ok: bool = True

