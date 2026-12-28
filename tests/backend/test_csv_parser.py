"""Unit tests for the pure CSV parsing functions."""

from __future__ import annotations

import pytest

from app.csv_parser import (
    decode,
    is_missing,
    parse,
    parse_float,
    sniff_delimiter,
)
from app.errors import ApiError


def _codes(parsed):
    return [warning.code for warning in parsed.warnings]


def _warning(parsed, code):
    for warning in parsed.warnings:
        if warning.code == code:
            return warning
    raise AssertionError(f"no {code} warning in {_codes(parsed)}")


# --------------------------------------------------------------------------- #
# decode
# --------------------------------------------------------------------------- #


def test_decode_strips_a_utf8_bom():
    text, encoding = decode("\ufeffa,b\n1,2\n".encode("utf-8"))
    assert text.startswith("a,b")
    assert encoding == "utf-8-sig"


def test_decode_falls_back_to_cp1252():
    text, encoding = decode("name\nCaf\xe9\n".encode("cp1252"))
    assert encoding == "cp1252"
    assert "Caf\xe9" in text


def test_decode_rejects_undecodable_bytes():
    with pytest.raises(ApiError) as excinfo:
        decode(b"a,b\n\x81\x8d,2\n")
    assert excinfo.value.code == "csv_parse_error"
    assert excinfo.value.details == {"reason": "undecodable"}
    assert excinfo.value.message == (
        "The file is not valid UTF-8 or Windows-1252 text, so it cannot be read as CSV. "
        "Save the file as UTF-8 and upload it again."
    )


# --------------------------------------------------------------------------- #
# value helpers
# --------------------------------------------------------------------------- #


@pytest.mark.parametrize(
    "value,expected",
    [
        ("12.5", 12.5),
        ("  -3 ", -3.0),
        ("+4", 4.0),
        (".5", 0.5),
        ("1e3", 1000.0),
        ("1.5E-2", 0.015),
        ("0", 0.0),
    ],
)
def test_parse_float_accepts_numbers(value, expected):
    assert parse_float(value) == expected


@pytest.mark.parametrize(
    "value",
    ["", "  ", "abc", "1,000", "1_000", "inf", "-inf", "nan", "12%", "1.2.3", None],
)
def test_parse_float_rejects_non_numbers(value):
    assert parse_float(value) is None


@pytest.mark.parametrize(
    "value",
    ["", "   ", "NA", "n/a", "NaN", "nan", "null", "NULL", "None", "-", "?", None],
)
def test_is_missing_recognises_the_documented_tokens(value):
    assert is_missing(value) is True


@pytest.mark.parametrize("value", ["0", "north", "N", "-", "?"][:2] + ["north", "0"])
def test_is_missing_keeps_real_values(value):
    assert is_missing(value) is False


# --------------------------------------------------------------------------- #
# delimiter detection
# --------------------------------------------------------------------------- #


def test_sniff_detects_a_comma():
    assert sniff_delimiter("a,b\n1,2\n3,4\n") == ","


def test_sniff_detects_a_semicolon():
    assert sniff_delimiter("a;b\n1;2\n3;4\n") == ";"


def test_sniff_detects_a_tab():
    assert sniff_delimiter("a\tb\n1\t2\n3\t4\n") == "\t"


def test_sniff_detects_a_pipe():
    assert sniff_delimiter("a|b\n1|2\n3|4\n") == "|"


def test_sniff_returns_empty_string_for_a_single_column_table():
    assert sniff_delimiter("amount\n1\n2\n3\n") == ""


def test_sniff_rejects_a_file_without_a_delimiter():
    with pytest.raises(ApiError) as excinfo:
        sniff_delimiter("just some prose\nwith no structure at all\n")
    assert excinfo.value.code == "csv_parse_error"
    assert excinfo.value.details == {"reason": "no_delimiter"}
    assert excinfo.value.message == (
        "No delimiter was found. The file must be a table separated by commas, semicolons, "
        "tabs or pipes, with a header row."
    )


