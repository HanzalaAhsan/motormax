from django.conf import settings
from django.core import signing

_EMAIL_SALT = "motormax.email-verification"
_RESET_SALT = "motormax.password-reset"


class TokenError(Exception):
    pass


def make_email_verification_token(user):
    return signing.dumps({"user_id": str(user.id), "email": user.email}, salt=_EMAIL_SALT, compress=True)


def check_email_verification_token(token):
    try:
        data = signing.loads(token, salt=_EMAIL_SALT, max_age=int(settings.EMAIL_VERIFICATION_MAX_AGE.total_seconds()))
    except signing.SignatureExpired:
        raise TokenError("This verification link has expired. Please request a new one.")
    except signing.BadSignature:
        raise TokenError("This verification link is invalid.")
    return data


def make_password_reset_token(user):
    return signing.dumps(
        {"user_id": str(user.id), "pw": user.password[-12:], "email": user.email},
        salt=_RESET_SALT,
        compress=True,
    )


def check_password_reset_token(token):
    from apps.accounts.models import User

    try:
        data = signing.loads(token, salt=_RESET_SALT, max_age=int(settings.PASSWORD_RESET_MAX_AGE.total_seconds()))
    except signing.SignatureExpired:
        raise TokenError("This password reset link has expired. Please request a new one.")
    except signing.BadSignature:
        raise TokenError("This password reset link is invalid.")
    user = User.objects.filter(id=data.get("user_id"), email=data.get("email")).first()
    if user is None or user.password[-12:] != data.get("pw"):
        raise TokenError("This password reset link is no longer valid.")
    return user
