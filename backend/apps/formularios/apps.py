from django.apps import AppConfig


class FormulariosConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.formularios'
    verbose_name = 'Formulários / Suporte'

    def ready(self):
        from . import signals  # noqa: F401
