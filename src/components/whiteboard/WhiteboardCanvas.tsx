'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  BookOpen,
  BookPlus,
  ClipboardList,
  Columns2,
  FileText,
  GripVertical,
  Hand,
  Languages,
  List,
  Loader2,
  Maximize2,
  Mic,
  MousePointer2,
  Network,
  PenTool,
  Pencil,
  RotateCcw,
  Send,
  Sparkles,
  SplitSquareHorizontal,
  Table2,
  Trash2,
  Users,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ElementEditorModal } from '@/components/whiteboard/ElementEditorModal';
import { RichMarkdownText, stripMarkdownInline } from '@/components/whiteboard/RichMarkdownText';
import { getSpeechLocale } from '@/lib/i18n';
import type { BoardElement, LanguageCode, SentencePartRole } from '@/types';

export type CanvasTool = 'select' | 'pan' | 'pen' | 'rect' | 'circle' | 'line' | 'arrow';

export interface AgentCursorState {
  active: boolean;
  x: number;
  y: number;
  label: string;
  phase: 'thinking' | 'clicking' | 'drawing' | 'placing' | 'done';
  clickSeq?: number;
}

export interface WhiteboardCanvasProps {
  elements: BoardElement[];
  editable: boolean;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onChangeElements?: (next: BoardElement[]) => void;
  onTranslateElement?: (element: BoardElement, targetLang: LanguageCode) => void;
  onAddWordToDictionary?: (element: BoardElement) => void;
  onMakeSpeakingPractice?: (element: BoardElement) => void;
  onGenerateQuizFromElement?: (element: BoardElement) => void;
  onPublishDraftElement?: (element: BoardElement) => void;
  translatingId?: string | null;
  heightClass?: string;
  activeTool?: CanvasTool;
  onActiveToolChange?: (tool: CanvasTool) => void;
  strokeColor?: string;
  strokeWidth?: number;
  agentCursor?: AgentCursorState | null;
  focusTrigger?: number;
  zoomControlsPositionClass?: string;
}

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.0;

const TYPE_META: Record<
  BoardElement['type'],
  {
    label: string;
    defaultBg: string;
    borderClass: string;
    badgeClass: string;
  }
> = {
  text: {
    label: 'Catatan',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#0B1A33]',
    badgeClass: 'bg-[#F7F1E6] text-[#0B1A33]',
  },
  concept_map: {
    label: 'Peta Konsep',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#165DFC]',
    badgeClass: 'bg-[#EEF4FF] text-[#165DFC]',
  },
  list: {
    label: 'Kosakata / Daftar',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#0B1A33]',
    badgeClass: 'bg-[#F7F1E6] text-[#0B1A33]',
  },
  table: {
    label: 'Tabel',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#165DFC]',
    badgeClass: 'bg-[#EEF4FF] text-[#165DFC]',
  },
  translation: {
    label: 'Terjemahan',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#FF6B1A]',
    badgeClass: 'bg-[#FFF3EB] text-[#B94100]',
  },
  groups: {
    label: 'Kelompok',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#165DFC]',
    badgeClass: 'bg-[#EEF4FF] text-[#165DFC]',
  },
  vocab_card: {
    label: 'Kartu Kosakata',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#FF6B1A]',
    badgeClass: 'bg-[#FFF3EB] text-[#B94100]',
  },
  sentence_analysis: {
    label: 'Bedah Kalimat',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#165DFC]',
    badgeClass: 'bg-[#EEF4FF] text-[#165DFC]',
  },
  language_compare: {
    label: 'Perbandingan Bahasa',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#FF6B1A]',
    badgeClass: 'bg-[#FFF3EB] text-[#B94100]',
  },
  sketch: {
    label: 'Sketsa / Bentuk',
    defaultBg: '#ffffff',
    borderClass: 'border-l-[#165DFC]',
    badgeClass: 'bg-[#EEF4FF] text-[#165DFC]',
  },
};

const SENTENCE_ROLE_STYLE: Record<SentencePartRole, string> = {
  subject: 'border-blue-300 bg-blue-50 text-blue-950',
  verb: 'border-orange-400 bg-orange-50 text-orange-950',
  object: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  adverbial: 'border-red-300 bg-red-50 text-red-950',
};

const SENTENCE_ROLE_TAG: Record<SentencePartRole, string> = {
  subject: 'bg-blue-600 text-white',
  verb: 'bg-orange-600 text-white',
  object: 'bg-emerald-700 text-white',
  adverbial: 'bg-red-600 text-white',
};

function speakTextBrowser(text: string, lang: LanguageCode = 'id') {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.trim());
    utter.lang = getSpeechLocale(lang);
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore browser TTS errors gracefully
  }
}

const ARTICLE_BADGE: Record<string, string> = {
  der: 'bg-blue-100 text-blue-900 border-blue-300',
  die: 'bg-red-100 text-red-900 border-red-300',
  das: 'bg-orange-100 text-orange-900 border-orange-300',
};

const GROUP_CARD_STYLES = [
  'bg-blue-50 border-blue-300',
  'bg-orange-50 border-orange-300',
  'bg-red-50 border-red-300',
  'bg-sky-50 border-sky-300',
  'bg-indigo-50 border-indigo-300',
  'bg-amber-50 border-amber-300',
];

