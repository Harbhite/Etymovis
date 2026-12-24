import React, { useEffect, useRef, useState, useLayoutEffect } from 'react';
import * as d3 from 'd3';
import type { EtymologyTree } from '../types';
import {
  collectFamilies,
  getFamilyColor,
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

interface StarNode extends d3.SimulationNodeDatum {
  id: string;
  depth: number;
  data: EtymologyTree;
  radius: number;
  color: string;
}

interface StarLink extends d3.SimulationLinkDatum<StarNode> {
  source: StarNode;
  target: StarNode;
}

/** Deterministic PRNG so starfield dust looks identical across re-renders and exports. */
const seededRand = (seed: number) => {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
};

const ForceConstellationDiagram: React.FC<DiagramProps> = ({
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

    const width = Math.max(dim.w, 860);
    const height = Math.max(dim.h, 640);
    const cx = width / 2;
    const cy = height / 2;
    const trimmed = searchTerm.trim();
    const hasSearch = trimmed.length > 0;

    // Celestial twilight backdrop in dark mode, warm antique star-chart parchment in light mode
    const bg = isDarkMode ? '#14151c' : '#f4efe6';
    const textPrimary = isDarkMode ? '#F9F8F4' : '#2A2622';
    const textMuted = isDarkMode ? '#A4AEC2' : '#6B635B';
    const lineColor = isDarkMode ? 'rgba(220,230,255,0.28)' : 'rgba(74,93,69,0.28)';
    const dustColor = isDarkMode ? '#DCE6FF' : '#9B8F7E';
    const ringColor = isDarkMode ? 'rgba(220,230,255,0.08)' : 'rgba(42,38,34,0.07)';
    const highlight = '#D4A373';

    svg
      .attr('width', width)
      .attr('height', height)
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('xmlns', 'http://www.w3.org/2000/svg');

    const defs = svg.append('defs');
    const bgGrad = defs.append('radialGradient').attr('id', 'constellation-bg').attr('cx', '50%').attr('cy', '50%').attr('r', '65%');
    if (isDarkMode) {
      bgGrad.append('stop').attr('offset', '0%').attr('stop-color', '#212432');
      bgGrad.append('stop').attr('offset', '100%').attr('stop-color', '#121319');
    } else {
      bgGrad.append('stop').attr('offset', '0%').attr('stop-color', '#FBF9F4');
      bgGrad.append('stop').attr('offset', '100%').attr('stop-color', '#EAE2D3');
    }

    svg.append('rect').attr('width', width).attr('height', height).attr('fill', 'url(#constellation-bg)');

    // Deterministic background star dust
    const rand = seededRand(data.word.length * 997 + 42);
    const dustG = svg.append('g').attr('opacity', isDarkMode ? 0.5 : 0.25);
    for (let i = 0; i < 95; i++) {
      dustG
        .append('circle')
        .attr('cx', rand() * width)
        .attr('cy', rand() * height)
        .attr('r', 0.7 + rand() * 1.6)
        .attr('fill', dustColor);
    }

    // Subtle astrolabe orbital circles
    [110, 200, 290].forEach((r) => {
      svg
        .append('circle')
        .attr('cx', cx)
        .attr('cy', cy)
        .attr('r', r)
        .attr('fill', 'none')
        .attr('stroke', ringColor)
        .attr('stroke-dasharray', '3,6');
    });

    // Flatten hierarchy into StarNodes & StarLinks
    const nodes: StarNode[] = [];
    const links: StarLink[] = [];
    let counter = 0;

    const visit = (node: EtymologyTree, depth: number, parent?: StarNode) => {
      const star: StarNode = {
        id: `star-${counter++}`,
        depth,
        data: node,
        radius: depth === 0 ? 18 : Math.max(7, 13 - depth * 1.1),
        color: getFamilyColor(node.language),
        x: cx + Math.cos(counter * 1.3) * (depth * 75),
        y: cy + Math.sin(counter * 1.3) * (depth * 60),
      };
      nodes.push(star);
      if (parent) {
        links.push({ source: parent, target: star });
      }
      if (Array.isArray(node.children)) {
        node.children.forEach((child) => visit(child, depth + 1, star));
      }
    };
    visit(data, 0);

    // Pin the modern word gently near center
    if (nodes[0]) {
      nodes[0].fx = cx;
      nodes[0].fy = cy;
    }

    // Run deterministic force simulation synchronously so it renders & exports instantaneously
    const simulation = d3
      .forceSimulation<StarNode>(nodes)
      .force(
        'link',
        d3
          .forceLink<StarNode, StarLink>(links)
          .distance((l) => 115 + l.target.depth * 14)
          .strength(0.85)
      )
      .force('charge', d3.forceManyBody().strength(-520))
      .force('collide', d3.forceCollide<StarNode>((d) => d.radius + 54))
      .force('center', d3.forceCenter(cx, cy))
      .stop();

    for (let i = 0; i < 240; i++) simulation.tick();

    // Clamp settled positions safely inside margins
    const padX = 110;
    const padY = 78;
    nodes.forEach((n) => {
      n.x = Math.max(padX, Math.min(width - padX, n.x ?? cx));
      n.y = Math.max(padY, Math.min(height - padY, n.y ?? cy));
    });

    // Glow gradient per node color
    const glowIds = new Map<string, string>();
    nodes.forEach((n, idx) => {
      const gid = `star-glow-${idx}`;
      glowIds.set(n.id, gid);
      const rg = defs.append('radialGradient').attr('id', gid);
      rg.append('stop').attr('offset', '0%').attr('stop-color', n.color).attr('stop-opacity', isDarkMode ? 0.75 : 0.45);
      rg.append('stop').attr('offset', '100%').attr('stop-color', n.color).attr('stop-opacity', 0);
    });

    // Constellation links
    svg
      .append('g')
      .selectAll('line')
      .data(links)
      .join('line')
      .attr('x1', (d) => d.source.x ?? 0)
      .attr('y1', (d) => d.source.y ?? 0)
      .attr('x2', (d) => d.target.x ?? 0)
      .attr('y2', (d) => d.target.y ?? 0)
      .attr('stroke', lineColor)
      .attr('stroke-width', 1.75)
      .attr('stroke-dasharray', (d) => (d.target.depth > 2 ? '5,4' : 'none'))
      .attr('opacity', (d) => {
        if (!hasSearch) return 0.9;
        return matchesEtymologyQuery(d.source.data, trimmed) || matchesEtymologyQuery(d.target.data, trimmed) ? 1 : 0.2;
      });

    // Draw star nodes
    const nodeG = svg
      .append('g')
      .selectAll('g')
      .data(nodes)
      .join('g')
      .attr('transform', (d) => `translate(${d.x}, ${d.y})`)
      .style('cursor', 'pointer')
      .attr('opacity', (d) => (!hasSearch || matchesEtymologyQuery(d.data, trimmed) ? 1 : 0.3))
      .on('mouseenter', (e: MouseEvent, d) => hoverRef.current?.({ x: e.clientX, y: e.clientY, content: d.data }))
      .on('mouseleave', () => leaveRef.current?.());

    // Radial halo glow
    nodeG
      .append('circle')
      .attr('r', (d) => d.radius * 2.8)
      .attr('fill', (d) => `url(#${glowIds.get(d.id)})`);

    // Highlight ring on search match
    nodeG
      .filter((d) => hasSearch && matchesEtymologyQuery(d.data, trimmed))
      .append('circle')
      .attr('r', (d) => d.radius + 9)
      .attr('fill', 'none')
      .attr('stroke', highlight)
      .attr('stroke-width', 2.5);

    // Core star disc
    nodeG
      .append('circle')
      .attr('r', (d) => d.radius)
      .attr('fill', (d) => d.color)
      .attr('stroke', isDarkMode ? '#FFFFFF' : '#FBF9F4')
      .attr('stroke-width', (d) => (d.depth === 0 ? 2.5 : 1.5));

    // Inner sparkle center
    nodeG
      .append('circle')
      .attr('r', (d) => Math.max(2, d.radius * 0.35))
      .attr('fill', '#FFFFFF')
      .attr('opacity', 0.85);

    // Labels
    nodeG
      .append('text')
      .attr('y', (d) => -(d.radius + 11))
      .attr('text-anchor', 'middle')
      .attr('font-family', 'Cormorant Garamond, Georgia, serif')
      .attr('font-size', (d) => (d.depth === 0 ? 22 : 14.5))
      .attr('font-weight', 700)
      .attr('fill', textPrimary)
      .text((d) => truncateText(d.data.word, 20));

    nodeG
      .append('text')
      .attr('y', (d) => d.radius + 15)
      .attr('text-anchor', 'middle')
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 9.5)
      .attr('font-style', 'italic')
      .attr('fill', textMuted)
      .text((d) => truncateText(d.data.language, 22));

    // Header
    svg
      .append('text')
      .attr('x', 24)
      .attr('y', 30)
      .attr('font-family', 'DM Sans, sans-serif')
      .attr('font-size', 10)
      .attr('font-weight', 700)
      .attr('letter-spacing', '0.16em')
      .attr('fill', textMuted)
      .text('CONSTELLATION · SEMANTIC STAR MAP');

    // Legend
    const families = collectFamilies(data);
    const legendG = svg.append('g').attr('transform', `translate(24, ${height - families.length * 18 - 16})`);
    families.forEach((f, idx) => {
      const row = legendG.append('g').attr('transform', `translate(0, ${idx * 18})`);
      row.append('circle').attr('r', 4).attr('cx', 5).attr('cy', -3).attr('fill', f.color);
      row
        .append('text')
        .attr('x', 15)
        .attr('y', 1)
        .attr('font-family', 'DM Sans, sans-serif')
        .attr('font-size', 10.5)
        .attr('fill', textMuted)
        .text(f.name);
    });

    // Store solid bg ref cleanly
    void bg;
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
        isDarkMode ? 'bg-[#14151c] border border-white/10' : 'bg-[#f4efe6] border border-black/5'
      } ${isFullScreen ? 'h-full rounded-none' : 'min-h-[620px] h-[calc(100vh-250px)]'}`}
    >
      <svg ref={svgRef} className="block mx-auto" />
    </div>
  );
};

export default ForceConstellationDiagram;