def test_sniff_prefers_the_most_consistent_candidate():
    text = "a;b\n1;2\n3;4\n5;6\n"
    assert sniff_delimiter(text) == ";"


def test_sniff_tolerates_a_tenth_of_inconsistent_rows():
    lines = ["a,b"] + ["1,2"] * 8 + ["broken"]
    assert sniff_delimiter("\n".join(lines) + "\n") == ","


def test_sniff_rejects_a_file_that_is_not_consistent():
    lines = ["a,b"] + ["1,2"] * 3 + ["1,2,3,4"] * 6
    with pytest.raises(ApiError) as excinfo:
        sniff_delimiter("\n".join(lines) + "\n")
    assert excinfo.value.details == {"reason": "no_delimiter"}


# --------------------------------------------------------------------------- #
# parse: structure
# --------------------------------------------------------------------------- #


def test_parse_reads_a_simple_table():
    parsed = parse("date,amount\n2024-01-01,12.5\n2024-01-02,8\n", ",")
    assert [column.name for column in parsed.columns] == ["date", "amount"]
    assert parsed.row_count == 2
    assert parsed.column_count == 2
    assert parsed.rows[0] == ["2024-01-01", "12.5"]
    assert parsed.numeric_columns == ["amount"]
    assert parsed.datetime_columns == ["date"]


def test_parse_handles_crlf_line_endings():
    parsed = parse("a,b\r\n1,2\r\n3,4\r\n", ",")
    assert parsed.row_count == 2
    assert parsed.rows == [["1", "2"], ["3", "4"]]


def test_parse_handles_cr_only_line_endings():
    parsed = parse("a,b\r1,2\r3,4\r", ",")
    assert parsed.row_count == 2


def test_parse_handles_quoted_fields_with_commas_and_newlines():
    text = 'a,b\n1,"hello, world"\n2,"line one\nline two"\n'
    parsed = parse(text, ",")
    assert parsed.row_count == 2
    assert parsed.rows[0][1] == "hello, world"
    assert parsed.rows[1][1] == "line one\nline two"


def test_parse_handles_escaped_double_quotes():
    parsed = parse('a,b\n1,"say ""hi"""\n', ",")
    assert parsed.rows[0][1] == 'say "hi"'


def test_parse_ignores_completely_empty_lines():
    parsed = parse("a,b\n1,2\n\n\n3,4\n", ",")
    assert parsed.row_count == 2
    assert parsed.rows == [["1", "2"], ["3", "4"]]


def test_parse_keeps_column_names_exactly_as_written():
    parsed = parse('"Total Amount (€)","naïve col"\n1,2\n', ",")
    assert [column.name for column in parsed.columns] == ["Total Amount (€)", "naïve col"]


def test_parse_renames_empty_and_duplicate_columns():
    parsed = parse("amount,,amount,amount\n1,2,3,4\n", ",")
    assert [column.name for column in parsed.columns] == [
        "amount",
        "column_2",
        "amount_2",
        "amount_3",
    ]
    warning = _warning(parsed, "renamed_columns")
    assert warning.count == 3
    assert warning.columns == ["column_2", "amount_2", "amount_3"]
    assert warning.message == (
        "3 column names were empty or duplicated and were renamed: "
        "column_2, amount_2, amount_3."
    )


def test_parse_reports_a_single_column_file():
    parsed = parse("amount\n1\n2\n3\n", "")
    assert parsed.column_count == 1
    assert parsed.delimiter == ""
    warning = _warning(parsed, "single_column")
    assert warning.message == "This file has one column (amount); detection can run on it."


def test_parse_reports_a_single_non_numeric_column():
    parsed = parse("notes\nhello\nworld\n", "")
    assert parsed.numeric_columns == []
    assert _warning(parsed, "single_column").message == (
        "This file has one column (notes); it is not numeric, so detection cannot run."
    )
    assert "no_numeric_columns" in _codes(parsed)


