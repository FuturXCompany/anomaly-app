"""End-to-end acceptance tests against the product as it ships.

Every test talks to a real uvicorn process over HTTP on 127.0.0.1: the same
process that serves the JSON API and the built web interface from one origin.
The dataset used throughout is ``examples/sample.csv``.
"""

from __future__ import annotations

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SAMPLE_CSV = REPO_ROOT / "examples" / "sample.csv"

COLUMNS = ["date", "amount", "quantity", "region", "notes"]
TYPES = ["datetime", "numeric", "numeric", "text", "text"]

# The four obvious outliers of the example file, as 0-based data row indexes:
# 9999.99 x 480, 0.01 x 1, -4321.50 x 2 and 999.00 x 60.
OUTLIER_ROWS = {7, 17, 25, 39}


def upload_sample(api, file_name: str = "sample.csv"):
    """POST examples/sample.csv to the running product."""

    assert SAMPLE_CSV.is_file(), f"the example dataset is missing at {SAMPLE_CSV}"
    return api.post(
        "/api/datasets",
        files={"file": (file_name, SAMPLE_CSV.read_bytes(), "text/csv")},
    )


def detect(api, dataset_id: str, columns=None, contamination: float = 0.05):
    """Run detection on a stored dataset."""

    return api.post(
        "/api/detect",
        json={
            "dataset_id": dataset_id,
            "columns": ["amount", "quantity"] if columns is None else columns,
            "contamination": contamination,
        },
    )


# --------------------------------------------------------------------------- #
# The served product
# --------------------------------------------------------------------------- #


def test_the_interface_is_served_from_the_same_origin_as_the_api(api):
    page = api.get("/")
    assert page.status_code == 200
    assert page.headers["content-type"].startswith("text/html")
    assert page.headers["cache-control"] == "no-cache"
    assert '<div id="root">' in page.text
    assert "/assets/" in page.text

    # The API answers on the same origin, so the app works from a single URL.
    health = api.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"


def test_the_built_assets_are_served_with_an_immutable_cache_header(api):
    page = api.get("/")
    assets = sorted(set(re.findall(r"/assets/[A-Za-z0-9._-]+", page.text)))
    assert assets, "the built index.html does not reference any hashed asset"

    for asset in assets:
        response = api.get(asset)
        assert response.status_code == 200, asset
        assert response.content, asset
        assert response.headers["cache-control"] == "public, max-age=31536000, immutable"


def test_an_unknown_api_path_returns_the_error_envelope_not_the_interface(api):
    response = api.get("/api/does-not-exist")
    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/json")
    body = response.json()
    assert body["error"]["code"] == "not_found"
    assert "GET /api/health" in body["error"]["message"]
    assert '<div id="root">' not in response.text


def test_an_unknown_page_path_falls_back_to_the_interface(api):
    response = api.get("/datasets/42/details")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert '<div id="root">' in response.text


def test_the_health_endpoint_reports_ok(api):
    response = api.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": "0.1.0"}


def test_the_configuration_endpoint_publishes_the_limits_the_interface_uses(api):
    response = api.get("/api/config")
    assert response.status_code == 200
    body = response.json()
    assert body["max_file_size_bytes"] == 10_485_760
    assert body["max_rows"] == 50_000
    assert body["max_columns"] == 200
    assert body["accepted_extensions"] == [".csv"]
    assert body["sample_rows"] == 5
    assert body["score_decimals"] == 4
    assert body["min_rows_for_detection"] == 10
    assert body["contamination"] == {
        "default": 0.05,
        "min": 0.001,
        "max": 0.5,
        "step": 0.001,
    }


# --------------------------------------------------------------------------- #
# Upload and preview
# --------------------------------------------------------------------------- #


