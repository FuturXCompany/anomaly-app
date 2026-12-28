"""Fixtures for the end-to-end acceptance suite.

These tests exercise the product as it ships: one uvicorn process serving the
JSON API and the built web interface from the same origin, driven over HTTP on
127.0.0.1. Nothing here leaves the loopback interface, so the suite needs no
network and no external services.
"""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"
FRONTEND_INDEX = FRONTEND_DIST / "index.html"

SKIP_REASON = (
    "the web interface is not built: frontend/dist/index.html is absent, so the product "
    "cannot be served from one origin yet. Run `npm ci && npm run build` in frontend/ and "
    "run this suite again."
)

STARTUP_TIMEOUT_SECONDS = 60.0


def pytest_collection_modifyitems(config, items):
    """Skip the whole suite while the interface has not been built."""

    if FRONTEND_INDEX.is_file():
        return
    skip = pytest.mark.skip(reason=SKIP_REASON)
    for item in items:
        item.add_marker(skip)


def _free_port() -> int:
    """A port the operating system has just confirmed is free on the loopback."""

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _wait_until_ready(process: subprocess.Popen, base_url: str, log_path: Path) -> None:
    """Block until GET /api/health answers 200, or fail with the server log."""

    deadline = time.monotonic() + STARTUP_TIMEOUT_SECONDS
    with httpx.Client(base_url=base_url, timeout=5.0, trust_env=False) as client:
        while True:
            if process.poll() is not None:
                pytest.fail(
                    f"the server exited with code {process.returncode} before it answered "
                    f"GET /api/health:\n{log_path.read_text(encoding='utf-8')}"
                )
            try:
                if client.get("/api/health").status_code == 200:
                    return
            except httpx.HTTPError:
                pass
            if time.monotonic() > deadline:
                pytest.fail(
                    f"the server did not answer GET /api/health within "
                    f"{STARTUP_TIMEOUT_SECONDS:.0f} seconds:\n"
                    f"{log_path.read_text(encoding='utf-8')}"
                )
            time.sleep(0.2)


@pytest.fixture(scope="session")
def server_url(tmp_path_factory):
    """Start the product and yield the URL it answers on."""

    if not FRONTEND_INDEX.is_file():
        pytest.skip(SKIP_REASON)

    port = _free_port()
    log_path = tmp_path_factory.mktemp("server") / "uvicorn.log"

    env = dict(os.environ)
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    # The image serves the built interface from /app/static; point the process at
    # the same directory in the repository.
    env["ANOMALY_APP_STATIC_DIR"] = str(FRONTEND_DIST)

    with log_path.open("w", encoding="utf-8") as log_file:
        process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--workers",
                "1",
                "--app-dir",
                str(BACKEND_DIR),
            ],
            cwd=str(REPO_ROOT),
            env=env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
        )

        base_url = f"http://127.0.0.1:{port}"
        try:
            _wait_until_ready(process, base_url, log_path)
            yield base_url
        finally:
            process.terminate()
            try:
                process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=15)


@pytest.fixture
def api(server_url):
    """An HTTP client bound to the running product."""

    with httpx.Client(base_url=server_url, timeout=30.0, trust_env=False) as client:
        yield client
