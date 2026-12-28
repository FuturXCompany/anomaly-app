"""Preprocessing, IsolationForest fitting and scoring.

Pure numpy / scikit-learn: no FastAPI imports.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Sequence

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

from .config import (
    IMPUTATION,
    MIN_ROWS_FOR_DETECTION,
    MODEL_NAME,
    N_ESTIMATORS,
    N_JOBS,
    RANDOM_STATE,
    SCALER_NAME,
    SCORE_DECIMALS,
)
from .csv_parser import parse_float
from .errors import ApiError

STATUS_NORMAL = "Normal"
STATUS_ANOMALY = "Anomaly"


@dataclass
class DetectionResult:
    scores: list[float]
    statuses: list[str]
    rows_analysed: int
    anomaly_count: int
    anomaly_percentage: float
    threshold_score: float | None


def _coerce(value: Any) -> float:
    if value is None:
        return float("nan")
    if isinstance(value, bool):
        return float("nan")
    if isinstance(value, (int, float)):
        number = float(value)
        return number if math.isfinite(number) else float("nan")
    parsed = parse_float(str(value))
    return float("nan") if parsed is None else parsed


def detect(
    matrix: Sequence[Sequence[Any]],
    columns: Sequence[str],
    contamination: float,
) -> DetectionResult:
    """Score every row of ``matrix`` and label it Normal or Anomaly.

    ``matrix`` holds one entry per row with one value per selected column, in
    the order of ``columns``. The result is deterministic: the same matrix,
    columns and contamination always produce identical scores and statuses.
    """

    row_count = len(matrix)
    column_count = len(columns)
    if row_count < MIN_ROWS_FOR_DETECTION:
        raise ApiError(
            422,
            "insufficient_rows",
            f"Detection needs at least {MIN_ROWS_FOR_DETECTION} data rows; "
            f"this dataset has {row_count}.",
            {
                "row_count": row_count,
                "min_rows_for_detection": MIN_ROWS_FOR_DETECTION,
            },
        )
    if column_count == 0:
        raise ApiError(
            422,
            "no_columns_selected",
            "Select at least one numeric column to analyse.",
            {},
        )

    features = np.empty((row_count, column_count), dtype=float)
    for row_index, row in enumerate(matrix):
        for column_index in range(column_count):
            features[row_index, column_index] = _coerce(row[column_index])

    # Median imputation, column by column. Rows are never dropped.
    for column_index in range(column_count):
        column = features[:, column_index]
        missing = np.isnan(column)
        if missing.all():
            raise ApiError(
                422,
                "column_not_numeric",
                f"Column {columns[column_index]} has no numeric values and cannot be analysed.",
                {"column": columns[column_index], "type": "text", "numeric_columns": []},
            )
        if missing.any():
            column[missing] = float(np.nanmedian(column))

    scaler = StandardScaler()
    scaled = scaler.fit_transform(features)

    model = IsolationForest(
        n_estimators=N_ESTIMATORS,
        max_samples="auto",
        contamination=contamination,
        random_state=RANDOM_STATE,
        n_jobs=N_JOBS,
    )
    model.fit(scaled)

    raw = -model.score_samples(scaled)
    lowest = float(raw.min())
    highest = float(raw.max())
    if highest == lowest:
        scores = [0.0] * row_count
    else:
        span = highest - lowest
        scores = [round(float((value - lowest) / span), SCORE_DECIMALS) for value in raw]

    predictions = model.predict(scaled)
    statuses = [STATUS_ANOMALY if int(label) == -1 else STATUS_NORMAL for label in predictions]

    anomaly_count = sum(1 for status in statuses if status == STATUS_ANOMALY)
    anomaly_scores = [
        score for score, status in zip(scores, statuses) if status == STATUS_ANOMALY
    ]
    threshold_score = min(anomaly_scores) if anomaly_scores else None
    anomaly_percentage = round(anomaly_count / row_count * 100, 2)

    return DetectionResult(
        scores=scores,
        statuses=statuses,
        rows_analysed=row_count,
        anomaly_count=anomaly_count,
        anomaly_percentage=anomaly_percentage,
        threshold_score=threshold_score,
    )


MODEL_DESCRIPTION = {
    "name": MODEL_NAME,
    "n_estimators": N_ESTIMATORS,
    "random_state": RANDOM_STATE,
    "scaler": SCALER_NAME,
    "imputation": IMPUTATION,
}
