import React, { useState, useEffect, useRef, useMemo, useLayoutEffect } from 'react';
import { EtymologyTree, MindmapNode } from '../types';

interface ChronologicalLineProps {
  data: EtymologyTree | null;
  exportTrigger: { format: 'png' | 'svg' | 'pdf' | 'jpeg' | null; timestamp: number } | null;
  onContentReadyForExport: (content: SVGSVGElement | null) => void;
  isFullScreen: boolean;
  isDarkMode?: boolean;
  searchTerm?: string;
  onNodeHover?: (tooltip: { x: number; y: number; content: EtymologyTree }) => void;
  onNodeLeave?: () => void;
}

const NODE_WIDTH = 210;
const NODE_HEIGHT = 104;
const HORIZONTAL_SPACING = 268;
const VERTICAL_STACK_SPACING = 44;
const PADDING_X = 72;
const PADDING_Y = 80;

const LANGUAGE_FAMILY_COLORS: Record<string, string> = {
  PIE: '#4A5D45',
  'Proto-Germanic': '#964B3B',
  Latin: '#C27B66',
  Greek: '#3B5B66',
  'Old English': '#5E7153',
  English: '#D4A373',
  'Misc. Germanic': '#7C677F',
  Other: '#A68A78',
};

const getLanguageFamily = (language: string): string => {
  if (typeof language !== 'string') return 'Other';
  const l = language.toLowerCase();
  if (l.includes('pie') || l.includes('proto-indo')) return 'PIE';
  if (l.includes('proto-germanic')) return 'Proto-Germanic';
  if (l.includes('latin') || l.includes('french')) return 'Latin';
  if (l.includes('greek')) return 'Greek';
  if (l.includes('old english')) return 'Old English';
  if (l.includes('english')) return 'English';
  if (l.includes('germanic')) return 'Misc. Germanic';
  return 'Other';
};

const truncate = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

const matchesQuery = (node: MindmapNode, query: string): boolean => {
  if (!query) return false;
  const q = query.toLowerCase();
  return [node.word, node.language, node.meaning, node.era, node.context].some(
    (v) => typeof v === 'string' && v.toLowerCase().includes(q)
  );
};

const flattenTree = (
  tree: EtymologyTree | null,
  parentId: string | null = null,
  level = 0,
  path = 'root'
): MindmapNode[] => {
  if (!tree || typeof tree.word !== 'string' || typeof tree.language !== 'string') {
    return [];
  }

  const id = path;
  const languageFamily = getLanguageFamily(tree.language);
  const color = LANGUAGE_FAMILY_COLORS[languageFamily] || LANGUAGE_FAMILY_COLORS.Other;

  const currentNode: MindmapNode = {
    id,
    text: `${tree.language}: ${tree.word}${tree.meaning ? ` ("${tree.meaning}")` : ''}`,
    word: tree.word,
    language: tree.language,
    languageFamily,
    meaning: tree.meaning,
    era: tree.era,
    context: tree.context,
    parentId,
    childrenIds: [],
    level,
    isExpanded: true,
    x: 0,
    y: 0,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    color,
    highlighted: false,
    subtreeHeight: 0,
    subtreeWidth: 0,
    childrenYStart: 0,
  };

  const childrenNodes: MindmapNode[] = [];
  if (Array.isArray(tree.children)) {
    tree.children.forEach((child, childIndex) => {
      if (child && typeof child.word === 'string' && typeof child.language === 'string') {
        const childPath = `${path}-${childIndex}`;
        currentNode.childrenIds.push(childPath);
        childrenNodes.push(...flattenTree(child, id, level + 1, childPath));
      }
    });
  }

  return [currentNode, ...childrenNodes];
};

