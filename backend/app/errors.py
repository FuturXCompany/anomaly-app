"""The single error envelope used by every non-2xx response."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("anomaly_app")

MSG_INTERNAL_ERROR = "The request failed unexpectedly. Try again."
MSG_NOT_FOUND = (
    "There is no API endpoint at this path. The available endpoints are "
    "GET /api/health, GET /api/config, POST /api/datasets, "
    "DELETE /api/datasets/{id} and POST /api/detect."
)
MSG_INVALID_REQUEST = (
    "The request body is not valid for this endpoint. Send a JSON object with "
    "the documented fields."
)
MSG_RESOURCE_NOT_FOUND = "The requested resource does not exist."
MSG_METHOD_NOT_ALLOWED = "This method is not allowed for this path."
MSG_FRONTEND_NOT_BUILT = (
    "The web interface has not been built. Build it with npm run build in the "
    "frontend directory and restart the server."
)


class ApiError(Exception):
    """An error that is rendered as the documented error envelope."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}


def error_body(code: str, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "details": details or {}}}


def register_error_handlers(app: FastAPI) -> None:
    """Make every non-2xx response use the same envelope."""

    @app.exception_handler(ApiError)
    async def _api_error(_request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(exc.code, exc.message, exc.details),
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = []
        for error in exc.errors():
            errors.append(
                {
                    "loc": ".".join(str(part) for part in error.get("loc", ())),
                    "msg": str(error.get("msg", "")),
                    "type": str(error.get("type", "")),
                }
            )
        return JSONResponse(
            status_code=422,
            content=error_body("invalid_request", MSG_INVALID_REQUEST, {"errors": errors}),
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        if exc.status_code == 404:
            code, message = "not_found", MSG_RESOURCE_NOT_FOUND
        elif exc.status_code == 405:
            code, message = "method_not_allowed", MSG_METHOD_NOT_ALLOWED
        else:
            code, message = "internal_error", MSG_INTERNAL_ERROR
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(code, message, {}),
        )

    @app.exception_handler(Exception)
    async def _unhandled_error(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error while serving a request", exc_info=exc)
        return JSONResponse(
            status_code=500,
            content=error_body("internal_error", MSG_INTERNAL_ERROR, {}),
        )