def test_uploading_the_example_dataset_returns_the_preview(api):
    response = upload_sample(api)
    assert response.status_code == 201
    body = response.json()

    assert body["file_name"] == "sample.csv"
    assert body["size_bytes"] == SAMPLE_CSV.stat().st_size
    assert body["delimiter"] == ","
    assert body["encoding"] == "utf-8-sig"
    assert body["row_count"] == 40
    assert body["column_count"] == 5

    # Every column in file order, with its type.
    assert [column["index"] for column in body["columns"]] == [0, 1, 2, 3, 4]
    assert [column["name"] for column in body["columns"]] == COLUMNS
    assert [column["type"] for column in body["columns"]] == TYPES
    assert body["numeric_columns"] == ["amount", "quantity"]
    assert body["datetime_columns"] == ["date"]

    # The first rows, with one value per column.
    assert len(body["sample_rows"]) == 5
    for row in body["sample_rows"]:
        assert len(row["values"]) == body["column_count"]
    # The quoted field that contains a comma survives as one field.
    assert body["sample_rows"][4]["values"] == [
        "2024-01-05",
        "142.30",
        "5",
        "west",
        "fragile, handle with care",
    ]


def test_the_preview_reports_missing_values_and_non_numeric_columns(api):
    body = upload_sample(api).json()

    missing_by_column = {column["name"]: column["missing_count"] for column in body["columns"]}
    assert missing_by_column == {
        "date": 0,
        "amount": 1,
        "quantity": 0,
        "region": 0,
        "notes": 1,
    }

    warnings = {warning["code"]: warning for warning in body["warnings"]}
    assert warnings["missing_values"]["count"] == 2
    assert warnings["missing_values"]["columns"] == ["amount", "notes"]
    assert warnings["non_numeric_columns"]["columns"] == ["region", "notes"]
    # The example file is well formed: nothing was repaired, skipped or renamed.
    assert "repaired_rows" not in warnings
    assert "skipped_rows" not in warnings
    assert "renamed_columns" not in warnings


def test_a_file_that_is_not_csv_is_refused_with_the_accepted_format(api):
    response = api.post(
        "/api/datasets",
        files={"file": ("book.xlsx", b"not a csv", "application/vnd.ms-excel")},
    )
    assert response.status_code == 415
    error = response.json()["error"]
    assert error["code"] == "unsupported_file_type"
    assert ".csv" in error["message"]
    assert error["details"]["accepted_extensions"] == [".csv"]


def test_an_empty_file_is_refused_with_a_clear_message(api):
    response = api.post("/api/datasets", files={"file": ("empty.csv", b"", "text/csv")})
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "empty_file"
    assert "empty" in error["message"].lower()


def test_a_dataset_can_be_discarded_and_is_then_gone(api):
    dataset_id = upload_sample(api).json()["dataset_id"]

    deleted = api.delete(f"/api/datasets/{dataset_id}")
    assert deleted.status_code == 204
    assert deleted.content == b""

    response = detect(api, dataset_id)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "dataset_not_found"


# --------------------------------------------------------------------------- #
# Detection
# --------------------------------------------------------------------------- #


