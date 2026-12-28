"""POST /api/detect."""

from __future__ import annotations

import pytest


def _error(response):
    body = response.json()
    assert set(body) == {"error"}, body
    error = body["error"]
    assert set(error) == {"code", "message", "details"}, error
    assert isinstance(error["details"], dict)
    return error


@pytest.fixture
def dataset_id(upload, csv_text, numeric_rows):
    rows = [[f"2024-01-{index + 1:02d}", row[0], row[1], "north", "note"] for index, row in enumerate(numeric_rows)]
    text = csv_text(["date", "amount", "quantity", "region", "notes"], rows)
    response = upload(text, file_name="sales.csv")
    assert response.status_code == 201
    return response.json()["dataset_id"]


def test_detect_returns_the_documented_shape(client, dataset_id):
    response = client.post(
        "/api/detect",
        json={"dataset_id": dataset_id, "columns": ["amount", "quantity"], "contamination": 0.05},
    )
    assert response.status_code == 200
    body = response.json()

    assert len(body["run_id"]) == 32
    assert body["dataset_id"] == dataset_id
    assert body["created_at"].endswith("Z")
    assert body["params"] == {"columns": ["amount", "quantity"], "contamination": 0.05}
    assert body["model"] == {
        "name": "IsolationForest",
        "n_estimators": 200,
        "random_state": 42,
        "contamination": 0.05,
        "scaler": "StandardScaler",
        "imputation": "median",
    }
    assert body["summary"]["rows_analysed"] == 40
    assert body["summary"]["score_decimals"] == 4
    assert body["summary"]["anomaly_count"] == sum(
        1 for row in body["rows"] if row["status"] == "Anomaly"
    )
    assert body["summary"]["anomaly_percentage"] == round(
        body["summary"]["anomaly_count"] / 40 * 100, 2
    )

    assert [column["index"] for column in body["columns"]] == [0, 1, 2, 3, 4]
    assert [column["name"] for column in body["columns"]] == [
        "date",
        "amount",
        "quantity",
        "region",
        "notes",
    ]
    assert [column["type"] for column in body["columns"]] == [
        "datetime",
        "numeric",
        "numeric",
        "text",
        "text",
    ]


def test_detect_rows_are_aligned_one_to_one_with_columns(client, dataset_id):
    body = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["amount"]}
    ).json()
    assert len(body["rows"]) == 40
    assert [row["row_index"] for row in body["rows"]] == list(range(40))
    for row in body["rows"]:
        assert len(row["values"]) == len(body["columns"])
    assert body["rows"][0]["values"][3] == "north"


def test_detect_scores_and_statuses_have_the_documented_shape(client, dataset_id):
    body = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["amount", "quantity"]}
    ).json()
    for row in body["rows"]:
        assert isinstance(row["score"], float)
        assert 0.0 <= row["score"] <= 1.0
        assert round(row["score"], 4) == row["score"]
        assert row["status"] in {"Normal", "Anomaly"}


def test_detect_defaults_contamination_to_five_percent(client, dataset_id):
    body = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["amount"]}
    ).json()
    assert body["params"]["contamination"] == 0.05
    assert body["model"]["contamination"] == 0.05


def test_detect_is_deterministic(client, dataset_id):
    payload = {"dataset_id": dataset_id, "columns": ["amount", "quantity"], "contamination": 0.1}
    first = client.post("/api/detect", json=payload).json()
    second = client.post("/api/detect", json=payload).json()
    assert first["rows"] == second["rows"]
    assert first["summary"] == second["summary"]
    assert first["run_id"] != second["run_id"]


def test_detect_threshold_score_is_the_lowest_anomaly_score(client, dataset_id):
    body = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["amount", "quantity"]}
    ).json()
    anomaly_scores = [row["score"] for row in body["rows"] if row["status"] == "Anomaly"]
    if anomaly_scores:
        assert body["summary"]["threshold_score"] == min(anomaly_scores)
    else:
        assert body["summary"]["threshold_score"] is None


def test_detect_accepts_the_contamination_bounds(client, dataset_id):
    for value in (0.001, 0.5):
        response = client.post(
            "/api/detect",
            json={"dataset_id": dataset_id, "columns": ["amount"], "contamination": value},
        )
        assert response.status_code == 200
        assert response.json()["params"]["contamination"] == value


def test_detect_rejects_an_unknown_dataset(client):
    response = client.post(
        "/api/detect", json={"dataset_id": "nope", "columns": ["amount"]}
    )
    assert response.status_code == 404
    error = _error(response)
    assert error["code"] == "dataset_not_found"
    assert error["message"] == (
        "This dataset is no longer available. Datasets expire 60 minutes after upload and are "
        "lost when the server restarts; upload the file again."
    )


def test_detect_before_any_upload_returns_dataset_not_found(client):
    response = client.post("/api/detect", json={"columns": ["amount"]})
    assert response.status_code == 404
    assert _error(response)["code"] == "dataset_not_found"


def test_detect_rejects_an_empty_column_list(client, dataset_id):
    response = client.post("/api/detect", json={"dataset_id": dataset_id, "columns": []})
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "no_columns_selected"
    assert error["message"] == "Select at least one numeric column to analyse."


def test_detect_rejects_a_missing_column_list(client, dataset_id):
    response = client.post("/api/detect", json={"dataset_id": dataset_id})
    assert response.status_code == 422
    assert _error(response)["code"] == "no_columns_selected"


