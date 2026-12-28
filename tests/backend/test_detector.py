"""Unit tests for the detection pipeline."""

from __future__ import annotations

import pytest

from app.detector import detect
from app.errors import ApiError


def _matrix(rows):
    return [[str(value) for value in row] for row in rows]


def _base_rows(count=40):
    rows = []
    for index in range(count):
        rows.append([10 + index * 0.5, 2 + index % 5])
    rows[7] = [9999.99, 500]
    rows[19] = [-4321.5, 1]
    rows[31] = [0.01, 999]
    return rows


def test_detect_scores_every_row_and_labels_it():
    rows = _base_rows()
    result = detect(_matrix(rows), ["amount", "quantity"], 0.05)
    assert result.rows_analysed == 40
    assert len(result.scores) == 40
    assert len(result.statuses) == 40
    assert set(result.statuses) <= {"Normal", "Anomaly"}


def test_detect_scores_are_between_zero_and_one():
    result = detect(_matrix(_base_rows()), ["amount", "quantity"], 0.05)
    assert all(0.0 <= score <= 1.0 for score in result.scores)
    assert min(result.scores) == 0.0
    assert max(result.scores) == 1.0


def test_detect_rounds_scores_to_four_decimals():
    result = detect(_matrix(_base_rows()), ["amount", "quantity"], 0.05)
    for score in result.scores:
        assert round(score, 4) == score


def test_detect_ranks_the_obvious_outliers_highest():
    result = detect(_matrix(_base_rows()), ["amount", "quantity"], 0.05)
    top_three = sorted(
        range(len(result.scores)), key=lambda index: result.scores[index], reverse=True
    )[:3]
    assert set(top_three) == {7, 19, 31}
    flagged = {index for index, status in enumerate(result.statuses) if status == "Anomaly"}
    assert flagged
    assert flagged <= {7, 19, 31}


def test_detect_is_deterministic():
    rows = _matrix(_base_rows())
    first = detect(rows, ["amount", "quantity"], 0.05)
    second = detect(rows, ["amount", "quantity"], 0.05)
    assert first.scores == second.scores
    assert first.statuses == second.statuses
    assert first.threshold_score == second.threshold_score


def test_detect_summary_matches_the_statuses():
    result = detect(_matrix(_base_rows()), ["amount", "quantity"], 0.05)
    anomaly_count = sum(1 for status in result.statuses if status == "Anomaly")
    assert result.anomaly_count == anomaly_count
    assert result.anomaly_percentage == round(anomaly_count / 40 * 100, 2)
    anomaly_scores = [
        score for score, status in zip(result.scores, result.statuses) if status == "Anomaly"
    ]
    assert result.threshold_score == (min(anomaly_scores) if anomaly_scores else None)


def test_detect_raising_contamination_flags_more_rows():
    rows = _matrix(_base_rows())
    low = detect(rows, ["amount", "quantity"], 0.01)
    high = detect(rows, ["amount", "quantity"], 0.3)
    assert high.anomaly_count > low.anomaly_count


def test_detect_imputes_missing_values_with_the_column_median():
    rows = _base_rows()
    with_missing = [list(row) for row in rows]
    with_missing[3][0] = None
    median = sorted(row[0] for row in rows)[len(rows) // 2]
    imputed = [list(row) for row in rows]
    imputed[3][0] = median
    first = detect(_matrix(with_missing), ["amount", "quantity"], 0.05)
    second = detect(_matrix(imputed), ["amount", "quantity"], 0.05)
    assert first.scores == second.scores
    assert first.statuses == second.statuses


def test_detect_treats_non_numeric_values_as_missing():
    rows = _base_rows()
    with_text = [list(row) for row in rows]
    with_text[3][0] = "n/a"
    with_none = [list(row) for row in rows]
    with_none[3][0] = None
    first = detect(_matrix(with_text), ["amount", "quantity"], 0.05)
    second = detect(_matrix(with_none), ["amount", "quantity"], 0.05)
    assert first.scores == second.scores


def test_detect_runs_on_a_single_column():
    rows = [[row[0]] for row in _base_rows()]
    result = detect(_matrix(rows), ["amount"], 0.05)
    assert result.rows_analysed == 40
    assert result.anomaly_count >= 1


def test_detect_ignores_a_constant_column():
    rows = [[row[0], 7] for row in _base_rows()]
    with_constant = detect(_matrix(rows), ["amount", "constant"], 0.05)
    without = detect(_matrix([[row[0]] for row in rows]), ["amount"], 0.05)
    assert with_constant.statuses == without.statuses


def test_detect_gives_every_row_zero_when_all_rows_are_identical():
    rows = [[5, 5] for _ in range(20)]
    result = detect(_matrix(rows), ["a", "b"], 0.05)
    assert result.scores == [0.0] * 20
    assert result.rows_analysed == 20


def test_detect_rejects_a_column_with_no_numeric_values():
    rows = [[row[0], "north"] for row in _base_rows()]
    with pytest.raises(ApiError) as excinfo:
        detect(_matrix(rows), ["amount", "region"], 0.05)
    assert excinfo.value.code == "column_not_numeric"
    assert excinfo.value.details["column"] == "region"


def test_detect_rejects_too_few_rows():
    rows = [[1, 2], [3, 4], [5, 6], [7, 8]]
    with pytest.raises(ApiError) as excinfo:
        detect(_matrix(rows), ["a", "b"], 0.05)
    assert excinfo.value.code == "insufficient_rows"
    assert excinfo.value.details == {"row_count": 4, "min_rows_for_detection": 10}
    assert excinfo.value.message == "Detection needs at least 10 data rows; this dataset has 4."


def test_detect_accepts_exactly_ten_rows():
    rows = [[index, index * 2] for index in range(10)]
    result = detect(_matrix(rows), ["a", "b"], 0.05)
    assert result.rows_analysed == 10


def test_detect_accepts_the_contamination_bounds():
    rows = _matrix(_base_rows())
    assert detect(rows, ["amount", "quantity"], 0.001).rows_analysed == 40
    assert detect(rows, ["amount", "quantity"], 0.5).rows_analysed == 40
