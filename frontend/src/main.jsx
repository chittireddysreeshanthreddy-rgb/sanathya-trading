import React from 'react';
import { createRoot } from 'react-dom/client';

// ----- installable app (PWA) -----
// Chrome/Edge/Android offer "Install" through this event; keep it for the Install app button.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__installPrompt = e;
  window.dispatchEvent(new Event('sanathya:installable'));
});
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
import App from './App.jsx';
import { initSession } from './auth/session.js';
import './styles.css';

/** Shows the error on screen (instead of a blank page) with a one-click reset. */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Sanathya Trading crashed:', error, info?.componentStack);
  }

  reset = () => {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('chartdesk:'))
      .forEach((k) => localStorage.removeItem(k));
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <h2>Something went wrong</h2>
        <pre>{String(this.state.error?.stack || this.state.error).split('\n').slice(0, 6).join('\n')}</pre>
        <div className="crash-actions">
          <button onClick={() => window.location.reload()}>Reload</button>
          <button className="danger" onClick={this.reset}>
            Reset saved settings &amp; reload
          </button>
        </div>
        <p>Reset clears this browser's watchlist, indicators and drawings for Sanathya Trading.</p>
      </div>
    );
  }
}

function render() {
  createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  );
}

// Load the signed-in account's saved data first (gives up after 6s so the app always opens)
Promise.race([initSession(), new Promise((r) => setTimeout(r, 6000))])
  .catch(() => {})
  .finally(render);
