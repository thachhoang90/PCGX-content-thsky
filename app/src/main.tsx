import { createRoot } from 'react-dom/client';
import '@fontsource/be-vietnam-pro/vietnamese-400.css';
import '@fontsource/be-vietnam-pro/vietnamese-500.css';
import '@fontsource/be-vietnam-pro/vietnamese-600.css';
import '@fontsource/be-vietnam-pro/vietnamese-700.css';
import '@fontsource/be-vietnam-pro/latin-400.css';
import '@fontsource/be-vietnam-pro/latin-500.css';
import '@fontsource/be-vietnam-pro/latin-600.css';
import '@fontsource/be-vietnam-pro/latin-700.css';
import { App } from './App';
import { UiProvider } from './components/ui';
import './styles.css';
import { appVersion } from './lib/platform';

// Thanh tiêu đề cửa sổ (bản Windows) và thẻ trình duyệt (bản web) ghi rõ tên và số phiên bản.
document.title = `Content Checker PCGX v${appVersion}`;

createRoot(document.getElementById('root')!).render(
  <UiProvider>
    <App />
  </UiProvider>,
);
