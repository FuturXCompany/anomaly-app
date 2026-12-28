"""Pydantic request and response models: the API contract in code."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str
    version: str


class ContaminationConfig(BaseModel):
    default: float
    min: float
    max: float
    step: float


class ConfigResponse(BaseModel):
    max_file_size_bytes: int
    max_rows: int
    max_columns: int
    max_detect_cells: int
    max_default_selected_columns: int
    accepted_extensions: list[str]
    sample_rows: int
    score_decimals: int
    contamination: ContaminationConfig
    min_rows_for_detection: int


class ColumnPreview(BaseModel):
    index: int
    name: str
    type: str
    missing_count: int
    sample_values: list[str]


class SampleRow(BaseModel):
    row_index: int
    values: list[str | None]


class WarningModel(BaseModel):
    code: str
    message: str
    count: int
    columns: list[str] | None = None
    row_indexes: list[int] | None = None


class LimitsModel(BaseModel):
    max_file_size_bytes: int
    max_rows: int
    max_columns: int


class DatasetResponse(BaseModel):
    dataset_id: str
    file_name: str
    size_bytes: int
    encoding: str
    delimiter: str
    row_count: int
    column_count: int
    columns: list[ColumnPreview]
    numeric_columns: list[str]
    datetime_columns: list[str]
    sample_rows: list[SampleRow]
    warnings: list[WarningModel]
    limits: LimitsModel


class DetectRequest(BaseModel):
    dataset_id: str | None = None
    columns: list[str] | None = None
    contamination: Any = None


class DetectParams(BaseModel):
    columns: list[str]
    contamination: float


class DetectModel(BaseModel):
    name: str
    n_estimators: int
    random_state: int
    contamination: float
    scaler: str
    imputation: str


class DetectSummary(BaseModel):
    rows_analysed: int
    anomaly_count: int
    anomaly_percentage: float
    threshold_score: float | None
    score_decimals: int


class DetectColumn(BaseModel):
    index: int
    name: str
    type: str


class DetectRow(BaseModel):
    row_index: int
    values: list[str | None]
    score: float
    status: str


class DetectResponse(BaseModel):
    run_id: str
    dataset_id: str
    created_at: str
    params: DetectParams
    model: DetectModel
    summary: DetectSummary
    columns: list[DetectColumn]
    rows: list[DetectRow]
