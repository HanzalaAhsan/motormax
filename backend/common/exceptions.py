from rest_framework.exceptions import APIException
from rest_framework.response import Response
from rest_framework.views import exception_handler


class DomainError(Exception):
    """Base class for business-rule failures raised by service modules."""

    default_code = "DOMAIN_ERROR"
    default_message = "The request could not be processed."
    default_status = 400

    def __init__(self, message=None, code=None, status_code=None, details=None):
        self.message = message or self.default_message
        self.code = code or self.default_code
        self.status_code = status_code or self.default_status
        self.details = details or {}
        super().__init__(self.message)


class BidRejected(DomainError):
    default_code = "BID_REJECTED"
    default_message = "Bid rejected."
    default_status = 400


class InvalidTransition(DomainError):
    default_code = "INVALID_TRANSITION"
    default_message = "This action is not allowed in the auction's current state."
    default_status = 409


class ServiceUnavailable(APIException):
    status_code = 503
    default_detail = "Service temporarily unavailable."
    default_code = "SERVICE_UNAVAILABLE"


def _normalize_error(data, status_code):
    if isinstance(data, list):
        return {"detail": "Validation failed.", "code": "VALIDATION_ERROR", "errors": {"non_field_errors": data}}
    if isinstance(data, dict):
        if set(data.keys()) <= {"detail"}:
            detail = data.get("detail")
            return {"detail": str(detail), "code": _code_for_status(status_code), "errors": {}}
        if "detail" in data and len(data) == 1:
            return {"detail": str(data["detail"]), "code": data.get("code") or _code_for_status(status_code), "errors": {}}
        return {"detail": "Validation failed.", "code": "VALIDATION_ERROR", "errors": data}
    return {"detail": str(data), "code": _code_for_status(status_code), "errors": {}}


def _code_for_status(status_code):
    return {
        400: "BAD_REQUEST",
        401: "AUTHENTICATION_REQUIRED",
        403: "PERMISSION_DENIED",
        404: "NOT_FOUND",
        405: "METHOD_NOT_ALLOWED",
        409: "CONFLICT",
        429: "THROTTLED",
        503: "SERVICE_UNAVAILABLE",
    }.get(status_code, "ERROR")


def custom_exception_handler(exc, context):
    if isinstance(exc, DomainError):
        body = {"detail": exc.message, "code": exc.code}
        if exc.details:
            body["errors"] = exc.details
        return Response(body, status=exc.status_code)

    response = exception_handler(exc, context)
    if response is None:
        return None
    if getattr(exc, "default_code", None) == "throttled" or response.status_code == 429:
        wait = response.headers.get("Retry-After") if response.headers else None
        body = {"detail": "Too many requests. Please slow down and try again shortly.", "code": "THROTTLED"}
        if wait:
            body["errors"] = {"retry_after": wait}
        response.data = body
        return response
    response.data = _normalize_error(response.data, response.status_code)
    return response
