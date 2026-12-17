'use client';

import type { BoardElement } from '@/types';

const FONT_FAMILY =
  "'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

const TYPE_LABELS: Record<BoardElement['type'], string> = {
  text: 'Catatan',
  concept_map: 'Peta Konsep',
  list: 'Daftar / Kosakata',
  table: 'Tabel',
  translation: 'Terjemahan',
  groups: 'Kelompok',
  vocab_card: 'Kartu Kosakata',
  sentence_analysis: 'Bedah Kalimat',
  language_compare: 'Perbandingan Bahasa',
  sketch: 'Sketsa / Bentuk',
};

const TYPE_DEFAULTS: Record<BoardElement['type'], { bg: string; border: string; badge: string }> = {
  text: { bg: '#faf8f5', border: '#4a4640', badge: '#4a4640' },
  concept_map: { bg: '#eef3fc', border: '#1e40af', badge: '#1e3a8a' },
  list: { bg: '#f4f0e8', border: '#4a4640', badge: '#4a4640' },
  table: { bg: '#ffffff', border: '#1e40af', badge: '#1e3a8a' },
  translation: { bg: '#fef2f2', border: '#b91c1c', badge: '#991b1b' },
  groups: { bg: '#eef3fc', border: '#1e40af', badge: '#1e3a8a' },
  vocab_card: { bg: '#fdf0e8', border: '#c2410c', badge: '#7c2d12' },
  sentence_analysis: { bg: '#eef3fc', border: '#1e40af', badge: '#1e3a8a' },
  language_compare: { bg: '#fef2f2', border: '#b91c1c', badge: '#991b1b' },
  sketch: { bg: '#ffffff', border: '#165dfc', badge: '#165dfc' },
};

