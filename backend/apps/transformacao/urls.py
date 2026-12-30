from django.urls import path

from . import views

urlpatterns = [
    path('configuracao/', views.ConfiguracaoView.as_view(), name='td-configuracao'),
    path('checklist-itens/', views.ItemChecklistView.as_view(), name='td-checklist-itens'),
    path('checklist-itens/<int:pk>/', views.ItemChecklistView.as_view(), name='td-checklist-item'),
    path('iniciativas/', views.IniciativasView.as_view(), name='td-iniciativas'),
    path('iniciativas/<int:pk>/', views.IniciativaView.as_view(), name='td-iniciativa'),
    path('iniciativas/<int:pk>/mover/', views.MoverView.as_view(), name='td-mover'),
    path('iniciativas/<int:pk>/bloqueio/', views.BloqueioView.as_view(), name='td-bloqueio'),
    path('iniciativas/<int:pk>/pendencias/', views.PendenciasView.as_view(), name='td-pendencias'),
    path('iniciativas/<int:pk>/pendencias/<int:pendencia>/', views.PendenciasView.as_view(),
         name='td-pendencia'),
    path('iniciativas/<int:pk>/checklist/', views.ChecklistView.as_view(), name='td-checklist'),
    path('iniciativas/<int:pk>/correcao/', views.CorrecaoView.as_view(), name='td-correcao'),
    path('origem/', views.OrigemView.as_view(), name='td-origem'),
    path('iniciativas/<int:pk>/vinculos/', views.VinculosView.as_view(), name='td-vinculos'),
    path('iniciativas/<int:pk>/vinculos/<int:card>/', views.VinculosView.as_view(),
         name='td-vinculo'),
]
