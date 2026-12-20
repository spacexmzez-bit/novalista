import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
// Bundled fonts (Latin + Arabic) so the installed app looks the same offline.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/literata/latin-400.css';
import '@fontsource/literata/latin-700.css';
import '@fontsource/literata/latin-400-italic.css';
import '@fontsource/literata/latin-ext-400.css';
import '@fontsource/noto-naskh-arabic/arabic-400.css';
import '@fontsource/noto-naskh-arabic/arabic-700.css';
import App from './App';
import { captureInstallPrompt } from './install';
import './styles.css';

captureInstallPrompt();
registerSW({ immediate: true });
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
