"""Pure CSV decoding, delimiter sniffing, parsing and column typing.

No FastAPI imports: every function here is unit-testable on its own.
"""

from __future__ import annotations

import csv
import math
import re
import warnings as _warnings
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from .config import (
    DATETIME_COLUMN_THRESHOLD,
    DELIMITER_CANDIDATES,
    DELIMITER_CONSISTENCY,
    DELIMITER_SAMPLE_BYTES,
    ENCODINGS,
    MAX_BROKEN_LINE_RATIO,
    MAX_COLUMNS,
    MAX_ROWS,
    MISSING_TOKENS,
    NUMERIC_COLUMN_THRESHOLD,
    SAMPLE_ROWS,
    SAMPLE_VALUES,
    WARNING_ROW_INDEX_CAP,
)
from .errors import ApiError

MSG_EMPTY_FILE = (
    "The file is empty. Upload a .csv file with a header row and at least one data row."
)
MSG_NO_DATA_ROWS = (
    "The file has a header row but no data rows. Upload a .csv file with at least one data row."
)
MSG_UNDECODABLE = (
    "The file is not valid UTF-8 or Windows-1252 text, so it cannot be read as CSV. "
    "Save the file as UTF-8 and upload it again."
)
MSG_NO_DELIMITER = (
    "No delimiter was found. The file must be a table separated by commas, semicolons, "
    "tabs or pipes, with a header row."
)
MSG_BROKEN_HEADER = (
    "The header row is not valid CSV, for example an unterminated double quote. "
    "Fix the quoting in the first row and upload it again."
)
MSG_BROKEN_QUOTING = (
    "More than 10 % of the lines are not valid CSV (broken quoting). "
    "Fix the double quotes in the file and upload it again."
)

_FLOAT_RE = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$")


# --------------------------------------------------------------------------- #
# Value helpers
# --------------------------------------------------------------------------- #


def parse_float(value: str | None) -> float | None:
    """Parse a CSV cell as a float, or return None when it is not a number.

    Leading and trailing whitespace is ignored. A sign, a decimal point and an
    exponent are allowed; thousands separators, ``inf`` and ``nan`` are not.
    """

    if value is None:
        return None
    text = value.strip()
    if not _FLOAT_RE.match(text):
        return None
    try:
        number = float(text)
    except ValueError:
        return None
    if not math.isfinite(number):
        return None
    return number


def is_missing(value: str | None) -> bool:
    """True when a field is empty or one of the documented missing tokens."""

    if value is None:
        return True
    return value.strip().lower() in MISSING_TOKENS


def _plural(count: int, singular: str, plural: str) -> str:
    return singular if count == 1 else plural


# --------------------------------------------------------------------------- #
# Decoding and delimiter detection
# --------------------------------------------------------------------------- #


def decode(data: bytes) -> tuple[str, str]:
    """Decode the uploaded bytes, returning the text and the encoding used."""

    for encoding in ENCODINGS:
        try:
            return data.decode(encoding), encoding
        except (UnicodeDecodeError, LookupError):
            continue
    raise ApiError(422, "csv_parse_error", MSG_UNDECODABLE, {"reason": "undecodable"})


def _split_lines(text: str) -> list[str]:
    return text.replace("\r\n", "\n").replace("\r", "\n").split("\n")


def _sample_lines(text: str) -> list[str]:
    """The non-empty lines of the first 64 KiB of the text."""

    sample = text[:DELIMITER_SAMPLE_BYTES]
    if len(text) > DELIMITER_SAMPLE_BYTES:
        cut = sample.rfind("\n")
        if cut < 0:
            cut = sample.rfind("\r")
        if cut > 0:
            sample = sample[:cut]
    return [line for line in _split_lines(sample) if line.strip() != ""]


def _field_count(line: str, delimiter: str) -> int | None:
    try:
        return len(next(csv.reader([line], delimiter=delimiter, strict=True)))
    except csv.Error:
        return None


def _is_single_column(text: str, lines: list[str]) -> bool:
    sample = text[:DELIMITER_SAMPLE_BYTES]
    for candidate in DELIMITER_CANDIDATES:
        if candidate in sample:
            return False
    if len(lines) < 2:
        return False
    for line in lines:
        if _field_count(line, ",") != 1:
            return False
    return True


