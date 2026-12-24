import React, { useState, useEffect, useRef, useLayoutEffect } from 'react';
import * as d3 from 'd3';
import { EtymologyTree } from '../types';

interface FishboneDiagramProps {
  data: EtymologyTree | null;
  exportTrigger: { format: 'png' | 'svg' | 'pdf' | 'jpeg' | null; timestamp: number } | null;
  onContentReadyForExport: (content: SVGSVGElement | null) => void;
  isFullScreen: boolean;
  isDarkMode?: boolean;
  searchTerm?: string;
  onNodeHover?: (tooltip: { x: number; y: number; content: EtymologyTree }) => void;
  onNodeLeave?: () => void;
}

const FAMILY_COLORS: Record<string, string> = {
  PIE: '#4A5D45',
  'Proto-Germanic': '#964B3B',
  Latin: '#C27B66',
  Greek: '#3B5B66',
  'Old English': '#5E7153',
  English: '#D4A373',
  Other: '#A68A78',
};

const getFamily = (lang = ''): string => {
  const l = lang.toLowerCase();
  if (l.includes('pie') || l.includes('proto-indo')) return 'PIE';
  if (l.includes('proto-germanic')) return 'Proto-Germanic';
  if (l.includes('latin') || l.includes('french')) return 'Latin';
  if (l.includes('greek')) return 'Greek';
  if (l.includes('old english')) return 'Old English';
  if (l.includes('english')) return 'English';
  return 'Other';
};

const matchesQuery = (node: EtymologyTree, query: string): boolean => {
  if (!query) return false;
  const q = query.toLowerCase();
  return [node.word, node.language, node.meaning, node.era, node.context].some(
    (v) => typeof v === 'string' && v.toLowerCase().includes(q)
  );
};

/** Returns the longest linear path from node to leaf (root -> deepest ancestor). */
const getDeepestPath = (node: EtymologyTree): EtymologyTree[] => {
  if (!node.children || node.children.length === 0) return [node];
  let longest: EtymologyTree[] = [];
  for (const child of node.children) {
    const candidate = getDeepestPath(child);
    if (candidate.length > longest.length) {
      longest = candidate;
    }
  }
  return [node, ...longest];
};

const flattenSubBranch = (node: EtymologyTree): EtymologyTree[] => {
  const out: EtymologyTree[] = [node];
  if (node.children) {
    for (const c of node.children) {
      out.push(...flattenSubBranch(c));
    }
  }
  return out;
};

