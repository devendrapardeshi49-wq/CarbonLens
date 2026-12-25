import React from 'react';

interface LogoProps {
  variant?: 'light' | 'dark';
  showTagline?: boolean;
  collapsed?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const Logo: React.FC<LogoProps> = ({
  variant = 'light',
  showTagline = false,
  collapsed = false,
  size = 'md',
}) => {
  const iconSize = size === 'sm' ? 28 : size === 'lg' ? 40 : 34;
  const textClass =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';
  const isDarkBg = variant === 'light';

  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`flex items-center justify-center rounded-xl shrink-0 ${
          isDarkBg
            ? 'bg-[#124234] ring-1 ring-[#A7F3D0]/20'
            : 'bg-[#0B2F24]'
        }`}
        style={{ width: iconSize, height: iconSize }}
      >
        <svg
          width={iconSize * 0.66}
          height={iconSize * 0.66}
          viewBox="0 0 28 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <circle
            cx="13"
            cy="13"
            r="8.5"
            stroke="#00A676"
            strokeWidth="2.4"
          />
          <path
            d="M19.5 19.5L24.5 24.5"
            stroke="#D4AF37"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M9.5 16.5C10.5 11.5 14 9.5 17 9C16.6 13.5 14 16.5 9.5 16.5Z"
            fill="#A7F3D0"
          />
        </svg>
      </div>
      {!collapsed && (
        <div className="flex flex-col leading-none">
          <span
            className={`font-display font-bold tracking-tight ${textClass} ${
              isDarkBg ? 'text-white' : 'text-[#0B2F24]'
            }`}
          >
            Carbon<span className="text-[#00A676]">Lens</span>
          </span>
          {showTagline && (
            <span
              className={`mt-1 text-[10px] font-medium tracking-[0.12em] uppercase ${
                isDarkBg ? 'text-[#A7F3D0]/80' : 'text-[#475569]'
              }`}
            >
              Measure. Trust. Reduce.
            </span>
          )}
        </div>
      )}
    </div>
  );
};
