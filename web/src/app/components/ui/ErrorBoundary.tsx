import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/** Bắt toàn bộ lỗi giao diện bất ngờ để ứng dụng không bị trắng trang khi demo */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || 'Lỗi hiển thị giao diện.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[DEBUG][ErrorBoundary]', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
          <div className="max-w-md rounded-2xl border border-rose-500/30 bg-slate-900 p-6 shadow-xl">
            <div className="mb-3 flex items-center gap-3 text-rose-400">
              <AlertTriangle className="h-6 w-6" />
              <h2 className="text-lg font-bold">Đã xảy ra sự cố giao diện</h2>
            </div>
            <p className="mb-4 text-sm text-slate-300">
              Hệ thống đã khoanh vùng lỗi an toàn. Bạn có thể bấm nút bên dưới để khôi phục lại phiên làm việc.
            </p>
            <p className="mb-5 rounded-lg bg-slate-950 px-3 py-2 font-mono text-xs text-rose-300">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500"
            >
              <RefreshCw className="h-4 w-4" />
              Tải lại khu vực làm việc
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
