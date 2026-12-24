"""Helpers for dispatching background tasks from request/transaction code."""
import logging

logger = logging.getLogger(__name__)


def delay_safely(task, *args, **kwargs):
    """Call ``task.delay`` without letting delivery failures break the caller.

    With Celery eager mode (used on the free Render deployment), ``task.delay``
    runs inline; a slow or blocked SMTP server would otherwise raise inside a
    request or an ``on_commit`` callback and fail registration / bidding even
    though the database work already succeeded. Failures are logged instead.
    """
    try:
        return task.delay(*args, **kwargs)
    except Exception:
        logger.exception("Background task %s could not be dispatched", getattr(task, "name", task))
        return None
