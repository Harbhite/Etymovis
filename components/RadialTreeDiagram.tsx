import React, { useEffect, useRef, useState, useLayoutEffect } from 'react';
import * as d3 from 'd3';
import type { EtymologyTree } from '../types';
import {
  collectFamilies,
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

const RadialTreeDiagram: React.FC<DiagramProps> = ({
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
  const [dim, setDim] = useState({ w: 900, h: 660 });

  useLayoutEffect(() => {
    const update = () => {
      if (!containerRef.current) return;
      const { width, height } = containerRef.current.getBoundingClientRect();
      const nextW = Math.round(Math.max(width, 640));
      const nextH = Math.round(isFullScreen ? Math.max(window.innerHeight, 660) : Math.max(height, 640));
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

    // Ensure generous radius so labels around the ring never clip
    const ringGap = Math.max(66, Math.min(100, 310 / maxDepth));
    const outerRadius = maxDepth * ringGap;
    const margin = 175;
    const size = Math.max(Math.min(dim.w, dim.h), (outerRadius + margin) * 2);
    const width = Math.max(dim.w, size);
    const height = Math.max(dim.h, size);
    const cx = width / 2;
    const cy = height / 2;

    svg
      .attr('width', width)
      .attr('height', height)
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('xmlns', 'http://www.w3.org/2000/svg');

    svg.append('rect').attr('width', width).attr('height', height).attr('fill', palette.bg);

    const g = svg.append('g').attr('transform', `translate(${cx}, ${cy})`);

    // Subtle astrolabe compass ticks on outer perimeter
    const tickRadius = outerRadius + 16;
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = (deg * Math.PI) / 180;
      const major = deg % 45 === 0;
      const r1 = tickRadius;
      const r2 = tickRadius + (major ? 10 : 5);
      g.append('line')
        .attr('x1', Math.cos(rad) * r1)
        .attr('y1', Math.sin(rad) * r1)
        .attr('x2', Math.cos(rad) * r2)
        .attr('y2', Math.sin(rad) * r2)
        .attr('stroke', palette.subtleLine)
        .attr('stroke-width', major ? 1.5 : 1);
    }

    // Concentric era rings
    for (let d = 1; d <= maxDepth; d++) {
      const r = d * ringGap;
      g.append('circle')
        .attr('r', r)
        .attr('fill', 'none')
        .attr('stroke', palette.subtleLine)
        .attr('stroke-width', d === maxDepth ? 1.5 : 1)
        .attr('stroke-dasharray', d === maxDepth ? 'none' : '4,5');

      g.append('text')
        .attr('x', 6)
        .attr('y', -r + 12)
        .attr('font-family', 'DM Sans, sans-serif')
        .attr('font-size', 9)
        .attr('font-weight', 600)
        .attr('fill', palette.textMuted)
        .attr('opacity', 0.65)
        .text(`Gen -${d}`);
    }

    // Tree layout in polar coordinates (angle, radius)
    const cluster = d3.cluster<EtymologyTree>().size([2 * Math.PI, outerRadius]).separation((a, b) => (a.parent === b.parent ? 1.2 : 1.8));
    cluster(root);

    // Override y to exact generation depth ring so linear chains radiate evenly across concentric rings
    root.each((d) => {
      d.y = d.depth * ringGap;
    });

    const descendants = root.descendants();
    const links = root.links();

    // Handle single-branch radial elegance: gently offset straight-up chains or distribute evenly
    if (root.leaves().length === 1) {
      descendants.forEach((d, idx) => {
        d.x = (idx / Math.max(1, descendants.length - 1)) * Math.PI * 1.65 - Math.PI * 0.2;
      });
    }

    const linkGen = d3
      .linkRadial<d3.HierarchyLink<EtymologyTree>, d3.HierarchyPointNode<EtymologyTree>>()
      .angle((d) => d.x)
      .radius((d) => d.y);

    g.append('g')
      .attr('fill', 'none')
      .selectAll('path')
      .data(links)
      .join('path')
      .attr('d', (d) => linkGen(d as d3.HierarchyPointLink<EtymologyTree>) || '')
      .attr('stroke', (d) => getFamilyColor(d.target.data.language))
      .attr('stroke-width', 2.2)
      .attr('stroke-linecap', 'round')
      .attr('opacity', (d) => {
        if (!hasSearch) return 0.72;
        return matchesEtymologyQuery(d.target.data, trimmed) || matchesEtymologyQuery(d.source.data, trimmed) ? 0.95 : 0.18;
      });

    // Draw nodes
    const nodeG = g
      .append('g')
      .selectAll('g')
      .data(descendants)
      .join('g')
      .attr('transform', (d) =>
        d.depth === 0 ? 'translate(0,0)' : `rotate(${(d.x! * 180) / Math.PI - 90}) translate(${d.y},0)`
      )
      .style('cursor', 'pointer')
      .attr('opacity', (d) => (!hasSearch || matchesEtymologyQuery(d.data, trimmed) ? 1 : 0.35))
      .on('mouseenter', (e: MouseEvent, d) => hoverRef.current?.({ x: e.clientX, y: e.clientY, content: d.data }))
      .on('mouseleave', () => leaveRef.current?.());

    // Halo for search matches
    nodeG
      .filter((d) => hasSearch && matchesEtymologyQuery(d.data, trimmed))
      .append('circle')
      .attr('r', (d) => (d.depth === 0 ? 44 : 14))
      .attr('fill', palette.accent)
      .attr('opacity', 0.28);

    // Central medallion for modern root
    nodeG
      .filter((d) => d.depth === 0)
      .append('circle')
      .attr('r', 36)
      .attr('fill', palette.surface)
      .attr('stroke', palette.accent)
      .attr('stroke-width', 2.5);

    nodeG
      .filter((d) => d.depth === 0)
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', 4)
      .attr('font-family', 'Cormorant Garamond, Georgia, serif')
      .attr('font-size', 16)
      .attr('font-weight', 700)
      .attr('fill', palette.textPrimary)
      .text((d) => truncateText(d.data.word, 11));

    // Outer generation circles
    nodeG
      .filter((d) => d.depth > 0)
      .append('circle')
      .attr('r', (d) => (d.children ? 6.5 : 8))
      .attr('fill', (d) => getFamilyColor(d.data.language))
      .attr('stroke', palette.surface)
      .attr('stroke-width', 2);

    // Readable upright labels on both hemispheres
    nodeG
      .filter((d) => d.depth > 0)
      .each(function (d) {
        const el = d3.select(this);
        const angleDeg = ((d.x ?? 0) * 180) / Math.PI;
        const flip = angleDeg >= 180;
        const isLeaf = !d.children;
        const textG = el.append('g').attr('transform', flip ? 'rotate(180)' : null);
        const xOff = isLeaf ? (flip ? -13 : 13) : flip ? -11 : 11;
        const anchor = flip ? 'end' : 'start';

        textG
          .append('text')
          .attr('x', xOff)
          .attr('y', -2)
          .attr('text-anchor', anchor)
          .attr('font-family', 'Cormorant Garamond, Georgia, serif')
          .attr('font-size', 14)
          .attr('font-weight', 700)
          .attr('fill', palette.textPrimary)
          .text(truncateText(d.data.word, 18));

        textG
          .append('text')
          .attr('x', xOff)
          .attr('y', 11)
          .attr('text-anchor', anchor)
          .attr('font-family', 'DM Sans, sans-serif')
          .attr('font-size', 9.5)
          .attr('font-style', 'italic')
          .attr('fill', palette.textMuted)
          .text(truncateText(d.data.language, 22));
      });

    // Header label
    svg
      .append('text')
      .attr('x', 28)
      .attr('y', 32)
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 10)
      .attr('font-weight', 700)
      .attr('letter-spacing', '0.16em')
      .attr('fill', palette.textMuted)
      .text('ASTROLABE · RADIAL LINEAGE');

    // Family legend
    const families = collectFamilies(data);
    const legendG = svg.append('g').attr('transform', `translate(28, ${height - families.length * 20 - 16})`);
    families.forEach((f, idx) => {
      const row = legendG.append('g').attr('transform', `translate(0, ${idx * 18})`);
      row.append('circle').attr('r', 4.5).attr('cx', 5).attr('cy', -3).attr('fill', f.color);
      row
        .append('text')
        .attr('x', 16)
        .attr('y', 1)
        .attr('font-family', 'DM Sans, sans-serif')
        .attr('font-size', 10.5)
        .attr('fill', palette.textMuted)
        .text(f.name);
    });
  }, [data, dim, isDarkMode, searchTerm]);

  useEffect(() => {
    if (exportTrigger && svgRef.current) {
      onContentReadyForExport(svgRef.current);
    }
  }, [exportTrigger, onContentReadyForExport]);

  if (!data) {
    return null;
  }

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

export default RadialTreeDiagram;
