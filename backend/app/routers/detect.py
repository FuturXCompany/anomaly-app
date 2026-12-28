"""POST /api/detect."""

from __future__ import annotations

import math
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter

from ..config import (
    CONTAMINATION_DEFAULT,
    CONTAMINATION_MAX,
    CONTAMINATION_MIN,
    MAX_DETECT_CELLS,
    MIN_ROWS_FOR_DETECTION,
    SCORE_DECIMALS,
)
from ..detector import MODEL_DESCRIPTION, detect
from ..errors import ApiError
from ..schemas import (
    DetectColumn,
    DetectModel,
    DetectParams,
    DetectRequest,
    DetectResponse,
    DetectRow,
    DetectSummary,
)
from ..store import default_store

router = APIRouter()

MSG_DATASET_NOT_FOUND = (
    "This dataset is no longer available. Datasets expire 60 minutes after upload and are "
    "lost when the server restarts; upload the file again."
)
MSG_NO_COLUMNS = "Select at least one numeric column to analyse."
MSG_INVALID_CONTAMINATION = (
    "Sensitivity must be a number between 0.001 and 0.5, for example 0.05."
)


def _invalid_contamination(value: Any) -> ApiError:
    return ApiError(
        422,
        "invalid_contamination",
        MSG_INVALID_CONTAMINATION,
        {
            "contamination": value if isinstance(value, (int, float, str)) else None,
            "min": CONTAMINATION_MIN,
            "max": CONTAMINATION_MAX,
        },
    )


def _validate_contamination(value: Any) -> float:
    if value is None:
        return CONTAMINATION_DEFAULT
    if isinstance(value, bool):
        raise _invalid_contamination(value)
    if isinstance(value, (int, float)):
        number = float(value)
    elif isinstance(value, str):
        try:
            number = float(value.strip())
        except ValueError:
            raise _invalid_contamination(value)
    else:
        raise _invalid_contamination(value)
    if not math.isfinite(number) or number < CONTAMINATION_MIN or number > CONTAMINATION_MAX:
        raise _invalid_contamination(value)
    return number


def _timestamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@router.post("/detect", response_model=DetectResponse)
def run_detection(payload: DetectRequest) -> DetectResponse:
    dataset = default_store.get(payload.dataset_id) if payload.dataset_id else None
    if dataset is None:
        raise ApiError(404, "dataset_not_found", MSG_DATASET_NOT_FOUND, {})

    columns = list(payload.columns or [])
    if not columns:
        raise ApiError(422, "no_columns_selected", MSG_NO_COLUMNS, {})

    seen: set[str] = set()
    for name in columns:
        if name in seen:
            raise ApiError(
                422,
                "duplicate_column",
                f"Column {name} was selected more than once. List each column once.",
                {"column": name},
            )
        seen.add(name)

    available = [column.name for column in dataset.columns]
    for name in columns:
        if name not in available:
            raise ApiError(
                422,
                "unknown_column",
                f"Column {name} does not exist in this dataset. "
                f"Available columns: {', '.join(available)}.",
                {"column": name, "available_columns": available},
            )

    numeric = list(dataset.numeric_columns)
    for name in columns:
        if name not in numeric:
            column = dataset.column_by_name(name)
            raise ApiError(
                422,
                "column_not_numeric",
                f"Column {name} is not numeric and cannot be analysed. "
                f"Numeric columns you can select: {', '.join(numeric) if numeric else 'none'}.",
                {
                    "column": name,
                    "type": column.type if column is not None else "text",
                    "numeric_columns": numeric,
                },
            )

    contamination = _validate_contamination(payload.contamination)

    if dataset.row_count < MIN_ROWS_FOR_DETECTION:
        raise ApiError(
            422,
            "insufficient_rows",
            f"Detection needs at least {MIN_ROWS_FOR_DETECTION} data rows; "
            f"this dataset has {dataset.row_count}.",
            {
                "row_count": dataset.row_count,
                "min_rows_for_detection": MIN_ROWS_FOR_DETECTION,
            },
        )

    cells = dataset.row_count * dataset.column_count
    if cells > MAX_DETECT_CELLS:
        raise ApiError(
            422,
            "dataset_too_large_for_detection",
            f"This dataset has {cells:,} cells ({dataset.row_count:,} rows × "
            f"{dataset.column_count:,} columns); detection accepts at most "
            f"{MAX_DETECT_CELLS:,} cells (rows × columns). Upload a smaller file, with fewer "
            "rows or fewer columns.",
            {
                "cells": cells,
                "max_detect_cells": MAX_DETECT_CELLS,
                "row_count": dataset.row_count,
                "column_count": dataset.column_count,
            },
        )

    indexes = [available.index(name) for name in columns]
    matrix = [[row[index] for index in indexes] for row in dataset.rows]
    result = detect(matrix, columns, contamination)

    return DetectResponse(
        run_id=uuid.uuid4().hex,
        dataset_id=dataset.dataset_id,
        created_at=_timestamp(),
        params=DetectParams(columns=columns, contamination=contamination),
        model=DetectModel(
            name=MODEL_DESCRIPTION["name"],
            n_estimators=MODEL_DESCRIPTION["n_estimators"],
            random_state=MODEL_DESCRIPTION["random_state"],
            contamination=contamination,
            scaler=MODEL_DESCRIPTION["scaler"],
            imputation=MODEL_DESCRIPTION["imputation"],
        ),
        summary=DetectSummary(
            rows_analysed=result.rows_analysed,
            anomaly_count=result.anomaly_count,
            anomaly_percentage=result.anomaly_percentage,
            threshold_score=result.threshold_score,
            score_decimals=SCORE_DECIMALS,
        ),
        columns=[
            DetectColumn(index=column.index, name=column.name, type=column.type)
            for column in dataset.columns
        ],
        rows=[
            DetectRow(
                row_index=index,
                values=list(row),
                score=result.scores[index],
                status=result.statuses[index],
            )
            for index, row in enumerate(dataset.rows)
        ],
    )
