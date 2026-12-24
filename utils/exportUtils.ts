import type { EtymologyTree } from '../types';

export type ExportFormat = 'png' | 'svg' | 'pdf' | 'jpeg';

const MAX_CANVAS_EDGE = 8192;

const sanitizeFileName = (name: string): string => {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'etymos_export';
};

const downloadBlob = (blob: Blob, fileName: string, extension: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeFileName(fileName)}.${extension}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const canvasToBlob = (canvas: HTMLCanvasElement, mimeType: string, quality = 0.92): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not generate image file.'));
      },
      mimeType,
      quality
    );
  });

const exportCanvasAsFormat = async (
  canvas: HTMLCanvasElement,
  format: Exclude<ExportFormat, 'svg'>,
  fileName: string,
  bgColor: string
) => {
  // Always compose onto a solid background canvas for JPEG and PDF so transparent pixels never turn black
  const finalCanvas =
    format === 'jpeg' || format === 'pdf'
      ? (() => {
          const out = document.createElement('canvas');
          out.width = canvas.width;
          out.height = canvas.height;
          const ctx = out.getContext('2d');
          if (ctx) {
            ctx.fillStyle = bgColor;
            ctx.fillRect(0, 0, out.width, out.height);
            ctx.drawImage(canvas, 0, 0);
          }
          return out;
        })()
      : canvas;

  if (format === 'pdf') {
    const { jsPDF } = await import('jspdf');
    const imgData = finalCanvas.toDataURL('image/png');
    const w = finalCanvas.width;
    const h = finalCanvas.height;
    const pdf = new jsPDF({
      orientation: w > h ? 'landscape' : 'portrait',
      unit: 'px',
      format: [w, h],
      hotfixes: ['px_scaling'],
    });
    pdf.addImage(imgData, 'PNG', 0, 0, w, h);
    pdf.save(`${sanitizeFileName(fileName)}.pdf`);
    return;
  }

  const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const blob = await canvasToBlob(finalCanvas, mimeType, 0.92);
  downloadBlob(blob, fileName, format);
};

/** Clones an SVG element, ensures standalone namespaces, explicit dimensions, viewBox, and solid background rect. */
const prepareStandaloneSvg = (svgElement: SVGSVGElement, bgColor: string): { markup: string; width: number; height: number } => {
  const clone = svgElement.cloneNode(true) as SVGSVGElement;

  let width = 0;
  let height = 0;

  const attrW = parseFloat(svgElement.getAttribute('width') || '');
  const attrH = parseFloat(svgElement.getAttribute('height') || '');
  const vb = svgElement.getAttribute('viewBox');

  if (vb) {
    const parts = vb.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      width = parts[2];
      height = parts[3];
    }
  }

  if (!(width > 0 && height > 0) && attrW > 0 && attrH > 0) {
    width = attrW;
    height = attrH;
  }

  if (!(width > 0 && height > 0)) {
    const rect = svgElement.getBoundingClientRect();
    width = Math.max(rect.width, 600);
    height = Math.max(rect.height, 400);
  }

  width = Math.ceil(width);
  height = Math.ceil(height);

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  if (!clone.getAttribute('viewBox')) {
    clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }
  clone.style.backgroundColor = bgColor;

  // Insert solid background rect behind existing contents if one isn't already covering the full canvas
  const firstRect = clone.firstElementChild;
  const hasFullBgRect =
    firstRect?.tagName.toLowerCase() === 'rect' &&
    parseFloat(firstRect.getAttribute('width') || '0') >= width - 1 &&
    parseFloat(firstRect.getAttribute('height') || '0') >= height - 1;

  if (!hasFullBgRect) {
    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', String(width));
    bgRect.setAttribute('height', String(height));
    bgRect.setAttribute('fill', bgColor);
    clone.insertBefore(bgRect, clone.firstChild);
  }

  const serializer = new XMLSerializer();
  const markup = serializer.serializeToString(clone);
  return { markup, width, height };
};

