import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

class FirestoreErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error, info) {
    console.error('App ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let displayMsg = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          displayMsg = `Database sync issue (${parsed.operationType || 'read'}): ${parsed.error}`;
        }
      } catch {
        // Non-JSON message
      }

      return (
        <div className="min-h-screen bg-[#efe6cf] text-[#1e3a2a] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl border border-[#1e3a2a]/15 p-6 shadow-md text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
              <AlertTriangle size={24} />
            </div>
            <h2 className="font-serif-display text-2xl">Something went wrong</h2>
            <p className="text-xs text-[#1e3a2a]/75 break-words">{displayMsg}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 bg-[#1e3a2a] text-[#efe6cf] px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
            >
              <RotateCcw size={14} /> Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default FirestoreErrorBoundary;
