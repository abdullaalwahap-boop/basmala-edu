import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Language } from '../types';
import { reportClientError } from '../utils/monitoring';

interface ErrorBoundaryProps {
  lang?: Language;
  children: React.ReactNode;
  resetKey?: string | number;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error',
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    reportClientError({
      message: error.message || 'React ErrorBoundary catch',
      stack: error.stack,
      componentStack: errorInfo.componentStack || undefined,
      source: 'ErrorBoundary',
    });
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      const isAr = this.props.lang === 'ar';
      return (
        <div className="min-h-[280px] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#181343] border border-rose-400/35 p-6 text-center shadow-xl">
            <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-rose-500/20 border border-rose-400/30 flex items-center justify-center text-rose-300">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-white mb-1.5">
              {isAr ? 'حدث خطأ غير متوقع في عرض هذه الصفحة' : 'Something went wrong loading this view'}
            </h2>
            <p className="text-xs text-indigo-200/80 mb-5 break-words">
              {this.state.errorMessage}
            </p>
            <div className="flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={this.handleReset}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#6D28D9] hover:bg-[#5B21B6] text-white cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isAr ? 'إعادة المحاولة' : 'Try Again'}</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-indigo-100 border border-white/15 cursor-pointer transition-colors"
              >
                {isAr ? 'تحديث الصفحة' : 'Reload Page'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