def sniff_delimiter(text: str) -> str:
    """Pick the delimiter of the file, or ``""`` for a single-column table.

    Raises ``ApiError`` with ``csv_parse_error`` / ``no_delimiter`` when the
    text is neither a delimited table nor a consistent single-column table.
    """

    lines = _sample_lines(text)
    if not lines:
        return ""
    header = lines[0]

    best: tuple[float, int, str] | None = None
    for order, delimiter in enumerate(DELIMITER_CANDIDATES):
        if delimiter not in header:
            continue
        header_count = _field_count(header, delimiter)
        if header_count is None:
            # The header itself is broken; keep the candidate so that the
            # header check can report broken_header instead of no_delimiter.
            header_count = header.count(delimiter) + 1
        if header_count < 2:
            continue
        counts: list[int] = [header_count]
        for line in lines[1:]:
            count = _field_count(line, delimiter)
            if count is not None:
                counts.append(count)
        if not counts:
            continue
        modal = Counter(counts).most_common(1)[0][0]
        if modal != header_count:
            continue
        share = sum(1 for count in counts if count == modal) / len(counts)
        if share < DELIMITER_CONSISTENCY:
            continue
        if best is None or share > best[0]:
            best = (share, order, delimiter)

    if best is not None:
        return best[2]
    if _is_single_column(text, lines):
        return ""
    raise ApiError(422, "csv_parse_error", MSG_NO_DELIMITER, {"reason": "no_delimiter"})


# --------------------------------------------------------------------------- #
# Parsing
# --------------------------------------------------------------------------- #


@dataclass
class ColumnInfo:
    index: int
    name: str
    type: str
    missing_count: int
    sample_values: list[str] = field(default_factory=list)


@dataclass
class ParseWarning:
    code: str
    message: str
    count: int
    columns: list[str] | None = None
    row_indexes: list[int] | None = None


@dataclass
class ParsedCsv:
    delimiter: str
    columns: list[ColumnInfo]
    rows: list[list[str | None]]
    numeric_columns: list[str]
    datetime_columns: list[str]
    sample_rows: list[dict[str, Any]]
    warnings: list[ParseWarning]

    @property
    def row_count(self) -> int:
        return len(self.rows)

    @property
    def column_count(self) -> int:
        return len(self.columns)


def _scan_quotes(line: str, delimiter: str, in_quotes: bool) -> bool:
    """Return the quote state after scanning one physical line."""

    field_start = not in_quotes
    index = 0
    length = len(line)
    while index < length:
        char = line[index]
        if in_quotes:
            if char == '"':
                if index + 1 < length and line[index + 1] == '"':
                    index += 2
                    continue
                in_quotes = False
                field_start = False
        else:
            if char == '"' and field_start:
                in_quotes = True
            elif char == delimiter:
                field_start = True
            else:
                field_start = False
        index += 1
    return in_quotes


def _assemble_records(data_lines: list[str], delimiter: str) -> list[tuple[str, int, int]]:
    """Group physical lines into records, keeping quoted newlines inside a record.

    Returns ``(record_text, line_count, first_line_index)`` tuples.
    """

    records: list[tuple[str, int, int]] = []
    buffer: list[str] = []
    in_quotes = False
    start = 0
    for index, line in enumerate(data_lines):
        if not buffer:
            start = index
        buffer.append(line)
        in_quotes = _scan_quotes(line, delimiter, in_quotes)
        if not in_quotes:
            records.append(("\n".join(buffer), len(buffer), start))
            buffer = []
    if buffer:
        records.append(("\n".join(buffer), len(buffer), start))
    return records


def _column_names(header_fields: list[str]) -> tuple[list[str], list[str]]:
    used: set[str] = set()
    names: list[str] = []
    renamed: list[str] = []
    for position, raw in enumerate(header_fields, start=1):
        base = raw if raw.strip() != "" else f"column_{position}"
        name = base
        if name in used:
            suffix = 2
            while f"{base}_{suffix}" in used:
                suffix += 1
            name = f"{base}_{suffix}"
        if name != raw:
            renamed.append(name)
        used.add(name)
        names.append(name)
    return names, renamed


def _datetime_hits(values: list[str]) -> int:
    """How many of the given values pandas parses as a date or a time.

    Every distinct string is parsed once, so a column with many repeated values
    costs one parse per distinct value. A value that is itself a plain number is
    never counted: a number is not a date, and pandas would otherwise read a
    short numeric string as an offset from the epoch.
    """

    candidates = [value for value in dict.fromkeys(values) if parse_float(value) is None]
    if not candidates:
        return 0
    try:
        import pandas as pd
    except Exception:  # pragma: no cover - pandas is a hard dependency
        return 0
    series = pd.Series(candidates, dtype="object")
    parsed = None
    with _warnings.catch_warnings():
        _warnings.simplefilter("ignore")
        for kwargs in ({"format": "mixed"}, {}):
            try:
                parsed = pd.to_datetime(series, errors="coerce", **kwargs)
            except Exception:
                continue
            break
    if parsed is None:
        return 0
    hits = {
        value
        for value, stamp in zip(candidates, parsed)
        if not bool(pd.isna(stamp))
    }
    return sum(1 for value in values if value in hits)


