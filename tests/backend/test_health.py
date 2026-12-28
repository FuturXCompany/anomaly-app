"""GET /api/health and GET /api/config."""

from __future__ import annotations


def test_health_returns_status_and_version(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": "0.1.0"}


def test_health_does_not_touch_the_dataset_store(client):
    from app.store import default_store

    client.get("/api/health")
    assert len(default_store) == 0


def test_config_exposes_every_documented_limit(client):
    response = client.get("/api/config")
    assert response.status_code == 200
    assert response.json() == {
        "max_file_size_bytes": 10485760,
        "max_rows": 50000,
        "max_columns": 200,
        "max_detect_cells": 1000000,
        "max_default_selected_columns": 10,
        "accepted_extensions": [".csv"],
        "sample_rows": 5,
        "score_decimals": 4,
        "contamination": {"default": 0.05, "min": 0.001, "max": 0.5, "step": 0.001},
        "min_rows_for_detection": 10,
    }


def test_unknown_api_path_returns_the_error_envelope(client):
    response = client.get("/api/does-not-exist")
    assert response.status_code == 404
    body = response.json()
    assert set(body) == {"error"}
    assert body["error"]["code"] == "not_found"
    assert body["error"]["message"] == (
        "There is no API endpoint at this path. The available endpoints are "
        "GET /api/health, GET /api/config, POST /api/datasets, "
        "DELETE /api/datasets/{id} and POST /api/detect."
    )
    assert body["error"]["details"] == {}


def test_unknown_api_path_is_not_served_the_spa(client):
    response = client.post("/api/nope")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"
