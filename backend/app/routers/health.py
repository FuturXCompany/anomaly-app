"""GET /api/health."""

from __future__ import annotations

from fastapi import APIRouter

from ..config import APP_VERSION
from ..schemas import HealthResponse

router = APIRouter()


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok", version=APP_VERSION)
