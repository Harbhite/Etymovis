import React, { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import SearchInput from './components/SearchInput';
import NodeTooltip from './components/NodeTooltip';
import LoadingSpinner from './components/LoadingSpinner';
import { fetchEtymology } from './services/geminiService';
import { EtymologyTree } from './types';
import { exportSvgAs, exportHtmlAs, ExportFormat } from './utils/exportUtils';

const ChronologicalLine = lazy(() => import('./components/ChronologicalLine'));
const ListView = lazy(() => import('./components/ListView'));
const FishboneDiagram = lazy(() => import('./components/FishboneDiagram'));
const MermaidDiagram = lazy(() => import('./components/MermaidDiagram'));
const RadialTreeDiagram = lazy(() => import('./components/RadialTreeDiagram'));
const SunburstDiagram = lazy(() => import('./components/SunburstDiagram'));
const DendrogramDiagram = lazy(() => import('./components/DendrogramDiagram'));
const ForceConstellationDiagram = lazy(() => import('./components/ForceConstellationDiagram'));
const SankeyRiverDiagram = lazy(() => import('./components/SankeyRiverDiagram'));
const AboutSection = lazy(() => import('./components/AboutSection'));
const GardenSection = lazy(() => import('./components/GardenSection'));
const LoginModal = lazy(() => import('./components/LoginModal'));

interface ErrorBoundaryProps {
  resetKey: string;
  isDarkMode: boolean;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class VisualizationErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  declare props: Readonly<ErrorBoundaryProps>;
  declare setState: (next: Partial<ErrorBoundaryState>) => void;
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(err: Error) {
    console.error('Visualization render error:', err);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className={`p-8 rounded-xl border text-center max-w-md ${
            this.props.isDarkMode
              ? 'bg-white/5 border-white/15 text-bg-paper'
              : 'bg-white border-brick/25 text-text-ink'
          }`}
        >
          <p className="font-serif text-xl mb-2">Unable to render this view</p>
          <p className="text-sm opacity-70">Try switching to another visualization format.</p>
        </div>
      );
    }
    return this.props.children;
  }
}

const ViewFallback: React.FC<{ isDarkMode: boolean }> = ({ isDarkMode }) => (
  <div
    className={`w-full min-h-[420px] flex items-center justify-center rounded-xl ${
      isDarkMode ? 'bg-white/[0.03] text-white/60' : 'bg-black/[0.02] text-text-light'
    }`}
  >
    <span className="font-serif italic text-lg animate-pulse">Unfolding view…</span>
  </div>
);

type VisualizationMode =
  | 'list'
  | 'fishbone'
  | 'chronological'
  | 'mermaid'
  | 'radial'
  | 'sunburst'
  | 'dendrogram'
  | 'constellation'
  | 'river';
type Page = 'home' | 'about' | 'garden' | 'login' | 'result';
type TooltipVariant = 'modern' | 'manuscript';

const VIZ_OPTIONS: { id: VisualizationMode; label: string }[] = [
  { id: 'list', label: 'Manuscript' },
  { id: 'chronological', label: 'Timeline' },
  { id: 'fishbone', label: 'Fishbone' },
  { id: 'mermaid', label: 'Flow' },
  { id: 'radial', label: 'Astrolabe' },
  { id: 'sunburst', label: 'Rings' },
  { id: 'dendrogram', label: 'Roots' },
  { id: 'constellation', label: 'Constellation' },
  { id: 'river', label: 'River' },
];

const EXPORT_FORMATS: ExportFormat[] = ['png', 'jpeg', 'pdf', 'svg'];

const CONFETTI_COLORS = ['#4A5D45', '#C27B66', '#A68A78', '#D4A373'];

const countMatches = (node: EtymologyTree | null, query: string): number => {
  if (!node || !query) return 0;
  const q = query.toLowerCase();
  const selfMatch = [node.word, node.language, node.meaning, node.era, node.context].some(
    (v) => typeof v === 'string' && v.toLowerCase().includes(q)
  )
    ? 1
    : 0;
  const childMatches = Array.isArray(node.children)
    ? node.children.reduce((acc, child) => acc + countMatches(child, q), 0)
    : 0;
  return selfMatch + childMatches;
};

