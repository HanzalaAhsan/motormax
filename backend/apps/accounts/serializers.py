import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from apps.accounts.services import tokens
from apps.notifications.tasks import send_transactional_email_task
from common.background import delay_safely

User = get_user_model()
logger = logging.getLogger(__name__)


def _queue_transactional_email(to_email, subject, body, fallback_link=None):
    """Send an account email after commit; log the link if delivery fails.

    With Celery eager mode (free Render deployment), send failures return None
    from ``delay_safely``; logging the action link lets an operator recover the
    verification/reset flow from the server logs even if the email provider
    rejects the message.
    """

    def dispatch():
        result = delay_safely(send_transactional_email_task, to_email, subject, body)
        if fallback_link and result is None:
            logger.warning(
                "Email delivery failed for %s (%s). Fallback link: %s", to_email, subject, fallback_link
            )

    transaction.on_commit(dispatch)


class UserSerializer(serializers.ModelSerializer):
    is_suspended = serializers.BooleanField(read_only=True)
    can_bid = serializers.BooleanField(read_only=True)

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "phone_number",
            "is_email_verified",
            "is_staff",
            "is_active",
            "is_suspended",
            "can_bid",
            "notify_outbid",
            "notify_bid_accepted",
            "notify_auction_start",
            "notify_results",
            "date_joined",
            "created_at",
        ]
        read_only_fields = fields


class PublicUserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "full_name", "is_email_verified", "is_staff", "is_active", "date_joined"]


class RegisterSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    phone_number = serializers.CharField(max_length=32, required=False, allow_blank=True, default="")
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False)
    accept_terms = serializers.BooleanField()

    def validate_full_name(self, value):
        value = " ".join(value.split())
        if len(value) < 2:
            raise serializers.ValidationError("Please enter your full name.")
        return value

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return value

    def validate(self, attrs):
        if attrs["password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        if not attrs.get("accept_terms"):
            raise serializers.ValidationError({"accept_terms": "You must accept the Terms and Privacy Policy."})
        try:
            validate_password(attrs["password"])
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)})
        return attrs

    def create(self, validated_data):
        validated_data.pop("confirm_password")
        validated_data.pop("accept_terms")
        password = validated_data.pop("password")
        return User.objects.create_user(password=password, **validated_data)


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_email(self, value):
        return value.strip().lower()


class ProfileUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = [
            "full_name",
            "phone_number",
            "notify_outbid",
            "notify_bid_accepted",
            "notify_auction_start",
            "notify_results",
        ]

    def validate_full_name(self, value):
        value = " ".join(value.split())
        if len(value) < 2:
            raise serializers.ValidationError("Please enter your full name.")
        return value


class VerifyEmailSerializer(serializers.Serializer):
    token = serializers.CharField()


class ResendVerificationSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value.strip().lower()


class ForgotPasswordSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value.strip().lower()


class ResetPasswordSerializer(serializers.Serializer):
    token = serializers.CharField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        if attrs["password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        try:
            validate_password(attrs["password"])
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)})
        return attrs


def verification_url(token):
    return f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?token={token}"


def reset_url(token):
    return f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={token}"


def queue_verification_email(user):
    token = tokens.make_email_verification_token(user)
    url = verification_url(token)
    body = (
        f"Hi {user.full_name},\n\n"
        "Welcome to MotorMax Auctions. Confirm your email address to activate bidding:\n\n"
        f"{url}\n\n"
        "If you did not create this account you can ignore this email."
    )
    _queue_transactional_email(user.email, "Verify your MotorMax Auctions email", body, fallback_link=url)
    return token


def register_user(serializer):
    with transaction.atomic():
        user = serializer.save()
        token = queue_verification_email(user)
    return user, token


def verify_email(token):
    data = tokens.check_email_verification_token(token)
    user = User.objects.filter(id=data.get("user_id"), email=data.get("email")).first()
    if user is None:
        raise tokens.TokenError("This verification link is invalid.")
    if not user.is_email_verified:
        user.is_email_verified = True
        user.save(update_fields=["is_email_verified", "updated_at"])
    return user


def resend_verification(email):
    user = User.objects.filter(email__iexact=email, is_email_verified=False, is_active=True).first()
    if user:
        token = tokens.make_email_verification_token(user)
        url = verification_url(token)
        body = (
            f"Hi {user.full_name},\n\n"
            "Here is a fresh link to verify your MotorMax Auctions email address:\n\n"
            f"{url}\n"
        )
        _queue_transactional_email(user.email, "Verify your MotorMax Auctions email", body, fallback_link=url)
        return token
    return None


def request_password_reset(email):
    user = User.objects.filter(email__iexact=email, is_active=True).first()
    if not user:
        return None
    token = tokens.make_password_reset_token(user)
    url = reset_url(token)
    body = (
        f"Hi {user.full_name},\n\n"
        "We received a request to reset your MotorMax Auctions password. Use the link below within 2 hours:\n\n"
        f"{url}\n\n"
        "If you did not request this, you can ignore this email."
    )
    _queue_transactional_email(user.email, "Reset your MotorMax Auctions password", body, fallback_link=url)
    return token


def reset_password(token, new_password):
    user = tokens.check_password_reset_token(token)
    user.set_password(new_password)
    user.save(update_fields=["password", "updated_at"])
    return user


def suspend_user(user, *, reason, actor):
    user.is_active = False
    user.suspended_at = timezone.now()
    user.suspension_reason = reason or ""
    user.save(update_fields=["is_active", "suspended_at", "suspension_reason", "updated_at"])
    return user


def reactivate_user(user, *, actor):
    user.is_active = True
    user.suspended_at = None
    user.suspension_reason = ""
    user.save(update_fields=["is_active", "suspended_at", "suspension_reason", "updated_at"])
    return user
