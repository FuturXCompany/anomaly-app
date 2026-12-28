"""examples/sample.csv is verified end to end through the API."""

from __future__ import annotations

from pathlib import Path

SAMPLE_CSV = Path(__file__).resolve().parents[2] / "examples" / "sample.csv"

COLUMNS = ["date", "amount", "quantity", "region", "notes"]
TYPES = ["datetime", "numeric", "numeric", "text", "text"]

# The four obvious outliers of the example file, as 0-based data row indexes:
# 9999.99 x 480, 0.01 x 1, -4321.50 x 2 and 999.00 x 60.
OUTLIER_ROWS = {7, 17, 25, 39}


def _sample_bytes():
    assert SAMPLE_CSV.is_file(), f"the example dataset is missing at {SAMPLE_CSV}"
    data = SAMPLE_CSV.read_bytes()
    assert data, "the example dataset is empty"
    return data


def _warnings_by_code(body):
    return {warning["code"]: warning for warning in body["warnings"]}


def test_the_example_dataset_is_present():
    assert SAMPLE_CSV.is_file()
    assert SAMPLE_CSV.name == "sample.csv"
    assert len(SAMPLE_CSV.read_text(encoding="utf-8").splitlines()) == 41


def test_uploading_the_example_dataset(upload):
    response = upload(_sample_bytes(), file_name="sample.csv")
    assert response.status_code == 201
    body = response.json()

    assert body["file_name"] == "sample.csv"
    assert body["size_bytes"] == len(_sample_bytes())
    assert body["delimiter"] == ","
    assert body["row_count"] == 40
    assert body["column_count"] == 5

    assert [column["index"] for column in body["columns"]] == [0, 1, 2, 3, 4]
    assert [column["name"] for column in body["columns"]] == COLUMNS
    assert [column["type"] for column in body["columns"]] == TYPES
    assert body["numeric_columns"] == ["amount", "quantity"]
    assert body["datetime_columns"] == ["date"]

    missing_by_column = {column["name"]: column["missing_count"] for column in body["columns"]}
    assert missing_by_column == {
        "date": 0,
        "amount": 1,
        "quantity": 0,
        "region": 0,
        "notes": 1,
    }

    warnings = _warnings_by_code(body)
    assert "missing_values" in warnings
    assert warnings["missing_values"]["count"] == 2
    assert warnings["missing_values"]["columns"] == ["amount", "notes"]
    assert "repaired_rows" not in warnings
    assert "skipped_rows" not in warnings
    assert "renamed_columns" not in warnings
    assert warnings["non_numeric_columns"]["columns"] == ["region", "notes"]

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


def test_detecting_on_the_example_dataset(client, upload):
    upload_response = upload(_sample_bytes(), file_name="sample.csv")
    assert upload_response.status_code == 201
    dataset_id = upload_response.json()["dataset_id"]

    response = client.post(
        "/api/detect",
        json={
            "dataset_id": dataset_id,
            "columns": ["amount", "quantity"],
            "contamination": 0.05,
        },
    )
    assert response.status_code == 200
    body = response.json()

    assert body["dataset_id"] == dataset_id
    assert body["params"] == {
        "columns": ["amount", "quantity"],
        "contamination": 0.05,
    }
    assert body["model"]["name"] == "IsolationForest"
    assert [column["name"] for column in body["columns"]] == COLUMNS
    assert [column["type"] for column in body["columns"]] == TYPES

    assert body["summary"]["rows_analysed"] == 40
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
    assert body["summary"]["anomaly_count"] == len(flagged)
    assert body["summary"]["anomaly_percentage"] == round(len(flagged) / 40 * 100, 2)

    most_anomalous = max(body["rows"], key=lambda row: row["score"])
    assert most_anomalous["row_index"] in OUTLIER_ROWS
    assert most_anomalous["score"] == 1.0

    # The missing amount on row 10 is imputed, so the row is still scored and
    # still carries all of its original values.
    assert body["rows"][10]["values"] == ["2024-01-11", None, "2", "north", "pallet"]


def test_the_example_dataset_gives_the_same_result_twice(client, upload):
    dataset_id = upload(_sample_bytes(), file_name="sample.csv").json()["dataset_id"]
    payload = {
        "dataset_id": dataset_id,
        "columns": ["amount", "quantity"],
        "contamination": 0.05,
    }
    first = client.post("/api/detect", json=payload)
    second = client.post("/api/detect", json=payload)
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["rows"] == second.json()["rows"]
    assert first.json()["summary"] == second.json()["summary"]
