"""Shared fixtures for the backend test suite."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.store import default_store


@pytest.fixture(autouse=True)
def _clean_store():
    default_store.clear()
    yield
    default_store.clear()


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def upload(client):
    """POST a CSV to /api/datasets."""

    def _upload(content, file_name="data.csv", content_type="text/csv"):
        if isinstance(content, str):
            content = content.encode("utf-8")
        return client.post(
            "/api/datasets",
            files={"file": (file_name, content, content_type)},
        )

    return _upload


@pytest.fixture
def csv_text():
    """Build CSV text from a header and rows."""

    def _build(header, rows, delimiter=",", newline="\n", bom=False):
        lines = [delimiter.join(header)]
        for row in rows:
            lines.append(delimiter.join(str(value) for value in row))
        text = newline.join(lines) + newline
        if bom:
            text = "\ufeff" + text
        return text

    return _build


@pytest.fixture
def numeric_rows():
    """40 rows of two numeric columns with three obvious outliers."""

    rows = []
    for index in range(40):
        rows.append([f"{10 + index * 0.5:.2f}", str(2 + index % 5)])
    rows[7] = ["9999.99", "500"]
    rows[19] = ["-4321.50", "1"]
    rows[31] = ["0.01", "999"]
    return rows
