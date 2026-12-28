"""The FastAPI application: routers, static frontend, error handlers."""

from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware

from .config import APP_NAME, APP_VERSION, GZIP_MINIMUM_SIZE
from .errors import MSG_FRONTEND_NOT_BUILT, MSG_NOT_FOUND, ApiError, register_error_handlers
from .routers import config as config_router
from .routers import datasets as datasets_router
from .routers import detect as detect_router
from .routers import health as health_router

STATIC_DIR_ENV = "ANOMALY_APP_STATIC_DIR"


class ImmutableStaticFiles(StaticFiles):
    """Serves hashed build assets with a long-lived immutable cache header."""

    async def get_response(self, path: str, scope):  # type: ignore[override]
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


def resolve_static_dir() -> Path | None:
    """Locate the built frontend, or None when it has not been built."""

    candidates: list[Path] = []
    configured = os.environ.get(STATIC_DIR_ENV)
    if configured:
        candidates.append(Path(configured))
    candidates.append(Path("/app/static"))
    candidates.append(Path(__file__).resolve().parents[2] / "frontend" / "dist")
    for candidate in candidates:
        if (candidate / "index.html").is_file():
            return candidate
    return None


def create_app() -> FastAPI:
    app = FastAPI(
        title=APP_NAME,
        version=APP_VERSION,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )
    app.add_middleware(GZipMiddleware, minimum_size=GZIP_MINIMUM_SIZE)
    register_error_handlers(app)

    app.include_router(health_router.router, prefix="/api", tags=["health"])
    app.include_router(config_router.router, prefix="/api", tags=["config"])
    app.include_router(datasets_router.router, prefix="/api", tags=["datasets"])
    app.include_router(detect_router.router, prefix="/api", tags=["detect"])

    @app.api_route(
        "/api/{path:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
        include_in_schema=False,
    )
    async def api_not_found(path: str) -> None:
        raise ApiError(404, "not_found", MSG_NOT_FOUND, {})

    static_dir = resolve_static_dir()
    if static_dir is None:

        @app.get("/{full_path:path}", include_in_schema=False)
        async def frontend_not_built(full_path: str) -> None:
            raise ApiError(404, "frontend_not_built", MSG_FRONTEND_NOT_BUILT, {})

    else:
        assets_dir = static_dir / "assets"
        if assets_dir.is_dir():
            app.mount(
                "/assets",
                ImmutableStaticFiles(directory=str(assets_dir)),
                name="assets",
            )
        index_file = static_dir / "index.html"
        root = static_dir.resolve()

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str) -> FileResponse:
            if full_path:
                candidate = (static_dir / full_path).resolve()
                if candidate.is_file() and str(candidate).startswith(str(root)):
                    return FileResponse(candidate, headers={"Cache-Control": "no-cache"})
            return FileResponse(
                index_file,
                media_type="text/html",
                headers={"Cache-Control": "no-cache"},
            )

    return app


app = create_app()