const Confetti: React.FC = () => {
  const pieces = useMemo(
    () =>
      Array.from({ length: 42 }).map((_, i) => {
        const angle = (i / 42) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const dist = 110 + Math.random() * 340;
        return {
          id: i,
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          tx: `${Math.round(Math.cos(angle) * dist)}px`,
          ty: `${Math.round(Math.sin(angle) * dist - Math.random() * 90)}px`,
          rot: `${Math.round(Math.random() * 720 - 360)}deg`,
          delay: `${Math.round(Math.random() * 140)}ms`,
        };
      }),
    []
  );

  return (
    <div className="fixed inset-0 pointer-events-none z-[2000] overflow-hidden">
      {pieces.map((p) => (
        <div
          key={p.id}
          className="etymos-confetti-piece absolute w-2 h-2 rounded-sm"
          style={
            {
              backgroundColor: p.color,
              top: '50%',
              left: '50%',
              '--tx': p.tx,
              '--ty': p.ty,
              '--rot': p.rot,
              animationDelay: p.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};

const App: React.FC = () => {
  const [activePage, setActivePage] = useState<Page>('home');
  const [etymologyData, setEtymologyData] = useState<EtymologyTree | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadingProgress, setLoadingProgress] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [currentSearchWord, setCurrentSearchWord] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [exportTrigger, setExportTrigger] = useState<{ format: ExportFormat | null; timestamp: number } | null>(null);
  const [showExportOptions, setShowExportOptions] = useState(false);
  const [tooltipVariant, setTooltipVariant] = useState<TooltipVariant>('modern');
  const [showConfetti, setShowConfetti] = useState(false);
  const exportContainerRef = useRef<HTMLDivElement>(null);
  const isExportingRef = useRef<boolean>(false);
  const confettiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [visualizationMode, setVisualizationMode] = useState<VisualizationMode>('chronological');
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [tooltip, setTooltip] = useState<{ x: number; y: number; content: EtymologyTree } | null>(null);

  const showNotice = useCallback((type: 'success' | 'error', message: string) => {
    setExportNotice({ type, message });
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setExportNotice(null), 3500);
  }, []);

  const handleNodeLeave = useCallback(() => setTooltip(null), []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportContainerRef.current && !exportContainerRef.current.contains(event.target as Node)) {
        setShowExportOptions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    return () => {
      if (confettiTimerRef.current) clearTimeout(confettiTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullScreen) {
        setIsFullScreen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isFullScreen]);

  const handleBloom = useCallback(async (rawWord: string) => {
    const word = rawWord.trim();
    if (!word) return;

    const MIN_LOADER_MS = 7000;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }

    setCurrentSearchWord(word);
    setSearchTerm('');
    setIsLoading(true);
    setLoadingProgress(0);
    setError(null);
    setExportNotice(null);
    setEtymologyData(null);
    setShowConfetti(false);

    const startTime = Date.now();
    progressIntervalRef.current = setInterval(() => {
      const elapsed = Date.now() - startTime;
      let currentP: number;
      if (elapsed < MIN_LOADER_MS) {
        // Smooth ease-out curve from 0% to 92% across the 7-second thinking window
        const ratio = elapsed / MIN_LOADER_MS;
        currentP = 92 * (1 - Math.pow(1 - ratio, 2));
      } else {
        // If lookup is still completing after 7s, gently ease from 92% toward 98%
        currentP = Math.min(98, 92 + 6 * (1 - Math.exp(-(elapsed - MIN_LOADER_MS) / 5000)));
      }
      setLoadingProgress(currentP);
    }, 60);

    try {
      const data = await fetchEtymology(word, controller.signal);
      if (controller.signal.aborted) return;

      if (!data) throw new Error('Could not find lineage for that word.');

      const remaining = MIN_LOADER_MS - (Date.now() - startTime);
      if (remaining > 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, remaining);
          controller.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
        });
      }
      if (controller.signal.aborted) return;

      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }

      setLoadingProgress(100);
      setEtymologyData(data);
      setActivePage('result');
      setShowConfetti(true);
      if (confettiTimerRef.current) clearTimeout(confettiTimerRef.current);
      confettiTimerRef.current = setTimeout(() => setShowConfetti(false), 2600);
    } catch (err: unknown) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
      const message = err instanceof Error ? err.message : 'Bloom failed. Please try another word.';
      setError(message);
      setActivePage('home');
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
        setTooltip(null);
      }
    }
  }, []);

  const handleContentExport = useCallback(
    async (content: SVGSVGElement | HTMLElement | null, isSvg: boolean) => {
      if (!content || !exportTrigger || !exportTrigger.format || isExportingRef.current) return;

      const format = exportTrigger.format;
      isExportingRef.current = true;
      setExportTrigger(null);

      const fileName = `etymos_${currentSearchWord || 'roots'}_${visualizationMode}`;

      try {
        if (isSvg) {
          await exportSvgAs(content as SVGSVGElement, format, fileName, isDarkMode);
        } else {
          await exportHtmlAs(content as HTMLElement, format, fileName, isDarkMode, etymologyData);
        }
        showNotice('success', `Exported ${visualizationMode} as ${format.toUpperCase()}.`);
      } catch (err: unknown) {
        console.error('Export failed:', err);
        const msg = err instanceof Error ? err.message : 'Unknown error';
        showNotice('error', `Export failed (${format.toUpperCase()}): ${msg}`);
      } finally {
        setTimeout(() => {
          isExportingRef.current = false;
        }, 300);
      }
    },
    [currentSearchWord, visualizationMode, exportTrigger, isDarkMode, etymologyData, showNotice]
  );

  const handleSvgExport = useCallback(
    (content: SVGSVGElement | null) => {
      void handleContentExport(content, true);
    },
    [handleContentExport]
  );

  const handleHtmlExport = useCallback(
    (content: HTMLElement | null) => {
      void handleContentExport(content, false);
    },
    [handleContentExport]
  );

  const matchCount = useMemo(
    () => (searchTerm.trim() ? countMatches(etymologyData, searchTerm.trim()) : 0),
    [etymologyData, searchTerm]
  );

  return (
    <div className={`min-h-screen transition-colors duration-500 ${isDarkMode ? 'bg-dark-bg text-bg-paper' : 'bg-bg-paper text-text-ink'}`}>
      {showConfetti && <Confetti />}

      {/* Floating Navigation */}
      <nav
        className={`fixed top-6 left-1/2 -translate-x-1/2 bg-dark-bg/80 backdrop-blur-xl border border-white/10 p-2.5 px-5 sm:px-6 rounded-full flex items-center gap-4 sm:gap-6 text-white z-[100] shadow-2xl text-sm font-medium transition-all duration-500 max-w-[95%] sm:max-w-none ${
          isFullScreen ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div
          className="flex items-center gap-2 font-serif italic text-lg cursor-pointer"
          onClick={() => {
            setIsFullScreen(false);
            setActivePage('home');
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
          </svg>
          <span className="hidden sm:inline">Etymos</span>
        </div>
        <div className="flex gap-3 sm:gap-4 items-center">
          <button onClick={() => setActivePage('about')} className="text-white/70 hover:text-white transition-colors">
            About
          </button>
          <button onClick={() => setActivePage('garden')} className="text-white/70 hover:text-white transition-colors">
            Garden
          </button>
          <div className="h-4 w-px bg-white/20 mx-0.5 hidden sm:block" />
          <button
            onClick={() => setTooltipVariant((v) => (v === 'modern' ? 'manuscript' : 'modern'))}
            className="hidden sm:flex items-center gap-2 px-3 py-1 bg-white/10 rounded-full hover:bg-white/20 transition-all text-[10px] uppercase tracking-tighter"
          >
            <span className="opacity-50">Tooltip:</span> {tooltipVariant}
          </button>
          <button
            onClick={() => setIsDarkMode((d) => !d)}
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 transition-colors"
            title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDarkMode ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="5" />
                <path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72l1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M17.66 6.34l1.42-1.42" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
        </div>
      </nav>

      <Suspense fallback={null}>
        {activePage === 'about' && <AboutSection isDarkMode={isDarkMode} onClose={() => setActivePage(etymologyData ? 'result' : 'home')} />}
        {activePage === 'garden' && (
          <GardenSection isDarkMode={isDarkMode} onClose={() => setActivePage(etymologyData ? 'result' : 'home')} onSelect={handleBloom} />
        )}
        {activePage === 'login' && <LoginModal onClose={() => setActivePage('home')} />}
      </Suspense>

      {/* Home Page Content */}
      {activePage === 'home' && !isFullScreen && (
        <div className="relative max-w-screen-xl mx-auto px-5 pt-36 pb-16 flex flex-col items-center z-10">
          <h1 className="font-serif text-4xl sm:text-5xl font-normal text-center tracking-tight mb-6 px-4">
            Trace the{' '}
            <span className={`italic transition-colors duration-500 ${isDarkMode ? 'text-accent-terra' : 'text-accent-green'}`}>
              ancestry
            </span>{' '}
            of your thoughts.
          </h1>
          <SearchInput onBloom={handleBloom} isLoading={isLoading} />

          {isLoading && (
            <div className="mt-14 w-full flex justify-center">
              <LoadingSpinner progress={loadingProgress} />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-6 max-w-xl w-full p-4 bg-brick/10 border border-brick/25 rounded-xl text-brick text-sm font-medium text-center"
            >
              {error}
            </div>
          )}
        </div>
      )}

      {/* Result Page Controls */}
      {activePage === 'result' && !isFullScreen && (
        <div className="relative max-w-screen-xl mx-auto px-5 pt-28 flex flex-col items-center z-10">
          <div className="flex flex-wrap justify-center gap-2 max-w-5xl px-2">
            {VIZ_OPTIONS.map((viz) => (
              <button
                key={viz.id}
                onClick={() => {
                  setTooltip(null);
                  setVisualizationMode(viz.id);
                }}
                className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all duration-300 ${
                  visualizationMode === viz.id
                    ? isDarkMode
                      ? 'bg-accent-terra text-white shadow-md scale-105'
                      : 'bg-accent-green text-white shadow-md scale-105'
                    : isDarkMode
                      ? 'bg-white/10 text-white/70 hover:bg-white/20'
                      : 'bg-white border border-gray-200 text-text-light hover:bg-gray-50'
                }`}
              >
                {viz.label}
              </button>
            ))}
          </div>

          <div className="mt-6 flex flex-col sm:flex-row items-center gap-3 w-full max-w-2xl px-2">
            {etymologyData && (
              <div className="flex w-full gap-3 items-center">
                <button
                  onClick={() => {
                    setTooltip(null);
                    setActivePage('home');
                  }}
                  className={`px-3.5 py-3 rounded-xl text-sm font-medium whitespace-nowrap border transition-colors ${
                    isDarkMode
                      ? 'bg-white/10 border-white/15 text-white hover:bg-white/20'
                      : 'bg-white border-gray-200 text-text-ink hover:bg-gray-50'
                  }`}
                >
                  New Word
                </button>
                <div className="relative flex-1 min-w-0">
                  <input
                    type="text"
                    placeholder="Find root..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className={`w-full p-3 pl-9 pr-20 rounded-xl border transition-colors duration-300 text-sm ${
                      isDarkMode ? 'bg-white/10 border-white/20 text-white placeholder-white/40' : 'bg-white border-gray-200 text-text-ink'
                    }`}
                  />
                  <svg
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                  {searchTerm.trim() && (
                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                      <span
                        className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                          matchCount > 0
                            ? isDarkMode
                              ? 'bg-accent-terra/30 text-white'
                              : 'bg-accent-green/15 text-accent-green'
                            : 'bg-brick/15 text-brick'
                        }`}
                      >
                        {matchCount}
                      </span>
                      <button
                        onClick={() => setSearchTerm('')}
                        aria-label="Clear filter"
                        className="text-xs opacity-60 hover:opacity-100 p-0.5"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>
                <div className="relative" ref={exportContainerRef}>
                  <button
                    onClick={() => setShowExportOptions((s) => !s)}
                    className="bg-accent-terra text-white px-5 py-3 rounded-xl font-semibold flex items-center gap-2 transition-transform active:scale-95 text-sm"
                  >
                    Export
                  </button>
                  {showExportOptions && (
                    <div
                      className={`absolute right-0 mt-2 w-36 rounded-xl shadow-deep py-1.5 z-[200] overflow-hidden animate-slide-in-top ${
                        isDarkMode ? 'bg-gray-800 text-white border border-white/10' : 'bg-white text-text-ink border border-gray-100'
                      }`}
                    >
                      {EXPORT_FORMATS.map((f) => (
                        <button
                          key={f}
                          onClick={(e) => {
                            e.stopPropagation();
                            setExportTrigger({ format: f, timestamp: Date.now() });
                            setShowExportOptions(false);
                          }}
                          className={`block w-full text-left px-4 py-2.5 text-sm uppercase font-bold tracking-wider ${
                            isDarkMode ? 'hover:bg-gray-700' : 'hover:bg-gray-50'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {exportNotice && (
            <div
              role="status"
              className={`mt-3 px-4 py-2 rounded-xl text-xs font-semibold border ${
                exportNotice.type === 'success'
                  ? isDarkMode
                    ? 'bg-accent-green/25 border-accent-green/40 text-white'
                    : 'bg-accent-green/10 border-accent-green/25 text-accent-green'
                  : 'bg-brick/10 border-brick/25 text-brick'
              }`}
            >
              {exportNotice.message}
            </div>
          )}
        </div>
      )}

      {/* Visualization Container */}
      {(activePage === 'result' || isFullScreen) && (
        <div
          className={`visualization-container w-full max-w-screen-2xl mx-auto px-4 sm:px-6 mt-5 pb-16 transition-all duration-500 relative min-h-[600px] flex items-center justify-center ${
            isFullScreen ? 'fixed inset-0 !mt-0 !pb-0 !px-0 !max-w-none z-[1000]' : ''
          } ${isDarkMode ? 'bg-dark-bg' : 'bg-bg-paper'}`}
        >
          {isLoading ? (
            <LoadingSpinner progress={loadingProgress} />
          ) : etymologyData ? (
            <VisualizationErrorBoundary resetKey={`${currentSearchWord}-${visualizationMode}`} isDarkMode={isDarkMode}>
              <Suspense fallback={<ViewFallback isDarkMode={isDarkMode} />}>
                {visualizationMode === 'fishbone' && (
                  <FishboneDiagram
                    data={etymologyData}
                    exportTrigger={exportTrigger}
                    onContentReadyForExport={handleSvgExport}
                    isFullScreen={isFullScreen}
                    isDarkMode={isDarkMode}
                    searchTerm={searchTerm}
                    onNodeHover={setTooltip}
                    onNodeLeave={handleNodeLeave}
                  />
                )}
                {visualizationMode === 'mermaid' && (
                  <MermaidDiagram
                    data={etymologyData}
                    exportTrigger={exportTrigger}
                    onContentReadyForExport={handleSvgExport}
                    isFullScreen={isFullScreen}
                    isDarkMode={isDarkMode}
                    searchTerm={searchTerm}
                    onNodeHover={setTooltip}
                    onNodeLeave={handleNodeLeave}
                  />
                )}
                {visualizationMode === 'chronological' && (
                  <ChronologicalLine
                    data={etymologyData}
                    exportTrigger={exportTrigger}
                    onContentReadyForExport={handleSvgExport}
                    isFullScreen={isFullScreen}
                    isDarkMode={isDarkMode}
                    searchTerm={searchTerm}
                    onNodeHover={setTooltip}
                    onNodeLeave={handleNodeLeave}
                  />
                )}
                {visualizationMode === 'list' && (
                  <ListView
                    data={etymologyData}
                    exportTrigger={exportTrigger}
                    onContentReadyForExport={handleHtmlExport}
                    isFullScreen={isFullScreen}
                    isDarkMode={isDarkMode}
                    searchTerm={searchTerm}
                    onNodeHover={setTooltip}
                    onNodeLeave={handleNodeLeave}
                  />
                )}
                {visualizationMode === 'radial' && (
                  <RadialTreeDiagram
                    data={etymologyData}
                    exportTrigger={exportTrigger}
                    onContentReadyForExport={handleSvgExport}
                    isFullScreen={isFullScreen}
                    isDarkMode={isDarkMode}
                    searchTerm={searchTerm}
                    onNodeHover={setTooltip}
                    onNodeLeave={handleNodeLeave}
                  />
                )}
                {visualizationMode === 'sunburst' && (
                  <SunburstDiagram
                    data={etymologyData}
                    exportTrigger={exportTrigger}
                    onContentReadyForExport={handleSvgExport}
                    isFullScreen={isFullScreen}
                    isDarkMode={isDarkMode}
                    searchTerm={searchTerm}
                    onNodeHover={setTooltip}
                    onNodeLeave={handleNodeLeave}
                  />
                )}
                {visualizationMode === 'dendrogram' && (
                  <DendrogramDiagram
                    data={etymologyData}
                    exportTrigger={exportTrigger}
                    onContentReadyForExport={handleSvgExport}
                    isFullScreen={isFullScreen}
                    isDarkMode={isDarkMode}
                    searchTerm={searchTerm}
                    onNodeHover={setTooltip}
                    onNodeLeave={handleNodeLeave}
                  />
                )}
                {visualizationMode === 'constellation' && (
                  <ForceConstellationDiagram
                    data={etymologyData}
                    exportTrigger={exportTrigger}
                    onContentReadyForExport={handleSvgExport}
                    isFullScreen={isFullScreen}
                    isDarkMode={isDarkMode}
                    searchTerm={searchTerm}
                    onNodeHover={setTooltip}
                    onNodeLeave={handleNodeLeave}
                  />
                )}
                {visualizationMode === 'river' && (
                  <SankeyRiverDiagram
                    data={etymologyData}
                    exportTrigger={exportTrigger}
                    onContentReadyForExport={handleSvgExport}
                    isFullScreen={isFullScreen}
                    isDarkMode={isDarkMode}
                    searchTerm={searchTerm}
                    onNodeHover={setTooltip}
                    onNodeLeave={handleNodeLeave}
                  />
                )}
              </Suspense>
            </VisualizationErrorBoundary>
          ) : (
            <div
              className={`text-center font-serif text-xl italic opacity-50 transition-colors duration-500 p-8 ${
                isDarkMode ? 'text-white' : 'text-text-light'
              }`}
            >
              Plant a seed in the search bar to begin.
            </div>
          )}
        </div>
      )}

      {/* Full-Screen Controls Overlay */}
      {etymologyData && isFullScreen && (
        <div className="fixed top-0 left-0 right-0 z-[1200] pt-6 flex flex-col items-center pointer-events-none">
          <div
            className={`pointer-events-auto shadow-2xl rounded-xl overflow-hidden ${
              isDarkMode ? 'bg-black/50 border-white/15' : 'bg-white/75 border-black/10'
            } backdrop-blur-xl border`}
          >
            <select
              value={visualizationMode}
              onChange={(e) => {
                setTooltip(null);
                setVisualizationMode(e.target.value as VisualizationMode);
              }}
              className={`bg-transparent border-none px-5 py-2.5 font-bold text-sm cursor-pointer outline-none ${
                isDarkMode ? 'text-white' : 'text-text-ink'
              }`}
            >
              {VIZ_OPTIONS.map((viz) => (
                <option key={viz.id} value={viz.id} className={isDarkMode ? 'bg-dark-bg text-white' : 'bg-bg-paper text-text-ink'}>
                  {viz.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {etymologyData && activePage === 'result' && (
        <button
          onClick={() => {
            setTooltip(null);
            setIsFullScreen((fs) => !fs);
          }}
          className="fixed right-6 bottom-6 p-4 rounded-full bg-dark-bg text-white shadow-xl z-[1300] active:scale-95 transition-transform"
          title={isFullScreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          aria-label={isFullScreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
        >
          {isFullScreen ? (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M8 3v5H3M16 3v5h5M8 21v-5H3M16 21v-5h5" />
            </svg>
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
            </svg>
          )}
        </button>
      )}

      {tooltip && (
        <NodeTooltip
          x={tooltip.x}
          y={tooltip.y}
          word={tooltip.content.word}
          language={tooltip.content.language}
          meaning={tooltip.content.meaning}
          era={tooltip.content.era}
          context={tooltip.content.context}
          isDarkMode={isDarkMode}
          variant={tooltipVariant}
        />
      )}

    </div>
  );
};

export default App;