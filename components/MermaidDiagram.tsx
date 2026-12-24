import React, { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';
import { EtymologyTree } from '../types';

interface MermaidDiagramProps {
  data: EtymologyTree | null;
  exportTrigger: { format: 'png' | 'svg' | 'pdf' | 'jpeg' | null; timestamp: number } | null;
  onContentReadyForExport: (content: SVGSVGElement | null) => void;
  isFullScreen: boolean;
  isDarkMode?: boolean;
  searchTerm?: string;
  onNodeHover?: (tooltip: { x: number; y: number; content: EtymologyTree }) => void;
  onNodeLeave?: () => void;
}

let renderCounter = 0;

const sanitizeMermaidLabel = (value: string, maxLen = 34): string => {
  const cleaned = value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[()]/g, ' ')
    .replace(/[<>"'`#[\]{}|;\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '—';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
};

const matchesQuery = (node: EtymologyTree, query: string): boolean => {
  if (!query) return false;
  const q = query.toLowerCase();
  return [node.word, node.language, node.meaning, node.era, node.context].some(
    (v) => typeof v === 'string' && v.toLowerCase().includes(q)
  );
};

/** Parses and sanitizes an SVG string into a safe detached SVGSVGElement before appending to the DOM. */
const parseSafeSvg = (svgMarkup: string): SVGSVGElement | null => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
  const parserError = doc.querySelector('parsererror');
  if (parserError) return null;

  const svgEl = doc.documentElement;
  if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') return null;

  // Strip potentially unsafe elements
  svgEl.querySelectorAll('script, iframe, object, embed, foreignObject, link, meta').forEach((el) => el.remove());

  // Strip event handler attributes and unsafe URLs
  const allElements = [svgEl, ...Array.from(svgEl.querySelectorAll('*'))];
  for (const el of allElements) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if ((name === 'href' || name === 'xlink:href' || name === 'src') && (val.startsWith('javascript:') || val.startsWith('data:'))) {
        el.removeAttribute(attr.name);
      }
    }
  }

  return document.importNode(svgEl, true) as unknown as SVGSVGElement;
};