const truncateText = (text: string, max = 24): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const FishboneDiagram: React.FC<FishboneDiagramProps> = ({
  data,
  exportTrigger,
  onContentReadyForExport,
  isFullScreen,
  isDarkMode = false,
  searchTerm = '',
  onNodeHover,
  onNodeLeave,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef(onNodeHover);
  const leaveRef = useRef(onNodeLeave);
  hoverRef.current = onNodeHover;
  leaveRef.current = onNodeLeave;
  const [containerDim, setContainerDim] = useState({ w: 900, h: 600 });

  useLayoutEffect(() => {
    const updateSize = () => {
      if (!containerRef.current) return;
      const { width, height } = containerRef.current.getBoundingClientRect();
      const nextW = Math.round(Math.max(width, 600));
      const nextH = Math.round(isFullScreen ? Math.max(window.innerHeight, 600) : Math.max(height, 600));
      setContainerDim((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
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

  useEffect(() => {
    if (!data || !svgRef.current) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const mainPath = getDeepestPath(data); // [modern, ..., oldest]
    const spineSet = new Set<EtymologyTree>(mainPath);
    const lineage = [...mainPath].reverse(); // [oldest, ..., modern]
    const count = lineage.length;

    const trimmedQuery = searchTerm.trim();
    const hasSearch = trimmedQuery.length > 0;

    // Collect alternate branches attached to each spine node
    const branchesByNode = new Map<EtymologyTree, EtymologyTree[]>();
    let maxSubBranchCount = 0;
    for (const spineNode of lineage) {
      const extras: EtymologyTree[] = [];
      for (const child of spineNode.children || []) {
        if (!spineSet.has(child)) {
          extras.push(...flattenSubBranch(child));
        }
      }
      if (extras.length > 0) {
        branchesByNode.set(spineNode, extras);
        maxSubBranchCount = Math.max(maxSubBranchCount, extras.length);
      }
    }

    const headWord = data.word || '';
    const rightPad = Math.max(190, Math.min(340, headWord.length * 14 + 90));
    const leftPad = maxSubBranchCount > 0 ? 250 : 120;
    const minRibSpacing = maxSubBranchCount > 0 ? 225 : 180;
    const svgWidth = Math.max(containerDim.w, leftPad + rightPad + Math.max(1, count - 1) * minRibSpacing);
    const svgHeight = Math.max(containerDim.h, 580 + maxSubBranchCount * 58);

    svg
      .attr('width', svgWidth)
      .attr('height', svgHeight)
      .attr('viewBox', `0 0 ${svgWidth} ${svgHeight}`)
      .attr('xmlns', 'http://www.w3.org/2000/svg');

    const bgColor = isDarkMode ? '#1a1918' : '#F9F8F4';
    const textPrimary = isDarkMode ? '#F9F8F4' : '#2A2622';
    const textMuted = isDarkMode ? '#B7AEA5' : '#6B635B';
    const spineColor = isDarkMode ? 'rgba(255,255,255,0.28)' : 'rgba(42,38,34,0.25)';
    const strokeContrast = isDarkMode ? '#F9F8F4' : '#2A2622';
    const highlightColor = isDarkMode ? '#C27B66' : '#4A5D45';

    // Explicit background rect for clean SVG/PNG/JPEG/PDF exports
    svg.append('rect').attr('width', svgWidth).attr('height', svgHeight).attr('fill', bgColor);

    const midY = svgHeight / 2;
    const tailX = leftPad;
    const headX = svgWidth - rightPad;
    const step = count > 1 ? (headX - tailX) / (count - 1) : 0;

    const g = svg.append('g');

    // Spine
    g.append('line')
      .attr('x1', tailX - 24)
      .attr('y1', midY)
      .attr('x2', headX)
      .attr('y2', midY)
      .attr('stroke', spineColor)
      .attr('stroke-width', 4)
      .attr('stroke-linecap', 'round')
      .attr('class', 'fishbone-anim-line');

    // Tail fin
    g.append('path')
      .attr('d', `M${tailX - 24},${midY} L${tailX - 54},${midY - 22} L${tailX - 42},${midY} L${tailX - 54},${midY + 22} Z`)
      .attr('fill', isDarkMode ? '#2f2c29' : '#e8e2d8')
      .attr('stroke', spineColor)
      .attr('stroke-width', 2);

    // Direction cue label
    if (count > 1) {
      g.append('text')
        .attr('x', tailX - 24)
        .attr('y', midY - 34)
        .attr('font-family', 'DM Sans, sans-serif')
        .attr('font-size', 10)
        .attr('font-weight', 700)
        .attr('letter-spacing', '0.14em')
        .attr('fill', textMuted)
        .text('EARLIEST ROOT →');
    }

    // Ribs (all ancestors + any secondary branches)
    lineage.forEach((node, i) => {
      if (i === count - 1) return; // Head is drawn separately

      const x = count > 1 ? tailX + i * step : (tailX + headX) / 2;
      const up = i % 2 === 0;
      const len = 145 + (i % 2) * 35;
      const xEnd = x + 36;
      const yEnd = up ? midY - len : midY + len;
      const color = FAMILY_COLORS[getFamily(node.language)] || FAMILY_COLORS.Other;
      const isMatch = matchesQuery(node, trimmedQuery);
      const opacity = hasSearch && !isMatch ? 0.35 : 1;

      g.append('line')
        .attr('x1', x)
        .attr('y1', midY)
        .attr('x2', xEnd)
        .attr('y2', yEnd)
        .attr('stroke', isMatch ? highlightColor : color)
        .attr('stroke-width', isMatch ? 3.5 : 2)
        .attr('opacity', opacity * 0.8);

      // Anchor dot on spine
      g.append('circle')
        .attr('cx', x)
        .attr('cy', midY)
        .attr('r', 4)
        .attr('fill', color)
        .attr('opacity', opacity);

      const nodeG = g
        .append('g')
        .attr('transform', `translate(${xEnd}, ${yEnd})`)
        .style('cursor', 'pointer')
        .attr('opacity', opacity)
        .on('mouseenter', (e: MouseEvent) => hoverRef.current?.({ x: e.clientX, y: e.clientY, content: node }))
        .on('mouseleave', () => leaveRef.current?.());

      if (isMatch) {
        nodeG
          .append('circle')
          .attr('r', 13)
          .attr('fill', highlightColor)
          .attr('opacity', 0.25);
      }

      nodeG
        .append('circle')
        .attr('r', isMatch ? 9 : 7)
        .attr('fill', color)
        .attr('stroke', strokeContrast)
        .attr('stroke-width', 1.5);

      nodeG
        .append('text')
        .attr('y', up ? -20 : 26)
        .attr('text-anchor', 'middle')
        .attr('font-family', 'Cormorant Garamond, Georgia, serif')
        .attr('font-weight', 700)
        .attr('font-size', 16)
        .attr('fill', textPrimary)
        .text(truncateText(node.word, 22));

      nodeG
        .append('text')
        .attr('y', up ? -36 : 41)
        .attr('text-anchor', 'middle')
        .attr('font-family', 'DM Sans, sans-serif')
        .attr('font-style', 'italic')
        .attr('font-size', 10)
        .attr('fill', textMuted)
        .text(truncateText(node.language, 24));

      if (node.era) {
        nodeG
          .append('text')
          .attr('y', up ? -49 : 54)
          .attr('text-anchor', 'middle')
          .attr('font-family', 'DM Sans, sans-serif')
          .attr('font-size', 9)
          .attr('fill', color)
          .text(truncateText(node.era, 22));
      }

      // Secondary branches attached to this rib
      const extras = branchesByNode.get(node) || [];
      extras.forEach((branchNode, bIdx) => {
        const t = (bIdx + 1) / (extras.length + 1);
        const bx = x + (xEnd - x) * t;
        const by = midY + (yEnd - midY) * t;
        const subX = bx - 54;
        const subY = by;
        const bColor = FAMILY_COLORS[getFamily(branchNode.language)] || FAMILY_COLORS.Other;
        const bMatch = matchesQuery(branchNode, trimmedQuery);
        const bOpacity = hasSearch && !bMatch ? 0.35 : 1;

        g.append('line')
          .attr('x1', bx)
          .attr('y1', by)
          .attr('x2', subX)
          .attr('y2', subY)
          .attr('stroke', bMatch ? highlightColor : bColor)
          .attr('stroke-width', bMatch ? 2.5 : 1.5)
          .attr('stroke-dasharray', '4,3')
          .attr('opacity', bOpacity * 0.85);

        const subG = g
          .append('g')
          .attr('transform', `translate(${subX}, ${subY})`)
          .style('cursor', 'pointer')
          .attr('opacity', bOpacity)
          .on('mouseenter', (e: MouseEvent) => hoverRef.current?.({ x: e.clientX, y: e.clientY, content: branchNode }))
          .on('mouseleave', () => leaveRef.current?.());

        subG
          .append('circle')
          .attr('r', bMatch ? 6.5 : 5)
          .attr('fill', bColor)
          .attr('stroke', strokeContrast)
          .attr('stroke-width', 1);

        subG
          .append('text')
          .attr('x', -10)
          .attr('y', 4)
          .attr('text-anchor', 'end')
          .attr('font-family', 'Cormorant Garamond, Georgia, serif')
          .attr('font-weight', 700)
          .attr('font-size', 13)
          .attr('fill', textPrimary)
          .text(truncateText(branchNode.word, 18));

        subG
          .append('text')
          .attr('x', -10)
          .attr('y', 16)
          .attr('text-anchor', 'end')
          .attr('font-family', 'DM Sans, sans-serif')
          .attr('font-style', 'italic')
          .attr('font-size', 9)
          .attr('fill', textMuted)
          .text(truncateText(branchNode.language, 20));
      });
    });

    // Head node (modern word) with full tooltip support
    const headMatch = matchesQuery(data, trimmedQuery);
    const headOpacity = hasSearch && !headMatch ? 0.45 : 1;
    const headG = g
      .append('g')
      .attr('transform', `translate(${headX}, ${midY})`)
      .style('cursor', 'pointer')
      .attr('opacity', headOpacity)
      .on('mouseenter', (e: MouseEvent) => hoverRef.current?.({ x: e.clientX, y: e.clientY, content: data }))
      .on('mouseleave', () => leaveRef.current?.());

    headG
      .append('path')
      .attr('d', 'M0,0 L-32,-26 L-16,0 L-32,26 Z')
      .attr('fill', headMatch ? highlightColor : isDarkMode ? '#33302c' : '#ebe4d8')
      .attr('stroke', headMatch ? highlightColor : strokeContrast)
      .attr('stroke-width', 2);

    headG
      .append('text')
      .attr('x', 16)
      .attr('y', 6)
      .attr('font-family', 'Cormorant Garamond, Georgia, serif')
      .attr('font-weight', 700)
      .attr('font-size', 28)
      .attr('fill', textPrimary)
      .text(truncateText(data.word, 22));

    headG
      .append('text')
      .attr('x', 16)
      .attr('y', 24)
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-style', 'italic')
      .attr('font-size', 11)
      .attr('fill', textMuted)
      .text(truncateText(data.language, 24));

    if (data.era) {
      headG
        .append('text')
        .attr('x', 16)
        .attr('y', 39)
        .attr('font-family', 'DM Sans, sans-serif')
        .attr('font-size', 10)
        .attr('fill', FAMILY_COLORS[getFamily(data.language)] || FAMILY_COLORS.Other)
        .text(truncateText(data.era, 22));
    }

    // Attach any secondary branches hanging directly off the head node
    const headExtras = branchesByNode.get(data) || [];
    headExtras.forEach((branchNode, bIdx) => {
      const up = bIdx % 2 === 0;
      const offsetY = (Math.floor(bIdx / 2) + 1) * 70 * (up ? -1 : 1);
      const subX = headX - 45;
      const subY = midY + offsetY;
      const bColor = FAMILY_COLORS[getFamily(branchNode.language)] || FAMILY_COLORS.Other;

      g.append('line')
        .attr('x1', headX - 18)
        .attr('y1', midY)
        .attr('x2', subX)
        .attr('y2', subY)
        .attr('stroke', bColor)
        .attr('stroke-width', 1.5)
        .attr('stroke-dasharray', '4,3');

      const subG = g
        .append('g')
        .attr('transform', `translate(${subX}, ${subY})`)
        .style('cursor', 'pointer')
        .on('mouseenter', (e: MouseEvent) => hoverRef.current?.({ x: e.clientX, y: e.clientY, content: branchNode }))
        .on('mouseleave', () => leaveRef.current?.());

      subG.append('circle').attr('r', 5).attr('fill', bColor).attr('stroke', strokeContrast).attr('stroke-width', 1);
      subG
        .append('text')
        .attr('x', -10)
        .attr('y', 4)
        .attr('text-anchor', 'end')
        .attr('font-family', 'Cormorant Garamond, Georgia, serif')
        .attr('font-weight', 700)
        .attr('font-size', 13)
        .attr('fill', textPrimary)
        .text(truncateText(branchNode.word, 18));
    });
  }, [data, containerDim, isDarkMode, searchTerm]);

  useEffect(() => {
    if (exportTrigger && svgRef.current) {
      onContentReadyForExport(svgRef.current);
    }
  }, [exportTrigger, onContentReadyForExport]);

  if (!data) {
    return (
      <div
        className={`flex justify-center items-center h-full text-lg italic ${
          isDarkMode ? 'text-white/60' : 'text-text-light'
        }`}
      >
        Enter a word to see its fishbone lineage.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`w-full relative rounded-xl shadow-deep overflow-auto transition-colors duration-300 ${
        isDarkMode ? 'bg-[#1a1918] border border-white/10' : 'bg-[#F9F8F4] border border-black/5'
      } ${isFullScreen ? 'h-full rounded-none' : 'min-h-[600px] h-[calc(100vh-250px)]'}`}
    >
      <svg ref={svgRef} className="block" />
    </div>
  );
};

export default FishboneDiagram;