function sanitizeFilename(title: string): string {
  const base = (title || 'nola-board')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'nola-board';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.replace(/\r/g, '').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Handle extra-long single tokens gracefully
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

interface ParsedConceptNode {
  label: string;
  description?: string;
}

function extractConceptMap(content: Record<string, unknown>): {
  center: string;
  nodes: ParsedConceptNode[];
} {
  const center =
    typeof content.center === 'string' && content.center.trim()
      ? content.center.trim()
      : 'Topik Utama';
  const rawNodes = Array.isArray(content.nodes) ? content.nodes : [];
  const nodes: ParsedConceptNode[] = rawNodes.map((n) => {
    if (typeof n === 'string') return { label: n };
    if (n && typeof n === 'object') {
      const obj = n as Record<string, unknown>;
      return {
        label: typeof obj.label === 'string' ? obj.label : String(obj.text ?? ''),
        description:
          typeof obj.description === 'string' && obj.description.trim()
            ? obj.description.trim()
            : undefined,
      };
    }
    return { label: '' };
  }).filter((n) => n.label.length > 0);
  return { center, nodes };
}

interface ParsedListItem {
  text: string;
  article?: string;
  translation?: string;
  example?: string;
}

function extractListItems(content: Record<string, unknown>): {
  ordered: boolean;
  items: ParsedListItem[];
} {
  const ordered = Boolean(content.ordered);
  const rawItems = Array.isArray(content.items) ? content.items : [];
  const items: ParsedListItem[] = rawItems.map((it) => {
    if (typeof it === 'string') return { text: it };
    if (it && typeof it === 'object') {
      const obj = it as Record<string, unknown>;
      return {
        text: typeof obj.text === 'string' ? obj.text : String(obj.word ?? ''),
        article: typeof obj.article === 'string' ? obj.article : undefined,
        translation: typeof obj.translation === 'string' ? obj.translation : undefined,
        example: typeof obj.example === 'string' ? obj.example : undefined,
      };
    }
    return { text: '' };
  }).filter((it) => it.text.length > 0);
  return { ordered, items };
}

function extractTable(content: Record<string, unknown>): {
  headers: string[];
  rows: string[][];
} {
  const headers = Array.isArray(content.headers)
    ? content.headers.map((h) => String(h ?? ''))
    : [];
  const rows = Array.isArray(content.rows)
    ? content.rows
        .filter((r) => Array.isArray(r))
        .map((r) => (r as unknown[]).map((c) => String(c ?? '')))
    : [];
  return { headers, rows };
}

function extractTranslation(content: Record<string, unknown>): {
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  translatedText: string;
  englishText?: string;
} {
  return {
    sourceLang: String(content.sourceLanguage ?? '').toUpperCase() || 'SRC',
    targetLang: String(content.targetLanguage ?? '').toUpperCase() || 'TGT',
    sourceText: String(content.sourceText ?? content.originalText ?? ''),
    translatedText: String(content.translatedText ?? content.text ?? ''),
    englishText:
      typeof content.englishText === 'string' && content.englishText.trim()
        ? content.englishText.trim()
        : undefined,
  };
}

function extractGroups(content: Record<string, unknown>): Array<{
  name: string;
  members: string[];
}> {
  const rawGroups = Array.isArray(content.groups) ? content.groups : [];
  return rawGroups
    .filter((g) => g && typeof g === 'object')
    .map((g, idx) => {
      const obj = g as Record<string, unknown>;
      const name = typeof obj.name === 'string' && obj.name ? obj.name : `Kelompok ${idx + 1}`;
      const rawMembers = Array.isArray(obj.members) ? obj.members : [];
      const members = rawMembers
        .map((m) => {
          if (typeof m === 'string') return m;
          if (m && typeof m === 'object') {
            const mo = m as Record<string, unknown>;
            return typeof mo.nickname === 'string' ? mo.nickname : String(mo.name ?? '');
          }
          return '';
        })
        .filter(Boolean);
      return { name, members };
    });
}

/**
 * Estimates required rendered height for a board element so exported cards never clip text.
 */
function measureElementHeight(
  ctx: CanvasRenderingContext2D,
  el: BoardElement
): number {
  const innerWidth = Math.max(180, el.width - 32);
  const headerH = 54;
  let bodyH = 40;

  ctx.font = `14px ${FONT_FAMILY}`;

  switch (el.type) {
    case 'text': {
      const text = String(el.content.text ?? el.content.body ?? '');
      const lines = wrapLines(ctx, text, innerWidth);
      bodyH = lines.length * 21 + 16;
      break;
    }
    case 'concept_map': {
      const { nodes } = extractConceptMap(el.content);
      const cols = nodes.length >= 2 ? 2 : 1;
      const rows = Math.ceil(Math.max(1, nodes.length) / cols);
      bodyH = 52 + rows * 68 + 16;
      break;
    }
    case 'list': {
      const { items } = extractListItems(el.content);
      bodyH = Math.max(40, items.reduce((acc, item) => {
        const extra = (item.translation ? 16 : 0) + (item.example ? 16 : 0);
        return acc + 26 + extra;
      }, 12));
      break;
    }
    case 'table': {
      const { headers, rows } = extractTable(el.content);
      const rowCount = (headers.length > 0 ? 1 : 0) + rows.length;
      bodyH = Math.max(60, rowCount * 32 + 16);
      break;
    }
    case 'translation': {
      const tr = extractTranslation(el.content);
      const srcLines = tr.sourceText ? wrapLines(ctx, tr.sourceText, innerWidth - 16) : [];
      const dstLines = wrapLines(ctx, tr.translatedText, innerWidth - 16);
      const enLines = tr.englishText ? wrapLines(ctx, tr.englishText, innerWidth - 16) : [];
      bodyH =
        34 +
        (srcLines.length > 0 ? srcLines.length * 19 + 18 : 0) +
        dstLines.length * 21 +
        18 +
        (enLines.length > 0 ? enLines.length * 18 + 12 : 0);
      break;
    }
    case 'groups': {
      const groups = extractGroups(el.content);
      const cols = groups.length >= 2 ? 2 : 1;
      const rows = Math.ceil(Math.max(1, groups.length) / cols);
      bodyH = rows * 86 + 16;
      break;
    }
    case 'vocab_card': {
      const rawItems = Array.isArray(el.content?.items) ? el.content.items : [];
      let h = 14;
      for (const raw of rawItems) {
        if (!raw || typeof raw !== 'object') continue;
        const obj = raw as Record<string, unknown>;
        const art = typeof obj.article === 'string' && obj.article ? `${obj.article} ` : '';
        const word = String(obj.word ?? obj.text ?? '').trim();
        const meaning = String(obj.meaningId ?? obj.translation ?? '').trim();
        const example = String(obj.example ?? '').trim();
        ctx.font = `700 13px ${FONT_FAMILY}`;
        const headerLines = wrapLines(
          ctx,
          `${art}${word}${meaning ? ` — ${meaning}` : ''}`,
          innerWidth
        );
        h += Math.max(1, headerLines.length) * 18;
        if (example) {
          ctx.font = `italic 11.5px ${FONT_FAMILY}`;
          const exLines = wrapLines(ctx, `"${example}"`, innerWidth - 8).slice(0, 2);
          h += exLines.length * 15;
        }
        h += 10;
      }
      bodyH = Math.max(56, h + 10);
      break;
    }
    case 'sentence_analysis': {
      const sentence = String(el.content?.sentence ?? '').trim();
      const rawParts = Array.isArray(el.content?.parts) ? el.content.parts : [];
      const note = String(el.content?.grammarNote ?? '').trim();
      let h = 14;
      if (sentence) {
        ctx.font = `700 14px ${FONT_FAMILY}`;
        const sLines = wrapLines(ctx, sentence, innerWidth);
        h += sLines.length * 20 + 6;
      }
      if (rawParts.length > 0) {
        ctx.font = `600 11.5px ${FONT_FAMILY}`;
        let px = 0;
        let chipRows = 1;
        for (const raw of rawParts) {
          if (!raw || typeof raw !== 'object') continue;
          const o = raw as Record<string, unknown>;
          const chip = `[${String(o.label ?? '')}] ${String(o.text ?? '')}`;
          const wChip = Math.min(innerWidth, ctx.measureText(chip).width + 16);
          if (px > 0 && px + wChip > innerWidth) {
            px = 0;
            chipRows += 1;
          }
          px += wChip + 8;
        }
        h += chipRows * 26;
      }
      if (note) {
        ctx.font = `400 11px ${FONT_FAMILY}`;
        const noteLines = wrapLines(ctx, note, innerWidth);
        h += 14 + noteLines.length * 15;
      }
      bodyH = Math.max(96, h + 16);
      break;
    }
    case 'language_compare': {
      const hl = Array.isArray(el.content?.orderHighlights) ? el.content.orderHighlights : [];
      bodyH = 140 + hl.length * 36;
      break;
    }
  }

  return Math.max(el.height, headerH + bodyH + 14);
}

function drawElementCard(
  ctx: CanvasRenderingContext2D,
  el: BoardElement,
  x: number,
  y: number,
  width: number,
  height: number
): void {
  const palette = TYPE_DEFAULTS[el.type];
  const cardBg = el.color && /^#[0-9a-fA-F]{3,8}$/.test(el.color) ? el.color : palette.bg;

  // Subtle drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(28, 25, 23, 0.08)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  drawRoundedRect(ctx, x, y, width, height, 14);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.restore();

  // Crisp border
  drawRoundedRect(ctx, x, y, width, height, 14);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Header strip
  const pad = 16;
  const innerW = width - pad * 2;
  let cursorY = y + pad;

  // Type badge
  const typeLabel = TYPE_LABELS[el.type];
  ctx.font = `600 11px ${FONT_FAMILY}`;
  const badgeW = ctx.measureText(typeLabel).width + 16;
  drawRoundedRect(ctx, x + pad, cursorY, badgeW, 20, 6);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fill();
  ctx.fillStyle = palette.badge;
  ctx.fillText(typeLabel, x + pad + 8, cursorY + 14);

  if (el.language) {
    const langTag = el.language.toUpperCase();
    const langW = ctx.measureText(langTag).width + 14;
    drawRoundedRect(ctx, x + width - pad - langW, cursorY, langW, 20, 6);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(langTag, x + width - pad - langW + 7, cursorY + 14);
  }

  cursorY += 28;

  // Title
  if (el.title) {
    ctx.font = `700 15px ${FONT_FAMILY}`;
    ctx.fillStyle = '#0f172a';
    const titleLines = wrapLines(ctx, el.title, innerW).slice(0, 2);
    for (const line of titleLines) {
      ctx.fillText(line, x + pad, cursorY + 12);
      cursorY += 19;
    }
    cursorY += 4;
  }

  // Divider line
  ctx.beginPath();
  ctx.moveTo(x + pad, cursorY);
  ctx.lineTo(x + width - pad, cursorY);
  ctx.strokeStyle = 'rgba(28, 25, 23, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();
  cursorY += 12;

  // Body per element type
  switch (el.type) {
    case 'text': {
      const text = String(el.content.text ?? el.content.body ?? '');
      ctx.font = `14px ${FONT_FAMILY}`;
      ctx.fillStyle = '#0f172a';
      const lines = wrapLines(ctx, text, innerW);
      for (const line of lines) {
        if (cursorY > y + height - 12) break;
        ctx.fillText(line, x + pad, cursorY + 12);
        cursorY += 20;
      }
      break;
    }

    case 'concept_map': {
      const { center, nodes } = extractConceptMap(el.content);
      const centerW = Math.min(innerW - 24, Math.max(150, innerW * 0.62));
      const centerX = x + (width - centerW) / 2;
      const centerY = cursorY;
      const centerH = 34;

      const cols = nodes.length >= 2 ? 2 : 1;
      const gap = 10;
      const nodeW = (innerW - gap * (cols - 1)) / cols;
      const nodeH = 54;
      const nodesStartY = centerY + centerH + 22;

      // Connector lines first (behind nodes)
      ctx.strokeStyle = '#1e40af';
      ctx.lineWidth = 1.5;
      nodes.forEach((_node, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const nx = x + pad + col * (nodeW + gap) + nodeW / 2;
        const ny = nodesStartY + row * (nodeH + gap);
        ctx.beginPath();
        ctx.moveTo(x + width / 2, centerY + centerH);
        ctx.lineTo(nx, ny);
        ctx.stroke();
      });

      // Center pill
      drawRoundedRect(ctx, centerX, centerY, centerW, centerH, 10);
      ctx.fillStyle = '#e0530a';
      ctx.fill();
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.fillStyle = '#ffffff';
      const cText = wrapLines(ctx, center, centerW - 16)[0] ?? center;
      const cTw = ctx.measureText(cText).width;
      ctx.fillText(cText, centerX + (centerW - cTw) / 2, centerY + 21);

      // Branch nodes
      nodes.forEach((node, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const nx = x + pad + col * (nodeW + gap);
        const ny = nodesStartY + row * (nodeH + gap);
        if (ny + nodeH > y + height - 6) return;

        drawRoundedRect(ctx, nx, ny, nodeW, nodeH, 9);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#93c5fd';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.font = `600 12px ${FONT_FAMILY}`;
        ctx.fillStyle = '#0f172a';
        const labelLines = wrapLines(ctx, node.label, nodeW - 14).slice(0, 2);
        labelLines.forEach((l, li) => {
          ctx.fillText(l, nx + 8, ny + 17 + li * 15);
        });

        if (node.description && labelLines.length === 1) {
          ctx.font = `11px ${FONT_FAMILY}`;
          ctx.fillStyle = '#334155';
          const desc = wrapLines(ctx, node.description, nodeW - 14)[0] ?? '';
          ctx.fillText(desc, nx + 8, ny + 36);
        }
      });
      break;
    }

    case 'list': {
      const { ordered, items } = extractListItems(el.content);
      items.forEach((item, idx) => {
        if (cursorY > y + height - 16) return;
        const bullet = ordered ? `${idx + 1}.` : '•';
        const displayMain = item.article && !item.text.toLowerCase().startsWith(item.article + ' ')
          ? `${item.article} ${item.text}`
          : item.text;

        ctx.font = `600 13.5px ${FONT_FAMILY}`;
        ctx.fillStyle = '#0f172a';
        const mainLine = `${bullet} ${displayMain}`;
        ctx.fillText(wrapLines(ctx, mainLine, innerW)[0] ?? mainLine, x + pad, cursorY + 12);
        cursorY += 18;

        if (item.translation) {
          ctx.font = `12px ${FONT_FAMILY}`;
          ctx.fillStyle = '#15803d';
          ctx.fillText(
            wrapLines(ctx, `   = ${item.translation}`, innerW)[0] ?? '',
            x + pad,
            cursorY + 10
          );
          cursorY += 16;
        }

        if (item.example) {
          ctx.font = `italic 11.5px ${FONT_FAMILY}`;
          ctx.fillStyle = '#475569';
          ctx.fillText(
            wrapLines(ctx, `   "${item.example}"`, innerW)[0] ?? '',
            x + pad,
            cursorY + 10
          );
          cursorY += 16;
        }

        cursorY += 4;
      });
      break;
    }

    case 'table': {
      const { headers, rows } = extractTable(el.content);
      const colCount = Math.max(
        1,
        headers.length,
        ...rows.map((r) => r.length)
      );
      const colW = innerW / colCount;
      const rowH = 30;

      if (headers.length > 0) {
        ctx.fillStyle = '#e0530a';
        drawRoundedRect(ctx, x + pad, cursorY, innerW, rowH, 6);
        ctx.fill();
        ctx.font = `700 12px ${FONT_FAMILY}`;
        ctx.fillStyle = '#ffffff';
        headers.forEach((h, ci) => {
          const cellText = wrapLines(ctx, h, colW - 10)[0] ?? h;
          ctx.fillText(cellText, x + pad + ci * colW + 6, cursorY + 19);
        });
        cursorY += rowH;
      }

      rows.forEach((row, ri) => {
        if (cursorY + rowH > y + height - 6) return;
        ctx.fillStyle = ri % 2 === 0 ? '#ffffff' : '#fff2e8';
        ctx.fillRect(x + pad, cursorY, innerW, rowH);
        ctx.strokeStyle = '#f0d9c6';
        ctx.lineWidth = 0.75;
        ctx.strokeRect(x + pad, cursorY, innerW, rowH);

        ctx.font = `12px ${FONT_FAMILY}`;
        ctx.fillStyle = '#0f172a';
        for (let ci = 0; ci < colCount; ci++) {
          const val = row[ci] ?? '';
          const cellText = wrapLines(ctx, val, colW - 10)[0] ?? val;
          ctx.fillText(cellText, x + pad + ci * colW + 6, cursorY + 19);
        }
        cursorY += rowH;
      });
      break;
    }

    case 'translation': {
      const tr = extractTranslation(el.content);
      ctx.font = `700 11.5px ${FONT_FAMILY}`;
      ctx.fillStyle = '#991b1b';
      ctx.fillText(`${tr.sourceLang}  →  ${tr.targetLang}`, x + pad, cursorY + 10);
      cursorY += 20;

      if (tr.sourceText) {
        ctx.font = `12.5px ${FONT_FAMILY}`;
        ctx.fillStyle = '#475569';
        for (const line of wrapLines(ctx, tr.sourceText, innerW)) {
          if (cursorY > y + height - 30) break;
          ctx.fillText(line, x + pad, cursorY + 11);
          cursorY += 18;
        }
        cursorY += 6;
      }

      ctx.font = `700 14px ${FONT_FAMILY}`;
      ctx.fillStyle = '#0f172a';
      for (const line of wrapLines(ctx, tr.translatedText, innerW)) {
        if (cursorY > y + height - 14) break;
        ctx.fillText(line, x + pad, cursorY + 12);
        cursorY += 20;
      }

      if (tr.englishText && cursorY < y + height - 14) {
        cursorY += 4;
        ctx.font = `12px ${FONT_FAMILY}`;
        ctx.fillStyle = '#334155';
        ctx.fillText(
          wrapLines(ctx, `EN: ${tr.englishText}`, innerW)[0] ?? '',
          x + pad,
          cursorY + 11
        );
      }
      break;
    }

    case 'groups': {
      const groups = extractGroups(el.content);
      const cols = groups.length >= 2 ? 2 : 1;
      const gap = 10;
      const cardW = (innerW - gap * (cols - 1)) / cols;
      const cardH = 74;

      groups.forEach((grp, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const gx = x + pad + col * (cardW + gap);
        const gy = cursorY + row * (cardH + gap);
        if (gy + cardH > y + height - 6) return;

        drawRoundedRect(ctx, gx, gy, cardW, cardH, 8);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#93c5fd';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.font = `700 12.5px ${FONT_FAMILY}`;
        ctx.fillStyle = '#1e40af';
        ctx.fillText(grp.name, gx + 10, gy + 20);

        ctx.font = `12px ${FONT_FAMILY}`;
        ctx.fillStyle = '#0f172a';
        const memberLine = grp.members.join(', ') || '—';
        const wrapped = wrapLines(ctx, memberLine, cardW - 20).slice(0, 2);
        wrapped.forEach((l, li) => {
          ctx.fillText(l, gx + 10, gy + 40 + li * 16);
        });
      });
      break;
    }
    case 'vocab_card': {
      const rawItems = Array.isArray(el.content?.items) ? el.content.items : [];
      let curY = cursorY + 14;
      for (const raw of rawItems) {
        if (!raw || typeof raw !== 'object') continue;
        if (curY > y + height - 12) break;
        const obj = raw as Record<string, unknown>;
        const art = typeof obj.article === 'string' && obj.article ? `${obj.article} ` : '';
        const word = String(obj.word ?? obj.text ?? '').trim();
        const meaning = String(obj.meaningId ?? obj.translation ?? '').trim();
        const example = String(obj.example ?? '').trim();
        ctx.font = `700 13px ${FONT_FAMILY}`;
        ctx.fillStyle = '#0f172a';
        const headerLines = wrapLines(
          ctx,
          `${art}${word}${meaning ? ` — ${meaning}` : ''}`,
          innerW
        );
        for (const hLine of headerLines) {
          if (curY > y + height - 12) break;
          ctx.fillText(hLine, x + pad, curY);
          curY += 18;
        }
        if (example) {
          ctx.font = `italic 11.5px ${FONT_FAMILY}`;
          ctx.fillStyle = '#475569';
          for (const ln of wrapLines(ctx, `"${example}"`, innerW - 8).slice(0, 2)) {
            if (curY > y + height - 12) break;
            ctx.fillText(ln, x + pad + 8, curY);
            curY += 15;
          }
        }
        curY += 10;
      }
      break;
    }
    case 'sentence_analysis': {
      const sentence = String(el.content?.sentence ?? '').trim();
      const rawParts = Array.isArray(el.content?.parts) ? el.content.parts : [];
      const note = String(el.content?.grammarNote ?? '').trim();
      let curY = cursorY + 14;
      if (sentence) {
        ctx.font = `700 14px ${FONT_FAMILY}`;
        ctx.fillStyle = '#0f172a';
        for (const sLine of wrapLines(ctx, sentence, innerW)) {
          if (curY > y + height - 12) break;
          ctx.fillText(sLine, x + pad, curY);
          curY += 20;
        }
        curY += 6;
      }
      let px = x + pad;
      for (const raw of rawParts) {
        if (!raw || typeof raw !== 'object') continue;
        const o = raw as Record<string, unknown>;
        const chip = `[${String(o.label ?? '')}] ${String(o.text ?? '')}`;
        ctx.font = `600 11.5px ${FONT_FAMILY}`;
        const wChip = Math.min(innerW, ctx.measureText(chip).width + 16);
        if (px > x + pad && px + wChip > x + pad + innerW) {
          px = x + pad;
          curY += 26;
        }
        if (curY > y + height - 12) break;
        drawRoundedRect(ctx, px, curY - 12, wChip, 22, 6);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#93c5fd';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.fillText(chip, px + 8, curY + 2);
        px += wChip + 8;
      }
      if (note && curY <= y + height - 12) {
        curY += 28;
        ctx.font = `400 11px ${FONT_FAMILY}`;
        ctx.fillStyle = '#475569';
        for (const ln of wrapLines(ctx, note, innerW)) {
          if (curY > y + height - 12) break;
          ctx.fillText(ln, x + pad, curY);
          curY += 15;
        }
      }
      break;
    }
    case 'language_compare': {
      const leftLang = String(el.content?.leftLanguage ?? 'id').toUpperCase();
      const rightLang = String(el.content?.rightLanguage ?? 'de').toUpperCase();
      const leftSentence = String(el.content?.leftSentence ?? '').trim();
      const rightSentence = String(el.content?.rightSentence ?? '').trim();
      const colW = (innerW - 12) / 2;

      drawRoundedRect(ctx, x + pad, cursorY, colW, 64, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#f0d9c6';
      ctx.stroke();
      ctx.font = `700 11px ${FONT_FAMILY}`;
      ctx.fillStyle = '#9a3412';
      ctx.fillText(leftLang, x + pad + 8, cursorY + 16);
      ctx.font = `600 12px ${FONT_FAMILY}`;
      ctx.fillStyle = '#0f172a';
      wrapLines(ctx, leftSentence, colW - 16)
        .slice(0, 2)
        .forEach((ln, idx) => ctx.fillText(ln, x + pad + 8, cursorY + 34 + idx * 16));

      const rx = x + pad + colW + 12;
      drawRoundedRect(ctx, rx, cursorY, colW, 64, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#93c5fd';
      ctx.stroke();
      ctx.font = `700 11px ${FONT_FAMILY}`;
      ctx.fillStyle = '#083596';
      ctx.fillText(rightLang, rx + 8, cursorY + 16);
      ctx.font = `600 12px ${FONT_FAMILY}`;
      ctx.fillStyle = '#0f172a';
      wrapLines(ctx, rightSentence, colW - 16)
        .slice(0, 2)
        .forEach((ln, idx) => ctx.fillText(ln, rx + 8, cursorY + 34 + idx * 16));

      const hl = Array.isArray(el.content?.orderHighlights) ? el.content.orderHighlights : [];
      let hy = cursorY + 84;
      for (const raw of hl.slice(0, 3)) {
        if (!raw || typeof raw !== 'object') continue;
        const o = raw as Record<string, unknown>;
        const line = `${String(o.aspect ?? '')}: ${String(o.note ?? '')}`;
        ctx.font = `400 11px ${FONT_FAMILY}`;
        ctx.fillStyle = '#334155';
        for (const ln of wrapLines(ctx, line, innerW).slice(0, 2)) {
          ctx.fillText(ln, x + pad, hy);
          hy += 15;
        }
        hy += 4;
      }
      break;
    }
  }
}

/**
 * Renders the NoLa whiteboard elements onto an offscreen 2x high-DPI HTML5 Canvas
 * and returns a crisp PNG data URL.
 */
export function renderBoardToDataUrl(
  elements: BoardElement[],
  title = 'Papan Tulis NoLa'
): string {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available in this browser.');
  }

  const padding = 48;
  const headerHeight = 76;
  const dpr = 2;

  let worldMinX = 0;
  let worldMinY = 0;
  let worldWidth = 960;
  let worldHeight = 520;

  const measuredHeights = new Map<string, number>();

  if (elements.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const el of elements) {
      const h = measureElementHeight(ctx, el);
      measuredHeights.set(el.id, h);
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + h);
    }

    worldMinX = minX;
    worldMinY = minY;
    worldWidth = Math.max(820, maxX - minX + padding * 2);
    worldHeight = Math.max(460, maxY - minY + padding * 2);
  }

  const totalWidth = Math.ceil(worldWidth);
  const totalHeight = Math.ceil(headerHeight + worldHeight);

  canvas.width = totalWidth * dpr;
  canvas.height = totalHeight * dpr;
  ctx.scale(dpr, dpr);

  // Warm paper background
  ctx.fillStyle = '#fffaf5';
  ctx.fillRect(0, 0, totalWidth, totalHeight);

  // Subtle dot grid in canvas body
  ctx.fillStyle = '#ebd4c0';
  for (let gx = 24; gx < totalWidth; gx += 28) {
    for (let gy = headerHeight + 24; gy < totalHeight; gy += 28) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Header bar
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, totalWidth, headerHeight);
  ctx.strokeStyle = '#f0d9c6';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, headerHeight);
  ctx.lineTo(totalWidth, headerHeight);
  ctx.stroke();

  // NoLa emblem badge
  drawRoundedRect(ctx, 28, 20, 68, 36, 10);
  ctx.fillStyle = '#e0530a';
  ctx.fill();
  ctx.font = `800 16px ${FONT_FAMILY}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('NoLa', 41, 44);

  // Title text
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillStyle = '#0f172a';
  const cleanTitle = (title || 'Materi Papan Tulis NoLa').trim();
  const titleShown = wrapLines(ctx, cleanTitle, totalWidth - 320)[0] ?? cleanTitle;
  ctx.fillText(titleShown, 112, 38);

  // Subtitle + date
  const dateStr = new Date().toLocaleDateString('id-ID', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  ctx.font = `12px ${FONT_FAMILY}`;
  ctx.fillStyle = '#475569';
  ctx.fillText(`Papan Tulis Pintar untuk Pembelajaran Bahasa • ${dateStr}`, 112, 57);

  if (elements.length === 0) {
    ctx.font = `600 18px ${FONT_FAMILY}`;
    ctx.fillStyle = '#475569';
    const emptyMsg = 'Belum ada elemen di papan tulis.';
    const tw = ctx.measureText(emptyMsg).width;
    ctx.fillText(emptyMsg, (totalWidth - tw) / 2, headerHeight + worldHeight / 2);
  } else {
    for (const el of elements) {
      const drawX = el.x - worldMinX + padding;
      const drawY = headerHeight + (el.y - worldMinY) + padding;
      const drawH = measuredHeights.get(el.id) ?? el.height;
      drawElementCard(ctx, el, drawX, drawY, el.width, drawH);
    }
  }

  return canvas.toDataURL('image/png');
}

/**
 * Exports the current NoLa whiteboard directly as a crisp 2x high-DPI PNG download.
 */
export function exportBoardToPng(
  elements: BoardElement[],
  title = 'Papan Tulis NoLa'
): void {
  const dataUrl = renderBoardToDataUrl(elements, title);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${sanitizeFilename(title)}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Exports the current NoLa whiteboard to PDF via a clean print sheet
 * containing the high-DPI rendered board image (with hidden iframe fallback if popups are blocked).
 */
export function exportBoardToPdf(
  elements: BoardElement[],
  title = 'Papan Tulis NoLa'
): void {
  const dataUrl = renderBoardToDataUrl(elements, title);
  const safeTitle = escapeHtml(title || 'Materi Papan Tulis NoLa');

  const printHtml = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle} — NoLa</title>
  <style>
    @page { margin: 12mm; size: auto; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: ${FONT_FAMILY};
      background: #ffffff;
      color: #0f172a;
    }
    .sheet {
      width: 100%;
      text-align: center;
    }
    img {
      max-width: 100%;
      height: auto;
      display: block;
      margin: 0 auto;
      border: 1px solid #f0d9c6;
      border-radius: 8px;
    }
    .footer {
      margin-top: 10px;
      font-size: 11px;
      color: #475569;
      text-align: right;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <img id="board-img" src="${dataUrl}" alt="${safeTitle}" />
    <div class="footer">Diekspor dari NoLa — Papan Tulis Pintar untuk Pembelajaran Bahasa</div>
  </div>
</body>
</html>`;

  // Open a new tab first so printing does not block the live whiteboard tab; fall back to hidden iframe if blocked
  const printWin = window.open('', '_blank');
  if (printWin) {
    printWin.document.open();
    printWin.document.write(printHtml);
    printWin.document.close();

    const triggerNewTabPrint = () => {
      setTimeout(() => {
        try {
          printWin.focus();
          printWin.print();
        } catch {
          // Ignore print dialog close errors
        }
      }, 120);
    };

    const img = printWin.document.getElementById('board-img') as HTMLImageElement | null;
    if (img && !img.complete) {
      img.onload = triggerNewTabPrint;
      img.onerror = triggerNewTabPrint;
    } else {
      triggerNewTabPrint();
    }
    return;
  }

  // Fallback to hidden iframe when popup blocker prevents opening a new tab
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const iframeWin = iframe.contentWindow;
  const iframeDoc = iframeWin?.document;
  if (!iframeWin || !iframeDoc) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  iframeDoc.open();
  iframeDoc.write(printHtml);
  iframeDoc.close();

  const triggerPrint = () => {
    setTimeout(() => {
      try {
        iframeWin.focus();
        iframeWin.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 1500);
      }
    }, 120);
  };

  const img = iframeDoc.getElementById('board-img') as HTMLImageElement | null;
  if (img && !img.complete) {
    img.onload = triggerPrint;
    img.onerror = triggerPrint;
  } else {
    triggerPrint();
  }
}
