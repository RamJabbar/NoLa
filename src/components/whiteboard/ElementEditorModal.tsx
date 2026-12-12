'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type {
  BoardElement,
  LanguageCode,
  SentencePartRole,
} from '@/types';
import { SENTENCE_ROLE_LABELS } from '@/lib/ai/language-elements';

const COLOR_SWATCHES = [
  { hex: '#fff0e5', label: 'Oranye Hangat' },
  { hex: '#e0ecff', label: 'Biru Kobalt' },
  { hex: '#fee2e2', label: 'Merah Koral' },
  { hex: '#e0f2fe', label: 'Biru Langit' },
  { hex: '#ffedd5', label: 'Persik Lembut' },
  { hex: '#ffffff', label: 'Putih Bersih' },
];

interface EditableConceptNode {
  id: string;
  label: string;
  description: string;
}

interface EditableListItem {
  text: string;
  article: '' | 'der' | 'die' | 'das';
  translation: string;
  example: string;
}

interface EditableGroup {
  groupNumber: number;
  name: string;
  membersText: string;
}

interface EditableVocabCard {
  word: string;
  article: '' | 'der' | 'die' | 'das';
  meaningId: string;
  example: string;
  meaningEn?: string;
  exampleTranslation?: string;
  source?: string;
}

interface EditableSentencePart {
  text: string;
  role: SentencePartRole;
  label: string;
}

interface EditableOrderHighlight {
  aspect: string;
  leftText: string;
  rightText: string;
  note: string;
}

export interface ElementEditorModalProps {
  element: BoardElement | null;
  onClose: () => void;
  onSave: (updated: BoardElement) => void;
}

function parseNodes(content: Record<string, unknown>): EditableConceptNode[] {
  const raw = Array.isArray(content.nodes) ? content.nodes : [];
  if (raw.length === 0) {
    return [{ id: 'n1', label: '', description: '' }];
  }
  return raw.map((n, idx) => {
    if (typeof n === 'string') {
      return { id: `n-${idx + 1}`, label: n, description: '' };
    }
    const obj = (n ?? {}) as Record<string, unknown>;
    return {
      id: typeof obj.id === 'string' && obj.id ? obj.id : `n-${idx + 1}`,
      label: typeof obj.label === 'string' ? obj.label : '',
      description: typeof obj.description === 'string' ? obj.description : '',
    };
  });
}

function parseListItems(content: Record<string, unknown>): EditableListItem[] {
  const raw = Array.isArray(content.items) ? content.items : [];
  if (raw.length === 0) {
    return [{ text: '', article: '', translation: '', example: '' }];
  }
  return raw.map((it) => {
    if (typeof it === 'string') {
      return { text: it, article: '', translation: '', example: '' };
    }
    const obj = (it ?? {}) as Record<string, unknown>;
    const art = obj.article === 'der' || obj.article === 'die' || obj.article === 'das'
      ? obj.article
      : '';
    return {
      text: typeof obj.text === 'string' ? obj.text : String(obj.word ?? ''),
      article: art,
      translation: typeof obj.translation === 'string' ? obj.translation : '',
      example: typeof obj.example === 'string' ? obj.example : '',
    };
  });
}

function parseTableData(content: Record<string, unknown>): {
  headers: string[];
  rows: string[][];
} {
  const headers = Array.isArray(content.headers)
    ? content.headers.map((h) => String(h ?? ''))
    : ['Kolom 1', 'Kolom 2'];
  const rawRows = Array.isArray(content.rows)
    ? content.rows
        .filter((r) => Array.isArray(r))
        .map((r) => (r as unknown[]).map((c) => String(c ?? '')))
    : [['', '']];
  const colCount = Math.max(1, headers.length);
  const normalizedRows = rawRows.map((row) =>
    Array.from({ length: colCount }, (_, ci) => row[ci] ?? '')
  );
  return {
    headers: headers.length > 0 ? headers : ['Kolom 1'],
    rows: normalizedRows.length > 0 ? normalizedRows : [Array(colCount).fill('')],
  };
}

