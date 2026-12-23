import React, { useEffect, useRef } from 'react';
import { EtymologyTree } from '../types';

interface ListViewProps {
  data: EtymologyTree | null;
  exportTrigger: { format: 'png' | 'svg' | 'pdf' | 'jpeg' | null; timestamp: number } | null;
  onContentReadyForExport: (content: HTMLElement | null) => void;
  isFullScreen: boolean;
  isDarkMode?: boolean;
  searchTerm?: string;
  onNodeHover?: (tooltip: { x: number; y: number; content: EtymologyTree }) => void;
  onNodeLeave?: () => void;
}

const nodeMatchesSearch = (node: EtymologyTree, query: string): boolean => {
  if (!query) return false;
  const q = query.toLowerCase();
  return [node.word, node.language, node.meaning, node.era, node.context].some(
    (val) => typeof val === 'string' && val.toLowerCase().includes(q)
  );
};

const renderNode = (
  node: EtymologyTree,
  path: string,
  level: number,
  isDarkMode: boolean,
  searchTerm: string,
  onNodeHover?: (tooltip: { x: number; y: number; content: EtymologyTree }) => void,
  onNodeLeave?: () => void
) => {
  const isMatch = nodeMatchesSearch(node, searchTerm);
  const hasSearch = searchTerm.length > 0;
  const dim = hasSearch && !isMatch;

  return (
    <div key={path} className="py-1.5">
      <div
        className={`flex flex-col gap-1 p-3 rounded-xl border transition-all duration-200 max-w-3xl cursor-default ${
          isMatch
            ? isDarkMode
              ? 'bg-accent-terra/20 border-accent-terra shadow-md'
              : 'bg-accent-green/10 border-accent-green shadow-md'
            : isDarkMode
              ? 'bg-white/5 border-white/10 hover:bg-white/10'
              : 'bg-white/70 border-black/5 hover:bg-white'
        } ${dim ? 'opacity-45' : 'opacity-100'}`}
        onMouseEnter={(e) => onNodeHover?.({ x: e.clientX, y: e.clientY, content: node })}
        onMouseLeave={() => onNodeLeave?.()}
      >
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <span
            className={`font-serif text-xl font-bold leading-snug ${
              isDarkMode ? 'text-[#F9F8F4]' : 'text-[#2A2622]'
            }`}
          >
            {node.word}
          </span>
          <span
            className={`text-xs font-sans uppercase tracking-wider font-semibold ${
              isDarkMode ? 'text-accent-terra' : 'text-accent-green'
            }`}
          >
            {node.language}
          </span>
          {node.era && (
            <span
              className={`text-[11px] font-sans italic px-2 py-0.5 rounded border ${
                isDarkMode
                  ? 'text-white/70 border-white/15 bg-white/5'
                  : 'text-text-light border-black/10 bg-black/[0.03]'
              }`}
            >
              {node.era}
            </span>
          )}
          {level === 0 && (
            <span
              className={`text-[10px] font-sans uppercase tracking-widest font-bold px-2 py-0.5 rounded ${
                isDarkMode ? 'bg-accent-terra/30 text-white' : 'bg-accent-green/15 text-accent-green'
              }`}
            >
              Modern
            </span>
          )}
        </div>
        {node.meaning && (
          <div className={`text-sm italic ${isDarkMode ? 'text-white/80' : 'text-[#4f4842]'}`}>
            “{node.meaning}”
          </div>
        )}
        {node.context && (
          <div className={`text-xs leading-relaxed ${isDarkMode ? 'text-white/55' : 'text-[#6B635B]'}`}>
            {node.context}
          </div>
        )}
      </div>
      {node.children && node.children.length > 0 && (
        <div
          className={`ml-5 pl-5 mt-1 border-l-2 space-y-1 ${
            isDarkMode ? 'border-white/15' : 'border-[#d8d0c5]'
          }`}
        >
          {node.children.map((child, idx) =>
            renderNode(child, `${path}-${idx}`, level + 1, isDarkMode, searchTerm, onNodeHover, onNodeLeave)
          )}
        </div>
      )}
    </div>
  );
};

const ListView: React.FC<ListViewProps> = ({
  data,
  exportTrigger,
  onContentReadyForExport,
  isFullScreen,
  isDarkMode = false,
  searchTerm = '',
  onNodeHover,
  onNodeLeave,
}) => {
  const exportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (exportTrigger && exportRef.current) {
      onContentReadyForExport(exportRef.current);
    }
  }, [exportTrigger, onContentReadyForExport]);

  if (!data) {
    return (
      <div
        className={`flex justify-center items-center h-full text-lg italic ${
          isDarkMode ? 'text-white/60' : 'text-text-light'
        }`}
      >
        Enter a word to see its etymological manuscript!
      </div>
    );
  }

  const trimmedSearch = searchTerm.trim();

  return (
    <div
      className={`relative w-full rounded-xl shadow-deep overflow-auto transition-colors duration-300 ${
        isDarkMode ? 'bg-[#22201e] border border-white/10' : 'bg-[#F9F8F4]/90 border border-black/5'
      } ${isFullScreen ? 'h-full rounded-none pt-20' : 'min-h-[600px] h-[calc(100vh-250px)]'}`}
    >
      <div
        ref={exportRef}
        data-export-root="true"
        className={`p-6 sm:p-8 min-w-fit font-sans ${isDarkMode ? 'bg-[#22201e] text-[#F9F8F4]' : 'bg-[#F9F8F4] text-[#2A2622]'}`}
      >
        <div className={`mb-5 pb-3 border-b ${isDarkMode ? 'border-white/10' : 'border-black/10'}`}>
          <div className="text-[11px] uppercase tracking-[0.2em] font-semibold opacity-60">
            Etymological Manuscript
          </div>
          <div className="font-serif text-3xl font-bold mt-1">{data.word}</div>
        </div>
        {renderNode(data, 'root', 0, isDarkMode, trimmedSearch, onNodeHover, onNodeLeave)}
      </div>
    </div>
  );
};

export default ListView;