def test_running_detection_returns_the_summary_and_a_score_for_every_row(api):
    dataset_id = upload_sample(api).json()["dataset_id"]

    response = detect(api, dataset_id)
    assert response.status_code == 200
    body = response.json()

    assert body["dataset_id"] == dataset_id
    assert body["params"] == {"columns": ["amount", "quantity"], "contamination": 0.05}
    assert body["model"]["name"] == "IsolationForest"
    assert body["model"]["n_estimators"] == 200
    assert body["model"]["random_state"] == 42
    assert body["model"]["scaler"] == "StandardScaler"
    assert body["model"]["imputation"] == "median"

    # Every original column is carried back, in file order.
    assert [column["name"] for column in body["columns"]] == COLUMNS
    assert [column["type"] for column in body["columns"]] == TYPES

    # One row per data row, in row_index order, with a score and a status.
    assert len(body["rows"]) == 40
    assert [row["row_index"] for row in body["rows"]] == list(range(40))
    for row in body["rows"]:
        assert len(row["values"]) == 5
        assert 0.0 <= row["score"] <= 1.0
        assert round(row["score"], 4) == row["score"]
        assert row["status"] in {"Normal", "Anomaly"}

    flagged = {row["row_index"] for row in body["rows"] if row["status"] == "Anomaly"}
    assert flagged, "the example dataset has obvious outliers, so at least one row is flagged"
    assert flagged <= OUTLIER_ROWS

    # The summary metrics describe this run.
    summary = body["summary"]
    assert summary["rows_analysed"] == 40
    assert summary["anomaly_count"] == len(flagged)
    assert summary["anomaly_percentage"] == round(len(flagged) / 40 * 100, 2)
    assert summary["score_decimals"] == 4
    assert summary["threshold_score"] == min(
        row["score"] for row in body["rows"] if row["status"] == "Anomaly"
    )

    # The most anomalous row of the run scores 1.0 and is one of the outliers.
    most_anomalous = max(body["rows"], key=lambda row: row["score"])
    assert most_anomalous["row_index"] in OUTLIER_ROWS
    assert most_anomalous["score"] == 1.0

    # The missing amount on row 10 is imputed, so the row is still scored and
    # still carries all of its original values.
    assert body["rows"][10]["values"] == ["2024-01-11", None, "2", "north", "pallet"]


def test_the_same_run_twice_produces_identical_results(api):
    dataset_id = upload_sample(api).json()["dataset_id"]

    first = detect(api, dataset_id)
    second = detect(api, dataset_id)
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["rows"] == second.json()["rows"]
    assert first.json()["summary"] == second.json()["summary"]


def test_changing_the_sensitivity_replaces_the_previous_results(api):
    dataset_id = upload_sample(api).json()["dataset_id"]

    first = detect(api, dataset_id, contamination=0.05).json()
    second = detect(api, dataset_id, contamination=0.2).json()

    assert second["run_id"] != first["run_id"]
    assert second["params"]["contamination"] == 0.2
    assert second["summary"]["rows_analysed"] == 40
    # A higher sensitivity flags at least as many rows as a lower one.
    assert second["summary"]["anomaly_count"] >= first["summary"]["anomaly_count"]


def test_detection_refuses_a_column_that_is_not_numeric(api):
    dataset_id = upload_sample(api).json()["dataset_id"]

    response = detect(api, dataset_id, columns=["region"])
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "column_not_numeric"
    assert "amount" in error["message"]
    assert error["details"]["numeric_columns"] == ["amount", "quantity"]


def test_detection_refuses_a_sensitivity_outside_the_documented_range(api):
    dataset_id = upload_sample(api).json()["dataset_id"]

    response = detect(api, dataset_id, contamination=0.9)
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "invalid_contamination"
    assert "0.001" in error["message"]
    assert "0.5" in error["message"]


def test_detection_before_any_upload_returns_a_clear_error(api):
    response = detect(api, "no-such-dataset")
    assert response.status_code == 404
    error = response.json()["error"]
    assert error["code"] == "dataset_not_found"
    assert "upload the file again" in error["message"].lower()

    # The service is still healthy after the refused request.
    assert api.get("/api/health").status_code == 200


# --------------------------------------------------------------------------- #
# The data the CSV export is built from
# --------------------------------------------------------------------------- #


def test_the_detection_response_carries_everything_the_export_needs(api):
    dataset_id = upload_sample(api).json()["dataset_id"]
    body = detect(api, dataset_id).json()

    # The export is written in the browser from this response, so it must hold
    # every original column plus the score and the status for every row, in the
    # order of the uploaded file.
    assert len(body["columns"]) == 5
    assert [row["row_index"] for row in body["rows"]] == list(range(40))
    for row in body["rows"]:
        assert len(row["values"]) == len(body["columns"])
        assert isinstance(row["score"], float)
        assert row["status"] in {"Normal", "Anomaly"}

    # The values are the ones that were uploaded, including the quoted field.
    assert body["rows"][4]["values"] == [
        "2024-01-05",
        "142.30",
        "5",
        "west",
        "fragile, handle with care",
    ]
