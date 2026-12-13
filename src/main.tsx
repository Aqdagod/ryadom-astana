import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

class AppBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="app-startup-error" role="alert">
        <p>Не удалось загрузить приложение.</p>
        <button type="button" className="app-soft-button" onClick={() => window.location.reload()}>Повторить</button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(<AppBoundary><App /></AppBoundary>);
