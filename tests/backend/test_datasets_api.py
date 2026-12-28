"""POST /api/datasets and DELETE /api/datasets/{dataset_id}."""

from __future__ import annotations


def _error(response):
    body = response.json()
    assert set(body) == {"error"}, body
    error = body["error"]
    assert set(error) == {"code", "message", "details"}, error
    assert isinstance(error["details"], dict)
    return error


def test_upload_returns_the_documented_preview(upload, csv_text):
    text = csv_text(
        ["date", "amount", "quantity", "region", "notes"],
        [
            ["2024-01-01", "12.5", "3", "north", "gift wrap"],
            ["2024-01-02", "", "7", "south", "pallet"],
            ["2024-01-03", "8.0", "2", "north", "gift wrap"],
        ],
    )
    response = upload(text, file_name="sales.csv")
    assert response.status_code == 201
    body = response.json()

    assert body["file_name"] == "sales.csv"
    assert body["size_bytes"] == len(text.encode("utf-8"))
    assert body["encoding"] == "utf-8-sig"
    assert body["delimiter"] == ","
    assert body["row_count"] == 3
    assert body["column_count"] == 5
    assert len(body["dataset_id"]) == 32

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
    assert body["columns"][1]["missing_count"] == 1
    assert body["columns"][1]["sample_values"] == ["12.5", "8.0"]

    assert body["numeric_columns"] == ["amount", "quantity"]
    assert body["datetime_columns"] == ["date"]

    assert body["limits"] == {
        "max_file_size_bytes": 10485760,
        "max_rows": 50000,
        "max_columns": 200,
    }


def test_sample_rows_are_aligned_one_to_one_with_columns(upload, csv_text):
    text = csv_text(
        ["date", "amount", "quantity", "region", "notes"],
        [
            ["2024-01-01", "12.5", "3", "north", "gift wrap"],
            ["2024-01-02", "", "7", "south", "pallet"],
        ],
    )
    body = upload(text).json()
    assert len(body["sample_rows"]) == 2
    for row in body["sample_rows"]:
        assert len(row["values"]) == body["column_count"]
    assert body["sample_rows"][1]["values"] == ["2024-01-02", None, "7", "south", "pallet"]
    assert body["sample_rows"][1]["row_index"] == 1


def test_sample_rows_are_capped_at_five(upload, csv_text):
    rows = [[f"{index}", f"{index * 2}"] for index in range(20)]
    body = upload(csv_text(["a", "b"], rows)).json()
    assert body["row_count"] == 20
    assert len(body["sample_rows"]) == 5


def test_warnings_carry_columns_or_row_indexes(upload, csv_text):
    text = csv_text(["amount", "region"], [["1", "north"], ["", "south"], ["3", "east"]])
    body = upload(text).json()
    codes = {warning["code"]: warning for warning in body["warnings"]}
    assert "missing_values" in codes
    assert codes["missing_values"]["columns"] == ["amount"]
    assert "row_indexes" not in codes["missing_values"]
    assert codes["non_numeric_columns"]["columns"] == ["region"]
    assert "row_indexes" not in codes["non_numeric_columns"]


def test_repaired_rows_warning_lists_row_indexes(upload):
    lines = ["a,b", "3", "4,5,6"] + ["1,2"] * 20
    body = upload("\n".join(lines) + "\n").json()
    warning = next(w for w in body["warnings"] if w["code"] == "repaired_rows")
    assert warning["count"] == 2
    assert warning["row_indexes"] == [0, 1]
    assert "columns" not in warning


def test_upload_accepts_a_utf8_bom_and_crlf(upload, csv_text):
    text = csv_text(["a", "b"], [["1", "2"], ["3", "4"]], newline="\r\n", bom=True)
    response = upload(text)
    assert response.status_code == 201
    body = response.json()
    assert body["encoding"] == "utf-8-sig"
    assert body["columns"][0]["name"] == "a"
    assert body["row_count"] == 2


def test_upload_accepts_a_semicolon_delimiter(upload, csv_text):
    text = csv_text(["a", "b"], [["1", "2"], ["3", "4"]], delimiter=";")
    body = upload(text).json()
    assert body["delimiter"] == ";"
    assert body["column_count"] == 2


def test_upload_accepts_a_single_column_file(upload):
    response = upload("amount\n1\n2\n3\n")
    assert response.status_code == 201
    body = response.json()
    assert body["delimiter"] == ""
    assert body["column_count"] == 1
    assert any(warning["code"] == "single_column" for warning in body["warnings"])


def test_upload_ignores_the_content_type_header(upload):
    response = upload("a,b\n1,2\n", content_type="application/octet-stream")
    assert response.status_code == 201


def test_upload_without_a_file_part_returns_missing_file(client):
    response = client.post("/api/datasets")
    assert response.status_code == 400
    error = _error(response)
    assert error["code"] == "missing_file"
    assert error["message"] == (
        "No file was received. Send the CSV as a multipart/form-data part named `file`."
    )


def test_upload_rejects_a_non_csv_extension(upload):
    response = upload(b"not a csv", file_name="book.xlsx")
    assert response.status_code == 415
    error = _error(response)
    assert error["code"] == "unsupported_file_type"
    assert error["message"] == (
        "book.xlsx is not accepted. Upload a file with the .csv extension "
        "(for example sales.csv)."
    )
    assert error["details"] == {"file_name": "book.xlsx", "accepted_extensions": [".csv"]}