const ChronologicalLine: React.FC<ChronologicalLineProps> = ({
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
  const svgRef = useRef<SVGSVGElement>(null);
  const [containerDim, setContainerDim] = useState({ width: 900, height: 600 });

  useLayoutEffect(() => {
    const updateSize = () => {
      if (!containerRef.current) return;
      const { width, height } = containerRef.current.getBoundingClientRect();
      const nextW = Math.round(Math.max(width, 600));
      const nextH = Math.round(isFullScreen ? Math.max(window.innerHeight, 600) : Math.max(height, 600));
      setContainerDim((prev) => (prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }));
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener('resize', updateSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [isFullScreen]);

  const layout = useMemo(() => {
    const flatNodes = flattenTree(data);
    if (!flatNodes.length) {
      return { nodes: [] as MindmapNode[], width: containerDim.width, height: containerDim.height, spineY: containerDim.height / 2, levelXs: [] as number[] };
    }

    const byLevel = new Map<number, MindmapNode[]>();
    let maxLevel = 0;
    for (const node of flatNodes) {
      const arr = byLevel.get(node.level) || [];
      arr.push(node);
      byLevel.set(node.level, arr);
      maxLevel = Math.max(maxLevel, node.level);
    }

    let maxStackCount = 1;
    byLevel.forEach((list) => {
      maxStackCount = Math.max(maxStackCount, list.length);
    });

    const contentWidth = PADDING_X * 2 + maxLevel * HORIZONTAL_SPACING + NODE_WIDTH;
    const width = Math.max(containerDim.width, contentWidth);

    const maxStackHeight = maxStackCount * NODE_HEIGHT + (maxStackCount - 1) * VERTICAL_STACK_SPACING;
    const height = Math.max(containerDim.height, maxStackHeight + PADDING_Y * 2 + 60);
    const centerY = height / 2;
    const offsetX = Math.max(PADDING_X, (width - (maxLevel * HORIZONTAL_SPACING + NODE_WIDTH)) / 2);

    const levelXs: number[] = [];
    const positioned: MindmapNode[] = [];

    for (let level = 0; level <= maxLevel; level++) {
      const list = byLevel.get(level) || [];
      const x = offsetX + level * HORIZONTAL_SPACING + NODE_WIDTH / 2;
      levelXs.push(x);

      const levelHeight = list.length * NODE_HEIGHT + Math.max(0, list.length - 1) * VERTICAL_STACK_SPACING;
      const startY = centerY - levelHeight / 2;

      list.forEach((node, idx) => {
        positioned.push({
          ...node,
          x,
          y: startY + idx * (NODE_HEIGHT + VERTICAL_STACK_SPACING) + NODE_HEIGHT / 2,
        });
      });
    }

    const spineY = height - 44;
    return { nodes: positioned, width, height, spineY, levelXs };
  }, [data, containerDim]);

  useEffect(() => {
    if (exportTrigger && svgRef.current) {
      onContentReadyForExport(svgRef.current);
    }
  }, [exportTrigger, onContentReadyForExport]);

  const getPath = (parent: MindmapNode, child: MindmapNode): string => {
    const startX = parent.x + NODE_WIDTH / 2;
    const startY = parent.y;
    const endX = child.x - NODE_WIDTH / 2 - 4;
    const endY = child.y;
    const midX = (startX + endX) / 2;
    return `M${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`;
  };

  if (!data) {
    return (
      <div
        className={`flex justify-center items-center h-full text-lg italic ${
          isDarkMode ? 'text-white/60' : 'text-text-light'
        }`}
      >
        Begin your journey through time...
      </div>
    );
  }

  const trimmedQuery = searchTerm.trim();
  const hasSearch = trimmedQuery.length > 0;
  const nodeById = new Map<string, MindmapNode>(layout.nodes.map((n) => [n.id, n]));

  const bgColor = isDarkMode ? '#1a1918' : '#F9F8F4';
  const cardBg = isDarkMode ? '#272522' : '#FFFFFF';
  const textPrimary = isDarkMode ? '#F9F8F4' : '#2A2622';
  const textMuted = isDarkMode ? '#B7AEA5' : '#6B635B';
  const spineStroke = isDarkMode ? 'rgba(255,255,255,0.22)' : 'rgba(42,38,34,0.2)';
  const highlightStroke = isDarkMode ? '#C27B66' : '#4A5D45';

  const firstAxisX = layout.levelXs.length > 0 ? Math.max(36, layout.levelXs[0] - NODE_WIDTH / 2) : 40;
  const lastAxisX =
    layout.levelXs.length > 0
      ? Math.min(layout.width - 36, layout.levelXs[layout.levelXs.length - 1] + NODE_WIDTH / 2)
      : layout.width - 40;

  return (
    <div
      ref={containerRef}
      className={`relative w-full overflow-auto rounded-xl shadow-deep transition-colors duration-300 ${
        isDarkMode ? 'bg-[#1a1918] border border-white/10' : 'bg-[#F9F8F4] border border-black/5'
      } ${isFullScreen ? 'h-full rounded-none' : 'min-h-[600px] h-[calc(100vh-250px)]'}`}
    >
      <svg
        ref={svgRef}
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        xmlns="http://www.w3.org/2000/svg"
        className="block"
      >
        <defs>
          <marker id="arrowhead-chrono" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
            <polygon points="0 0, 10 3.5, 0 7" fill="#A68A78" />
          </marker>
        </defs>

        {/* Explicit background for crisp standalone SVG/PNG/JPEG/PDF exports */}
        <rect width={layout.width} height={layout.height} fill={bgColor} />

        {/* Subtle axis header */}
        <text
          x={firstAxisX}
          y={34}
          fontFamily="DM Sans, sans-serif"
          fontSize="10"
          fontWeight="700"
          letterSpacing="0.16em"
          fill={textMuted}
        >
          MODERN → ANCESTRAL ROOTS
        </text>

        {/* Bottom chronological axis spine */}
        <line
          x1={firstAxisX}
          y1={layout.spineY}
          x2={lastAxisX}
          y2={layout.spineY}
          stroke={spineStroke}
          strokeWidth="2"
          strokeDasharray="6,5"
        />

        {/* Level tick markers on axis */}
        {layout.levelXs.map((lx, idx) => (
          <g key={`axis-${idx}`}>
            <circle cx={lx} cy={layout.spineY} r="4.5" fill={highlightStroke} />
            <text
              x={lx}
              y={layout.spineY + 20}
              textAnchor="middle"
              fontFamily="DM Sans, sans-serif"
              fontSize="10"
              fontWeight="600"
              fill={textMuted}
            >
              {idx === 0 ? 'Modern' : `Gen -${idx}`}
            </text>
          </g>
        ))}

        {/* Curved connectors */}
        {layout.nodes.map((node) => {
          if (!node.parentId) return null;
          const parent = nodeById.get(node.parentId);
          if (!parent) return null;
          const dimmed = hasSearch && !matchesQuery(node, trimmedQuery) && !matchesQuery(parent, trimmedQuery);
          return (
            <path
              key={`${parent.id}->${node.id}`}
              d={getPath(parent, node)}
              fill="none"
              stroke={node.color}
              strokeWidth="2"
              opacity={dimmed ? 0.2 : 0.72}
              markerEnd="url(#arrowhead-chrono)"
            />
          );
        })}

        {/* Pure vector SVG node cards (no foreignObject export bugs) */}
        {layout.nodes.map((node) => {
          const isMatch = matchesQuery(node, trimmedQuery);
          const opacity = hasSearch && !isMatch ? 0.35 : 1;
          const cardX = node.x - NODE_WIDTH / 2;
          const cardY = node.y - NODE_HEIGHT / 2;
          const strokeColor = isMatch ? highlightStroke : node.color;

          return (
            <g
              key={node.id}
              opacity={opacity}
              style={{ cursor: 'pointer' }}
              onMouseEnter={(e) =>
                onNodeHover?.({
                  x: e.clientX,
                  y: e.clientY,
                  content: {
                    word: node.word,
                    language: node.language,
                    meaning: node.meaning,
                    era: node.era,
                    context: node.context,
                  },
                })
              }
              onMouseLeave={() => onNodeLeave?.()}
            >
              {/* Drop shadow substitute */}
              <rect
                x={cardX}
                y={cardY + 3}
                width={NODE_WIDTH}
                height={NODE_HEIGHT}
                rx="12"
                fill={isDarkMode ? 'rgba(0,0,0,0.45)' : 'rgba(42,38,34,0.08)'}
              />
              {/* Main card */}
              <rect
                x={cardX}
                y={cardY}
                width={NODE_WIDTH}
                height={NODE_HEIGHT}
                rx="12"
                fill={isMatch ? (isDarkMode ? '#3a2b25' : '#eef3ec') : cardBg}
                stroke={strokeColor}
                strokeWidth={isMatch ? 2.5 : 1.25}
              />
              {/* Bottom family accent bar */}
              <rect
                x={cardX + 12}
                y={cardY + NODE_HEIGHT - 5}
                width={NODE_WIDTH - 24}
                height={4}
                rx="2"
                fill={node.color}
              />

              {/* Language */}
              <text
                x={node.x}
                y={cardY + 23}
                textAnchor="middle"
                fontFamily="DM Sans, sans-serif"
                fontSize="10"
                fontWeight="700"
                letterSpacing="0.06em"
                fill={textMuted}
              >
                {truncate(node.language.toUpperCase(), 24)}
              </text>

              {/* Word */}
              <text
                x={node.x}
                y={cardY + 50}
                textAnchor="middle"
                fontFamily="Cormorant Garamond, Georgia, serif"
                fontSize="21"
                fontWeight="700"
                fill={textPrimary}
              >
                {truncate(node.word, 19)}
              </text>

              {/* Meaning */}
              {node.meaning && (
                <text
                  x={node.x}
                  y={cardY + 70}
                  textAnchor="middle"
                  fontFamily="DM Sans, sans-serif"
                  fontSize="11"
                  fontStyle="italic"
                  fill={textMuted}
                >
                  {truncate(`"${node.meaning}"`, 28)}
                </text>
              )}

              {/* Era */}
              {node.era && (
                <text
                  x={node.x}
                  y={cardY + 87}
                  textAnchor="middle"
                  fontFamily="DM Sans, sans-serif"
                  fontSize="9.5"
                  fontWeight="600"
                  fill={node.color}
                >
                  {truncate(node.era, 26)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export default ChronologicalLine;
