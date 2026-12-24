import React, { useEffect, useRef, useState, useLayoutEffect } from 'react';
import * as d3 from 'd3';
import type { EtymologyTree } from '../types';
import {
  getFamilyColor,
  getThemePalette,
  matchesEtymologyQuery,
  truncateText,
} from '../utils/etymologyUtils';

interface DiagramProps {
  data: EtymologyTree | null;
  exportTrigger: { format: 'png' | 'svg' | 'pdf' | 'jpeg' | null; timestamp: number } | null;
  onContentReadyForExport: (content: SVGSVGElement | null) => void;
  isFullScreen: boolean;
  isDarkMode?: boolean;
  searchTerm?: string;
  onNodeHover?: (tooltip: { x: number; y: number; content: EtymologyTree }) => void;
  onNodeLeave?: () => void;
}

const CARD_W = 200;
const CARD_H = 78;
const LEVEL_GAP = 128;
const SIBLING_GAP = 236;

const DendrogramDiagram: React.FC<DiagramProps> = ({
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
  const hoverRef = useRef(onNodeHover);
  const leaveRef = useRef(onNodeLeave);
  hoverRef.current = onNodeHover;
  leaveRef.current = onNodeLeave;
  const [dim, setDim] = useState({ w: 960, h: 640 });

  useLayoutEffect(() => {
    const update = () => {
      if (!containerRef.current) return;
      const { width, height } = containerRef.current.getBoundingClientRect();
      const nextW = Math.round(Math.max(width, 680));
      const nextH = Math.round(isFullScreen ? Math.max(window.innerHeight, 640) : Math.max(height, 640));
      setDim((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
    };
    update();
    const ro = new ResizeObserver(update);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [isFullScreen]);

  useEffect(() => {
    if (!data || !svgRef.current) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const palette = getThemePalette(isDarkMode);
    const trimmed = searchTerm.trim();
    const hasSearch = trimmed.length > 0;

    const root = d3.hierarchy<EtymologyTree>(data);
    const maxDepth = Math.max(1, root.height);
    const treeLayout = d3.tree<EtymologyTree>().nodeSize([SIBLING_GAP, LEVEL_GAP]);
    const laidOut = treeLayout(root);

    let minX = Infinity;
    let maxX = -Infinity;
    laidOut.each((d) => {
      minX = Math.min(minX, d.x);
      maxX = Math.max(maxX, d.x);
    });

    const contentW = maxX - minX + CARD_W + 140;
    const contentH = (maxDepth + 1) * LEVEL_GAP + CARD_H + 40;
    const width = Math.max(dim.w, contentW);
    const height = Math.max(dim.h, contentH);
    const offsetX = width / 2 - (minX + maxX) / 2;
    const offsetY = 92;

    svg
      .attr('width', width)
      .attr('height', height)
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('xmlns', 'http://www.w3.org/2000/svg');

    svg.append('rect').attr('width', width).attr('height', height).attr('fill', palette.bg);

    // Subtle geological/soil strata bands for each generation descending downward
    for (let depth = 0; depth <= maxDepth; depth++) {
      const bandTop = offsetY + depth * LEVEL_GAP - CARD_H / 2 - 20;
      const bandH = LEVEL_GAP;
      const alpha = isDarkMode ? 0.025 + depth * 0.015 : 0.02 + depth * 0.012;
      svg
        .append('rect')
        .attr('x', 0)
        .attr('y', bandTop)
        .attr('width', width)
        .attr('height', bandH)
        .attr('fill', isDarkMode ? `rgba(194,123,102,${alpha})` : `rgba(74,93,69,${alpha})`);

      svg
        .append('text')
        .attr('x', 22)
        .attr('y', offsetY + depth * LEVEL_GAP + 4)
        .attr('font-family', 'DM Sans, sans-serif')
        .attr('font-size', 9.5)
        .attr('font-weight', 700)
        .attr('letter-spacing', '0.12em')
        .attr('fill', palette.textMuted)
        .attr('opacity', 0.65)
        .text(depth === 0 ? 'SURFACE' : `STRATUM -${depth}`);
    }

    // Header
    svg
      .append('text')
      .attr('x', 22)
      .attr('y', 28)
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 10)
      .attr('font-weight', 700)
      .attr('letter-spacing', '0.16em')
      .attr('fill', palette.textMuted)
      .text('ROOT SYSTEM · VERTICAL DENDROGRAM');

    const g = svg.append('g').attr('transform', `translate(${offsetX}, ${offsetY})`);

    // Curved botanical taproots
    const linkGen = d3
      .linkVertical<d3.HierarchyPointLink<EtymologyTree>, d3.HierarchyPointNode<EtymologyTree>>()
      .x((d) => d.x)
      .y((d) => d.y);

    g.append('g')
      .attr('fill', 'none')
      .selectAll('path')
      .data(laidOut.links())
      .join('path')
      .attr('d', (d) => {
        const modified = {
          source: { ...d.source, y: d.source.y + CARD_H / 2 },
          target: { ...d.target, y: d.target.y - CARD_H / 2 },
        } as d3.HierarchyPointLink<EtymologyTree>;
        return linkGen(modified) || '';
      })
      .attr('stroke', (d) => getFamilyColor(d.target.data.language))
      .attr('stroke-width', (d) => Math.max(1.8, 3.6 - d.source.depth * 0.35))
      .attr('opacity', (d) => {
        if (!hasSearch) return 0.7;
        return matchesEtymologyQuery(d.target.data, trimmed) || matchesEtymologyQuery(d.source.data, trimmed) ? 0.95 : 0.2;
      });

    // Node cards
    const nodeG = g
      .append('g')
      .selectAll('g')
      .data(laidOut.descendants())
      .join('g')
      .attr('transform', (d) => `translate(${d.x}, ${d.y})`)
      .style('cursor', 'pointer')
      .attr('opacity', (d) => (!hasSearch || matchesEtymologyQuery(d.data, trimmed) ? 1 : 0.35))
      .on('mouseenter', (e: MouseEvent, d) => hoverRef.current?.({ x: e.clientX, y: e.clientY, content: d.data }))
      .on('mouseleave', () => leaveRef.current?.());

    // Soft shadow
    nodeG
      .append('rect')
      .attr('x', -CARD_W / 2)
      .attr('y', -CARD_H / 2 + 3)
      .attr('width', CARD_W)
      .attr('height', CARD_H)
      .attr('rx', 12)
      .attr('fill', palette.shadow);

    // Card surface
    nodeG
      .append('rect')
      .attr('x', -CARD_W / 2)
      .attr('y', -CARD_H / 2)
      .attr('width', CARD_W)
      .attr('height', CARD_H)
      .attr('rx', 12)
      .attr('fill', (d) =>
        hasSearch && matchesEtymologyQuery(d.data, trimmed)
          ? isDarkMode
            ? '#3a2b25'
            : '#eef3ec'
          : palette.surface
      )
      .attr('stroke', (d) =>
        hasSearch && matchesEtymologyQuery(d.data, trimmed) ? palette.accent : getFamilyColor(d.data.language)
      )
      .attr('stroke-width', (d) => (d.depth === 0 || (hasSearch && matchesEtymologyQuery(d.data, trimmed)) ? 2.5 : 1.5));

    // Top accent strip
    nodeG
      .append('rect')
      .attr('x', -CARD_W / 2 + 12)
      .attr('y', -CARD_H / 2)
      .attr('width', CARD_W - 24)
      .attr('height', 4)
      .attr('rx', 2)
      .attr('fill', (d) => getFamilyColor(d.data.language));

    nodeG
      .append('text')
      .attr('y', -14)
      .attr('text-anchor', 'middle')
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 9.5)
      .attr('font-weight', 700)
      .attr('letter-spacing', '0.06em')
      .attr('fill', palette.textMuted)
      .text((d) => truncateText(d.data.language.toUpperCase(), 24));

    nodeG
      .append('text')
      .attr('y', 10)
      .attr('text-anchor', 'middle')
      .attr('font-family', 'Cormorant Garamond, Georgia, serif')
      .attr('font-size', 19)
      .attr('font-weight', 700)
      .attr('fill', palette.textPrimary)
      .text((d) => truncateText(d.data.word, 19));

    nodeG
      .append('text')
      .attr('y', 27)
      .attr('text-anchor', 'middle')
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 9.5)
      .attr('fill', (d) => getFamilyColor(d.data.language))
      .text((d) => truncateText(d.data.era || d.data.meaning || '', 26));
  }, [data, dim, isDarkMode, searchTerm]);

  useEffect(() => {
    if (exportTrigger && svgRef.current) {
      onContentReadyForExport(svgRef.current);
    }
  }, [exportTrigger, onContentReadyForExport]);

  if (!data) return null;

  return (
    <div
      ref={containerRef}
      className={`w-full relative rounded-xl shadow-deep overflow-auto transition-colors duration-300 ${
        isDarkMode ? 'bg-[#1a1918] border border-white/10' : 'bg-[#F9F8F4] border border-black/5'
      } ${isFullScreen ? 'h-full rounded-none' : 'min-h-[620px] h-[calc(100vh-250px)]'}`}
    >
      <svg ref={svgRef} className="block mx-auto" />
    </div>
  );
};

export default DendrogramDiagram;
