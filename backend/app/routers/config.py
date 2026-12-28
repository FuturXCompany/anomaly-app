"""GET /api/config."""

from __future__ import annotations

from fastapi import APIRouter

from ..config import (
    ACCEPTED_EXTENSIONS,
    CONTAMINATION_DEFAULT,
    CONTAMINATION_MAX,
    CONTAMINATION_MIN,
    CONTAMINATION_STEP,
    MAX_COLUMNS,
    MAX_DEFAULT_SELECTED_COLUMNS,
    MAX_DETECT_CELLS,
    MAX_FILE_SIZE_BYTES,
    MAX_ROWS,
    MIN_ROWS_FOR_DETECTION,
    SAMPLE_ROWS,
    SCORE_DECIMALS,
)
from ..schemas import ConfigResponse, ContaminationConfig

router = APIRouter()


@router.get("/config", response_model=ConfigResponse)
def get_config() -> ConfigResponse:
    return ConfigResponse(
        max_file_size_bytes=MAX_FILE_SIZE_BYTES,
        max_rows=MAX_ROWS,
        max_columns=MAX_COLUMNS,
        max_detect_cells=MAX_DETECT_CELLS,
        max_default_selected_columns=MAX_DEFAULT_SELECTED_COLUMNS,
        accepted_extensions=list(ACCEPTED_EXTENSIONS),
        sample_rows=SAMPLE_ROWS,
        score_decimals=SCORE_DECIMALS,
        contamination=ContaminationConfig(
            default=CONTAMINATION_DEFAULT,
            min=CONTAMINATION_MIN,
            max=CONTAMINATION_MAX,
            step=CONTAMINATION_STEP,
        ),
        min_rows_for_detection=MIN_ROWS_FOR_DETECTION,
    )
