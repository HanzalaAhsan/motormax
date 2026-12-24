from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import OpenApiTypes, extend_schema

from apps.accounts import serializers as s
from apps.accounts.services import tokens
from apps.accounts.services.tokens import TokenError
from common.exceptions import DomainError
from common.permissions import IsActiveAuthenticated

User = get_user_model()


def dev_token(token):
    if settings.DEBUG and settings.EXPOSE_DEV_TOKENS:
        return token
    return None


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        return Response({"csrfToken": get_token(request)})


class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_register"

    @extend_schema(request=s.RegisterSerializer, responses={201: OpenApiTypes.OBJECT})
    def post(self, request):
        serializer = s.RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user, token = s.register_user(serializer)
        data = {
            "user": s.UserSerializer(user).data,
            "message": "Account created. Please check your email to verify your address before bidding.",
        }
        dev = dev_token(token)
        if dev:
            data["dev_verification_token"] = dev
        return Response(data, status=status.HTTP_201_CREATED)


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_login"

    @extend_schema(request=s.LoginSerializer, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        serializer = s.LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        password = serializer.validated_data["password"]
        user_obj = User.objects.filter(email__iexact=email).first()
        if user_obj is not None and not user_obj.is_active:
            raise DomainError(
                "This account has been suspended. Please contact support.",
                code="ACCOUNT_SUSPENDED",
                status_code=403,
            )
        user = authenticate(request, username=email, password=password)
        if user is None:
            raise DomainError(
                "Invalid email or password.", code="INVALID_CREDENTIALS", status_code=401
            )
        login(request, user)
        get_token(request)
        # Token is a fallback for browsers that block cross-site cookies;
        # the session cookie remains the primary credential on desktop.
        token, _ = Token.objects.get_or_create(user=user)
        return Response({"user": s.UserSerializer(user).data, "token": token.key})


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsActiveAuthenticated]

    @extend_schema(responses=s.UserSerializer)
    def get(self, request):
        return Response(s.UserSerializer(request.user).data)

    @extend_schema(request=s.ProfileUpdateSerializer, responses=s.UserSerializer)
    def patch(self, request):
        serializer = s.ProfileUpdateSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(s.UserSerializer(request.user).data)


class VerifyEmailView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_verify"

    @extend_schema(request=s.VerifyEmailSerializer, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        serializer = s.VerifyEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            user = s.verify_email(serializer.validated_data["token"])
        except TokenError as exc:
            raise DomainError(str(exc), code="INVALID_VERIFICATION_TOKEN", status_code=400)
        return Response(
            {"user": s.UserSerializer(user).data, "message": "Email verified. You can now place bids."}
        )


class ResendVerificationView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_verify"

    @extend_schema(request=s.ResendVerificationSerializer, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        serializer = s.ResendVerificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        token = s.resend_verification(serializer.validated_data["email"])
        data = {"message": "If an unverified account exists for this address, a new verification email has been sent."}
        dev = dev_token(token)
        if dev:
            data["dev_verification_token"] = dev
        return Response(data)


class ForgotPasswordView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_password"

    @extend_schema(request=s.ForgotPasswordSerializer, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        serializer = s.ForgotPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        token = s.request_password_reset(serializer.validated_data["email"])
        data = {"message": "If an account exists for this address, a password reset email has been sent."}
        dev = dev_token(token)
        if dev:
            data["dev_reset_token"] = dev
        return Response(data)


class ResetPasswordView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_password"

    @extend_schema(request=s.ResetPasswordSerializer, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        serializer = s.ResetPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            s.reset_password(serializer.validated_data["token"], serializer.validated_data["password"])
        except TokenError as exc:
            raise DomainError(str(exc), code="INVALID_RESET_TOKEN", status_code=400)
        return Response({"message": "Password updated. You can now log in."})
