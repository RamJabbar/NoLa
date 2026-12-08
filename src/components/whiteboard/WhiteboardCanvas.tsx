'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  BookPlus,
  FileText,
  GripVertical,
  Hand,
  Languages,
  List,
  Loader2,
  Maximize2,
  MousePointer2,
  Network,
  Pencil,
  RotateCcw,
  Table2,
  Trash2,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ElementEditorModal } from '@/components/whiteboard/ElementEditorModal';
import type { BoardElement, LanguageCode } from '@/types';

export interface WhiteboardCanvasProps {
  elements: BoardElement[];
  editable: boolean;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onChangeElements?: (next: BoardElement[]) => void;
  onTranslateElement?: (element: BoardElement, targetLang: LanguageCode) => void;
  onAddWordToDictionary?: (element: BoardElement) => void;
  translatingId?: string | null;
  heightClass?: string;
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
    defaultBg: '#fefce8',
    borderClass: 'border-amber-400',
    badgeClass: 'bg-amber-100 text-amber-900',
  },
  concept_map: {
    label: 'Peta Konsep',
    defaultBg: '#f0f9ff',
    borderClass: 'border-sky-400',
    badgeClass: 'bg-sky-100 text-sky-900',
  },
  list: {
    label: 'Kosakata / Daftar',
    defaultBg: '#f0fdf4',
    borderClass: 'border-emerald-400',
    badgeClass: 'bg-emerald-100 text-emerald-900',
  },
  table: {
    label: 'Tabel',
    defaultBg: '#ffffff',
    borderClass: 'border-teal-500',
    badgeClass: 'bg-teal-100 text-teal-900',
  },
  translation: {
    label: 'Terjemahan',
    defaultBg: '#f5f3ff',
    borderClass: 'border-violet-400',
    badgeClass: 'bg-violet-100 text-violet-900',
  },
  groups: {
    label: 'Kelompok',
    defaultBg: '#eff6ff',
    borderClass: 'border-blue-400',
    badgeClass: 'bg-blue-100 text-blue-900',
  },
};

const ARTICLE_BADGE: Record<string, string> = {
  der: 'bg-sky-100 text-sky-900 border-sky-300',
  die: 'bg-rose-100 text-rose-900 border-rose-300',
  das: 'bg-emerald-100 text-emerald-900 border-emerald-300',
};

