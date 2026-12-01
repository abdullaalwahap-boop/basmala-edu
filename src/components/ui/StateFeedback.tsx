import React from 'react';
import { AlertCircle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { Language } from '../../types';

interface LoadingSpinnerProps {
  lang?: Language;
  label?: string;
  fullHeight?: boolean;
}

export const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  lang = 'en',
  label,
  fullHeight = false,
}) => {
  const defaultLabel = lang === 'ar' ? 'جاري التحميل...' : 'Loading...';
  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 text-indigo-200 ${
        fullHeight ? 'min-h-[60vh]' : 'py-10'
      }`}
      role="status"
      aria-live="polite"
    >
      <Loader2 className="w-7 h-7 animate-spin text-violet-400" />
      <span className="text-xs font-semibold tracking-wide text-indigo-200/90">
        {label || defaultLabel}
      </span>
    </div>
  );
};

interface ErrorMessageProps {
  lang?: Language;
  message: string;
  onRetry?: () => void;
}

export const ErrorMessage: React.FC<ErrorMessageProps> = ({
  lang = 'en',
  message,
  onRetry,
}) => {
  return (
    <div
      className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-4 flex flex-wrap items-center justify-between gap-3 text-rose-100"
      role="alert"
    >
      <div className="flex items-center gap-2.5 text-sm font-medium">
        <AlertCircle className="w-4.5 h-4.5 text-rose-300 shrink-0" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-500/25 hover:bg-rose-500/40 text-white border border-rose-300/30 cursor-pointer transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}</span>
        </button>
      )}
    </div>
  );
};

interface EmptyStateProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  subtitle,
  action,
  icon,
}) => {
  return (
    <div className="rounded-2xl bg-[#181343]/70 border border-white/10 p-8 text-center flex flex-col items-center gap-2.5">
      <div className="w-11 h-11 rounded-2xl bg-violet-500/15 border border-violet-400/25 flex items-center justify-center text-violet-300">
        {icon || <Inbox className="w-5 h-5" />}
      </div>
      <div className="text-sm font-bold text-white">{title}</div>
      {subtitle && <p className="text-xs text-indigo-200/80 max-w-sm">{subtitle}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
};