def _classify_column(values: list[str]) -> str:
    """Return ``numeric``, ``datetime`` or ``text`` for one column.

    The documented rule is applied in order: ``numeric`` when at least 80 % of
    the non-missing values parse as a float, otherwise ``datetime`` when at least
    80 % of them parse with ``pandas.to_datetime(..., errors="coerce")``,
    otherwise ``text``. No shape heuristic sits in front of pandas, so a column
    such as ``2024-01`` is typed ``datetime`` exactly as pandas reads it.
    """

    if not values:
        return "text"
    numeric_hits = sum(1 for value in values if parse_float(value) is not None)
    if numeric_hits / len(values) >= NUMERIC_COLUMN_THRESHOLD:
        return "numeric"
    if _datetime_hits(values) / len(values) >= DATETIME_COLUMN_THRESHOLD:
        return "datetime"
    return "text"


def parse(text: str, delimiter: str) -> ParsedCsv:
    """Parse decoded CSV text into columns, rows, sample rows and warnings."""

    lines = _split_lines(text)
    non_empty = [line for line in lines if line.strip() != ""]
    if not non_empty:
        raise ApiError(422, "empty_file", MSG_EMPTY_FILE, {})

    header_line = non_empty[0]
    data_lines = non_empty[1:]
    separator = delimiter or ","

    try:
        header_fields = next(csv.reader([header_line], delimiter=separator, strict=True))
    except csv.Error:
        raise ApiError(422, "csv_parse_error", MSG_BROKEN_HEADER, {"reason": "broken_header"})

    if len(header_fields) > MAX_COLUMNS:
        raise ApiError(
            422,
            "too_many_columns",
            f"The file has {len(header_fields):,} columns; the maximum is {MAX_COLUMNS:,}.",
            {"column_count": len(header_fields), "max_columns": MAX_COLUMNS},
        )

    names, renamed = _column_names(header_fields)
    column_count = len(names)

    records = _assemble_records(data_lines, separator)
    broken_lines = 0
    skipped_indexes: list[int] = []
    repaired: list[tuple[int, int, str]] = []
    rows: list[list[str | None]] = []

    for record_text, line_count, first_index in records:
        try:
            fields = next(csv.reader([record_text], delimiter=separator, strict=True))
        except csv.Error:
            broken_lines += line_count
            skipped_indexes.append(first_index)
            continue
        row_index = len(rows)
        if len(fields) < column_count:
            delta = column_count - len(fields)
            fields = fields + [""] * delta
            repaired.append((row_index, delta, "added"))
        elif len(fields) > column_count:
            delta = len(fields) - column_count
            fields = fields[:column_count]
            repaired.append((row_index, delta, "dropped"))
        rows.append([None if is_missing(value) else value for value in fields])

    if non_empty and broken_lines / len(non_empty) > MAX_BROKEN_LINE_RATIO:
        raise ApiError(422, "csv_parse_error", MSG_BROKEN_QUOTING, {"reason": "broken_quoting"})

    if not rows:
        raise ApiError(422, "empty_file", MSG_NO_DATA_ROWS, {})

    if len(rows) > MAX_ROWS:
        raise ApiError(
            422,
            "too_many_rows",
            f"The file has {len(rows):,} data rows; the maximum is {MAX_ROWS:,}.",
            {"row_count": len(rows), "max_rows": MAX_ROWS},
        )

    # --- column typing ----------------------------------------------------
    columns: list[ColumnInfo] = []
    numeric_columns: list[str] = []
    datetime_columns: list[str] = []
    non_numeric_columns: list[str] = []
    non_numeric_value_counts: dict[str, int] = {}
    missing_columns: list[str] = []
    total_missing = 0

    for index, name in enumerate(names):
        values = [row[index] for row in rows if row[index] is not None]
        missing_count = len(rows) - len(values)
        if missing_count:
            missing_columns.append(name)
            total_missing += missing_count
        column_type = _classify_column(values)
        if column_type == "numeric":
            bad = sum(1 for value in values if parse_float(value) is None)
            if bad:
                non_numeric_value_counts[name] = bad
            numeric_columns.append(name)
        elif column_type == "datetime":
            datetime_columns.append(name)
        else:
            non_numeric_columns.append(name)
        columns.append(
            ColumnInfo(
                index=index,
                name=name,
                type=column_type,
                missing_count=missing_count,
                sample_values=values[:SAMPLE_VALUES],
            )
        )

    # --- warnings ---------------------------------------------------------
    warnings: list[ParseWarning] = []

    if total_missing:
        warnings.append(
            ParseWarning(
                code="missing_values",
                message=(
                    f"{total_missing} {_plural(total_missing, 'value is', 'values are')} missing in "
                    f"{len(missing_columns)} {_plural(len(missing_columns), 'column', 'columns')} "
                    f"({', '.join(missing_columns)}); missing numeric values are imputed with the "
                    "column median when detection runs."
                ),
                count=total_missing,
                columns=missing_columns,
            )
        )

    if repaired:
        listed = repaired[:WARNING_ROW_INDEX_CAP]
        details = ", ".join(
            f"row {row_index}: {delta} {_plural(delta, 'field', 'fields')} {action}"
            for row_index, delta, action in listed
        )
        if len(repaired) > WARNING_ROW_INDEX_CAP:
            details += ", …"
        warnings.append(
            ParseWarning(
                code="repaired_rows",
                message=(
                    f"{len(repaired)} {_plural(len(repaired), 'row', 'rows')} had a different number "
                    f"of fields than the header and {_plural(len(repaired), 'was', 'were')} repaired "
                    f"({details})."
                ),
                count=len(repaired),
                row_indexes=[row_index for row_index, _, _ in listed],
            )
        )

    if skipped_indexes:
        listed_indexes = skipped_indexes[:WARNING_ROW_INDEX_CAP]
        details = ", ".join(f"row {row_index}" for row_index in listed_indexes)
        if len(skipped_indexes) > WARNING_ROW_INDEX_CAP:
            details += ", …"
        warnings.append(
            ParseWarning(
                code="skipped_rows",
                message=(
                    f"{len(skipped_indexes)} {_plural(len(skipped_indexes), 'row', 'rows')} could not "
                    f"be parsed and {_plural(len(skipped_indexes), 'was', 'were')} left out of the "
                    f"dataset ({details})."
                ),
                count=len(skipped_indexes),
                row_indexes=listed_indexes,
            )
        )

    if non_numeric_value_counts:
        total_bad = sum(non_numeric_value_counts.values())
        bad_columns = list(non_numeric_value_counts.keys())
        if len(bad_columns) == 1:
            message = (
                f"{total_bad} {_plural(total_bad, 'value', 'values')} in column {bad_columns[0]} "
                f"{_plural(total_bad, 'is', 'are')} not a number and "
                f"{_plural(total_bad, 'was', 'were')} treated as missing."
            )
        else:
            message = (
                f"{total_bad} {_plural(total_bad, 'value', 'values')} in {len(bad_columns)} columns "
                f"({', '.join(bad_columns)}) are not numbers and were treated as missing."
            )
        warnings.append(
            ParseWarning(
                code="non_numeric_values",
                message=message,
                count=total_bad,
                columns=bad_columns,
            )
        )

    if not numeric_columns:
        warnings.append(
            ParseWarning(
                code="no_numeric_columns",
                message="No column in this file is numeric, so detection cannot run.",
                count=column_count,
                columns=names,
            )
        )
    elif non_numeric_columns:
        warnings.append(
            ParseWarning(
                code="non_numeric_columns",
                message=(
                    f"{len(non_numeric_columns)} "
                    f"{_plural(len(non_numeric_columns), 'column', 'columns')} "
                    f"({', '.join(non_numeric_columns)}) "
                    f"{_plural(len(non_numeric_columns), 'is', 'are')} not numeric and cannot be "
                    f"analysed. Numeric columns: {', '.join(numeric_columns)}."
                ),
                count=len(non_numeric_columns),
                columns=non_numeric_columns,
            )
        )

    if renamed:
        warnings.append(
            ParseWarning(
                code="renamed_columns",
                message=(
                    f"{len(renamed)} "
                    f"{_plural(len(renamed), 'column name was', 'column names were')} empty or "
                    f"duplicated and {_plural(len(renamed), 'was', 'were')} renamed: "
                    f"{', '.join(renamed)}."
                ),
                count=len(renamed),
                columns=renamed,
            )
        )

    if column_count == 1:
        only = names[0]
        if only in numeric_columns:
            message = f"This file has one column ({only}); detection can run on it."
        else:
            message = (
                f"This file has one column ({only}); it is not numeric, so detection cannot run."
            )
        warnings.append(
            ParseWarning(code="single_column", message=message, count=1, columns=[only])
        )

    sample_rows = [
        {"row_index": index, "values": list(row)}
        for index, row in enumerate(rows[:SAMPLE_ROWS])
    ]

    return ParsedCsv(
        delimiter=delimiter,
        columns=columns,
        rows=rows,
        numeric_columns=numeric_columns,
        datetime_columns=datetime_columns,
        sample_rows=sample_rows,
        warnings=warnings,
    )
