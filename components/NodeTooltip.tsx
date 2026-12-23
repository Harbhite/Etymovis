import React from 'react';

interface NodeTooltipProps {
  x: number;
  y: number;
  word: string;
  language: string;
  meaning?: string;
  era?: string;
  context?: string;
  isDarkMode?: boolean;
  variant?: 'modern' | 'manuscript';
}

const DESKTOP_WIDTH = 340;
const ESTIMATED_HEIGHT = 220;
const MARGIN = 18;
const OFFSET = 22;

const NodeTooltip: React.FC<NodeTooltipProps> = ({
  x,
  y,
  word,
  language,
  meaning,
  era,
  context,
  isDarkMode = false,
  variant = 'modern',
}) => {
  const isManuscript = variant === 'manuscript';
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const isDesktop = vw > 640;

  // Flip tooltip to the left side of the cursor if it would overflow the right edge
  const flipLeft = isDesktop && x + OFFSET + DESKTOP_WIDTH + MARGIN > vw;
  const computedLeft = isDesktop
    ? Math.max(MARGIN, flipLeft ? x - OFFSET - DESKTOP_WIDTH : x + OFFSET)
    : 0;
  const computedTop = isDesktop
    ? Math.min(vh - ESTIMATED_HEIGHT / 2 - MARGIN, Math.max(ESTIMATED_HEIGHT / 2 + MARGIN, y))
    : undefined;

  const containerClasses = isManuscript
    ? 'bg-[#f4ecd8] border-[#d4c19c] text-[#4a3a2a] font-serif shadow-[0_15px_45px_-10px_rgba(74,58,42,0.4)]'
    : isDarkMode
      ? 'bg-gray-900/95 border-white/20 text-white backdrop-blur-xl'
      : 'bg-white/95 border-gray-100 text-text-ink backdrop-blur-xl';

  return (
    <>
      {/* Mobile Backdrop */}
      <div className="fixed inset-0 z-[1001] bg-black/20 backdrop-blur-[2px] sm:hidden pointer-events-none" />

      <div
        className={`fixed z-[1002] pointer-events-none border transition-opacity duration-200
                    bottom-0 left-0 right-0 rounded-t-3xl p-7 max-w-none
                    sm:bottom-auto sm:right-auto sm:rounded-2xl sm:p-6 sm:w-[340px]
                    ${containerClasses}`}
        style={
          isDesktop
            ? {
                left: `${computedLeft}px`,
                top: `${computedTop}px`,
                transform: 'translateY(-50%)',
              }
            : undefined
        }
      >
        <div className="w-12 h-1.5 bg-current opacity-10 rounded-full mx-auto mb-5 sm:hidden" />

        {isManuscript && (
          <div className="absolute top-0 right-0 w-10 h-10 opacity-30 pointer-events-none hidden sm:block">
            <svg viewBox="0 0 100 100" className="fill-current text-[#a08a6d]">
              <path d="M100 0 L100 100 L0 0 Z" />
            </svg>
          </div>
        )}

        <div className="flex justify-between items-baseline mb-3 gap-4">
          <div
            className={`font-sans text-[11px] uppercase tracking-[0.14em] font-black ${
              isManuscript ? 'text-[#a08a6d]' : isDarkMode ? 'text-white/55' : 'text-text-light'
            }`}
          >
            {language}
          </div>
          {era && (
            <div
              className={`font-sans text-[10px] font-bold italic px-2 py-0.5 rounded border whitespace-nowrap ${
                isManuscript
                  ? 'text-[#8b5a2b] border-[#d4c19c]'
                  : isDarkMode
                    ? 'text-accent-terra border-white/15'
                    : 'text-accent-green border-black/10'
              }`}
            >
              {era}
            </div>
          )}
        </div>

        <div className={`text-3xl font-bold leading-tight mb-1 break-words ${isManuscript ? 'font-serif italic' : 'font-serif tracking-tight'}`}>
          {word}
        </div>

        {meaning && (
          <div
            className={`text-[13.5px] mt-4 leading-relaxed border-l-2 pl-3.5 py-0.5 ${
              isManuscript
                ? 'border-[#d4c19c] italic text-[#6b543c]'
                : isDarkMode
                  ? 'border-accent-terra/50 text-white/85 italic'
                  : 'border-accent-green/35 text-text-light italic'
            }`}
          >
            “{meaning}”
          </div>
        )}

        {context && (
          <div
            className={`mt-4 pt-3.5 border-t text-[12px] leading-relaxed font-sans ${
              isManuscript
                ? 'border-[#d4c19c]/60 text-[#7d674b]'
                : isDarkMode
                  ? 'border-white/10 text-white/60'
                  : 'border-gray-100 text-text-light'
            }`}
          >
            {context}
          </div>
        )}

        <div
          className={`absolute top-1/2 -translate-y-1/2 w-4 h-4 rotate-45 hidden sm:block ${
            flipLeft ? '-right-2 border-r border-t' : '-left-2 border-l border-b'
          } ${isManuscript ? 'bg-[#f4ecd8] border-[#d4c19c]' : isDarkMode ? 'bg-gray-900 border-white/20' : 'bg-white border-gray-100'}`}
        />
      </div>
    </>
  );
};

export default NodeTooltip;