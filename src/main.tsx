import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './fonts.css';
import './index.css';
import './brand.css';
import './landing.css';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 32, maxWidth: 640, margin: '48px auto', fontFamily: 'sans-serif' }}>
          <h1 style={{ margin: '0 0 12px' }}>Novel Social</h1>
          <p style={{ color: '#585f6f', lineHeight: 1.6 }}>
            An unexpected error occurred. Please reload the page.
          </p>
          <pre
            style={{
              background: '#efede7',
              padding: 14,
              borderRadius: 8,
              overflow: 'auto',
              fontSize: 12,
            }}
          >
            {this.state.error.message}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
