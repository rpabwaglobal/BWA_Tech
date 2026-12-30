from django.apps import AppConfig


class TransformacaoConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.transformacao'
    verbose_name = 'Transformação Digital'

    def ready(self):
        from . import signals  # noqa: F401
