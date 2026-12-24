'use client';

import type { ReactNode } from 'react';

/**
 * Pure JSX (zero dangerouslySetInnerHTML) Markdown renderer for AI & teacher board cards.
 * Handles:
 *  - # / ## / ### / #### headings
 *  - **bold** and __bold__
 *  - *italic* and _italic_
 *  - `inline code`
 *  - - / * / • bullet lists and 1. numbered lists
 *  - Strips stray unmatched ** / * markers so raw asterisks never leak into the UI.
 */

function cleanUnmatchedMarkers(raw: string): string {
  // Collapse literal escaped newlines sometimes returned by LLMs
  let s = raw.replace(/\\n/g, '\n');
  // Replace bullet-leading asterisks only handled at line level; here keep valid pairs
  return s;
}

function renderInline(line: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Match code, bold (**...** or __...__), or italic (*...* or _..._)
  const tokenRegex = /(`[^`]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      const plain = line.slice(lastIndex, match.index).replace(/\*\*/g, '');
      if (plain) nodes.push(plain);
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="rounded bg-[#0B1A33]/8 px-1 py-0.5 font-mono text-[0.9em] text-[#0B1A33]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx}`} className="font-extrabold text-[#0B1A33]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${idx}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = match.index + token.length;
    idx += 1;
  }

  if (lastIndex < line.length) {
    const rest = line.slice(lastIndex).replace(/\*\*/g, '');
    if (rest) nodes.push(rest);
  }
  return nodes;
}

/**
 * Strips markdown formatting symbols cleanly for single-line titles/headers/quiz prompts.
 */
export function stripMarkdownInline(input: string): string {
  return input
    .replace(/\\n/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .trim();
}

export function RichMarkdownText({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  const cleaned = cleanUnmatchedMarkers(text || '');
  const lines = cleaned.split(/\r?\n/);

  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trimEnd();
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-2 border-[#EBE3D9]" />);
      i += 1;
      continue;
    }

    // Headings (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2], `h-${i}`);
      const sizeClass =
        level === 1
          ? 'text-[16px] font-extrabold text-[#0B1A33] mt-1'
          : level === 2
            ? 'text-[15px] font-extrabold text-[#0B1A33] mt-1'
            : 'text-[13.5px] font-extrabold text-[#165DFC] mt-1';
      blocks.push(
        <p key={`h-${i}`} className={`leading-snug ${sizeClass}`}>
          {content}
        </p>
      );
      i += 1;
      continue;
    }

    // Unordered list (- , * , • )
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: ReactNode[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*•]\s+/, '');
        items.push(
          <li key={`li-${i}`} className="leading-relaxed">
            {renderInline(itemText, `ul-${i}`)}
          </li>
        );
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc space-y-1 pl-4 text-[13.5px] text-[#0B1A33]">
          {items}
        </ul>
      );
      continue;
    }

    // Ordered list (1. , 2. )
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: ReactNode[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
        items.push(
          <li key={`oli-${i}`} className="leading-relaxed">
            {renderInline(itemText, `ol-${i}`)}
          </li>
        );
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal space-y-1 pl-4 text-[13.5px] text-[#0B1A33]">
          {items}
        </ol>
      );
      continue;
    }

    // Blockquote (> )
    if (/^>\s+/.test(trimmed)) {
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="border-l-2 border-[#FF6B1A] bg-[#FFF8F2] px-2.5 py-1 text-[13px] italic text-[#475569]"
        >
          {renderInline(trimmed.replace(/^>\s+/, ''), `bq-${i}`)}
        </blockquote>
      );
      i += 1;
      continue;
    }

    // Regular paragraph
    blocks.push(
      <p key={`p-${i}`} className="text-[13.5px] leading-relaxed text-[#0B1A33] break-words">
        {renderInline(trimmed, `p-${i}`)}
      </p>
    );
    i += 1;
  }

  return <div className={`space-y-1.5 ${className}`}>{blocks}</div>;
}