# --------------------------------------------------------------------------- #
# parse: missing values and typing
# --------------------------------------------------------------------------- #


def test_parse_treats_missing_tokens_as_missing():
    parsed = parse("amount\n1\nNA\n\nnull\n5\n", "")
    assert parsed.rows == [["1"], [None], [None], ["5"]]
    assert parsed.columns[0].missing_count == 2
    warning = _warning(parsed, "missing_values")
    assert warning.count == 2
    assert warning.columns == ["amount"]
    assert warning.message == (
        "2 values are missing in 1 column (amount); missing numeric values are imputed "
        "with the column median when detection runs."
    )


def test_parse_types_numeric_datetime_and_text_columns():
    text = (
        "when,amount,region\n"
        "2024-01-01,12.5,north\n"
        "2024-01-02,8,south\n"
        "2024-01-03,9.5,north\n"
    )
    parsed = parse(text, ",")
    types = {column.name: column.type for column in parsed.columns}
    assert types == {"when": "datetime", "amount": "numeric", "region": "text"}
    assert parsed.numeric_columns == ["amount"]
    assert parsed.datetime_columns == ["when"]


def test_parse_requires_eighty_percent_numeric_to_call_a_column_numeric():
    rows = ["1", "2", "3", "4", "oops"]
    parsed = parse("amount\n" + "\n".join(rows) + "\n", "")
    assert parsed.columns[0].type == "numeric"
    warning = _warning(parsed, "non_numeric_values")
    assert warning.count == 1
    assert warning.columns == ["amount"]
    assert warning.message == (
        "1 value in column amount is not a number and was treated as missing."
    )


def test_parse_falls_back_to_text_below_the_numeric_threshold():
    rows = ["1", "2", "oops", "nope", "never"]
    parsed = parse("amount\n" + "\n".join(rows) + "\n", "")
    assert parsed.columns[0].type == "text"
    assert parsed.numeric_columns == []


def test_parse_reports_non_numeric_columns():
    text = "amount,region,notes\n1,north,a\n2,south,b\n"
    parsed = parse(text, ",")
    warning = _warning(parsed, "non_numeric_columns")
    assert warning.count == 2
    assert warning.columns == ["region", "notes"]
    assert warning.message == (
        "2 columns (region, notes) are not numeric and cannot be analysed. "
        "Numeric columns: amount."
    )


def test_parse_reports_no_numeric_columns():
    parsed = parse("region,notes\nnorth,a\nsouth,b\n", ",")
    warning = _warning(parsed, "no_numeric_columns")
    assert warning.message == "No column in this file is numeric, so detection cannot run."
    assert "non_numeric_columns" not in _codes(parsed)


def test_parse_collects_up_to_three_sample_values():
    parsed = parse("amount\n1\n2\n3\n4\n", "")
    assert parsed.columns[0].sample_values == ["1", "2", "3"]


def test_parse_builds_five_sample_rows():
    rows = "\n".join(f"{index}" for index in range(10))
    parsed = parse("amount\n" + rows + "\n", "")
    assert len(parsed.sample_rows) == 5
    assert parsed.sample_rows[0] == {"row_index": 0, "values": ["0"]}
    assert parsed.sample_rows[4] == {"row_index": 4, "values": ["4"]}


# --------------------------------------------------------------------------- #
# parse: malformed rows
# --------------------------------------------------------------------------- #


def test_parse_pads_and_truncates_rows_with_the_wrong_field_count():
    text = "a,b,c\n1,2\n3,4,5,6\n7,8,9\n"
    parsed = parse(text, ",")
    assert parsed.row_count == 3
    assert parsed.rows[0] == ["1", "2", None]
    assert parsed.rows[1] == ["3", "4", "5"]
    warning = _warning(parsed, "repaired_rows")
    assert warning.count == 2
    assert warning.row_indexes == [0, 1]
    assert warning.message == (
        "2 rows had a different number of fields than the header and were repaired "
        "(row 0: 1 field added, row 1: 1 field dropped)."
    )


