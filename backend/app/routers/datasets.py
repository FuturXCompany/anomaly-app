"""POST /api/datasets and DELETE /api/datasets/{dataset_id}."""

from __future__ import annotations

import os

from fastapi import APIRouter, File, Response, UploadFile

from ..config import (
    ACCEPTED_EXTENSIONS,
    MAX_COLUMNS,
    MAX_FILE_SIZE_BYTES,
    MAX_ROWS,
    SAMPLE_ROWS,
)
from ..csv_parser import MSG_EMPTY_FILE, decode, parse, sniff_delimiter
from ..errors import ApiError
from ..schemas import (
    ColumnPreview,
    DatasetResponse,
    LimitsModel,
    SampleRow,
    WarningModel,
)
from ..store import Dataset, default_store

router = APIRouter()

MSG_MISSING_FILE = (
    "No file was received. Send the CSV as a multipart/form-data part named `file`."
)
MSG_DATASET_NOT_FOUND = (
    "This dataset is no longer available. Datasets expire 60 minutes after upload and are "
    "lost when the server restarts; upload the file again."
)

_CHUNK_SIZE = 1024 * 1024


def _mib(size_bytes: int) -> str:
    return f"{size_bytes / (1024 * 1024):.1f} MiB"


async def _read_upload(file: UploadFile) -> tuple[bytes, int]:
    """Read the upload, keeping at most the accepted size in memory."""

    chunks: list[bytes] = []
    total = 0
    oversized = False
    while True:
        chunk = await file.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_FILE_SIZE_BYTES:
            oversized = True
            chunks.clear()
        elif not oversized:
            chunks.append(chunk)
    return (b"" if oversized else b"".join(chunks)), total


def _to_response(dataset: Dataset) -> DatasetResponse:
    return DatasetResponse(
        dataset_id=dataset.dataset_id,
        file_name=dataset.file_name,
        size_bytes=dataset.size_bytes,
        encoding=dataset.encoding,
        delimiter=dataset.delimiter,
        row_count=dataset.row_count,
        column_count=dataset.column_count,
        columns=[
            ColumnPreview(
                index=column.index,
                name=column.name,
                type=column.type,
                missing_count=column.missing_count,
                sample_values=list(column.sample_values),
            )
            for column in dataset.columns
        ],
        numeric_columns=list(dataset.numeric_columns),
        datetime_columns=list(dataset.datetime_columns),
        sample_rows=[
            SampleRow(row_index=index, values=list(row))
            for index, row in enumerate(dataset.rows[:SAMPLE_ROWS])
        ],
        warnings=[
            WarningModel(
                code=warning.code,
                message=warning.message,
                count=warning.count,
                columns=warning.columns,
                row_indexes=warning.row_indexes,
            )
            for warning in dataset.warnings
        ],
        limits=LimitsModel(
            max_file_size_bytes=MAX_FILE_SIZE_BYTES,
            max_rows=MAX_ROWS,
            max_columns=MAX_COLUMNS,
        ),
    )


@router.post(
    "/datasets",
    status_code=201,
    response_model=DatasetResponse,
    response_model_exclude_none=True,
)
async def create_dataset(file: UploadFile | None = File(default=None)) -> DatasetResponse:
    if file is None:
        raise ApiError(400, "missing_file", MSG_MISSING_FILE, {})

    file_name = (file.filename or "").strip()
    extension = os.path.splitext(file_name)[1].lower()
    if extension not in ACCEPTED_EXTENSIONS:
        shown = file_name or "The uploaded file"
        raise ApiError(
            415,
            "unsupported_file_type",
            f"{shown} is not accepted. Upload a file with the .csv extension "
            "(for example sales.csv).",
            {"file_name": file_name, "accepted_extensions": list(ACCEPTED_EXTENSIONS)},
        )

    data, size_bytes = await _read_upload(file)
    if size_bytes > MAX_FILE_SIZE_BYTES:
        raise ApiError(
            413,
            "file_too_large",
            f"The file is {size_bytes:,} bytes ({_mib(size_bytes)}); the largest accepted file "
            f"is 10 MiB ({MAX_FILE_SIZE_BYTES:,} bytes).",
            {"size_bytes": size_bytes, "max_file_size_bytes": MAX_FILE_SIZE_BYTES},
        )
    if size_bytes == 0:
        raise ApiError(422, "empty_file", MSG_EMPTY_FILE, {})

    text, encoding = decode(data)
    delimiter = sniff_delimiter(text)
    parsed = parse(text, delimiter)

    dataset = Dataset(
        file_name=file_name,
        size_bytes=size_bytes,
        encoding=encoding,
        delimiter=parsed.delimiter,
        columns=parsed.columns,
        rows=parsed.rows,
        numeric_columns=parsed.numeric_columns,
        datetime_columns=parsed.datetime_columns,
        warnings=parsed.warnings,
    )
    default_store.put(dataset)
    return _to_response(dataset)


@router.delete("/datasets/{dataset_id}", status_code=204, response_class=Response)
async def delete_dataset(dataset_id: str) -> Response:
    if not default_store.delete(dataset_id):
        raise ApiError(404, "dataset_not_found", MSG_DATASET_NOT_FOUND, {})
    return Response(status_code=204)
