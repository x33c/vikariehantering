import React from 'react';
import ReactDOM from 'react-dom/client';
import ErrorBoundary from './components/ErrorBoundary';
import './index.css';

// Do not initialize authentication or production API clients in the public demo.
const App = React.lazy(() => window.location.pathname.replace(/\/$/, '') === '/demo/vikarie'
  ? import('./pages/demo/VikarieDemo') : import('./App'));

// Sätt dark mode vid sidladdning
const sparadTema = localStorage.getItem('tema');
if (sparadTema === 'dark' || (!sparadTema && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
  document.documentElement.classList.add('dark');
} else {
  document.documentElement.classList.remove('dark');
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary><React.Suspense fallback={<p role="status">Laddar...</p>}><App /></React.Suspense></ErrorBoundary>
  </React.StrictMode>
);
