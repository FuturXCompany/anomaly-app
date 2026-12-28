"""Column typing: numeric, datetime or text, following the documented rule."""

from __future__ import annotations

from app.csv_parser import parse


def _typed(header, values):
    """Parse a one-column CSV and return its column type and the result."""

    parsed = parse(header + "\n" + "\n".join(values) + "\n", "")
    return parsed.columns[0].type, parsed


def test_a_year_month_column_is_datetime():
    column_type, parsed = _typed("month", ["2024-01", "2024-02", "2024-03"])
    assert column_type == "datetime"
    assert parsed.datetime_columns == ["month"]


def test_an_iso_timestamp_column_is_datetime():
    column_type, parsed = _typed(
        "seen_at",
        ["2024-01-01T10:00:00", "2024-01-01T11:30:00", "2024-01-02T09:15:00"],
    )
    assert column_type == "datetime"
    assert parsed.datetime_columns == ["seen_at"]


def test_a_day_first_date_column_is_datetime():
    column_type, _ = _typed("day", ["01/02/2024", "02/02/2024", "03/02/2024"])
    assert column_type == "datetime"


def test_a_datetime_column_tolerates_one_fifth_text():
    values = ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04", "oops"]
    column_type, parsed = _typed("when", values)
    assert column_type == "datetime"
    assert parsed.datetime_columns == ["when"]


def test_a_column_below_the_datetime_threshold_is_text():
    values = ["2024-01-01", "2024-01-02", "oops", "nope", "never"]
    column_type, parsed = _typed("when", values)
    assert column_type == "text"
    assert parsed.datetime_columns == []


def test_text_values_are_not_read_as_dates():
    column_type, parsed = _typed("region", ["north", "south", "east", "west"])
    assert column_type == "text"
    assert parsed.datetime_columns == []


def test_numbers_are_never_typed_as_datetime():
    column_type, parsed = _typed("amount", ["1", "2", "3", "oops", "nope"])
    assert column_type == "text"
    assert parsed.datetime_columns == []


def test_a_month_column_is_offered_as_the_time_series_axis(upload, csv_text):
    text = csv_text(
        ["month", "amount"],
        [["2024-01", "10.0"], ["2024-02", "12.5"], ["2024-03", "11.0"]],
    )
    response = upload(text, file_name="monthly.csv")
    assert response.status_code == 201
    body = response.json()
    assert [column["type"] for column in body["columns"]] == ["datetime", "numeric"]
    assert body["datetime_columns"] == ["month"]
    assert body["numeric_columns"] == ["amount"]
