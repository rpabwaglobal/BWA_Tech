import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { ThemeProvider } from './context/ThemeContext';

registerSW({ immediate: true });

// Publicaram versão nova com esta aba aberta: o arquivo da tela sob demanda mudou de nome e
// o antigo sumiu do servidor. Recarregar traz a versão nova; no máximo uma vez por minuto,
// para uma queda de rede não virar recarga sem fim.
window.addEventListener('vite:preloadError', () => {
  const ultima = Number(sessionStorage.getItem('recarga-por-versao') ?? 0);
  if (Date.now() - ultima < 60_000) return;
  sessionStorage.setItem('recarga-por-versao', String(Date.now()));
  window.location.reload();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>,
);