function parseGroups(content: Record<string, unknown>): EditableGroup[] {
  const raw = Array.isArray(content.groups) ? content.groups : [];
  if (raw.length === 0) {
    return [{ groupNumber: 1, name: 'Kelompok 1', membersText: '' }];
  }
  return raw.map((g, idx) => {
    const obj = (g ?? {}) as Record<string, unknown>;
    const members = Array.isArray(obj.members)
      ? obj.members
          .map((m) => {
            if (typeof m === 'string') return m;
            if (m && typeof m === 'object') {
              return String((m as Record<string, unknown>).nickname ?? '');
            }
            return '';
          })
          .filter(Boolean)
      : [];
    return {
      groupNumber: typeof obj.groupNumber === 'number' ? obj.groupNumber : idx + 1,
      name: typeof obj.name === 'string' && obj.name ? obj.name : `Kelompok ${idx + 1}`,
      membersText: members.join(', '),
    };
  });
}

export function ElementEditorModal({
  element,
  onClose,
  onSave,
}: ElementEditorModalProps) {
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState<LanguageCode>('id');
  const [color, setColor] = useState('#fff0e5');

  // Type-specific editor states
  const [textBody, setTextBody] = useState('');
  const [centerTopic, setCenterTopic] = useState('');
  const [nodes, setNodes] = useState<EditableConceptNode[]>([]);
  const [ordered, setOrdered] = useState(false);
  const [listItems, setListItems] = useState<EditableListItem[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [sourceLang, setSourceLang] = useState<LanguageCode>('id');
  const [targetLang, setTargetLang] = useState<LanguageCode>('de');
  const [sourceText, setSourceText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [groups, setGroups] = useState<EditableGroup[]>([]);
  // 5.1a Language Element states
  const [vocabCards, setVocabCards] = useState<EditableVocabCard[]>([]);
  const [analysisSentence, setAnalysisSentence] = useState('');
  const [analysisParts, setAnalysisParts] = useState<EditableSentencePart[]>([]);
  const [grammarNote, setGrammarNote] = useState('');
  const [compareLeftLang, setCompareLeftLang] = useState<LanguageCode>('id');
  const [compareRightLang, setCompareRightLang] = useState<LanguageCode>('de');
  const [compareLeftSentence, setCompareLeftSentence] = useState('');
  const [compareRightSentence, setCompareRightSentence] = useState('');
  const [compareHighlights, setCompareHighlights] = useState<EditableOrderHighlight[]>([]);
  const [compareSummary, setCompareSummary] = useState('');

  useEffect(() => {
    if (!element) return;
    setTitle(element.title ?? '');
    setLanguage(element.language ?? 'id');
    setColor(element.color ?? '#ffffff');

    const c = element.content ?? {};
    if (element.type === 'text') {
      setTextBody(String(c.text ?? c.body ?? ''));
    } else if (element.type === 'concept_map') {
      setCenterTopic(String(c.center ?? ''));
      setNodes(parseNodes(c));
    } else if (element.type === 'list') {
      setOrdered(Boolean(c.ordered));
      setListItems(parseListItems(c));
    } else if (element.type === 'table') {
      const tbl = parseTableData(c);
      setHeaders(tbl.headers);
      setRows(tbl.rows);
    } else if (element.type === 'translation') {
      setSourceLang(
        c.sourceLanguage === 'en' || c.sourceLanguage === 'de' ? c.sourceLanguage : 'id'
      );
      setTargetLang(
        c.targetLanguage === 'id' || c.targetLanguage === 'en' ? c.targetLanguage : 'de'
      );
      setSourceText(String(c.sourceText ?? c.originalText ?? ''));
      setTranslatedText(String(c.translatedText ?? c.text ?? ''));
    } else if (element.type === 'groups') {
      setGroups(parseGroups(c));
    } else if (element.type === 'vocab_card') {
      const raw = Array.isArray(c.items) ? c.items : [];
      const parsed: EditableVocabCard[] = raw
        .filter((it) => it && typeof it === 'object')
        .map((it) => {
          const obj = it as Record<string, unknown>;
          return {
            word: String(obj.word ?? obj.text ?? ''),
            article:
              obj.article === 'der' || obj.article === 'die' || obj.article === 'das'
                ? obj.article
                : '',
            meaningId: String(obj.meaningId ?? obj.translation ?? ''),
            example: String(obj.example ?? ''),
            ...(typeof obj.meaningEn === 'string' && obj.meaningEn
              ? { meaningEn: obj.meaningEn }
              : {}),
            ...(typeof obj.exampleTranslation === 'string' && obj.exampleTranslation
              ? { exampleTranslation: obj.exampleTranslation }
              : {}),
            ...(typeof obj.source === 'string' && obj.source ? { source: obj.source } : {}),
          };
        });
      setVocabCards(
        parsed.length > 0
          ? parsed
          : [{ word: '', article: '', meaningId: '', example: '' }]
      );
    } else if (element.type === 'sentence_analysis') {
      setAnalysisSentence(String(c.sentence ?? ''));
      setGrammarNote(String(c.grammarNote ?? ''));
      const rawParts = Array.isArray(c.parts) ? c.parts : [];
      const elLang: LanguageCode = element.language ?? 'id';
      const parsedParts: EditableSentencePart[] = rawParts
        .filter((p) => p && typeof p === 'object')
        .map((p) => {
          const o = p as Record<string, unknown>;
          const role: SentencePartRole =
            o.role === 'subject' || o.role === 'verb' || o.role === 'object' || o.role === 'adverbial'
              ? o.role
              : 'subject';
          return {
            text: String(o.text ?? ''),
            role,
            label: String(o.label ?? SENTENCE_ROLE_LABELS[elLang][role]),
          };
        });
      setAnalysisParts(
        parsedParts.length > 0
          ? parsedParts
          : [{ text: '', role: 'subject', label: SENTENCE_ROLE_LABELS[elLang].subject }]
      );
    } else if (element.type === 'language_compare') {
      setCompareLeftLang(
        c.leftLanguage === 'en' || c.leftLanguage === 'de' ? c.leftLanguage : 'id'
      );
      setCompareRightLang(
        c.rightLanguage === 'id' || c.rightLanguage === 'en' ? c.rightLanguage : 'de'
      );
      setCompareLeftSentence(String(c.leftSentence ?? ''));
      setCompareRightSentence(String(c.rightSentence ?? ''));
      setCompareSummary(String(c.summaryNote ?? ''));
      const rawH = Array.isArray(c.orderHighlights) ? c.orderHighlights : [];
      const parsedH: EditableOrderHighlight[] = rawH
        .filter((h) => h && typeof h === 'object')
        .map((h) => {
          const o = h as Record<string, unknown>;
          return {
            aspect: String(o.aspect ?? ''),
            leftText: String(o.leftText ?? ''),
            rightText: String(o.rightText ?? ''),
            note: String(o.note ?? ''),
          };
        });
      setCompareHighlights(
        parsedH.length > 0
          ? parsedH
          : [{ aspect: 'Urutan Kata', leftText: '', rightText: '', note: '' }]
      );
    }
  }, [element]);

  useEffect(() => {
    if (!element) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [element, onClose]);

  if (!element) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    let nextContent: Record<string, unknown> = { ...element.content };

    switch (element.type) {
      case 'text':
        nextContent = { ...nextContent, text: textBody };
        break;
      case 'concept_map':
        nextContent = {
          center: centerTopic.trim() || 'Topik Utama',
          nodes: nodes
            .filter((n) => n.label.trim().length > 0)
            .map((n, i) => ({
              id: n.id || `n-${i + 1}`,
              label: n.label.trim(),
              ...(n.description.trim() ? { description: n.description.trim() } : {}),
            })),
        };
        break;
      case 'list':
        nextContent = {
          ...nextContent,
          ordered,
          items: listItems
            .filter((it) => it.text.trim().length > 0)
            .map((it) => ({
              text: it.text.trim(),
              ...(it.article ? { article: it.article } : {}),
              ...(it.translation.trim() ? { translation: it.translation.trim() } : {}),
              ...(it.example.trim() ? { example: it.example.trim() } : {}),
            })),
        };
        break;
      case 'table':
        nextContent = {
          headers: headers.map((h) => h.trim()),
          rows: rows.map((r) => r.map((cell) => cell.trim())),
        };
        break;
      case 'translation':
        nextContent = {
          ...nextContent,
          sourceLanguage: sourceLang,
          targetLanguage: targetLang,
          sourceText: sourceText.trim(),
          translatedText: translatedText.trim(),
        };
        break;
      case 'groups':
        nextContent = {
          ...nextContent,
          groups: groups
            .filter((g) => g.name.trim().length > 0)
            .map((g, idx) => ({
              groupNumber: idx + 1,
              name: g.name.trim(),
              members: g.membersText
                .split(',')
                .map((m) => m.trim())
                .filter(Boolean)
                .map((nickname, mIdx) => ({
                  studentId: `m-${idx}-${mIdx}`,
                  nickname,
                })),
            })),
        };
        break;
      case 'vocab_card':
        nextContent = {
          ...nextContent,
          items: vocabCards
            .filter((v) => v.word.trim().length > 0)
            .map((v) => ({
              word: v.word.trim(),
              ...(v.article ? { article: v.article } : {}),
              meaningId: v.meaningId.trim(),
              ...(v.meaningEn ? { meaningEn: v.meaningEn } : {}),
              example: v.example.trim(),
              ...(v.exampleTranslation ? { exampleTranslation: v.exampleTranslation } : {}),
              source: v.source || 'manual',
            })),
        };
        break;
      case 'sentence_analysis':
        nextContent = {
          ...nextContent,
          sentence: analysisSentence.trim(),
          parts: analysisParts
            .filter((p) => p.text.trim().length > 0)
            .map((p) => ({
              text: p.text.trim(),
              role: p.role,
              label: p.label.trim() || SENTENCE_ROLE_LABELS[language][p.role],
            })),
          grammarNote: grammarNote.trim(),
        };
        break;
      case 'language_compare':
        nextContent = {
          ...nextContent,
          leftLanguage: compareLeftLang,
          rightLanguage: compareRightLang,
          leftSentence: compareLeftSentence.trim(),
          rightSentence: compareRightSentence.trim(),
          orderHighlights: compareHighlights
            .filter((h) => h.aspect.trim() || h.note.trim())
            .map((h) => ({
              aspect: h.aspect.trim(),
              leftText: h.leftText.trim(),
              rightText: h.rightText.trim(),
              note: h.note.trim(),
            })),
          summaryNote: compareSummary.trim(),
        };
        break;
    }

    onSave({
      ...element,
      title: title.trim() || undefined,
      language,
      color,
      content: nextContent,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="element-editor-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--nola-surface)] border border-[var(--nola-border)] shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--nola-border)] bg-[var(--nola-surface)] px-5 py-3.5">
          <h2 id="element-editor-title" className="text-lg font-bold text-[var(--nola-ink)]">
            Edit Elemen Papan
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup editor"
            className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface-subtle)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Common Title + Language + Color */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="el-title"
                className="block text-sm font-semibold text-[var(--nola-ink)] mb-1"
              >
                Judul Kartu
              </label>
              <input
                id="el-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Judul elemen..."
                className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-white px-3 py-2 text-sm text-[var(--nola-ink)]"
              />
            </div>

            <div>
              <label
                htmlFor="el-lang"
                className="block text-sm font-semibold text-[var(--nola-ink)] mb-1"
              >
                Bahasa
              </label>
              <select
                id="el-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-white px-3 py-2 text-sm text-[var(--nola-ink)]"
              >
                <option value="id">Indonesia (ID)</option>
                <option value="en">English (EN)</option>
                <option value="de">Deutsch (DE)</option>
              </select>
            </div>
          </div>

          <div>
            <span className="block text-sm font-semibold text-[var(--nola-ink)] mb-1.5">
              Warna Kartu
            </span>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => setColor(swatch.hex)}
                  aria-label={swatch.label}
                  title={swatch.label}
                  style={{ backgroundColor: swatch.hex }}
                  className={`h-8 w-8 rounded-full border-2 transition-transform ${
                    color === swatch.hex
                      ? 'border-[var(--nola-primary)] scale-110 ring-2 ring-[var(--nola-primary-soft)]'
                      : 'border-[var(--nola-border-strong)]'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Type-Specific Editors */}
          {element.type === 'text' && (
            <div>
              <label
                htmlFor="el-text-body"
                className="block text-sm font-semibold text-[var(--nola-ink)] mb-1"
              >
                Isi Catatan
              </label>
              <textarea
                id="el-text-body"
                rows={5}
                value={textBody}
                onChange={(e) => setTextBody(e.target.value)}
                className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-white px-3 py-2 text-sm text-[var(--nola-ink)]"
              />
            </div>
          )}

          {element.type === 'concept_map' && (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="el-cm-center"
                  className="block text-sm font-semibold text-[var(--nola-ink)] mb-1"
                >
                  Konsep Pusat
                </label>
                <input
                  id="el-cm-center"
                  type="text"
                  value={centerTopic}
                  onChange={(e) => setCenterTopic(e.target.value)}
                  className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-white px-3 py-2 text-sm text-[var(--nola-ink)]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[var(--nola-ink)]">
                    Cabang Konsep
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setNodes((prev) => [
                        ...prev,
                        { id: `n-${Date.now()}`, label: '', description: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--nola-primary-ink)]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Tambah Cabang
                  </button>
                </div>

                {nodes.map((node, idx) => (
                  <div
                    key={node.id}
                    className="rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-2.5 space-y-2"
                  >
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={node.label}
                        placeholder={`Label cabang ${idx + 1}`}
                        onChange={(e) =>
                          setNodes((prev) =>
                            prev.map((n, i) =>
                              i === idx ? { ...n, label: e.target.value } : n
                            )
                          )
                        }
                        className="flex-1 rounded-md border border-[var(--nola-border-strong)] bg-white px-2.5 py-1.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setNodes((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Hapus cabang"
                        className="rounded-md p-1.5 text-[var(--nola-danger)] hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={node.description}
                      placeholder="Penjelasan singkat (opsional)"
                      onChange={(e) =>
                        setNodes((prev) =>
                          prev.map((n, i) =>
                            i === idx ? { ...n, description: e.target.value } : n
                          )
                        )
                      }
                      className="w-full rounded-md border border-[var(--nola-border)] bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {element.type === 'list' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-sm font-medium text-[var(--nola-ink)]">
                  <input
                    type="checkbox"
                    checked={ordered}
                    onChange={(e) => setOrdered(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--nola-border-strong)]"
                  />
                  Gunakan daftar bernomor (1, 2, 3)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setListItems((prev) => [
                      ...prev,
                      { text: '', article: '', translation: '', example: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--nola-primary-ink)]"
                >
                  <Plus className="h-3.5 w-3.5" /> Tambah Item
                </button>
              </div>

              <div className="space-y-2">
                {listItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-2.5 space-y-2"
                  >
                    <div className="flex gap-2">
                      <select
                        value={item.article}
                        aria-label="Artikel Jerman opsional"
                        onChange={(e) =>
                          setListItems((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? {
                                    ...it,
                                    article: e.target.value as EditableListItem['article'],
                                  }
                                : it
                            )
                          )
                        }
                        className="w-20 rounded-md border border-[var(--nola-border-strong)] bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="">—</option>
                        <option value="der">der</option>
                        <option value="die">die</option>
                        <option value="das">das</option>
                      </select>
                      <input
                        type="text"
                        value={item.text}
                        placeholder="Kata / poin utama"
                        onChange={(e) =>
                          setListItems((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, text: e.target.value } : it
                            )
                          )
                        }
                        className="flex-1 rounded-md border border-[var(--nola-border-strong)] bg-white px-2.5 py-1.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setListItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Hapus item"
                        className="rounded-md p-1.5 text-[var(--nola-danger)] hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={item.translation}
                        placeholder="Arti / terjemahan (opsional)"
                        onChange={(e) =>
                          setListItems((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, translation: e.target.value } : it
                            )
                          )
                        }
                        className="rounded-md border border-[var(--nola-border)] bg-white px-2.5 py-1 text-xs"
                      />
                      <input
                        type="text"
                        value={item.example}
                        placeholder="Contoh kalimat (opsional)"
                        onChange={(e) =>
                          setListItems((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, example: e.target.value } : it
                            )
                          )
                        }
                        className="rounded-md border border-[var(--nola-border)] bg-white px-2.5 py-1 text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {element.type === 'table' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--nola-ink)]">
                  Kolom &amp; Baris Tabel
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setHeaders((prev) => [...prev, `Kolom ${prev.length + 1}`]);
                      setRows((prev) => prev.map((r) => [...r, '']));
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-surface-subtle)] border border-[var(--nola-border)] px-2.5 py-1 text-xs font-semibold text-[var(--nola-ink)]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Kolom
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRows((prev) => [...prev, Array(headers.length).fill('')])
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--nola-primary-ink)]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Baris
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--nola-border)]">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[var(--nola-surface-subtle)]">
                      {headers.map((h, ci) => (
                        <th key={ci} className="p-1.5 border-b border-[var(--nola-border)]">
                          <input
                            type="text"
                            value={h}
                            onChange={(e) =>
                              setHeaders((prev) =>
                                prev.map((val, idx) => (idx === ci ? e.target.value : val))
                              )
                            }
                            className="w-full min-w-[90px] rounded border border-[var(--nola-border-strong)] bg-white px-2 py-1 font-semibold"
                          />
                        </th>
                      ))}
                      <th className="w-8 border-b border-[var(--nola-border)]" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, ri) => (
                      <tr key={ri} className="border-b border-[var(--nola-border)] last:border-b-0">
                        {row.map((cell, ci) => (
                          <td key={ci} className="p-1.5">
                            <input
                              type="text"
                              value={cell}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((r, rIdx) =>
                                    rIdx === ri
                                      ? r.map((c, cIdx) => (cIdx === ci ? e.target.value : c))
                                      : r
                                  )
                                )
                              }
                              className="w-full min-w-[90px] rounded border border-[var(--nola-border)] bg-white px-2 py-1"
                            />
                          </td>
                        ))}
                        <td className="p-1 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setRows((prev) => prev.filter((_, idx) => idx !== ri))
                            }
                            aria-label="Hapus baris"
                            className="rounded p-1 text-[var(--nola-danger)] hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {element.type === 'translation' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--nola-ink)] mb-1">
                    Bahasa Asal
                  </label>
                  <select
                    value={sourceLang}
                    onChange={(e) => setSourceLang(e.target.value as LanguageCode)}
                    className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-white px-2.5 py-2 text-sm"
                  >
                    <option value="id">Indonesia (ID)</option>
                    <option value="en">English (EN)</option>
                    <option value="de">Deutsch (DE)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--nola-ink)] mb-1">
                    Bahasa Tujuan
                  </label>
                  <select
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value as LanguageCode)}
                    className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-white px-2.5 py-2 text-sm"
                  >
                    <option value="id">Indonesia (ID)</option>
                    <option value="en">English (EN)</option>
                    <option value="de">Deutsch (DE)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--nola-ink)] mb-1">
                  Teks Asli
                </label>
                <textarea
                  rows={2}
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--nola-ink)] mb-1">
                  Hasil Terjemahan (mendukung ä, ö, ü, ß)
                </label>
                <textarea
                  rows={3}
                  value={translatedText}
                  onChange={(e) => setTranslatedText(e.target.value)}
                  className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          {element.type === 'groups' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[var(--nola-ink)]">
                  Daftar Kelompok
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setGroups((prev) => [
                      ...prev,
                      {
                        groupNumber: prev.length + 1,
                        name: `Kelompok ${prev.length + 1}`,
                        membersText: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--nola-primary-ink)]"
                >
                  <Plus className="h-3.5 w-3.5" /> Tambah Kelompok
                </button>
              </div>
              {groups.map((grp, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-2.5 space-y-2"
                >
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={grp.name}
                      onChange={(e) =>
                        setGroups((prev) =>
                          prev.map((g, i) =>
                            i === idx ? { ...g, name: e.target.value } : g
                          )
                        )
                      }
                      className="flex-1 rounded-md border border-[var(--nola-border-strong)] bg-white px-2.5 py-1.5 text-sm font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setGroups((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Hapus kelompok"
                      className="rounded-md p-1.5 text-[var(--nola-danger)] hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={grp.membersText}
                    placeholder="Nama anggota dipisahkan koma (contoh: Raka, Alya)"
                    onChange={(e) =>
                      setGroups((prev) =>
                        prev.map((g, i) =>
                          i === idx ? { ...g, membersText: e.target.value } : g
                        )
                      )
                    }
                    className="w-full rounded-md border border-[var(--nola-border)] bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              ))}
            </div>
          )}

          {/* 5.1a Elemen 1: Vocab Card Editor */}
          {element.type === 'vocab_card' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[var(--nola-ink)]">
                  Daftar Kartu Kosakata
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setVocabCards((prev) => [
                      ...prev,
                      { word: '', article: '', meaningId: '', example: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--nola-primary-ink)]"
                >
                  <Plus className="h-3.5 w-3.5" /> Tambah Kartu
                </button>
              </div>
              {vocabCards.map((card, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-2.5 space-y-2"
                >
                  <div className="flex gap-2">
                    <select
                      aria-label="Artikel Jerman"
                      value={card.article}
                      onChange={(e) =>
                        setVocabCards((prev) =>
                          prev.map((c, i) =>
                            i === idx
                              ? { ...c, article: e.target.value as EditableVocabCard['article'] }
                              : c
                          )
                        )
                      }
                      className="w-24 rounded-md border border-[var(--nola-border-strong)] bg-white px-2 py-1.5 text-xs font-bold"
                    >
                      <option value="">Artikel</option>
                      <option value="der">der</option>
                      <option value="die">die</option>
                      <option value="das">das</option>
                    </select>
                    <input
                      type="text"
                      value={card.word}
                      placeholder="Kata (misal: Apfel, Käse)"
                      onChange={(e) =>
                        setVocabCards((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, word: e.target.value } : c))
                        )
                      }
                      className="flex-1 rounded-md border border-[var(--nola-border-strong)] bg-white px-2.5 py-1.5 text-sm font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => setVocabCards((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Hapus kartu"
                      className="rounded-md p-1.5 text-[var(--nola-danger)] hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={card.meaningId}
                    placeholder="Arti dalam Bahasa Indonesia"
                    onChange={(e) =>
                      setVocabCards((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, meaningId: e.target.value } : c))
                      )
                    }
                    className="w-full rounded-md border border-[var(--nola-border)] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={card.example}
                    placeholder="Contoh kalimat"
                    onChange={(e) =>
                      setVocabCards((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, example: e.target.value } : c))
                      )
                    }
                    className="w-full rounded-md border border-[var(--nola-border)] bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              ))}
            </div>
          )}

          {/* 5.1a Elemen 2: Sentence Analysis Editor */}
          {element.type === 'sentence_analysis' && (
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-semibold text-[var(--nola-ink)] mb-1">
                  Kalimat Utuh
                </label>
                <input
                  type="text"
                  value={analysisSentence}
                  onChange={(e) => setAnalysisSentence(e.target.value)}
                  placeholder="Contoh: Adik membaca buku di perpustakaan"
                  className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-white px-3 py-2 text-sm"
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[var(--nola-ink)]">
                  Bagian Kalimat
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setAnalysisParts((prev) => [
                      ...prev,
                      {
                        text: '',
                        role: 'object',
                        label: SENTENCE_ROLE_LABELS[language].object,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--nola-primary-ink)]"
                >
                  <Plus className="h-3.5 w-3.5" /> Tambah Bagian
                </button>
              </div>

              {analysisParts.map((part, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap gap-2 rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-2"
                >
                  <select
                    aria-label="Peran tata bahasa"
                    value={part.role}
                    onChange={(e) => {
                      const nextRole = e.target.value as SentencePartRole;
                      setAnalysisParts((prev) =>
                        prev.map((p, i) =>
                          i === idx
                            ? {
                                ...p,
                                role: nextRole,
                                label: SENTENCE_ROLE_LABELS[language][nextRole],
                              }
                            : p
                        )
                      );
                    }}
                    className="rounded-md border border-[var(--nola-border-strong)] bg-white px-2 py-1.5 text-xs font-bold"
                  >
                    <option value="subject">{SENTENCE_ROLE_LABELS[language].subject}</option>
                    <option value="verb">{SENTENCE_ROLE_LABELS[language].verb}</option>
                    <option value="object">{SENTENCE_ROLE_LABELS[language].object}</option>
                    <option value="adverbial">{SENTENCE_ROLE_LABELS[language].adverbial}</option>
                  </select>
                  <input
                    type="text"
                    value={part.text}
                    placeholder="Frasa / kata"
                    onChange={(e) =>
                      setAnalysisParts((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, text: e.target.value } : p))
                      )
                    }
                    className="flex-1 min-w-[140px] rounded-md border border-[var(--nola-border-strong)] bg-white px-2.5 py-1.5 text-xs font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => setAnalysisParts((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Hapus bagian"
                    className="rounded-md p-1.5 text-[var(--nola-danger)] hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}

              <div>
                <label className="block text-sm font-semibold text-[var(--nola-ink)] mb-1">
                  Catatan Tata Bahasa
                </label>
                <input
                  type="text"
                  value={grammarNote}
                  onChange={(e) => setGrammarNote(e.target.value)}
                  placeholder="Contoh: Kata kerja Jerman selalu di posisi ke-2 (V2)"
                  className="w-full rounded-lg border border-[var(--nola-border)] bg-white px-3 py-1.5 text-xs"
                />
              </div>
            </div>
          )}

          {/* 5.1a Elemen 3: Language Compare Editor */}
          {element.type === 'language_compare' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-[var(--nola-ink)]">
                    Kolom Kiri (Bahasa)
                  </label>
                  <select
                    value={compareLeftLang}
                    onChange={(e) => setCompareLeftLang(e.target.value as LanguageCode)}
                    className="w-full rounded-md border border-[var(--nola-border-strong)] bg-white px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="id">Indonesia (ID)</option>
                    <option value="en">English (EN)</option>
                    <option value="de">Deutsch (DE)</option>
                  </select>
                  <textarea
                    rows={2}
                    value={compareLeftSentence}
                    onChange={(e) => setCompareLeftSentence(e.target.value)}
                    placeholder="Kalimat bahasa kiri..."
                    className="w-full rounded-md border border-[var(--nola-border-strong)] bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-[var(--nola-ink)]">
                    Kolom Kanan (Bahasa)
                  </label>
                  <select
                    value={compareRightLang}
                    onChange={(e) => setCompareRightLang(e.target.value as LanguageCode)}
                    className="w-full rounded-md border border-[var(--nola-border-strong)] bg-white px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="id">Indonesia (ID)</option>
                    <option value="en">English (EN)</option>
                    <option value="de">Deutsch (DE)</option>
                  </select>
                  <textarea
                    rows={2}
                    value={compareRightSentence}
                    onChange={(e) => setCompareRightSentence(e.target.value)}
                    placeholder="Kalimat bahasa kanan..."
                    className="w-full rounded-md border border-[var(--nola-border-strong)] bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--nola-ink)]">
                    Penanda Perbedaan Urutan Kata
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCompareHighlights((prev) => [
                        ...prev,
                        { aspect: '', leftText: '', rightText: '', note: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-primary-soft)] px-2 py-1 text-xs font-semibold text-[var(--nola-primary-ink)]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Tambah Catatan
                  </button>
                </div>
                {compareHighlights.map((h, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-2 space-y-1.5"
                  >
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={h.aspect}
                        placeholder="Aspek (misal: Posisi Kata Kerja V2)"
                        onChange={(e) =>
                          setCompareHighlights((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, aspect: e.target.value } : x))
                          )
                        }
                        className="flex-1 rounded border border-[var(--nola-border-strong)] bg-white px-2 py-1 text-xs font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCompareHighlights((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Hapus penanda"
                        className="rounded p-1 text-[var(--nola-danger)] hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={h.note}
                      placeholder="Penjelasan perbedaan urutan kata..."
                      onChange={(e) =>
                        setCompareHighlights((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x))
                        )
                      }
                      className="w-full rounded border border-[var(--nola-border)] bg-white px-2 py-1 text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Modal Actions */}
          <div className="flex justify-end gap-2 border-t border-[var(--nola-border)] pt-4">
            <button type="button" onClick={onClose} className="nola-btn-secondary">
              Batal
            </button>
            <button type="submit" className="nola-btn-primary">
              Simpan Perubahan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
