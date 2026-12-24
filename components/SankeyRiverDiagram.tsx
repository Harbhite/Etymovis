import React, { useEffect, useRef, useState, useLayoutEffect } from 'react';
import * as d3 from 'd3';
import { sankey as d3Sankey, sankeyLinkHorizontal } from 'd3-sankey';
import type { SankeyNode, SankeyLink } from 'd3-sankey';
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

interface ExtraNode {
  id: string;
  data: EtymologyTree;
  color: string;
}

interface ExtraLink {
  value: number;
}

type RiverNode = SankeyNode<ExtraNode, ExtraLink>;
type RiverLink = SankeyLink<ExtraNode, ExtraLink>;

const SankeyRiverDiagram: React.FC<DiagramProps> = ({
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
  const [dim, setDim] = useState({ w: 960, h: 600 });

  useLayoutEffect(() => {
    const update = () => {
      if (!containerRef.current) return;
      const { width, height } = containerRef.current.getBoundingClientRect();
      const nextW = Math.round(Math.max(width, 680));
      const nextH = Math.round(isFullScreen ? Math.max(window.innerHeight, 600) : Math.max(height, 600));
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

    // Build flow from earliest ancestral roots (left) -> modern word (right)
    const nodes: ExtraNode[] = [];
    const links: Array<{ source: string; target: string; value: number }> = [];
    let counter = 0;

    const computeWeight = (node: EtymologyTree): number => {
      if (!node.children || node.children.length === 0) return 1;
      return node.children.reduce((acc, c) => acc + computeWeight(c), 0);
    };

    const visit = (node: EtymologyTree): string => {
      const id = `r-${counter++}`;
      nodes.push({ id, data: node, color: getFamilyColor(node.language) });
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          const childId = visit(child);
          // Ancestor (source) flows INTO descendant (target)
          links.push({ source: childId, target: id, value: Math.max(1, computeWeight(child)) });
        }
      }
      return id;
    };
    visit(data);

    // Handle single-node fallback gracefully
    if (links.length === 0) {
      const width = dim.w;
      const height = dim.h;
      svg
        .attr('width', width)
        .attr('height', height)
        .attr('viewBox', `0 0 ${width} ${height}`)
        .attr('xmlns', 'http://www.w3.org/2000/svg');
      svg.append('rect').attr('width', width).attr('height', height).attr('fill', palette.bg);
      svg
        .append('text')
        .attr('x', width / 2)
        .attr('y', height / 2)
        .attr('text-anchor', 'middle')
        .attr('font-family', 'Cormorant Garamond, Georgia, serif')
        .attr('font-size', 32)
        .attr('font-weight', 700)
        .attr('fill', palette.textPrimary)
        .text(data.word);
      return;
    }

    const rootHierarchy = d3.hierarchy<EtymologyTree>(data);
    const maxDepth = Math.max(1, rootHierarchy.height);
    const width = Math.max(dim.w, 260 + maxDepth * 220);
    const height = Math.max(dim.h, 580);
    const margin = { top: 76, right: 200, bottom: 56, left: 200 };

    svg
      .attr('width', width)
      .attr('height', height)
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('xmlns', 'http://www.w3.org/2000/svg');

    svg.append('rect').attr('width', width).attr('height', height).attr('fill', palette.bg);

    const defs = svg.append('defs');

    const sankeyGen = d3Sankey<ExtraNode, ExtraLink>()
      .nodeId((d) => d.id)
      .nodeWidth(20)
      .nodePadding(36)
      .extent([
        [margin.left, margin.top],
        [width - margin.right, height - margin.bottom],
      ]);

    let graph: ReturnType<typeof sankeyGen>;
    try {
      graph = sankeyGen({
        nodes: nodes.map((d) => ({ ...d })),
        links: links.map((l) => ({ ...l })),
      });
    } catch (err) {
      console.error('Sankey layout error:', err);
      svg
        .append('text')
        .attr('x', width / 2)
        .attr('y', height / 2)
        .attr('text-anchor', 'middle')
        .attr('font-family', 'DM Sans, sans-serif')
        .attr('font-size', 14)
        .attr('fill', palette.textMuted)
        .text('Unable to lay out river diagram for this lineage.');
      return;
    }

    // Header cue
    svg
      .append('text')
      .attr('x', 28)
      .attr('y', 32)
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 10)
      .attr('font-weight', 700)
      .attr('letter-spacing', '0.16em')
      .attr('fill', palette.textMuted)
      .text('RIVER DELTA · EARLIEST ROOTS → MODERN WORD');

    // Gradient ribbons
    const pathGen = sankeyLinkHorizontal<ExtraNode, ExtraLink>();
    graph.links.forEach((link: RiverLink, idx: number) => {
      const src = link.source as RiverNode;
      const tgt = link.target as RiverNode;
      const gradId = `river-grad-${idx}`;
      const grad = defs
        .append('linearGradient')
        .attr('id', gradId)
        .attr('gradientUnits', 'userSpaceOnUse')
        .attr('x1', src.x1 ?? 0)
        .attr('x2', tgt.x0 ?? 0);
      grad.append('stop').attr('offset', '0%').attr('stop-color', src.color);
      grad.append('stop').attr('offset', '100%').attr('stop-color', tgt.color);

      const isMatchedLink =
        hasSearch &&
        (matchesEtymologyQuery(src.data, trimmed) || matchesEtymologyQuery(tgt.data, trimmed));

      svg
        .append('path')
        .attr('d', pathGen(link) || '')
        .attr('fill', 'none')
        .attr('stroke', `url(#${gradId})`)
        .attr('stroke-width', Math.max(4, link.width ?? 4))
        .attr('opacity', hasSearch ? (isMatchedLink ? 0.72 : 0.14) : isDarkMode ? 0.55 : 0.45);
    });

    // Vertical stratum node bars & labels
    const nodeG = svg
      .append('g')
      .selectAll<SVGGElement, RiverNode>('g')
      .data(graph.nodes as RiverNode[])
      .join('g')
      .style('cursor', 'pointer')
      .attr('opacity', (d: RiverNode) => (!hasSearch || matchesEtymologyQuery(d.data, trimmed) ? 1 : 0.32))
      .on('mouseenter', (e: MouseEvent, d: RiverNode) => hoverRef.current?.({ x: e.clientX, y: e.clientY, content: d.data }))
      .on('mouseleave', () => leaveRef.current?.());

    nodeG
      .append('rect')
      .attr('x', (d: RiverNode) => d.x0 ?? 0)
      .attr('y', (d: RiverNode) => d.y0 ?? 0)
      .attr('width', (d: RiverNode) => Math.max(12, (d.x1 ?? 0) - (d.x0 ?? 0)))
      .attr('height', (d: RiverNode) => Math.max(12, (d.y1 ?? 0) - (d.y0 ?? 0)))
      .attr('rx', 5)
      .attr('fill', (d: RiverNode) => d.color)
      .attr('stroke', (d: RiverNode) =>
        hasSearch && matchesEtymologyQuery(d.data, trimmed) ? palette.accent : palette.surface
      )
      .attr('stroke-width', (d: RiverNode) => (hasSearch && matchesEtymologyQuery(d.data, trimmed) ? 3 : 1.5));

    // Place labels cleanly to the left for roots, right for the modern confluence, and alternating/above for middle
    nodeG.each(function (d: RiverNode) {
      const el = d3.select(this);
      const x0 = d.x0 ?? 0;
      const x1 = d.x1 ?? 0;
      const midY = ((d.y0 ?? 0) + (d.y1 ?? 0)) / 2;
      const isLeftEdge = x0 < margin.left + 30;
      const isRightEdge = x1 > width - margin.right - 30;

      const labelX = isLeftEdge ? x0 - 12 : isRightEdge ? x1 + 12 : (x0 + x1) / 2;
      const anchor = isLeftEdge ? 'end' : isRightEdge ? 'start' : 'middle';
      const labelY = isLeftEdge || isRightEdge ? midY - 4 : (d.y0 ?? 0) - 18;

      el.append('text')
        .attr('x', labelX)
        .attr('y', labelY)
        .attr('text-anchor', anchor)
        .attr('font-family', 'Cormorant Garamond, Georgia, serif')
        .attr('font-size', isRightEdge ? 20 : 15)
        .attr('font-weight', 700)
        .attr('fill', palette.textPrimary)
        .text(truncateText(d.data.word, 22));

      el.append('text')
        .attr('x', labelX)
        .attr('y', labelY + 14)
        .attr('text-anchor', anchor)
        .attr('font-family', 'DM Sans, sans-serif')
        .attr('font-size', 9.5)
        .attr('font-style', 'italic')
        .attr('fill', palette.textMuted)
        .text(truncateText(d.data.language, 24));
    });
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
      } ${isFullScreen ? 'h-full rounded-none' : 'min-h-[600px] h-[calc(100vh-250px)]'}`}
    >
      <svg ref={svgRef} className="block mx-auto" />
    </div>
  );
};

export default SankeyRiverDiagram;