const rasterizeSvgToCanvas = async (svgMarkup: string, width: number, height: number, bgColor: string): Promise<HTMLCanvasElement> => {
  const scale = Math.min(2, MAX_CANVAS_EDGE / Math.max(width, height, 1));
  const canvasWidth = Math.max(1, Math.round(width * scale));
  const canvasHeight = Math.max(1, Math.round(height * scale));

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not render diagram image.'));
      image.src = blobUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable.');
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
    return canvas;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
};

const escapeXml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const wrapSvgText = (text: string, maxChars: number): string[] => {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
};

/** Generates a genuine vector SVG file from the Manuscript EtymologyTree data. */
const buildManuscriptSvg = (data: EtymologyTree, isDarkMode: boolean): string => {
  const bg = isDarkMode ? '#22201e' : '#F9F8F4';
  const textPrimary = isDarkMode ? '#F9F8F4' : '#2A2622';
  const textMuted = isDarkMode ? '#B7AEA5' : '#6B635B';
  const accent = isDarkMode ? '#C27B66' : '#4A5D45';
  const cardBg = isDarkMode ? '#2d2a27' : '#FFFFFF';
  const cardBorder = isDarkMode ? 'rgba(255,255,255,0.14)' : 'rgba(42,38,34,0.12)';
  const lineStroke = isDarkMode ? 'rgba(255,255,255,0.18)' : '#d8d0c5';

  interface Row {
    node: EtymologyTree;
    level: number;
    y: number;
    height: number;
    meaningLines: string[];
    contextLines: string[];
  }

  const rows: Row[] = [];
  let cursorY = 104;
  let maxLevel = 0;

  const collect = (node: EtymologyTree, level: number) => {
    maxLevel = Math.max(maxLevel, level);
    const meaningLines = node.meaning ? wrapSvgText(`"${node.meaning}"`, 64) : [];
    const contextLines = node.context ? wrapSvgText(node.context, 78) : [];
    const height = 48 + meaningLines.length * 18 + contextLines.length * 15 + (contextLines.length ? 8 : 0);
    rows.push({ node, level, y: cursorY, height, meaningLines, contextLines });
    cursorY += height + 16;
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        if (child && typeof child.word === 'string' && typeof child.language === 'string') {
          collect(child, level + 1);
        }
      }
    }
  };

  collect(data, 0);

  const width = Math.max(760, 120 + maxLevel * 36 + 600);
  const height = cursorY + 40;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="${bg}" />`,
    `<text x="48" y="42" font-family="DM Sans, sans-serif" font-size="11" font-weight="700" letter-spacing="2" fill="${textMuted}">ETYMOLOGICAL MANUSCRIPT</text>`,
    `<text x="48" y="74" font-family="Cormorant Garamond, Georgia, serif" font-size="30" font-weight="700" fill="${textPrimary}">${escapeXml(data.word)}</text>`,
    `<line x1="48" y1="86" x2="${width - 48}" y2="86" stroke="${lineStroke}" stroke-width="1" />`,
  ];

  for (const row of rows) {
    const x = 48 + row.level * 36;
    const cardW = width - x - 48;
    if (row.level > 0) {
      const lx = x - 18;
      parts.push(
        `<line x1="${lx}" y1="${row.y - 12}" x2="${lx}" y2="${row.y + 22}" stroke="${lineStroke}" stroke-width="2" />`,
        `<line x1="${lx}" y1="${row.y + 22}" x2="${x}" y2="${row.y + 22}" stroke="${lineStroke}" stroke-width="2" />`
      );
    }
    parts.push(
      `<rect x="${x}" y="${row.y}" width="${cardW}" height="${row.height}" rx="10" fill="${cardBg}" stroke="${cardBorder}" stroke-width="1" />`
    );

    const headerMeta = [row.node.language.toUpperCase(), row.node.era].filter(Boolean).join('  ·  ');
    parts.push(
      `<text x="${x + 18}" y="${row.y + 28}" font-family="Cormorant Garamond, Georgia, serif" font-size="22" font-weight="700" fill="${textPrimary}">${escapeXml(row.node.word)}</text>`,
      `<text x="${x + cardW - 18}" y="${row.y + 26}" text-anchor="end" font-family="DM Sans, sans-serif" font-size="10.5" font-weight="600" fill="${accent}">${escapeXml(headerMeta)}</text>`
    );

    let ty = row.y + 50;
    for (const line of row.meaningLines) {
      parts.push(
        `<text x="${x + 18}" y="${ty}" font-family="DM Sans, sans-serif" font-size="13" font-style="italic" fill="${textMuted}">${escapeXml(line)}</text>`
      );
      ty += 18;
    }
    if (row.contextLines.length) ty += 4;
    for (const line of row.contextLines) {
      parts.push(
        `<text x="${x + 18}" y="${ty}" font-family="DM Sans, sans-serif" font-size="11.5" fill="${textMuted}">${escapeXml(line)}</text>`
      );
      ty += 15;
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
};

/**
 * Exports an SVG visualization (Timeline, Fishbone, Flow) in SVG, PNG, JPEG, or PDF format.
 */
export const exportSvgAs = async (
  svgElement: SVGSVGElement,
  format: ExportFormat,
  fileName: string,
  isDarkMode = false
): Promise<void> => {
  if (!svgElement) {
    throw new Error('Diagram element not found for export.');
  }

  const bgColor = isDarkMode ? '#1a1918' : '#F9F8F4';
  const { markup, width, height } = prepareStandaloneSvg(svgElement, bgColor);

  if (format === 'svg') {
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, fileName, 'svg');
    return;
  }

  try {
    const canvas = await rasterizeSvgToCanvas(markup, width, height, bgColor);
    await exportCanvasAsFormat(canvas, format, fileName, bgColor);
  } catch (err) {
    console.warn('Direct SVG rasterization fell back to html2canvas:', err);
    const { default: html2canvas } = await import('html2canvas');
    const target = (svgElement.parentElement || svgElement) as HTMLElement;
    const canvas = await html2canvas(target, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      logging: false,
      backgroundColor: bgColor,
    });
    await exportCanvasAsFormat(canvas, format, fileName, bgColor);
  }
};

/**
 * Exports the HTML Manuscript view in SVG (real vector SVG), PNG, JPEG, or PDF format.
 */
export const exportHtmlAs = async (
  htmlElement: HTMLElement,
  format: ExportFormat,
  fileName: string,
  isDarkMode = false,
  treeData?: EtymologyTree | null
): Promise<void> => {
  if (!htmlElement) {
    throw new Error('Content element not found for export.');
  }

  const bgColor = isDarkMode ? '#22201e' : '#F9F8F4';

  if (format === 'svg') {
    if (!treeData) {
      throw new Error('No manuscript data available to export as SVG.');
    }
    const svgMarkup = buildManuscriptSvg(treeData, isDarkMode);
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, fileName, 'svg');
    return;
  }

  const fullWidth = Math.ceil(Math.max(htmlElement.scrollWidth, htmlElement.offsetWidth));
  const fullHeight = Math.ceil(Math.max(htmlElement.scrollHeight, htmlElement.offsetHeight));
  const scale = Math.min(2, MAX_CANVAS_EDGE / Math.max(fullWidth, fullHeight, 1));

  const { default: html2canvas } = await import('html2canvas');
  const canvas = await html2canvas(htmlElement, {
    scale,
    useCORS: true,
    allowTaint: false,
    logging: false,
    backgroundColor: bgColor,
    width: fullWidth,
    height: fullHeight,
    windowWidth: fullWidth,
    windowHeight: fullHeight,
    onclone: (clonedDoc) => {
      const target = clonedDoc.querySelector('[data-export-root="true"]') as HTMLElement | null;
      if (target) {
        target.style.overflow = 'visible';
        target.style.height = 'auto';
        target.style.maxHeight = 'none';
        target.style.width = `${fullWidth}px`;
        if (target.parentElement) {
          target.parentElement.style.overflow = 'visible';
          target.parentElement.style.height = 'auto';
          target.parentElement.style.maxHeight = 'none';
        }
      }
    },
  });

  await exportCanvasAsFormat(canvas, format, fileName, bgColor);
};