def test_upload_accepts_an_uppercase_extension(upload):
    response = upload("a,b\n1,2\n", file_name="SALES.CSV")
    assert response.status_code == 201


def test_upload_rejects_a_file_over_ten_mebibytes(upload):
    payload = b"a,b\n" + b"1,2\n" * 2_700_000
    assert len(payload) > 10 * 1024 * 1024
    response = upload(payload, file_name="big.csv")
    assert response.status_code == 413
    error = _error(response)
    assert error["code"] == "file_too_large"
    assert error["details"]["max_file_size_bytes"] == 10485760
    assert error["details"]["size_bytes"] == len(payload)
    assert error["message"].startswith(f"The file is {len(payload):,} bytes")
    assert error["message"].endswith("the largest accepted file is 10 MiB (10,485,760 bytes).")


def test_upload_rejects_an_empty_file(upload):
    response = upload(b"", file_name="empty.csv")
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "empty_file"
    assert error["message"] == (
        "The file is empty. Upload a .csv file with a header row and at least one data row."
    )


def test_upload_rejects_a_header_without_data_rows(upload):
    response = upload("a,b\n")
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "empty_file"
    assert error["message"] == (
        "The file has a header row but no data rows. "
        "Upload a .csv file with at least one data row."
    )


def test_upload_rejects_undecodable_bytes(upload):
    response = upload(b"a,b\n\x81\x8d,2\n")
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "csv_parse_error"
    assert error["details"] == {"reason": "undecodable"}


def test_upload_rejects_a_file_without_a_usable_delimiter(upload):
    response = upload("a,b\n1,2,3,4\n5,6,7,8\n9,10,11,12\n")
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "csv_parse_error"
    assert error["details"] == {"reason": "no_delimiter"}


def test_upload_rejects_a_broken_header(upload):
    response = upload('"a,b\n1,2\n3,4\n')
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "csv_parse_error"
    assert error["details"] == {"reason": "broken_header"}


def test_upload_rejects_broken_quoting(upload):
    lines = ["a,b"] + ["1,2"] * 5 + ['"broken'] * 4
    response = upload("\n".join(lines) + "\n")
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "csv_parse_error"
    assert error["details"] == {"reason": "broken_quoting"}


def test_upload_rejects_too_many_columns(upload):
    header = ",".join(f"c{index}" for index in range(201))
    row = ",".join("1" for _ in range(201))
    response = upload(f"{header}\n{row}\n")
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "too_many_columns"
    assert error["details"] == {"column_count": 201, "max_columns": 200}
    assert error["message"] == "The file has 201 columns; the maximum is 200."


def test_upload_rejects_too_many_rows(upload):
    response = upload("amount\n" + "1\n" * 50_001)
    assert response.status_code == 422
    error = _error(response)
    assert error["code"] == "too_many_rows"
    assert error["details"] == {"row_count": 50001, "max_rows": 50000}
    assert error["message"] == "The file has 50,001 data rows; the maximum is 50,000."


def test_upload_keeps_malformed_rows_and_reports_them(upload):
    lines = ["a,b", "3", "4,5,6"] + ["1,2"] * 20
    response = upload("\n".join(lines) + "\n")
    assert response.status_code == 201
    body = response.json()
    assert body["row_count"] == 22
    assert body["sample_rows"][0]["values"] == ["3", None]
    assert body["sample_rows"][1]["values"] == ["4", "5"]


def test_delete_discards_a_dataset(client, upload):
    dataset_id = upload("a,b\n1,2\n3,4\n").json()["dataset_id"]
    response = client.delete(f"/api/datasets/{dataset_id}")
    assert response.status_code == 204
    assert response.content == b""
    again = client.delete(f"/api/datasets/{dataset_id}")
    assert again.status_code == 404
    error = _error(again)
    assert error["code"] == "dataset_not_found"
    assert error["message"] == (
        "This dataset is no longer available. Datasets expire 60 minutes after upload and are "
        "lost when the server restarts; upload the file again."
    )


def test_delete_unknown_dataset_returns_not_found(client):
    response = client.delete("/api/datasets/does-not-exist")
    assert response.status_code == 404
    assert _error(response)["code"] == "dataset_not_found"


def test_store_keeps_at_most_eight_datasets(upload):
    from app.store import default_store

    ids = [upload(f"a\n{index}\n").json()["dataset_id"] for index in range(10)]
    assert len(default_store) == 8
    assert default_store.get(ids[0]) is None
    assert default_store.get(ids[1]) is None
    assert default_store.get(ids[-1]) is not None


def test_store_expires_datasets_after_sixty_minutes():
    from app.csv_parser import parse
    from app.store import Dataset, DatasetStore

    now = [0.0]
    store = DatasetStore(clock=lambda: now[0])
    parsed = parse("a\n1\n", "")
    dataset = Dataset(
        file_name="a.csv",
        size_bytes=4,
        encoding="utf-8-sig",
        delimiter="",
        columns=parsed.columns,
        rows=parsed.rows,
        numeric_columns=parsed.numeric_columns,
        datetime_columns=parsed.datetime_columns,
        warnings=parsed.warnings,
    )
    dataset_id = store.put(dataset)
    now[0] = 59 * 60
    assert store.get(dataset_id) is not None
    now[0] = 61 * 60
    assert store.get(dataset_id) is None