const GROUP_CARD_STYLES = [
  'bg-sky-50 border-sky-300',
  'bg-amber-50 border-amber-300',
  'bg-emerald-50 border-emerald-300',
  'bg-violet-50 border-violet-300',
  'bg-rose-50 border-rose-300',
  'bg-teal-50 border-teal-300',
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
    case 'translation':
      return <Languages className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'groups':
      return <Users className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

function renderElementBody(el: BoardElement) {
  const c = el.content ?? {};

  switch (el.type) {
    case 'text': {
      const text = String(c.text ?? c.body ?? '');
      return (
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--nola-ink)] break-words">
          {text || 'Catatan kosong'}
        </p>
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

      return (
        <div className="space-y-2.5">
          {/* Center hub */}
          <div className="flex justify-center">
            <div className="rounded-xl bg-[var(--nola-primary)] px-4 py-2 text-center text-sm font-bold text-white shadow-sm">
              {center}
            </div>
          </div>

          {/* Visual SVG connector tree */}
          {nodes.length > 0 && (
            <svg
              viewBox="0 0 200 26"
              className="mx-auto block h-6 w-full max-w-[320px] text-sky-600"
              aria-hidden="true"
            >
              <line x1="100" y1="0" x2="100" y2="12" stroke="currentColor" strokeWidth="2" />
              {cols === 2 ? (
                <>
                  <line x1="45" y1="12" x2="155" y2="12" stroke="currentColor" strokeWidth="2" />
                  <line x1="45" y1="12" x2="45" y2="25" stroke="currentColor" strokeWidth="2" />
                  <line x1="155" y1="12" x2="155" y2="25" stroke="currentColor" strokeWidth="2" />
                  <circle cx="45" cy="24" r="2.5" fill="currentColor" />
                  <circle cx="155" cy="24" r="2.5" fill="currentColor" />
                </>
              ) : (
                <>
                  <line x1="100" y1="12" x2="100" y2="25" stroke="currentColor" strokeWidth="2" />
                  <circle cx="100" cy="24" r="2.5" fill="currentColor" />
                </>
              )}
            </svg>
          )}

          {/* Branch nodes */}
          <div
            className={`grid gap-2 ${cols === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}
          >
            {nodes.map((node) => (
              <div
                key={node.id}
                className="rounded-lg border border-sky-300 bg-white/95 p-2.5 shadow-2xs"
              >
                <p className="text-xs font-bold text-[var(--nola-ink)] leading-snug">
                  {node.label}
                </p>
                {node.description && (
                  <p className="mt-1 text-xs text-[var(--nola-ink-secondary)] leading-snug">
                    {node.description}
                  </p>
                )}
              </div>
            ))}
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

      const ListTag = ordered ? 'ol' : 'ul';

      return (
        <ListTag
          className={`space-y-2 text-sm text-[var(--nola-ink)] ${
            ordered ? 'list-decimal pl-5' : 'list-disc pl-5'
          }`}
        >
          {items.map((item, idx) => {
            const hasArticleInText =
              item.article &&
              item.text.toLowerCase().startsWith(`${item.article.toLowerCase()} `);
            const cleanWord = hasArticleInText
              ? item.text.slice((item.article?.length ?? 0) + 1)
              : item.text;

            return (
              <li key={idx} className="leading-snug">
                <div className="flex flex-wrap items-baseline gap-1.5">
                  {item.article && (
                    <span
                      className={`inline-block rounded border px-1.5 py-0.5 text-xs font-bold ${
                        ARTICLE_BADGE[item.article] ?? 'bg-stone-100 text-stone-900 border-stone-300'
                      }`}
                    >
                      {item.article}
                    </span>
                  )}
                  <span className="font-semibold text-[var(--nola-ink)]">{cleanWord}</span>
                  {item.translation && (
                    <span className="text-xs font-medium text-emerald-800">
                      — {item.translation}
                    </span>
                  )}
                </div>
                {item.example && (
                  <p className="mt-0.5 text-xs italic text-[var(--nola-ink-secondary)]">
                    &ldquo;{item.example}&rdquo;
                  </p>
                )}
              </li>
            );
          })}
        </ListTag>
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
        <div className="overflow-x-auto rounded-lg border border-[var(--nola-border)] bg-white">
          <table className="w-full border-collapse text-left text-xs">
            {headers.length > 0 && (
              <thead>
                <tr className="bg-[var(--nola-primary)] text-white">
                  {headers.map((h, ci) => (
                    <th key={ci} className="px-2.5 py-2 font-bold">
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
                      ? 'bg-white border-t border-[var(--nola-border)]'
                      : 'bg-[var(--nola-surface-subtle)] border-t border-[var(--nola-border)]'
                  }
                >
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2.5 py-2 text-[var(--nola-ink)]">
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
            <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-bold text-violet-900">
              <span>{sourceLang || 'AUTO'}</span>
              <span aria-hidden="true">→</span>
              <span>{targetLang || 'DE'}</span>
            </div>
          )}

          {sourceText && (
            <div className="rounded-lg border border-violet-200 bg-white/80 px-3 py-2 text-xs text-[var(--nola-ink-secondary)]">
              {sourceText}
            </div>
          )}

          <div className="rounded-lg border border-violet-300 bg-white px-3 py-2.5 text-sm font-semibold leading-relaxed text-[var(--nola-ink)]">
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
  translatingId = null,
  heightClass = 'h-[62vh] min-h-[420px]',
}: WhiteboardCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const selectedId =
    controlledSelectedId !== undefined ? controlledSelectedId : internalSelectedId;

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [interactionMode, setInteractionMode] = useState<'select' | 'pan'>(
    editable ? 'select' : 'pan'
  );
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
    setInteractionMode(editable ? 'select' : 'pan');
  }, [editable]);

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
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = { distance: Math.max(10, dist), zoom };
      return;
    }

    // Start pan if dragging empty background or in pan mode
    const target = e.target as HTMLElement;
    const isCardClick = Boolean(target.closest('[data-board-card="true"]'));

    if (!isCardClick || interactionMode === 'pan' || !editable) {
      if (!isCardClick) {
        selectElement(null);
      }
      e.currentTarget.setPointerCapture(e.pointerId);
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

    // Active card drag
    if (dragGestureRef.current && dragGestureRef.current.pointerId === e.pointerId) {
      const dx = (e.clientX - dragGestureRef.current.startClientX) / zoom;
      const dy = (e.clientY - dragGestureRef.current.startClientY) / zoom;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        dragGestureRef.current.moved = true;
      }
      setDraggingState({
        id: dragGestureRef.current.elementId,
        x: Math.round(dragGestureRef.current.originX + dx),
        y: Math.round(dragGestureRef.current.originY + dy),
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

    if (dragGestureRef.current && dragGestureRef.current.pointerId === e.pointerId) {
      const drag = dragGestureRef.current;
      dragGestureRef.current = null;

      if (drag.moved && draggingState && onChangeElements) {
        const now = new Date().toISOString();
        onChangeElements(
          elements.map((el) =>
            el.id === drag.elementId
              ? { ...el, x: draggingState.x, y: draggingState.y, updatedAt: now }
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

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom((z) => clampZoom(z + delta));
    } else {
      // Smooth two-finger trackpad pan
      setPan((prev) => ({
        x: prev.x - e.deltaX,
        y: prev.y - e.deltaY,
      }));
    }
  };

  const handleCardDragStart = (
    e: ReactPointerEvent<HTMLButtonElement>,
    el: BoardElement
  ) => {
    if (!editable || interactionMode === 'pan') return;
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

  return (
    <div className="relative w-full">
      <div
        ref={containerRef}
        role="region"
        aria-label="Kanvas Papan Tulis Pintar NoLa"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={finishPointerInteraction}
        onPointerCancel={finishPointerInteraction}
        onWheel={handleWheel}
        className={`relative w-full overflow-hidden rounded-2xl border border-[var(--nola-border)] board-grid-bg select-none touch-none ${heightClass} ${
          interactionMode === 'pan' || !editable ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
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
                className={`absolute rounded-2xl border-2 p-3.5 shadow-sm transition-shadow select-text ${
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

                    {/* Edit / Add to Dictionary / Delete */}
                    <div className="flex items-center gap-1 ml-auto">
                      {onAddWordToDictionary && (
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

                {/* Card Header */}
                <div className="mb-2.5 flex items-start justify-between gap-2 border-b border-black/10 pb-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {editable && (
                      <button
                        type="button"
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
                          {el.title}
                        </h3>
                      )}
                    </div>
                  </div>

                  {el.language && (
                    <span className="shrink-0 rounded-md bg-[var(--nola-ink)] px-2 py-0.5 text-[11px] font-bold uppercase text-white">
                      {el.language}
                    </span>
                  )}
                </div>

                {/* Card Body */}
                <div
                  onDoubleClick={() => {
                    if (editable) setEditingElement(el);
                  }}
                >
                  {renderElementBody(el)}
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom-Right Mobile-Friendly Zoom & Pan Controls */}
        <div
          className="no-print absolute bottom-3 right-3 z-30 flex items-center gap-1 rounded-xl border border-[var(--nola-border-strong)] bg-white/95 p-1 shadow-md backdrop-blur-xs"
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
