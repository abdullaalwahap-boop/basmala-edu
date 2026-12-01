import React from 'react';

interface LogoProps {
  variant?: 'light' | 'dark' | 'cosmic';
  label?: string;
}

export const SmartEduLogo: React.FC<LogoProps> = ({ variant = 'dark', label = 'Smart Edu' }) => {
  const textClass = variant === 'light' || variant === 'cosmic' ? 'text-white' : 'text-[#0F172A]';
  if (variant === 'cosmic') {
    return (
      <div className="w-full flex flex-col items-center justify-center gap-1 select-none">
        <svg
          width="52"
          height="36"
          viewBox="0 0 56 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M28 5L8 14L28 23L48 14L28 5Z"
            fill="url(#capTopCosmic)"
            stroke="#C4B5FD"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M17 18.5V26C17 29 22 31.5 28 31.5C34 31.5 39 29 39 26V18.5L28 23.5L17 18.5Z"
            fill="#3B2B85"
            stroke="#A78BFA"
            strokeWidth="1.2"
          />
          <path
            d="M10 31C18 35 34 33 44 21"
            stroke="#FBBF24"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M45 14L46.5 17.2L50 18.7L46.5 20.2L45 23.4L43.5 20.2L40 18.7L43.5 17.2L45 14Z"
            fill="#FDE047"
          />
          <defs>
            <linearGradient id="capTopCosmic" x1="8" y1="5" x2="48" y2="23" gradientUnits="userSpaceOnUse">
              <stop stopColor="#818CF8" />
              <stop offset="1" stopColor="#7C3AED" />
            </linearGradient>
          </defs>
        </svg>
        <span className="font-display text-xl font-extrabold tracking-tight text-white italic drop-shadow-[0_2px_8px_rgba(124,58,237,0.6)]">
          {label}
        </span>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        width="32"
        height="32"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect width="36" height="36" rx="10" fill={variant === 'light' ? '#1E2554' : '#111633'} />
        <path
          d="M9 12.5C9 11.4 9.9 10.5 11 10.5H16.5C17.3 10.5 18 11.2 18 12V25.5C18 24.7 17.3 24 16.5 24H11C9.9 24 9 23.1 9 22V12.5Z"
          fill="#7C3AED"
        />
        <path
          d="M27 12.5C27 11.4 26.1 10.5 25 10.5H19.5C18.7 10.5 18 11.2 18 12V25.5C18 24.7 18.7 24 19.5 24H25C26.1 24 27 23.1 27 22V12.5Z"
          fill="#38BDF8"
        />
        <path
          d="M18 6.5L19.4 9.6L22.5 11L19.4 12.4L18 15.5L16.6 12.4L13.5 11L16.6 9.6L18 6.5Z"
          fill="#F59E0B"
        />
      </svg>
      <span className={`font-display text-lg font-extrabold tracking-tight ${textClass}`}>
        {label}
      </span>
    </div>
  );
};
