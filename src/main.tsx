import { Component, ErrorInfo, ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './ui/App';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Game runtime error:', error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 20, color: '#fde68a', background: '#0b1120', minHeight: '100dvh', fontFamily: 'sans-serif' }}>
          <h2 style={{ margin: '0 0 8px' }}>渲染异常，请刷新重试</h2>
          <pre style={{ fontSize: 11, color: '#fca5a5', whiteSpace: 'pre-wrap' }}>{this.state.error.message}\n{this.state.error.stack}</pre>
          <button
            style={{ marginTop: 12, padding: '8px 14px', borderRadius: 8, background: '#f59e0b', color: '#0b1120', fontWeight: 800, border: 'none' }}
            onClick={() => window.location.reload()}
          >
            刷新页面
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