const MermaidDiagram: React.FC<MermaidDiagramProps> = ({
  data,
  exportTrigger,
  onContentReadyForExport,
  isFullScreen,
  isDarkMode = false,
  searchTerm = '',
  onNodeHover,
  onNodeLeave,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgMountRef = useRef<HTMLDivElement>(null);
  const nodeDataMapRef = useRef<Map<string, EtymologyTree>>(new Map());
  const hoverRef = useRef(onNodeHover);
  const leaveRef = useRef(onNodeLeave);
  hoverRef.current = onNodeHover;
  leaveRef.current = onNodeLeave;
  const [renderError, setRenderError] = useState<string | null>(null);
  const [svgVersion, setSvgVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const renderDiagram = async () => {
      if (!data || !svgMountRef.current) return;
      setRenderError(null);

      const trimmedQuery = searchTerm.trim();
      const hasSearch = trimmedQuery.length > 0;

      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: isDarkMode
          ? {
              background: '#1a1918',
              primaryColor: '#2c2926',
              primaryTextColor: '#F9F8F4',
              primaryBorderColor: '#C27B66',
              lineColor: '#A68A78',
              fontFamily: 'DM Sans, sans-serif',
            }
          : {
              background: '#F9F8F4',
              primaryColor: '#FFFFFF',
              primaryTextColor: '#2A2622',
              primaryBorderColor: '#4A5D45',
              lineColor: '#A68A78',
              fontFamily: 'DM Sans, sans-serif',
            },
        flowchart: {
          useMaxWidth: false,
          htmlLabels: false,
          curve: 'basis',
          nodeSpacing: 44,
          rankSpacing: 64,
        },
      });

      const nodeDataMap = new Map<string, EtymologyTree>();
      let idCounter = 0;
      const lines: string[] = ['flowchart LR'];

      const traverse = (node: EtymologyTree): string => {
        const id = `n${idCounter++}`;
        nodeDataMap.set(id, node);

        const word = sanitizeMermaidLabel(node.word, 30);
        const lang = sanitizeMermaidLabel(node.language, 28);
        const eraPart = node.era ? `\n${sanitizeMermaidLabel(node.era, 24)}` : '';
        lines.push(`    ${id}["${word}\n${lang}${eraPart}"]`);

        if (hasSearch) {
          if (matchesQuery(node, trimmedQuery)) {
            lines.push(
              isDarkMode
                ? `    style ${id} fill:#5a372d,stroke:#C27B66,stroke-width:3px,color:#F9F8F4`
                : `    style ${id} fill:#e5efe3,stroke:#4A5D45,stroke-width:3px,color:#2A2622`
            );
          } else {
            lines.push(
              isDarkMode
                ? `    style ${id} fill:#23211f,stroke:#4c4641,stroke-width:1px,color:#8d857d`
                : `    style ${id} fill:#f2eee8,stroke:#d3cac0,stroke-width:1px,color:#9a9188`
            );
          }
        }

        if (Array.isArray(node.children)) {
          for (const child of node.children) {
            if (child && typeof child.word === 'string' && typeof child.language === 'string') {
              const childId = traverse(child);
              lines.push(`    ${childId} --> ${id}`);
            }
          }
        }

        return id;
      };

      traverse(data);
      nodeDataMapRef.current = nodeDataMap;

      const graphDefinition = lines.join('\n');
      const renderId = `etymos-flow-${++renderCounter}`;

      try {
        const { svg } = await mermaid.render(renderId, graphDefinition);
        if (cancelled || !svgMountRef.current) return;

        const safeSvg = parseSafeSvg(svg);
        svgMountRef.current.replaceChildren();
        if (!safeSvg) {
          setRenderError('Unable to display flow diagram.');
          return;
        }

        // Guarantee background & xmlns for clean exports
        safeSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        safeSvg.style.backgroundColor = isDarkMode ? '#1a1918' : '#F9F8F4';
        svgMountRef.current.appendChild(safeSvg);
        setSvgVersion((v) => v + 1);
      } catch (err) {
        console.error('Mermaid rendering failed:', err);
        if (!cancelled) {
          setRenderError('Could not render the flow diagram for this word.');
        }
      } finally {
        // Clean up any temporary element Mermaid may leave behind on error
        const leftover = document.getElementById(`d${renderId}`);
        if (leftover && leftover.parentNode) leftover.parentNode.removeChild(leftover);
      }
    };

    renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [data, isDarkMode, searchTerm]);

  useEffect(() => {
    if (exportTrigger && svgMountRef.current) {
      const svgEl = svgMountRef.current.querySelector('svg');
      if (svgEl) {
        onContentReadyForExport(svgEl);
      }
    }
  }, [exportTrigger, onContentReadyForExport]);

  // Attach hover listeners cleanly to rendered SVG nodes
  useEffect(() => {
    const mount = svgMountRef.current;
    if (!mount) return;

    const handleMouseOver = (e: MouseEvent) => {
      const target = e.target as Element | null;
      const nodeGroup = target?.closest('.node');
      if (!nodeGroup) return;

      const rawId = nodeGroup.id || '';
      const match = rawId.match(/(?:^|-)((?:n)\d+)(?:-|$)/);
      const nodeId = match ? match[1] : rawId;
      const nodeData = nodeDataMapRef.current.get(nodeId);
      if (nodeData) {
        hoverRef.current?.({ x: e.clientX, y: e.clientY, content: nodeData });
      }
    };

    const handleMouseOut = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('.node')) {
        leaveRef.current?.();
      }
    };

    mount.addEventListener('mouseover', handleMouseOver);
    mount.addEventListener('mouseout', handleMouseOut);
    return () => {
      mount.removeEventListener('mouseover', handleMouseOver);
      mount.removeEventListener('mouseout', handleMouseOut);
    };
  }, [svgVersion]);

  if (!data) {
    return (
      <div
        className={`flex justify-center items-center h-full text-lg italic ${
          isDarkMode ? 'text-white/60' : 'text-text-light'
        }`}
      >
        Enter a word to see its flow lineage.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`relative w-full rounded-xl shadow-deep flex items-center justify-center overflow-auto transition-colors duration-300 ${
        isDarkMode ? 'bg-[#1a1918] border border-white/10' : 'bg-[#F9F8F4] border border-black/5'
      } ${isFullScreen ? 'h-full rounded-none' : 'min-h-[600px] h-[calc(100vh-250px)]'}`}
    >
      {renderError ? (
        <div className="p-6 text-sm text-brick bg-brick/10 border border-brick/20 rounded-xl">
          {renderError}
        </div>
      ) : (
        <div ref={svgMountRef} className="flex items-center justify-center min-w-max min-h-max p-8" />
      )}
    </div>
  );
};

export default MermaidDiagram;
