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

const SunburstDiagram: React.FC<DiagramProps> = ({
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

    const root = d3
      .hierarchy<EtymologyTree>(data)
      .sum((d) => (!d.children || d.children.length === 0 ? 1 : 0));

    const maxDepth = Math.max(1, root.height);
    const innerCore = 76;
    const ringThickness = Math.max(46, Math.min(72, 260 / maxDepth));
    const totalRadius = innerCore + maxDepth * ringThickness;
    const side = Math.max(totalRadius * 2 + 110, 640);
    const width = Math.max(dim.w, side);
    const height = Math.max(dim.h, side);

    svg
      .attr('width', width)
      .attr('height', height)
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('xmlns', 'http://www.w3.org/2000/svg');

    svg.append('rect').attr('width', width).attr('height', height).attr('fill', palette.bg);

    const g = svg.append('g').attr('transform', `translate(${width / 2}, ${height / 2})`);

    const partition = d3.partition<EtymologyTree>().size([2 * Math.PI, totalRadius - innerCore]);
    const partitioned = partition(root);

    const arc = d3
      .arc<d3.HierarchyRectangularNode<EtymologyTree>>()
      .startAngle((d) => d.x0)
      .endAngle((d) => d.x1)
      .padAngle(0.015)
      .padRadius(innerCore)
      .innerRadius((d) => innerCore + (d.depth - 1) * ringThickness + 3)
      .outerRadius((d) => innerCore + d.depth * ringThickness - 2);

    const segments = partitioned.descendants().filter((d) => d.depth > 0);

    let updateCenter: (node: EtymologyTree | null) => void = () => {};

    const segG = g
      .append('g')
      .selectAll('path')
      .data(segments)
      .join('path')
      .attr('d', (d) => arc(d) || '')
      .attr('fill', (d) => getFamilyColor(d.data.language))
      .attr('stroke', palette.bg)
      .attr('stroke-width', (d) => (hasSearch && matchesEtymologyQuery(d.data, trimmed) ? 3 : 1.5))
      .attr('opacity', (d) => {
        if (hasSearch) return matchesEtymologyQuery(d.data, trimmed) ? 1 : 0.25;
        return Math.max(0.55, 0.96 - (d.depth - 1) * 0.06);
      })
      .style('cursor', 'pointer')
      .on('mouseenter', (e: MouseEvent, d) => {
        updateCenter(d.data);
        hoverRef.current?.({ x: e.clientX, y: e.clientY, content: d.data });
      })
      .on('mouseleave', () => {
        updateCenter(null);
        leaveRef.current?.();
      });

    // Subtle arc labels where space allows
    g.append('g')
      .attr('pointer-events', 'none')
      .attr('text-anchor', 'middle')
      .selectAll('text')
      .data(
        segments.filter((d) => {
          const angle = d.x1 - d.x0;
          const midR = innerCore + (d.depth - 0.5) * ringThickness;
          return angle * midR > 38;
        })
      )
      .join('text')
      .attr('transform', (d) => {
        const angleRad = (d.x0 + d.x1) / 2;
        const angleDeg = (angleRad * 180) / Math.PI - 90;
        const r = innerCore + (d.depth - 0.5) * ringThickness;
        const flip = angleRad > Math.PI / 2 && angleRad < (Math.PI * 3) / 2;
        const x = Math.cos((angleRad - Math.PI / 2)) * r;
        const y = Math.sin((angleRad - Math.PI / 2)) * r;
        if (angleRad > Math.PI * 1.8 || angleRad < Math.PI * 0.2 || (angleRad > Math.PI * 0.8 && angleRad < Math.PI * 1.2)) {
          return `translate(${x}, ${y})`;
        }
        return `rotate(${angleDeg}) translate(${r}, 0) rotate(${flip ? 180 : 0})`;
      })
      .attr('dy', '0.32em')
      .attr('font-family', 'Cormorant Garamond, Georgia, serif')
      .attr('font-size', (d) => (d.depth === 1 ? 14 : 12.5))
      .attr('font-weight', 700)
      .attr('fill', '#FFFFFF')
      .attr('opacity', (d) => (!hasSearch || matchesEtymologyQuery(d.data, trimmed) ? 0.96 : 0.35))
      .text((d) => {
        const angle = d.x1 - d.x0;
        const midR = innerCore + (d.depth - 0.5) * ringThickness;
        const maxChars = Math.max(6, Math.min(20, Math.floor((angle * midR) / 7)));
        return truncateText(d.data.word, maxChars);
      });

    // Center core disc (modern word or hovered ancestor updated imperatively without rebuilding SVG)
    const centerG = g
      .append('g')
      .style('cursor', 'pointer')
      .on('mouseenter', (e: MouseEvent) => hoverRef.current?.({ x: e.clientX, y: e.clientY, content: data }))
      .on('mouseleave', () => leaveRef.current?.());

    const centerCircle = centerG
      .append('circle')
      .attr('r', innerCore - 3)
      .attr('fill', palette.surface)
      .attr('stroke', palette.accent)
      .attr('stroke-width', 2.5);

    const centerLang = centerG
      .append('text')
      .attr('y', -18)
      .attr('text-anchor', 'middle')
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 8.5)
      .attr('font-weight', 700)
      .attr('letter-spacing', '0.12em')
      .attr('fill', palette.textMuted)
      .text('MODERN ROOT');

    const centerWord = centerG
      .append('text')
      .attr('y', 6)
      .attr('text-anchor', 'middle')
      .attr('font-family', 'Cormorant Garamond, Georgia, serif')
      .attr('font-size', 22)
      .attr('font-weight', 700)
      .attr('fill', palette.textPrimary)
      .text(truncateText(data.word, 12));

    const centerEra = centerG
      .append('text')
      .attr('y', 26)
      .attr('text-anchor', 'middle')
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 9)
      .attr('fill', palette.textMuted)
      .text(data.era ? truncateText(data.era, 18) : '');

    updateCenter = (focused: EtymologyTree | null) => {
      const target = focused || data;
      centerCircle.attr('stroke', focused ? getFamilyColor(focused.language) : palette.accent);
      centerLang.text(focused ? truncateText(focused.language.toUpperCase(), 16) : 'MODERN ROOT');
      centerWord.text(truncateText(target.word, 12));
      centerEra.text(target.era ? truncateText(target.era, 18) : '');
    };

    // Remove unused var warning
    void segG;

    // Header
    svg
      .append('text')
      .attr('x', 28)
      .attr('y', 32)
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 10)
      .attr('font-weight', 700)
      .attr('letter-spacing', '0.16em')
      .attr('fill', palette.textMuted)
      .text('GROWTH RINGS · ETYMOLOGICAL SUNBURST');

    // Family legend
    const families = collectFamilies(data);
    const legendG = svg.append('g').attr('transform', `translate(28, ${height - families.length * 19 - 16})`);
    families.forEach((f, idx) => {
      const row = legendG.append('g').attr('transform', `translate(0, ${idx * 18})`);
      row.append('rect').attr('width', 10).attr('height', 10).attr('rx', 2).attr('y', -8).attr('fill', f.color);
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

export default SunburstDiagram;
