import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import { getLocale, subscribeLocale } from './i18n/runtime';
import { t } from './i18n/catalogs/shell';
import './styles/index.css';
import './styles/language-setting.css';

function syncDocumentLanguage() {
  document.documentElement.lang = getLocale();
  document.title = t('ScoreCraft | Sheet music practice');
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute('content', t('Scan sheet music and practice on your own device with ScoreCraft.'));
}

syncDocumentLanguage();
subscribeLocale(syncDocumentLanguage);

const root = document.getElementById('root');
if (!root) throw new Error(t('ScoreCraft could not find the #root element.'));
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
