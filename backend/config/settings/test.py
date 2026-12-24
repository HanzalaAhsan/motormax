import os

from .base import *  # noqa: F401,F403

DEBUG = False
TESTING = True
ALLOWED_HOSTS = ["*"]
EXPOSE_DEV_TOKENS = False
SECRET_KEY = "test-only-secret-key-not-for-production"

# Dedicated test databases / redis DBs so local dev data is never touched.
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("TEST_DB_NAME", "motor_max_test"),
        "USER": os.environ.get("TEST_DB_USER", "auction_user"),
        "PASSWORD": os.environ.get("TEST_DB_PASSWORD", "auction_password"),
        "HOST": os.environ.get("TEST_DB_HOST", "127.0.0.1"),
        "PORT": os.environ.get("TEST_DB_PORT", "5432"),
        "TEST": {"NAME": "test_motor_max_test"},
    }
}

REDIS_TEST_URL = os.environ.get("TEST_REDIS_URL", "redis://127.0.0.1:6379/1")
CACHES = {
    "default": {
        "BACKEND": "django_redis.cache.RedisCache",
        "LOCATION": REDIS_TEST_URL,
        "OPTIONS": {"CLIENT_CLASS": "django_redis.client.DefaultClient"},
    }
}
CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [os.environ.get("TEST_REDIS_URL", "redis://127.0.0.1:6379/2")]},
    }
}

CELERY_TASK_ALWAYS_EAGER = True
CELERY_BROKER_URL = REDIS_TEST_URL
CELERY_RESULT_BACKEND = REDIS_TEST_URL

EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

# Tests should not be tripped by rate limits unless a test opts in.
REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {  # noqa: F405
    "anon": "100000/min",
    "user": "100000/min",
    "auth_login": "100000/min",
    "auth_register": "100000/min",
    "auth_verify": "100000/min",
    "auth_password": "100000/min",
    "bid_create": "100000/min",
    "watchlist": "100000/min",
}
REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"] = ["rest_framework.renderers.JSONRenderer"]  # noqa: F405

STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}
MEDIA_ROOT = os.environ.get("TEST_MEDIA_ROOT", str(BASE_DIR / "test_media"))  # noqa: F405