function TypeIcon({ type }: { type: BoardElement['type'] }) {
  switch (type) {
    case 'text':
      return <FileText className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'concept_map':
      return <Network className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'list':
      return <List className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'table':
      return <Table2 className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'sketch':
      return <PenTool className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'translation':
      return <Languages className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'groups':
      return <Users className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'vocab_card':
      return <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'sentence_analysis':
      return <SplitSquareHorizontal className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'language_compare':
      return <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

function renderElementBody(el: BoardElement) {
  const c = el.content ?? {};

  switch (el.type) {
    case 'sketch': {
      const kind = String(c.kind ?? 'pen');
      if (kind === 'adk_svg' && Array.isArray(c.shapes)) {
        const shapes = [...(c.shapes as Array<{
          kind?: string;
          points?: number[];
          ink?: string;
          fill?: string;
          label?: string;
        }>)].sort((a, b) => {
          const rank = (k?: string) =>
            k === 'rect' || k === 'polygon' || k === 'circle'
              ? 0
              : k === 'line' || k === 'curve' || k === 'polyline'
                ? 1
                : 2;
          return rank(a.kind) - rank(b.kind);
        });
        const alt = String(c.alt ?? el.title ?? 'Ilustrasi papan tulis');
        return (
          <div className="space-y-1.5">
            <svg
              viewBox="0 0 640 360"
              role="img"
              aria-label={alt}
              className="h-auto w-full rounded-xl border border-[#E7DFD3] bg-white"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="14"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect width="640" height="360" fill="#ffffff" />
              {shapes.map((shape, idx) => {
                const p = Array.isArray(shape.points) ? shape.points : [];
                const ink = typeof shape.ink === 'string' ? shape.ink : '#0B1A33';
                const fill = typeof shape.fill === 'string' ? shape.fill : 'none';
                if (shape.kind === 'circle' && p.length >= 3) {
                  const textColor = fill && fill.toLowerCase() !== '#ffffff' && fill.toLowerCase() !== 'none' ? '#ffffff' : ink;
                  return (
                    <g key={idx}>
                      <circle cx={p[0]} cy={p[1]} r={p[2]} stroke={ink} fill={fill} />
                      {shape.label && (
                        <text
                          x={p[0]}
                          y={Math.min(355, Math.max(14, p[1] + 5))}
                          fill={textColor}
                          fontSize="12"
                          fontWeight="700"
                          textAnchor="middle"
                        >
                          {shape.label}
                        </text>
                      )}
                    </g>
                  );
                }
                if (shape.kind === 'rect' && p.length >= 4) {
                  return (
                    <g key={idx}>
                      <rect
                        x={p[0]}
                        y={p[1]}
                        width={p[2]}
                        height={p[3]}
                        rx={10}
                        stroke={ink}
                        fill={fill}
                      />
                      {shape.label && (
                        <text
                          x={Math.round(p[0] + p[2] / 2)}
                          y={Math.max(14, Math.min(355, Math.round(p[1] + Math.min(24, p[3] / 2 + 5))))}
                          fill="#0B1A33"
                          stroke="#ffffff"
                          strokeWidth="3"
                          paintOrder="stroke"
                          fontSize="12"
                          fontWeight="700"
                          textAnchor="middle"
                        >
                          {shape.label}
                        </text>
                      )}
                    </g>
                  );
                }
                if (shape.kind === 'line' && p.length >= 4) {
                  return <line key={idx} x1={p[0]} y1={p[1]} x2={p[2]} y2={p[3]} stroke={ink} />;
                }
                if (shape.kind === 'label' && p.length >= 2 && shape.label) {
                  return (
                    <text
                      key={idx}
                      x={p[0]}
                      y={p[1]}
                      fill={ink}
                      stroke="#ffffff"
                      strokeWidth="4"
                      paintOrder="stroke"
                      fontWeight="600"
                      textAnchor="middle"
                    >
                      {shape.label}
                    </text>
                  );
                }
                if (shape.kind === 'curve' && p.length >= 8) {
                  return (
                    <path
                      key={idx}
                      d={`M${p[0]} ${p[1]} C${p.slice(2, 8).join(' ')}`}
                      stroke={ink}
                      fill={fill}
                    />
                  );
                }
                if ((shape.kind === 'polyline' || shape.kind === 'polygon') && p.length >= 6) {
                  const ptsStr = p.join(' ');
                  return shape.kind === 'polygon' ? (
                    <polygon key={idx} points={ptsStr} stroke={ink} fill={fill} />
                  ) : (
                    <polyline key={idx} points={ptsStr} stroke={ink} fill={fill} />
                  );
                }
                return null;
              })}
            </svg>
            {alt && (
              <p className="text-[11px] leading-snug text-[var(--nola-ink-secondary)]">{alt}</p>
            )}
          </div>
        );
      }

      const strokeColor = typeof c.strokeColor === 'string' ? c.strokeColor : '#0B1A33';
      const strokeWidth = typeof c.strokeWidth === 'number' ? c.strokeWidth : 4;
      const vw = Math.max(40, Number(c.viewWidth ?? el.width) || 240);
      const vh = Math.max(40, Number(c.viewHeight ?? el.height) || 140);

      if (kind === 'pen' && Array.isArray(c.points)) {
        const pts = (c.points as number[][])
          .filter((pt) => Array.isArray(pt) && pt.length >= 2)
          .map((pt) => `${pt[0]},${pt[1]}`)
          .join(' ');
        return (
          <svg viewBox={`0 0 ${vw} ${vh}`} className="h-auto w-full overflow-visible">
            <polyline
              points={pts}
              fill="none"
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        );
      }

      const x1 = Number(c.x1 ?? 12);
      const y1 = Number(c.y1 ?? 12);
      const x2 = Number(c.x2 ?? vw - 12);
      const y2 = Number(c.y2 ?? vh - 12);
      const markerId = `arrow-${el.id}`;

      return (
        <svg viewBox={`0 0 ${vw} ${vh}`} className="h-auto w-full overflow-visible">
          {kind === 'arrow' && (
            <defs>
              <marker
                id={markerId}
                markerWidth="8"
                markerHeight="8"
                refX="6"
                refY="4"
                orient="auto"
              >
                <path d="M0,0 L8,4 L0,8 Z" fill={strokeColor} />
              </marker>
            </defs>
          )}
          {kind === 'rect' && (
            <rect
              x={8}
              y={8}
              width={Math.max(16, vw - 16)}
              height={Math.max(16, vh - 16)}
              rx={10}
              fill="rgba(255,255,255,0.45)"
              stroke={strokeColor}
              strokeWidth={strokeWidth}
            />
          )}
          {kind === 'circle' && (
            <ellipse
              cx={vw / 2}
              cy={vh / 2}
              rx={Math.max(8, vw / 2 - 10)}
              ry={Math.max(8, vh / 2 - 10)}
              fill="rgba(255,255,255,0.45)"
              stroke={strokeColor}
              strokeWidth={strokeWidth}
            />
          )}
          {(kind === 'line' || kind === 'arrow') && (
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              markerEnd={kind === 'arrow' ? `url(#${markerId})` : undefined}
            />
          )}
        </svg>
      );
    }

    case 'text': {
      const text = String(c.text ?? c.body ?? '');
      return (
        <div className="rounded-xl border border-[#EBE3D9] bg-[#FDFBF7] px-3.5 py-3">
          <RichMarkdownText text={text || 'Catatan kosong'} />
        </div>
      );
    }

    case 'concept_map': {
      const center =
        typeof c.center === 'string' && c.center.trim() ? c.center.trim() : 'Konsep Utama';
      const rawNodes = Array.isArray(c.nodes) ? c.nodes : [];
      const nodes = rawNodes
        .map((n, idx) => {
          if (typeof n === 'string') return { id: `n-${idx}`, label: n, description: '' };
          const obj = (n ?? {}) as Record<string, unknown>;
          return {
            id: typeof obj.id === 'string' ? obj.id : `n-${idx}`,
            label: typeof obj.label === 'string' ? obj.label : String(obj.text ?? ''),
            description: typeof obj.description === 'string' ? obj.description : '',
          };
        })
        .filter((n) => n.label.trim().length > 0);

      const cols = nodes.length >= 2 ? 2 : 1;
      const BRANCH_PALETTE = [
        { stroke: '#165DFC', card: 'border-l-[#165DFC] bg-[#F8FAFF]', pill: 'bg-[#EEF4FF] text-[#165DFC]' },
        { stroke: '#FF6B1A', card: 'border-l-[#FF6B1A] bg-[#FFFBF7]', pill: 'bg-[#FFF3EB] text-[#B94100]' },
        { stroke: '#166534', card: 'border-l-[#166534] bg-[#F7FDF9]', pill: 'bg-[#ECFDF3] text-[#166534]' },
        { stroke: '#6D28D9', card: 'border-l-[#6D28D9] bg-[#FAF8FF]', pill: 'bg-[#F3E8FF] text-[#6D28D9]' },
      ];

      return (
        <div className="space-y-1.5">
          {/* Editorial Center Hub */}
          <div className="flex justify-center">
            <div className="inline-flex items-center gap-2 rounded-2xl border-2 border-[#0B1A33] bg-gradient-to-br from-[#165DFC] to-[#1D4ED8] px-4 py-2 text-center text-sm font-extrabold tracking-tight text-white shadow-[0_3px_0_#0B1A33]">
              <span className="h-2 w-2 rounded-full bg-[#FF6B1A] ring-2 ring-white/50" aria-hidden="true" />
              <span>{center}</span>
            </div>
          </div>

          {/* Organic Curved Bezier Mind-Map Connectors */}
          {nodes.length > 0 && (
            <svg
              viewBox="0 0 280 34"
              className="mx-auto block h-8 w-full max-w-[360px]"
              aria-hidden="true"
            >
              {cols === 2 ? (
                <>
                  <path
                    d="M140 0 C140 16, 68 14, 68 30"
                    fill="none"
                    stroke="#165DFC"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M140 0 C140 16, 212 14, 212 30"
                    fill="none"
                    stroke="#FF6B1A"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <circle cx="140" cy="2" r="3" fill="#0B1A33" />
                  <circle cx="68" cy="30" r="3.5" fill="#165DFC" />
                  <circle cx="212" cy="30" r="3.5" fill="#FF6B1A" />
                </>
              ) : (
                <>
                  <path
                    d="M140 0 L140 30"
                    fill="none"
                    stroke="#165DFC"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <circle cx="140" cy="30" r="3.5" fill="#165DFC" />
                </>
              )}
            </svg>
          )}

          {/* Color-Coded Editorial Branch Nodes */}
          <div
            className={`grid gap-2.5 ${cols === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}
          >
            {nodes.map((node, idx) => {
              const tone = BRANCH_PALETTE[idx % BRANCH_PALETTE.length];
              return (
                <div
                  key={node.id}
                  className={`rounded-xl border border-[#E7DFD3] border-l-4 p-2.5 shadow-2xs transition-transform ${tone.card}`}
                >
                  <div className="flex items-start gap-2">
                    <span
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-extrabold ${tone.pill}`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#0B1A33] leading-snug">
                        {stripMarkdownInline(node.label)}
                      </p>
                      {node.description && (
                        <p className="mt-1 text-[11.5px] text-[#4A5568] leading-snug">
                          {stripMarkdownInline(node.description)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    case 'list': {
      const ordered = Boolean(c.ordered);
      const rawItems = Array.isArray(c.items) ? c.items : [];
      const items = rawItems
        .map((it) => {
          if (typeof it === 'string') return { text: it };
          const obj = (it ?? {}) as Record<string, unknown>;
          return {
            text: typeof obj.text === 'string' ? obj.text : String(obj.word ?? ''),
            article: typeof obj.article === 'string' ? obj.article : undefined,
            translation: typeof obj.translation === 'string' ? obj.translation : undefined,
            example: typeof obj.example === 'string' ? obj.example : undefined,
          };
        })
        .filter((it) => it.text.trim().length > 0);

      return (
        <ul className="space-y-1.5 text-sm text-[#0B1A33]">
          {items.map((item, idx) => {
            const hasArticleInText =
              item.article &&
              item.text.toLowerCase().startsWith(`${item.article.toLowerCase()} `);
            const cleanWord = hasArticleInText
              ? item.text.slice((item.article?.length ?? 0) + 1)
              : item.text;

            return (
              <li
                key={idx}
                className="flex items-start gap-2.5 rounded-xl border border-[#EBE3D9] bg-[#FDFBF7] px-3 py-2 leading-snug"
              >
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0B1A33] font-mono text-[10px] font-extrabold text-white">
                  {ordered ? idx + 1 : '•'}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-1.5">
                    {item.article && (
                      <span
                        className={`inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-extrabold ${
                          ARTICLE_BADGE[item.article] ?? 'bg-slate-100 text-slate-900 border-slate-300'
                        }`}
                      >
                        {item.article}
                      </span>
                    )}
                    <span className="font-bold text-[#0B1A33]">{cleanWord}</span>
                    {item.translation && (
                      <span className="text-xs font-semibold text-[#165DFC]">
                        — {item.translation}
                      </span>
                    )}
                  </div>
                  {item.example && (
                    <p className="mt-0.5 text-xs italic text-[#64748B]">
                      &ldquo;{item.example}&rdquo;
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      );
    }

    case 'table': {
      const headers = Array.isArray(c.headers)
        ? c.headers.map((h) => String(h ?? ''))
        : [];
      const rows = Array.isArray(c.rows)
        ? c.rows
            .filter((r) => Array.isArray(r))
            .map((r) => (r as unknown[]).map((cell) => String(cell ?? '')))
        : [];

      return (
        <div className="overflow-x-auto rounded-xl border border-[#D5CBBF] bg-white shadow-2xs">
          <table className="w-full border-collapse text-left text-xs">
            {headers.length > 0 && (
              <thead>
                <tr className="bg-[#0B1A33] text-white">
                  {headers.map((h, ci) => (
                    <th key={ci} className="px-3 py-2.5 font-extrabold tracking-wide">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {rows.map((row, ri) => (
                <tr
                  key={ri}
                  className={
                    ri % 2 === 0
                      ? 'border-t border-[#EBE3D9] bg-white'
                      : 'border-t border-[#EBE3D9] bg-[#FBF6EE]/70'
                  }
                >
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 font-medium text-[#0B1A33]">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    case 'translation': {
      const sourceLang = String(c.sourceLanguage ?? '').toUpperCase();
      const targetLang = String(c.targetLanguage ?? el.language ?? '').toUpperCase();
      const sourceText = String(c.sourceText ?? c.originalText ?? '');
      const translatedText = String(c.translatedText ?? c.text ?? '');
      const englishText = typeof c.englishText === 'string' ? c.englishText : '';

      return (
        <div className="space-y-2.5">
          {(sourceLang || targetLang) && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-900">
              <span>{sourceLang || 'AUTO'}</span>
              <span aria-hidden="true">→</span>
              <span>{targetLang || 'DE'}</span>
            </div>
          )}

          {sourceText && (
            <div className="rounded-lg border border-red-200 bg-white/80 px-3 py-2 text-xs text-[var(--nola-ink-secondary)]">
              {sourceText}
            </div>
          )}

          <div className="rounded-lg border border-red-300 bg-white px-3 py-2.5 text-sm font-semibold leading-relaxed text-[var(--nola-ink)]">
            {translatedText}
          </div>

          {englishText && (
            <p className="text-xs text-[var(--nola-ink-secondary)]">
              <span className="font-semibold">EN:</span> {englishText}
            </p>
          )}
        </div>
      );
    }

    case 'groups': {
      const rawGroups = Array.isArray(c.groups) ? c.groups : [];
      const groups = rawGroups
        .filter((g) => g && typeof g === 'object')
        .map((g, idx) => {
          const obj = g as Record<string, unknown>;
          const members = Array.isArray(obj.members)
            ? obj.members
                .map((m) =>
                  typeof m === 'string'
                    ? m
                    : String((m as Record<string, unknown>)?.nickname ?? '')
                )
                .filter(Boolean)
            : [];
          return {
            name: typeof obj.name === 'string' && obj.name ? obj.name : `Kelompok ${idx + 1}`,
            members,
          };
        });

      return (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {groups.map((grp, idx) => (
            <div
              key={idx}
              className={`rounded-lg border p-2.5 ${
                GROUP_CARD_STYLES[idx % GROUP_CARD_STYLES.length]
              }`}
            >
              <p className="text-xs font-bold text-[var(--nola-ink)]">{grp.name}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {grp.members.length > 0 ? (
                  grp.members.map((nick, mIdx) => (
                    <span
                      key={mIdx}
                      className="rounded-full bg-white/95 border border-black/10 px-2 py-0.5 text-xs font-medium text-[var(--nola-ink)]"
                    >
                      {nick}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[var(--nola-ink-muted)]">—</span>
                )}
              </div>
            </div>
          ))}
        </div>
      );
    }

    case 'vocab_card': {
      const rawItems = Array.isArray(c.items) ? c.items : [];
      const items = rawItems
        .filter((it) => it && typeof it === 'object')
        .map((it) => {
          const obj = it as Record<string, unknown>;
          return {
            word: String(obj.word ?? obj.text ?? '').trim(),
            article:
              obj.article === 'der' || obj.article === 'die' || obj.article === 'das'
                ? (obj.article as 'der' | 'die' | 'das')
                : undefined,
            meaningId: String(obj.meaningId ?? obj.translation ?? '').trim(),
            example: String(obj.example ?? '').trim(),
            source: typeof obj.source === 'string' ? obj.source : undefined,
          };
        });
      const cardLang: LanguageCode = el.language ?? 'id';

      if (items.length === 0 || items.every((i) => !i.word)) {
        return (
          <p className="rounded-lg border border-dashed border-orange-300 bg-white/80 p-3 text-xs text-[var(--nola-ink-secondary)]">
            Templat kartu kosakata kosong. Klik <strong>Edit</strong> untuk mengisi kata, arti Indonesia, artikel, dan contoh kalimat.
          </p>
        );
      }

      return (
        <div className="space-y-2">
          {items.map((item, idx) => {
            const spokenWord =
              item.article && !item.word.toLowerCase().startsWith(`${item.article} `)
                ? `${item.article} ${item.word}`
                : item.word;
            return (
              <div
                key={idx}
                className="rounded-xl border border-orange-200 bg-white/95 p-2.5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-baseline gap-1.5 min-w-0">
                    {item.article && (
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-xs font-bold ${
                          ARTICLE_BADGE[item.article] ?? 'bg-slate-100 text-slate-900 border-slate-300'
                        }`}
                      >
                        {item.article}
                      </span>
                    )}
                    <span className="text-sm font-extrabold text-[var(--nola-ink)]">
                      {item.word || '—'}
                    </span>
                    {item.meaningId && (
                      <span className="text-xs font-semibold text-orange-800">
                        — {item.meaningId}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      speakTextBrowser(
                        item.example ? `${spokenWord}. ${item.example}` : spokenWord,
                        cardLang
                      );
                    }}
                    title="Dengarkan pelafalan"
                    aria-label={`Dengarkan ${spokenWord}`}
                    className="no-print inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                {item.example && (
                  <p className="mt-1 text-xs italic text-[var(--nola-ink-secondary)]">
                    &ldquo;{item.example}&rdquo;
                  </p>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    case 'sentence_analysis': {
      const sentence = String(c.sentence ?? '').trim();
      const grammarNote = String(c.grammarNote ?? '').trim();
      const rawParts = Array.isArray(c.parts) ? c.parts : [];
      const parts = rawParts
        .filter((p) => p && typeof p === 'object')
        .map((p) => {
          const obj = p as Record<string, unknown>;
          const role: SentencePartRole =
            obj.role === 'subject' ||
            obj.role === 'verb' ||
            obj.role === 'object' ||
            obj.role === 'adverbial'
              ? obj.role
              : 'subject';
          return {
            text: String(obj.text ?? '').trim(),
            role,
            label: String(obj.label ?? role).trim(),
          };
        })
        .filter((p) => p.text.length > 0);
      const sentLang: LanguageCode = el.language ?? 'id';

      if (!sentence && parts.length === 0) {
        return (
          <p className="rounded-lg border border-dashed border-blue-300 bg-white/80 p-3 text-xs text-[var(--nola-ink-secondary)]">
            Templat bedah kalimat kosong. Klik <strong>Edit</strong> untuk menuliskan kalimat dan bagian-bagiannya.
          </p>
        );
      }

      return (
        <div className="space-y-2.5">
          {sentence && (
            <div className="flex items-start justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2">
              <p className="text-sm font-bold text-[var(--nola-ink)]">{sentence}</p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  speakTextBrowser(sentence, sentLang);
                }}
                title="Dengarkan kalimat"
                aria-label="Dengarkan kalimat"
                className="no-print inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
              >
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {parts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {parts.map((part, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col rounded-xl border px-2.5 py-1.5 shadow-2xs ${SENTENCE_ROLE_STYLE[part.role]}`}
                >
                  <span
                    className={`mb-1 inline-block self-start rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${SENTENCE_ROLE_TAG[part.role]}`}
                  >
                    {part.label}
                  </span>
                  <span className="text-xs font-bold leading-snug">{part.text}</span>
                </div>
              ))}
            </div>
          )}

          {grammarNote && (
            <p className="rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--nola-ink-secondary)]">
              {grammarNote}
            </p>
          )}
        </div>
      );
    }

    case 'language_compare': {
      const leftLang: LanguageCode =
        c.leftLanguage === 'id' || c.leftLanguage === 'en' || c.leftLanguage === 'de'
          ? c.leftLanguage
          : 'id';
      const rightLang: LanguageCode =
        c.rightLanguage === 'id' || c.rightLanguage === 'en' || c.rightLanguage === 'de'
          ? c.rightLanguage
          : 'de';
      const leftSentence = String(c.leftSentence ?? '').trim();
      const rightSentence = String(c.rightSentence ?? '').trim();
      const summaryNote = String(c.summaryNote ?? '').trim();
      const parseMiniParts = (raw: unknown) =>
        Array.isArray(raw)
          ? raw
              .filter((p) => p && typeof p === 'object')
              .map((p) => {
                const o = p as Record<string, unknown>;
                const role: SentencePartRole =
                  o.role === 'subject' ||
                  o.role === 'verb' ||
                  o.role === 'object' ||
                  o.role === 'adverbial'
                    ? o.role
                    : 'subject';
                return {
                  text: String(o.text ?? '').trim(),
                  role,
                  label: String(o.label ?? role).trim(),
                };
              })
              .filter((p) => p.text.length > 0)
          : [];
      const leftParts = parseMiniParts(c.leftParts);
      const rightParts = parseMiniParts(c.rightParts);
      const rawHighlights = Array.isArray(c.orderHighlights) ? c.orderHighlights : [];
      const highlights = rawHighlights
        .filter((h) => h && typeof h === 'object')
        .map((h) => {
          const o = h as Record<string, unknown>;
          return {
            aspect: String(o.aspect ?? '').trim(),
            leftText: String(o.leftText ?? '').trim(),
            rightText: String(o.rightText ?? '').trim(),
            note: String(o.note ?? '').trim(),
          };
        })
        .filter((h) => h.aspect || h.note);

      if (!leftSentence && !rightSentence) {
        return (
          <p className="rounded-lg border border-dashed border-red-300 bg-white/80 p-3 text-xs text-[var(--nola-ink-secondary)]">
            Templat perbandingan dua bahasa kosong. Klik <strong>Edit</strong> untuk mengisi dua kalimat yang ingin dibandingkan.
          </p>
        );
      }

      return (
        <div className="space-y-2.5">
          {/* Two Side-by-Side Columns */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-orange-200 bg-white p-2.5">
              <div className="mb-1 flex items-center justify-between gap-1">
                <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-orange-900">
                  {leftLang.toUpperCase()}
                </span>
                {leftSentence && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      speakTextBrowser(leftSentence, leftLang);
                    }}
                    aria-label={`Dengarkan kalimat ${leftLang.toUpperCase()}`}
                    className="no-print inline-flex h-6 w-6 items-center justify-center rounded border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100"
                  >
                    <Volume2 className="h-3 w-3" />
                  </button>
                )}
              </div>
              <p className="text-xs font-bold leading-snug text-[var(--nola-ink)]">
                {leftSentence || '—'}
              </p>
              {leftParts.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {leftParts.map((p, i) => (
                    <span
                      key={i}
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${SENTENCE_ROLE_STYLE[p.role]}`}
                    >
                      {p.label}: {p.text}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-blue-200 bg-white p-2.5">
              <div className="mb-1 flex items-center justify-between gap-1">
                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-900">
                  {rightLang.toUpperCase()}
                </span>
                {rightSentence && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      speakTextBrowser(rightSentence, rightLang);
                    }}
                    aria-label={`Dengarkan kalimat ${rightLang.toUpperCase()}`}
                    className="no-print inline-flex h-6 w-6 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
                  >
                    <Volume2 className="h-3 w-3" />
                  </button>
                )}
              </div>
              <p className="text-xs font-bold leading-snug text-[var(--nola-ink)]">
                {rightSentence || '—'}
              </p>
              {rightParts.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {rightParts.map((p, i) => (
                    <span
                      key={i}
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${SENTENCE_ROLE_STYLE[p.role]}`}
                    >
                      {p.label}: {p.text}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Word-Order Difference Highlights */}
          {highlights.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-red-200 bg-white/90 p-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-red-800">
                Penanda Perbedaan Urutan Kata
              </p>
              {highlights.map((h, idx) => (
                <div key={idx} className="text-xs leading-snug text-[var(--nola-ink)]">
                  <span className="font-bold">{h.aspect}:</span>{' '}
                  {h.leftText && h.rightText && (
                    <span className="font-medium text-[var(--nola-ink-secondary)]">
                      {h.leftText} ↔ {h.rightText}.{' '}
                    </span>
                  )}
                  <span className="text-[var(--nola-ink-secondary)]">{h.note}</span>
                </div>
              ))}
            </div>
          )}

          {summaryNote && (
            <p className="text-[11px] text-[var(--nola-ink-secondary)]">{summaryNote}</p>
          )}
        </div>
      );
    }
  }
}

export function WhiteboardCanvas({
  elements,
  editable,
  selectedId: controlledSelectedId,
  onSelect,
  onChangeElements,
  onTranslateElement,
  onAddWordToDictionary,
  onMakeSpeakingPractice,
  onGenerateQuizFromElement,
  onPublishDraftElement,
  translatingId = null,
  heightClass = 'h-[62vh] min-h-[420px]',
  activeTool: controlledTool,
  onActiveToolChange,
  strokeColor = '#0B1A33',
  strokeWidth = 4,
  agentCursor = null,
  focusTrigger = 0,
  zoomControlsPositionClass = 'bottom-3 right-3',
}: WhiteboardCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const selectedId =
    controlledSelectedId !== undefined ? controlledSelectedId : internalSelectedId;

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [internalTool, setInternalTool] = useState<CanvasTool>(
    editable ? 'select' : 'pan'
  );
  const activeTool: CanvasTool = editable
    ? (controlledTool ?? internalTool)
    : 'pan';
  const setActiveTool = useCallback(
    (next: CanvasTool) => {
      if (controlledTool === undefined) {
        setInternalTool(next);
      }
      onActiveToolChange?.(next);
    },
    [controlledTool, onActiveToolChange]
  );
  const interactionMode: 'select' | 'pan' = activeTool === 'pan' ? 'pan' : 'select';
  const setInteractionMode = (updater: (prev: 'select' | 'pan') => 'select' | 'pan') => {
    setActiveTool(updater(interactionMode));
  };

  const [draftDrawing, setDraftDrawing] = useState<{
    kind: 'pen' | 'rect' | 'circle' | 'line' | 'arrow';
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    points: Array<[number, number]>;
  } | null>(null);
  const drawGestureRef = useRef<{
    pointerId: number;
    kind: 'pen' | 'rect' | 'circle' | 'line' | 'arrow';
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    points: Array<[number, number]>;
  } | null>(null);
  const [editingElement, setEditingElement] = useState<BoardElement | null>(null);

  // Local smooth drag override to keep dragging 60fps before committing on pointer up
  const [draggingState, setDraggingState] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);

  const panGestureRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  const dragGestureRef = useRef<{
    pointerId: number;
    elementId: string;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

  // Pinch zoom support for mobile touchscreens
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ distance: number; zoom: number } | null>(null);

  const selectElement = useCallback(
    (id: string | null) => {
      if (controlledSelectedId === undefined) {
        setInternalSelectedId(id);
      }
      onSelect?.(id);
    },
    [controlledSelectedId, onSelect]
  );

  // Sync default interaction mode when editable changes
  useEffect(() => {
    if (controlledTool === undefined) {
      setInternalTool(editable ? 'select' : 'pan');
    }
  }, [controlledTool, editable]);

  const toCanvasCoords = useCallback(
    (clientX: number, clientY: number): [number, number] => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return [0, 0];
      return [
        Math.round((clientX - rect.left - pan.x) / zoom),
        Math.round((clientY - rect.top - pan.y) / zoom),
      ];
    },
    [pan.x, pan.y, zoom]
  );

  const clampZoom = (val: number) =>
    Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, val)) * 100) / 100;

  const handleZoomIn = useCallback(() => {
    setZoom((z) => clampZoom(z + 0.15));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((z) => clampZoom(z - 0.15));
  }, []);

  const handleResetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const hasAutoFittedMobileRef = useRef(false);

  const handleFitToContent = useCallback(() => {
    const container = containerRef.current;
    if (!container || elements.length === 0) {
      handleResetView();
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const el of elements) {
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + el.height);
    }

    const pad = 40;
    const contentW = Math.max(200, maxX - minX + pad * 2);
    const contentH = Math.max(200, maxY - minY + pad * 2);
    const rect = container.getBoundingClientRect();
    const fitZoom = clampZoom(Math.min(rect.width / contentW, rect.height / contentH, 1.1));

    const panX = Math.round((rect.width - contentW * fitZoom) / 2 - (minX - pad) * fitZoom);
    const panY = Math.round((rect.height - contentH * fitZoom) / 2 - (minY - pad) * fitZoom);

    setZoom(fitZoom);
    setPan({ x: panX, y: panY });
  }, [elements, handleResetView]);

  // Auto-fit canvas cards cleanly on narrow mobile viewports on initial content load
  useEffect(() => {
    if (hasAutoFittedMobileRef.current || elements.length === 0) return;
    const container = containerRef.current;
    if (!container) return;
    if (container.getBoundingClientRect().width < 560) {
      hasAutoFittedMobileRef.current = true;
      handleFitToContent();
    }
  }, [elements.length, handleFitToContent]);

  // Smoothly fit canvas into view whenever AI Agent finishes creating elements
  useEffect(() => {
    if (focusTrigger > 0 && elements.length > 0) {
      handleFitToContent();
    }
  }, [focusTrigger, elements.length, handleFitToContent]);

  const handleResizeElement = useCallback(
    (el: BoardElement, targetWidth: number) => {
      if (!editable || !onChangeElements) return;
      const clampedW = Math.max(160, Math.min(960, targetWidth));
      const scaleRatio = el.width > 0 ? clampedW / el.width : 1;
      const nextHeight =
        el.type === 'sketch'
          ? Math.max(100, Math.round(el.height * scaleRatio))
          : el.height;
      const now = new Date().toISOString();
      onChangeElements(
        elements.map((item) =>
          item.id === el.id
            ? { ...item, width: clampedW, height: nextHeight, updatedAt: now }
            : item
        )
      );
    },
    [editable, elements, onChangeElements]
  );

  const handleDeleteElement = useCallback(
    (id: string) => {
      if (!editable || !onChangeElements) return;
      onChangeElements(elements.filter((el) => el.id !== id));
      if (selectedId === id) {
        selectElement(null);
      }
    },
    [editable, elements, onChangeElements, selectedId, selectElement]
  );

  const handleSaveEditedElement = useCallback(
    (updated: BoardElement) => {
      if (!onChangeElements) return;
      onChangeElements(elements.map((el) => (el.id === updated.id ? updated : el)));
      setEditingElement(null);
    },
    [elements, onChangeElements]
  );

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 2-finger pinch start
    if (activePointersRef.current.size === 2) {
      panGestureRef.current = null;
      dragGestureRef.current = null;
      drawGestureRef.current = null;
      setDraftDrawing(null);
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = { distance: Math.max(10, dist), zoom };
      return;
    }

    // Active Pen / Shape drawing on canvas
    if (
      editable &&
      onChangeElements &&
      (activeTool === 'pen' ||
        activeTool === 'rect' ||
        activeTool === 'circle' ||
        activeTool === 'line' ||
        activeTool === 'arrow')
    ) {
      selectElement(null);
      e.currentTarget.setPointerCapture(e.pointerId);
      const [cx, cy] = toCanvasCoords(e.clientX, e.clientY);
      const gesture = {
        pointerId: e.pointerId,
        kind: activeTool,
        startX: cx,
        startY: cy,
        endX: cx,
        endY: cy,
        points: [[cx, cy] as [number, number]],
      };
      drawGestureRef.current = gesture;
      setDraftDrawing({
        kind: gesture.kind,
        startX: cx,
        startY: cy,
        endX: cx,
        endY: cy,
        points: gesture.points,
      });
      return;
    }

    // Start pan if dragging empty background, in pan mode, or student read-only mode
    const target = e.target as HTMLElement;
    const isCardClick = Boolean(target.closest('[data-board-card="true"]'));
    const isInteractiveChild = Boolean(
      target.closest('button, a, input, textarea, select')
    );

    if (isInteractiveChild && !isCardClick) return;
    if (!editable && isInteractiveChild) return;

    if (!isCardClick || interactionMode === 'pan' || !editable) {
      if (!isCardClick) {
        selectElement(null);
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Android/Safari may reject capture on cancelled pointers
      }
      panGestureRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
    }
  };

  const handleCanvasPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Active 2-finger pinch zoom
    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / pinchStartRef.current.distance;
      setZoom(clampZoom(pinchStartRef.current.zoom * ratio));
      return;
    }

    // Active Pen / Shape drawing move
    if (drawGestureRef.current && drawGestureRef.current.pointerId === e.pointerId) {
      const [cx, cy] = toCanvasCoords(e.clientX, e.clientY);
      const g = drawGestureRef.current;
      g.endX = cx;
      g.endY = cy;
      if (g.kind === 'pen') {
        const last = g.points[g.points.length - 1];
        if (!last || Math.hypot(cx - last[0], cy - last[1]) >= 3) {
          g.points.push([cx, cy]);
        }
      }
      setDraftDrawing({
        kind: g.kind,
        startX: g.startX,
        startY: g.startY,
        endX: cx,
        endY: cy,
        points: g.kind === 'pen' ? [...g.points] : g.points,
      });
      return;
    }

    // Active card drag
    if (dragGestureRef.current && dragGestureRef.current.pointerId === e.pointerId) {
      const dx = (e.clientX - dragGestureRef.current.startClientX) / zoom;
      const dy = (e.clientY - dragGestureRef.current.startClientY) / zoom;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        dragGestureRef.current.moved = true;
      }
      const nextX = Math.round(dragGestureRef.current.originX + dx);
      const nextY = Math.round(dragGestureRef.current.originY + dy);
      dragGestureRef.current.lastX = nextX;
      dragGestureRef.current.lastY = nextY;
      setDraggingState({
        id: dragGestureRef.current.elementId,
        x: nextX,
        y: nextY,
      });
      return;
    }

    // Active background pan
    if (panGestureRef.current && panGestureRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - panGestureRef.current.startClientX;
      const dy = e.clientY - panGestureRef.current.startClientY;
      setPan({
        x: panGestureRef.current.startPanX + dx,
        y: panGestureRef.current.startPanY + dy,
      });
    }
  };

  const finishPointerInteraction = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }

    if (drawGestureRef.current && drawGestureRef.current.pointerId === e.pointerId) {
      const g = drawGestureRef.current;
      drawGestureRef.current = null;
      setDraftDrawing(null);

      if (editable && onChangeElements) {
        const now = new Date().toISOString();
        const pad = 12;
        let boxX = 0;
        let boxY = 0;
        let boxW = 160;
        let boxH = 100;
        let content: Record<string, unknown> = {};

        if (g.kind === 'pen') {
          if (g.points.length >= 2) {
            const xs = g.points.map((p) => p[0]);
            const ys = g.points.map((p) => p[1]);
            const minX = Math.min(...xs);
            const minY = Math.min(...ys);
            const maxX = Math.max(...xs);
            const maxY = Math.max(...ys);
            boxX = Math.round(minX - pad);
            boxY = Math.round(minY - pad);
            boxW = Math.max(120, Math.round(maxX - minX + pad * 2));
            boxH = Math.max(80, Math.round(maxY - minY + pad * 2));
            const relPoints = g.points
              .slice(0, 180)
              .map(([px, py]) => [Math.round(px - boxX), Math.round(py - boxY)]);
            content = {
              kind: 'pen',
              points: relPoints,
              strokeColor,
              strokeWidth,
              viewWidth: boxW,
              viewHeight: boxH,
            };
          }
        } else {
          const spanW = Math.abs(g.endX - g.startX);
          const spanH = Math.abs(g.endY - g.startY);
          if (spanW >= 14 || spanH >= 14) {
            const minX = Math.min(g.startX, g.endX);
            const minY = Math.min(g.startY, g.endY);
            boxX = Math.round(minX - pad);
            boxY = Math.round(minY - pad);
            boxW = Math.max(120, Math.round(spanW + pad * 2));
            boxH = Math.max(80, Math.round(spanH + pad * 2));
            content = {
              kind: g.kind,
              x1: Math.round(g.startX - boxX),
              y1: Math.round(g.startY - boxY),
              x2: Math.round(g.endX - boxX),
              y2: Math.round(g.endY - boxY),
              strokeColor,
              strokeWidth,
              viewWidth: boxW,
              viewHeight: boxH,
            };
          }
        }

        if (Object.keys(content).length > 0) {
          const newId = `sk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const newEl: BoardElement = {
            id: newId,
            type: 'sketch',
            x: boxX,
            y: boxY,
            width: boxW,
            height: boxH,
            title:
              g.kind === 'pen'
                ? 'Coretan Pena'
                : g.kind === 'rect'
                  ? 'Kotak'
                  : g.kind === 'circle'
                    ? 'Lingkaran'
                    : g.kind === 'arrow'
                      ? 'Panah'
                      : 'Garis',
            content,
            createdAt: now,
            updatedAt: now,
          };
          onChangeElements([...elements, newEl]);
          if (g.kind !== 'pen') {
            selectElement(newId);
          }
        }
      }
      return;
    }

    if (dragGestureRef.current && dragGestureRef.current.pointerId === e.pointerId) {
      const drag = dragGestureRef.current;
      dragGestureRef.current = null;

      if (drag.moved && onChangeElements) {
        const now = new Date().toISOString();
        onChangeElements(
          elements.map((el) =>
            el.id === drag.elementId
              ? { ...el, x: drag.lastX, y: drag.lastY, updatedAt: now }
              : el
          )
        );
      }
      setDraggingState(null);
    }

    if (panGestureRef.current && panGestureRef.current.pointerId === e.pointerId) {
      panGestureRef.current = null;
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Non-passive native wheel listener so browser never scrolls the outer page while panning/zooming the board
    const handleNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.ctrlKey || e.metaKey) {
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        setZoom((z) => clampZoom(z + delta));
      } else {
        setPan((prev) => ({
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    };

    container.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleNativeWheel);
    };
  }, []);

  // Allow Escape key to cancel active drawing gesture & exit pen/shape mode cleanly
  useEffect(() => {
    const isDrawingTool =
      activeTool === 'pen' ||
      activeTool === 'rect' ||
      activeTool === 'circle' ||
      activeTool === 'line' ||
      activeTool === 'arrow';
    if (!isDrawingTool) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        drawGestureRef.current = null;
        setDraftDrawing(null);
        setActiveTool('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTool, setActiveTool]);

  const handleCardDragStart = (
    e: ReactPointerEvent<HTMLElement>,
    el: BoardElement,
    allowFromBody = false
  ) => {
    if (!editable || activeTool !== 'select' || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (
      !allowFromBody &&
      target?.closest('button:not([data-drag-handle="true"]), a, input, textarea, select')
    ) {
      return;
    }
    if (
      allowFromBody &&
      target?.closest('button:not([data-drag-handle="true"]), a, input, textarea, select')
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    selectElement(el.id);
    containerRef.current?.setPointerCapture(e.pointerId);
    dragGestureRef.current = {
      pointerId: e.pointerId,
      elementId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: el.x,
      originY: el.y,
      lastX: el.x,
      lastY: el.y,
      moved: false,
    };
    setDraggingState({ id: el.id, x: el.x, y: el.y });
  };

  const handleCardKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>, el: BoardElement) => {
    if (!editable) return;
    if (e.key === 'Enter' || e.key.toLowerCase() === 'e') {
      e.preventDefault();
      setEditingElement(el);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      handleDeleteElement(el.id);
    } else if (
      onChangeElements &&
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
    ) {
      e.preventDefault();
      const step = e.shiftKey ? 30 : 12;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      const now = new Date().toISOString();
      onChangeElements(
        elements.map((item) =>
          item.id === el.id
            ? { ...item, x: item.x + dx, y: item.y + dy, updatedAt: now }
            : item
        )
      );
    }
  };

  const isFullHeight = heightClass.includes('h-full');

  return (
    <div className={`relative w-full ${isFullHeight ? 'h-full' : ''}`}>
      <div
        ref={containerRef}
        role="region"
        aria-label="Kanvas Papan Tulis Pintar NoLa"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={finishPointerInteraction}
        onPointerCancel={finishPointerInteraction}
        className={`relative w-full overflow-hidden overscroll-contain board-grid-bg select-none touch-none ${
          isFullHeight
            ? 'rounded-none border-0'
            : 'rounded-2xl border border-[var(--nola-border)]'
        } ${heightClass} ${
          activeTool === 'pan' || !editable
            ? 'cursor-grab active:cursor-grabbing'
            : activeTool !== 'select'
              ? 'cursor-crosshair'
              : 'cursor-default'
        }`}
      >
        {/* Empty canvas hint */}
        {elements.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <div className="max-w-md rounded-2xl border border-dashed border-[var(--nola-border-strong)] bg-white/90 px-6 py-5 shadow-xs">
              <p className="text-base font-bold text-[var(--nola-ink)]">
                Papan tulis masih kosong
              </p>
              <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
                {editable
                  ? 'Gunakan tombol mikrofon perintah suara atau tambahkan catatan, peta konsep, daftar kosakata, atau tabel dari bilah alat.'
                  : 'Menunggu guru menambahkan materi ke papan tulis kelas.'}
              </p>
            </div>
          </div>
        )}

        {/* Floating Cancel/Done Pill while Pen or Shape tool is active (works on HP & Laptop) */}
        {editable &&
          (activeTool === 'pen' ||
            activeTool === 'rect' ||
            activeTool === 'circle' ||
            activeTool === 'line' ||
            activeTool === 'arrow') && (
            <div className="no-print fixed left-1/2 top-16 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border-2 border-[#0B1A33] bg-[#0B1A33] px-3 py-1.5 text-xs font-extrabold text-white shadow-xl md:top-3">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full ring-2 ring-white/60"
                  style={{ backgroundColor: strokeColor }}
                />
                {activeTool === 'pen'
                  ? 'Mode Pena aktif'
                  : `Mode ${activeTool === 'rect' ? 'Kotak' : activeTool === 'circle' ? 'Lingkaran' : activeTool === 'arrow' ? 'Panah' : 'Garis'} aktif`}
              </span>
              <button
                type="button"
                onClick={() => {
                  drawGestureRef.current = null;
                  setDraftDrawing(null);
                  setActiveTool('select');
                }}
                className="rounded-full bg-[#FF6B1A] px-2.5 py-0.5 text-[11px] font-extrabold text-white hover:bg-[#E0530A]"
              >
                Selesai / Batal
              </button>
            </div>
          )}

        {/* Transformed Infinite Board Layer */}
        <div
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
          className="absolute inset-0 will-change-transform"
        >
          {elements.map((el) => {
            const meta = TYPE_META[el.type];
            const isSelected = selectedId === el.id;
            const isTranslating = translatingId === el.id;
            const posX = draggingState?.id === el.id ? draggingState.x : el.x;
            const posY = draggingState?.id === el.id ? draggingState.y : el.y;
            const cardBg =
              el.color && /^#[0-9a-fA-F]{3,8}$/.test(el.color)
                ? el.color
                : meta.defaultBg;
            const sketchKind =
              el.type === 'sketch'
                ? String((el.content as Record<string, unknown> | undefined)?.kind ?? '')
                : '';
            const isFreehandOrShape =
              el.type === 'sketch' &&
              (sketchKind === 'pen' ||
                sketchKind === 'rect' ||
                sketchKind === 'circle' ||
                sketchKind === 'line' ||
                sketchKind === 'arrow');

            if (isFreehandOrShape) {
              return (
                <div
                  key={el.id}
                  data-board-card="true"
                  role="group"
                  tabIndex={0}
                  aria-label={`${meta.label}: ${el.title || 'Coretan'}`}
                  onPointerDown={(e) => {
                    if (editable && activeTool === 'select') {
                      handleCardDragStart(e, el, true);
                    }
                  }}
                  onClick={(e) => {
                    if (activeTool === 'select') {
                      e.stopPropagation();
                      selectElement(el.id);
                    }
                  }}
                  onKeyDown={(e) => handleCardKeyDown(e, el)}
                  style={{
                    left: `${posX}px`,
                    top: `${posY}px`,
                    width: `${el.width}px`,
                    height: `${el.height}px`,
                  }}
                  className={`absolute select-none touch-none ${
                    editable && activeTool === 'select'
                      ? 'cursor-grab active:cursor-grabbing'
                      : !editable ||
                          activeTool === 'pen' ||
                          activeTool === 'rect' ||
                          activeTool === 'circle' ||
                          activeTool === 'line' ||
                          activeTool === 'arrow'
                        ? 'pointer-events-none'
                        : ''
                  } ${
                    isSelected
                      ? 'z-20 rounded-lg outline-2 outline-dashed outline-[#165DFC]'
                      : 'z-[5]'
                  }`}
                >
                  {editable && isSelected && (
                    <div
                      className="no-print absolute -top-9 right-0 z-30 flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1 shadow-md"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleDeleteElement(el.id)}
                        title="Hapus coretan"
                        aria-label="Hapus coretan"
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  )}
                  {renderElementBody(el)}
                </div>
              );
            }

            return (
              <div
                key={el.id}
                data-board-card="true"
                role="group"
                tabIndex={0}
                aria-label={`${meta.label}: ${el.title || 'Tanpa judul'}`}
                onClick={(e) => {
                  e.stopPropagation();
                  selectElement(el.id);
                }}
                onKeyDown={(e) => handleCardKeyDown(e, el)}
                style={{
                  left: `${posX}px`,
                  top: `${posY}px`,
                  width: `${el.width}px`,
                  minHeight: `${el.height}px`,
                  backgroundColor: cardBg,
                }}
                className={`absolute rounded-xl border border-[var(--nola-border-strong)] border-l-4 p-3.5 shadow-sm transition-shadow ${
                  editable ? 'select-text' : 'select-none touch-none cursor-grab active:cursor-grabbing'
                } ${
                  meta.borderClass
                } ${
                  isSelected
                    ? 'z-20 ring-4 ring-[var(--nola-primary)]/30 shadow-lg'
                    : 'z-10 hover:shadow-md'
                }`}
              >
                {/* Floating Quick Action Bar for Selected Editable Element */}
                {editable && isSelected && (
                  <div
                    className="no-print absolute -top-12 left-0 right-0 z-30 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[var(--nola-border-strong)] bg-white px-2 py-1 shadow-lg"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Inline In-Board Translate (PRD 5.5) */}
                    {onTranslateElement && (
                      <div className="flex items-center gap-1" role="group" aria-label="Terjemahkan di papan">
                        <span className="inline-flex items-center gap-1 px-1 text-xs font-semibold text-[var(--nola-ink-secondary)]">
                          {isTranslating ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--nola-primary)]" />
                          ) : (
                            <Languages className="h-3.5 w-3.5 text-[var(--nola-primary)]" />
                          )}
                          <span className="hidden sm:inline">Terjemahkan:</span>
                        </span>
                        {(['id', 'en', 'de'] as LanguageCode[]).map((langCode) => (
                          <button
                            key={langCode}
                            type="button"
                            disabled={isTranslating}
                            onClick={() => onTranslateElement(el, langCode)}
                            className="rounded-md border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2 py-1 text-xs font-bold uppercase text-[var(--nola-ink)] hover:border-[var(--nola-primary)] hover:bg-[var(--nola-primary-soft)] disabled:opacity-50"
                          >
                            {langCode}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Action Chains (PRD 5.1a): Speaking, Quiz, Dictionary, Publish Draft, Edit, Delete */}
                    <div className="flex flex-wrap items-center gap-1 ml-auto">
                      {/* Size S / M / L quick presets */}
                      <div
                        className="hidden sm:inline-flex items-center rounded-md border border-[var(--nola-border)] bg-[#FBF6EE] p-0.5 text-[10px] font-bold"
                        role="group"
                        aria-label="Ukuran elemen"
                      >
                        {[
                          { label: 'S', w: 280 },
                          { label: 'M', w: 440 },
                          { label: 'L', w: 640 },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => handleResizeElement(el, preset.w)}
                            className={`rounded px-1.5 py-0.5 transition ${
                              Math.abs(el.width - preset.w) <= 40
                                ? 'bg-[#0B1A33] text-white'
                                : 'text-[#4A5568] hover:text-[#0B1A33]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      {el.isDraft && onPublishDraftElement && (
                        <button
                          type="button"
                          onClick={() => onPublishDraftElement(el)}
                          title="Bagikan draf ini ke layar siswa"
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2 py-1 text-xs font-bold text-white hover:bg-emerald-800"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Bagikan</span>
                        </button>
                      )}
                      {onMakeSpeakingPractice && (
                        <button
                          type="button"
                          onClick={() => onMakeSpeakingPractice(el)}
                          title="Jadikan latihan bicara dari isi elemen ini"
                          className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-900 hover:bg-blue-100"
                        >
                          <Mic className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Latihan Bicara</span>
                        </button>
                      )}
                      {onGenerateQuizFromElement && (
                        <button
                          type="button"
                          onClick={() => onGenerateQuizFromElement(el)}
                          title="Buat kuis dari elemen ini"
                          className="inline-flex items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2 py-1 text-xs font-semibold text-orange-900 hover:bg-orange-100"
                        >
                          <ClipboardList className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Buat Kuis</span>
                        </button>
                      )}
                      {onAddWordToDictionary && (el.type === 'vocab_card' || el.type === 'list') && (
                        <button
                          type="button"
                          onClick={() => onAddWordToDictionary(el)}
                          title="Simpan ke Kamus Kelas"
                          aria-label="Simpan ke Kamus Kelas"
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--nola-border)] bg-white px-2 py-1 text-xs font-semibold text-[var(--nola-primary-ink)] hover:bg-[var(--nola-primary-soft)]"
                        >
                          <BookPlus className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingElement(el)}
                        title="Edit elemen"
                        aria-label="Edit elemen"
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-primary)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--nola-primary-hover)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteElement(el.id)}
                        title="Hapus elemen"
                        aria-label="Hapus elemen"
                        className="inline-flex items-center justify-center rounded-md border border-red-200 bg-red-50 p-1.5 text-[var(--nola-danger)] hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Card Header (entire header acts as drag handle in Select mode) */}
                <div
                  onPointerDown={(e) => handleCardDragStart(e, el)}
                  className={`mb-2.5 flex items-start justify-between gap-2 border-b border-black/10 pb-2 ${
                    editable && activeTool === 'select' ? 'cursor-grab active:cursor-grabbing touch-none' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {editable && (
                      <button
                        type="button"
                        data-drag-handle="true"
                        onPointerDown={(e) => handleCardDragStart(e, el)}
                        aria-label="Geser posisi kartu"
                        title="Seret untuk memindahkan kartu"
                        className="no-print -ml-1 inline-flex h-7 w-7 shrink-0 cursor-move items-center justify-center rounded-md text-[var(--nola-ink-secondary)] hover:bg-black/5"
                      >
                        <GripVertical className="h-4 w-4" />
                      </button>
                    )}
                    <div className="min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                      >
                        <TypeIcon type={el.type} />
                        {meta.label}
                      </span>
                      {el.title && (
                        <h3 className="mt-1 text-sm font-bold leading-snug text-[var(--nola-ink)] break-words">
                          {stripMarkdownInline(el.title)}
                        </h3>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {el.isDraft && editable && (
                      <span className="rounded-md border border-amber-400 bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-950">
                        Draf
                      </span>
                    )}
                    {el.language && (
                      <span className="rounded-md bg-[var(--nola-ink)] px-2 py-0.5 text-[11px] font-bold uppercase text-white">
                        {el.language}
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Body (diagram/sketch/concept_map bodies are also directly draggable in Select mode) */}
                <div
                  onPointerDown={
                    editable &&
                    activeTool === 'select' &&
                    (el.type === 'sketch' || el.type === 'concept_map')
                      ? (e) => handleCardDragStart(e, el, true)
                      : undefined
                  }
                  onDoubleClick={() => {
                    if (editable) setEditingElement(el);
                  }}
                  className={
                    !editable && (el.type === 'sketch' || el.type === 'concept_map')
                      ? 'pointer-events-none select-none touch-none'
                      : editable &&
                          activeTool === 'select' &&
                          (el.type === 'sketch' || el.type === 'concept_map')
                        ? 'cursor-grab active:cursor-grabbing touch-none select-none'
                        : undefined
                  }
                >
                  {renderElementBody(el)}
                </div>
              </div>
            );
          })}
          {/* Live Freehand / Shape Drawing Preview Overlay */}
          {draftDrawing && (
            <svg
              className="pointer-events-none absolute inset-0 overflow-visible"
              style={{ width: '1px', height: '1px' }}
            >
              {draftDrawing.kind === 'pen' && draftDrawing.points.length >= 2 && (
                <polyline
                  points={draftDrawing.points.map((p) => `${p[0]},${p[1]}`).join(' ')}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {draftDrawing.kind === 'rect' && (
                <rect
                  x={Math.min(draftDrawing.startX, draftDrawing.endX)}
                  y={Math.min(draftDrawing.startY, draftDrawing.endY)}
                  width={Math.max(4, Math.abs(draftDrawing.endX - draftDrawing.startX))}
                  height={Math.max(4, Math.abs(draftDrawing.endY - draftDrawing.startY))}
                  rx={10}
                  fill="rgba(22,93,252,0.08)"
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                />
              )}
              {draftDrawing.kind === 'circle' && (
                <ellipse
                  cx={(draftDrawing.startX + draftDrawing.endX) / 2}
                  cy={(draftDrawing.startY + draftDrawing.endY) / 2}
                  rx={Math.max(4, Math.abs(draftDrawing.endX - draftDrawing.startX) / 2)}
                  ry={Math.max(4, Math.abs(draftDrawing.endY - draftDrawing.startY) / 2)}
                  fill="rgba(22,93,252,0.08)"
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                />
              )}
              {(draftDrawing.kind === 'line' || draftDrawing.kind === 'arrow') && (
                <line
                  x1={draftDrawing.startX}
                  y1={draftDrawing.startY}
                  x2={draftDrawing.endX}
                  y2={draftDrawing.endY}
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeDasharray={draftDrawing.kind === 'arrow' ? '6 4' : undefined}
                />
              )}
            </svg>
          )}
          {/* Live Computer-Use Style AI Agent Cursor */}
          {agentCursor?.active && (
            <div
              aria-live="polite"
              style={{
                transform: `translate3d(${agentCursor.x}px, ${agentCursor.y}px, 0)`,
                transition: 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="pointer-events-none absolute left-0 top-0 z-50 will-change-transform"
            >
              {/* Computer-Use Click / Draw Ripple Ring */}
              {(agentCursor.phase === 'clicking' ||
                agentCursor.phase === 'drawing' ||
                agentCursor.phase === 'placing') && (
                <span
                  key={agentCursor.clickSeq ?? 0}
                  aria-hidden="true"
                  className="absolute -left-3.5 -top-3.5 h-8 w-8 animate-ping rounded-full border-2 border-[#165DFC] bg-[#165DFC]/20"
                />
              )}
              {agentCursor.phase === 'thinking' && (
                <span
                  aria-hidden="true"
                  className="absolute -left-2.5 -top-2.5 h-6 w-6 animate-pulse rounded-full bg-[#FF6B1A]/30"
                />
              )}
              {/* OS-Grade High-Contrast Computer-Use Pointer */}
              <svg
                width="28"
                height="28"
                viewBox="0 0 28 28"
                fill="none"
                className="drop-shadow-[0_6px_12px_rgba(11,26,51,0.42)]"
                aria-hidden="true"
              >
                <path
                  d="M4 3L22.5 11.8L14.5 14.3L11.2 22.8L4 3Z"
                  fill="#0B1A33"
                  stroke="#FFFFFF"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                />
                <circle
                  cx="13.5"
                  cy="13.5"
                  r="2.2"
                  fill={agentCursor.phase === 'done' ? '#22C55E' : '#FF6B1A'}
                />
              </svg>
              {/* Sleek Computer-Use Action HUD Pill */}
              <div
                className={`ml-5 -mt-1 inline-flex items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-1.5 text-[11.5px] font-bold text-white shadow-[0_8px_22px_rgba(11,26,51,0.28)] backdrop-blur-md ${
                  agentCursor.phase === 'done'
                    ? 'border-emerald-400/40 bg-emerald-800/95'
                    : 'border-white/15 bg-[#0B1A33]/95'
                }`}
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    agentCursor.phase === 'done'
                      ? 'bg-emerald-400'
                      : agentCursor.phase === 'drawing' || agentCursor.phase === 'clicking'
                        ? 'animate-ping bg-[#38BDF8]'
                        : 'animate-pulse bg-[#FF6B1A]'
                  }`}
                  aria-hidden="true"
                />
                <Sparkles className="h-3 w-3 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-300">
                  AI
                </span>
                <span className="max-w-[240px] truncate">{agentCursor.label}</span>
              </div>
            </div>
          )}
        </div>

        {/* Bottom-Right Mobile-Friendly Zoom & Pan Controls */}
        <div
          className={`no-print absolute ${zoomControlsPositionClass} z-30 flex items-center gap-1 rounded-xl border border-[var(--nola-border-strong)] bg-white/95 p-1 shadow-md backdrop-blur-xs`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {editable && (
            <button
              type="button"
              onClick={() =>
                setInteractionMode((m) => (m === 'select' ? 'pan' : 'select'))
              }
              title={interactionMode === 'pan' ? 'Mode Geser Kanvas' : 'Mode Pilih Elemen'}
              aria-label={interactionMode === 'pan' ? 'Beralih ke mode pilih' : 'Beralih ke mode geser'}
              className={`touch-target inline-flex items-center justify-center rounded-lg px-2.5 text-xs font-semibold ${
                interactionMode === 'pan'
                  ? 'bg-[var(--nola-primary)] text-white'
                  : 'text-[var(--nola-ink)] hover:bg-[var(--nola-surface-subtle)]'
              }`}
            >
              {interactionMode === 'pan' ? (
                <Hand className="h-4 w-4" />
              ) : (
                <MousePointer2 className="h-4 w-4" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Perkecil papan"
            title="Perkecil"
            className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink)] hover:bg-[var(--nola-surface-subtle)]"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span
            className="min-w-[3.25rem] text-center text-xs font-bold tabular-nums text-[var(--nola-ink)]"
            aria-live="polite"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Perbesar papan"
            title="Perbesar"
            className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink)] hover:bg-[var(--nola-surface-subtle)]"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleFitToContent}
            aria-label="Paskan semua elemen di layar"
            title="Paskan ke layar"
            className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink)] hover:bg-[var(--nola-surface-subtle)]"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset zoom dan posisi"
            title="Reset 100%"
            className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink)] hover:bg-[var(--nola-surface-subtle)]"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Inline Manual Element Editor Modal */}
      {editable && (
        <ElementEditorModal
          element={editingElement}
          onClose={() => setEditingElement(null)}
          onSave={handleSaveEditedElement}
        />
      )}
    </div>
  );
}
