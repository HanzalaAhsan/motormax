from django.conf import settings  # noqa: F401
from django.core.asgi import get_asgi_application

from channels.db import database_sync_to_async
from channels.middleware import BaseMiddleware
from channels.sessions import CookieMiddleware, SessionMiddleware

get_asgi_application()


@database_sync_to_async
def _resolve_user(session):
    from django.contrib.auth import get_user_model
    from django.contrib.auth.models import AnonymousUser

    user_id = session.get("_auth_user_id")
    if not user_id:
        return AnonymousUser()
    try:
        return get_user_model().objects.get(pk=user_id)
    except Exception:
        return AnonymousUser()


class SessionAuthMiddleware(BaseMiddleware):
    """Resolve the Django session user for WebSocket connections."""

    async def __call__(self, scope, receive, send):
        scope = dict(scope)
        session = scope.get("session")
        if session is None:
            from django.contrib.auth.models import AnonymousUser

            scope["user"] = AnonymousUser()
        else:
            scope["user"] = await _resolve_user(session)
        return await super().__call__(scope, receive, send)


def SessionAuthMiddlewareStack(inner):
    return CookieMiddleware(SessionMiddleware(SessionAuthMiddleware(inner)))