def test_parse_skips_a_row_that_cannot_be_parsed():
    lines = ["a,b"] + ["1,2"] * 8 + ['"broken']
    parsed = parse("\n".join(lines) + "\n", ",")
    assert parsed.row_count == 8
    warning = _warning(parsed, "skipped_rows")
    assert warning.count == 1
    assert warning.row_indexes == [8]
    assert warning.message == (
        "1 row could not be parsed and was left out of the dataset (row 8)."
    )


def test_parse_refuses_a_file_above_the_ten_percent_broken_line_boundary():
    lines = ["a,b"] + ["1,2"] * 7 + ['"broken'] * 2
    with pytest.raises(ApiError) as excinfo:
        parse("\n".join(lines) + "\n", ",")
    assert excinfo.value.code == "csv_parse_error"
    assert excinfo.value.details == {"reason": "broken_quoting"}
    assert excinfo.value.message == (
        "More than 10 % of the lines are not valid CSV (broken quoting). "
        "Fix the double quotes in the file and upload it again."
    )


def test_parse_accepts_exactly_ten_percent_broken_lines():
    lines = ["a,b"] + ["1,2"] * 8 + ['"broken']
    parsed = parse("\n".join(lines) + "\n", ",")
    assert parsed.row_count == 8
    assert _warning(parsed, "skipped_rows").count == 1


def test_parse_repairs_a_row_merged_by_a_broken_quote():
    text = 'a,b\n1,2\n"3,4\n5,6"\n7,8\n'
    parsed = parse(text, ",")
    assert parsed.row_count == 3
    assert parsed.rows[1] == ["3,4\n5,6", None]
    assert _warning(parsed, "repaired_rows").count == 1


def test_parse_reports_a_broken_header():
    with pytest.raises(ApiError) as excinfo:
        parse('"a,b\n1,2\n3,4\n', ",")
    assert excinfo.value.code == "csv_parse_error"
    assert excinfo.value.details == {"reason": "broken_header"}
    assert excinfo.value.message == (
        "The header row is not valid CSV, for example an unterminated double quote. "
        "Fix the quoting in the first row and upload it again."
    )


# --------------------------------------------------------------------------- #
# parse: limits
# --------------------------------------------------------------------------- #


def test_parse_refuses_a_file_with_no_data_rows():
    with pytest.raises(ApiError) as excinfo:
        parse("a,b\n", ",")
    assert excinfo.value.code == "empty_file"
    assert excinfo.value.message == (
        "The file has a header row but no data rows. "
        "Upload a .csv file with at least one data row."
    )


def test_parse_refuses_a_file_with_no_content():
    with pytest.raises(ApiError) as excinfo:
        parse("\n\n   \n", ",")
    assert excinfo.value.code == "empty_file"
    assert excinfo.value.message == (
        "The file is empty. Upload a .csv file with a header row and at least one data row."
    )


def test_parse_refuses_more_than_two_hundred_columns():
    header = ",".join(f"c{index}" for index in range(201))
    row = ",".join("1" for _ in range(201))
    with pytest.raises(ApiError) as excinfo:
        parse(f"{header}\n{row}\n", ",")
    assert excinfo.value.code == "too_many_columns"
    assert excinfo.value.details == {"column_count": 201, "max_columns": 200}
    assert excinfo.value.message == "The file has 201 columns; the maximum is 200."


def test_parse_refuses_more_than_fifty_thousand_rows():
    text = "amount\n" + "1\n" * 50_001
    with pytest.raises(ApiError) as excinfo:
        parse(text, "")
    assert excinfo.value.code == "too_many_rows"
    assert excinfo.value.details == {"row_count": 50_001, "max_rows": 50_000}
    assert excinfo.value.message == "The file has 50,001 data rows; the maximum is 50,000."


def test_parse_accepts_exactly_fifty_thousand_rows():
    text = "amount\n" + "1\n" * 50_000
    parsed = parse(text, "")
    assert parsed.row_count == 50_000