def test_detect_rejects_an_unknown_column(client, dataset_id):
    response = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["revenue"]}
    )
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "unknown_column"
    assert error["message"] == (
        "Column revenue does not exist in this dataset. "
        "Available columns: date, amount, quantity, region, notes."
    )
    assert error["details"] == {
        "column": "revenue",
        "available_columns": ["date", "amount", "quantity", "region", "notes"],
    }


def test_detect_rejects_a_duplicate_column(client, dataset_id):
    response = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["amount", "amount"]}
    )
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "duplicate_column"
    assert error["message"] == "Column amount was selected more than once. List each column once."
    assert error["details"] == {"column": "amount"}


def test_detect_rejects_a_non_numeric_column(client, dataset_id):
    response = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["region"]}
    )
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "column_not_numeric"
    assert error["message"] == (
        "Column region is not numeric and cannot be analysed. "
        "Numeric columns you can select: amount, quantity."
    )
    assert error["details"] == {
        "column": "region",
        "type": "text",
        "numeric_columns": ["amount", "quantity"],
    }


def test_detect_rejects_a_datetime_column(client, dataset_id):
    response = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["date"]}
    )
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "column_not_numeric"
    assert error["details"]["type"] == "datetime"


@pytest.mark.parametrize("value", [0.0, 0.0009, 0.5001, 1, -0.1, "abc", "", True])
def test_detect_rejects_an_invalid_contamination(client, dataset_id, value):
    response = client.post(
        "/api/detect",
        json={"dataset_id": dataset_id, "columns": ["amount"], "contamination": value},
    )
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "invalid_contamination"
    assert error["message"] == (
        "Sensitivity must be a number between 0.001 and 0.5, for example 0.05."
    )
    assert error["details"]["min"] == 0.001
    assert error["details"]["max"] == 0.5


def test_detect_rejects_too_few_rows(client, upload, csv_text):
    text = csv_text(["amount"], [["1"], ["2"], ["3"], ["4"]])
    dataset_id = upload(text).json()["dataset_id"]
    response = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["amount"]}
    )
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "insufficient_rows"
    assert error["message"] == "Detection needs at least 10 data rows; this dataset has 4."
    assert error["details"] == {"row_count": 4, "min_rows_for_detection": 10}


def test_detect_rejects_a_dataset_over_the_cell_budget(client, upload):
    header = ",".join(f"c{index}" for index in range(200))
    row = ",".join("1" for _ in range(200))
    text = header + "\n" + (row + "\n") * 5001
    upload_response = upload(text, file_name="wide.csv")
    assert upload_response.status_code == 201
    dataset_id = upload_response.json()["dataset_id"]

    response = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["c0"]}
    )
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "dataset_too_large_for_detection"
    assert error["details"] == {
        "cells": 1_002_000,
        "max_detect_cells": 1_000_000,
        "row_count": 5001,
        "column_count": 200,
    }
    assert error["message"] == (
        "This dataset has 1,002,000 cells (5,001 rows × 200 columns); detection accepts at most "
        "1,000,000 cells (rows × columns). Upload a smaller file, with fewer rows or fewer "
        "columns."
    )


def test_detect_accepts_a_dataset_at_the_cell_budget(client, upload):
    header = ",".join(f"c{index}" for index in range(200))
    row = ",".join("1" for _ in range(200))
    text = header + "\n" + (row + "\n") * 5000
    dataset_id = upload(text, file_name="wide.csv").json()["dataset_id"]
    response = client.post(
        "/api/detect", json={"dataset_id": dataset_id, "columns": ["c0"]}
    )
    assert response.status_code == 200
    assert response.json()["summary"]["rows_analysed"] == 5000


def test_detect_reports_no_anomalies_with_a_null_threshold(client, upload, csv_text):
    rows = [[str(index), str(index * 2)] for index in range(20)]
    dataset_id = upload(csv_text(["a", "b"], rows)).json()["dataset_id"]
    body = client.post(
        "/api/detect",
        json={"dataset_id": dataset_id, "columns": ["a", "b"], "contamination": 0.001},
    ).json()
    assert body["summary"]["anomaly_count"] >= 0
    if body["summary"]["anomaly_count"] == 0:
        assert body["summary"]["threshold_score"] is None
    assert all(row["status"] in {"Normal", "Anomaly"} for row in body["rows"])


def test_detect_response_is_gzipped_when_the_client_accepts_gzip(client, dataset_id):
    response = client.post(
        "/api/detect",
        json={"dataset_id": dataset_id, "columns": ["amount", "quantity"]},
        headers={"Accept-Encoding": "gzip"},
    )
    assert response.status_code == 200
    assert response.headers.get("content-encoding") == "gzip"


def test_small_responses_are_not_gzipped(client):
    response = client.get("/api/health", headers={"Accept-Encoding": "gzip"})
    assert response.status_code == 200
    assert response.headers.get("content-encoding") is None


def test_framework_validation_errors_use_the_error_envelope(client):
    response = client.post(
        "/api/detect",
        content=b"not json at all",
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "invalid_request"
    assert isinstance(error["details"]["errors"], list)


def test_unexpected_failures_use_the_error_envelope():
    from fastapi.testclient import TestClient

    from app.main import app

    def boom():
        raise RuntimeError("boom")

    app.add_api_route("/api/__boom", boom, methods=["GET"], include_in_schema=False)
    try:
        with TestClient(app, raise_server_exceptions=False) as client:
            response = client.get("/api/__boom")
        assert response.status_code == 500
        error = _error(response)
        assert error["code"] == "internal_error"
        assert error["message"] == "The request failed unexpectedly. Try again."
        assert error["details"] == {}
    finally:
        app.router.routes = [
            route for route in app.router.routes if getattr(route, "path", None) != "/api/__boom"
        ]
