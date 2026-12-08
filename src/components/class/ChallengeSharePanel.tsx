'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Loader2, Send, Share2, X } from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import type { Difficulty, LanguageCode } from '@/types';

interface ChallengeOption {
  id: string;
  title: string;
  language: LanguageCode;
  difficulty: Difficulty;
}

interface ShareItem {
  id: string;
  challengeId: string;
  sourceTeacherName: string;
  targetClassName: string;
  targetClassCode: string;
  challengeTitle: string;
  challengeLanguage: LanguageCode;
  challengeDifficulty: Difficulty;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

interface ChallengeSharePanelProps {
  challenges: ChallengeOption[];
  onAccepted?: () => void;
}

export function ChallengeSharePanel({
  challenges,
  onAccepted,
}: ChallengeSharePanelProps) {
  const { messages } = useI18n();
  const [incoming, setIncoming] = useState<ShareItem[]>([]);
  const [outgoing, setOutgoing] = useState<ShareItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedChallengeId, setSelectedChallengeId] = useState('');
  const [targetClassCode, setTargetClassCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadShares = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/challenges/shares');
      if (res.ok) {
        const data = (await res.json()) as {
          incoming?: ShareItem[];
          outgoing?: ShareItem[];
        };
        setIncoming(data.incoming ?? []);
        setOutgoing(data.outgoing ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShares();
  }, [loadShares]);

  useEffect(() => {
    if (!selectedChallengeId && challenges.length > 0) {
      setSelectedChallengeId(challenges[0].id);
    }
  }, [challenges, selectedChallengeId]);

  async function handleSendShare(e: FormEvent) {
    e.preventDefault();
    if (!selectedChallengeId || !targetClassCode.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/challenges/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: selectedChallengeId,
          targetClassCode: targetClassCode.trim().toUpperCase(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.error || messages.common.error,
        });
      } else {
        setTargetClassCode('');
        setFeedback({
          type: 'success',
          text: messages.p2.sharePendingApproval,
        });
        await loadShares();
      }
    } catch {
      setFeedback({ type: 'error', text: messages.common.error });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecide(shareId: string, action: 'accept' | 'decline') {
    setDecidingId(shareId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/challenges/shares/${shareId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.error || messages.common.error,
        });
      } else {
        setFeedback({
          type: 'success',
          text:
            action === 'accept'
              ? messages.p2.shareApproved
              : messages.p2.shareDeclined,
        });
        await loadShares();
        if (action === 'accept') {
          onAccepted?.();
        }
      }
    } catch {
      setFeedback({ type: 'error', text: messages.common.error });
    } finally {
      setDecidingId(null);
    }
  }

  const pendingIncoming = incoming.filter((item) => item.status === 'pending');

  return (
    <section
      aria-labelledby="p2-share-challenges-heading"
      className="nola-card mt-8 p-5"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Share2 className="h-5 w-5 text-[var(--nola-primary)]" aria-hidden="true" />
          <h2
            id="p2-share-challenges-heading"
            className="text-base font-extrabold text-[var(--nola-ink)]"
          >
            {messages.p2.shareChallengeTitle}
          </h2>
          {pendingIncoming.length > 0 && (
            <span className="rounded-full bg-[var(--nola-accent-soft)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--nola-accent)]">
              {pendingIncoming.length}
            </span>
          )}
        </div>
        <p className="text-xs text-[var(--nola-ink-muted)]">
          {messages.p2.teacherApprovalRequired}
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
            feedback.type === 'error'
              ? 'border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] text-[var(--nola-danger)]'
              : 'border-[var(--nola-success)]/30 bg-[var(--nola-success-soft)] text-[var(--nola-success)]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form
        onSubmit={handleSendShare}
        className="grid gap-3 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-4 sm:grid-cols-[1fr_180px_auto]"
      >
        <div>
          <label
            htmlFor="share-challenge-select"
            className="mb-1 block text-xs font-bold text-[var(--nola-ink-secondary)]"
          >
            {messages.challenges.title}
          </label>
          <select
            id="share-challenge-select"
            value={selectedChallengeId}
            onChange={(e) => setSelectedChallengeId(e.target.value)}
            disabled={challenges.length === 0}
            className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-2 text-sm text-[var(--nola-ink)]"
          >
            {challenges.length === 0 ? (
              <option value="">{messages.common.noData}</option>
            ) : (
              challenges.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title} ({ch.language.toUpperCase()})
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label
            htmlFor="share-target-code"
            className="mb-1 block text-xs font-bold text-[var(--nola-ink-secondary)]"
          >
            {messages.p2.shareCodeLabel}
          </label>
          <input
            id="share-target-code"
            type="text"
            value={targetClassCode}
            onChange={(e) => setTargetClassCode(e.target.value.toUpperCase())}
            placeholder="NOLA26"
            maxLength={12}
            className="w-full rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-2 font-mono text-sm uppercase text-[var(--nola-ink)]"
          />
        </div>

        <div className="flex items-end">
          <button
            type="submit"
            disabled={submitting || !selectedChallengeId || !targetClassCode.trim()}
            className="touch-target inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--nola-primary)] px-4 py-2 text-sm font-bold text-white hover:bg-[var(--nola-primary-hover)] disabled:opacity-50 sm:w-auto"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{messages.p2.requestShare}</span>
          </button>
        </div>
      </form>

      {loading ? (
        <div className="mt-4 flex items-center gap-2 text-xs text-[var(--nola-ink-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>{messages.common.loading}</span>
        </div>
      ) : (
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-[var(--nola-ink-muted)]">
              {messages.p2.pendingSharesTitle} ({incoming.length})
            </h3>
            {incoming.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--nola-border)] p-3 text-xs text-[var(--nola-ink-muted)]">
                {messages.common.noData}
              </p>
            ) : (
              <ul className="space-y-2">
                {incoming.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[var(--nola-ink)]">
                        {item.challengeTitle}
                      </p>
                      <p className="text-xs text-[var(--nola-ink-muted)]">
                        {item.sourceTeacherName} → {item.targetClassName} ({item.targetClassCode})
                      </p>
                    </div>
                    {item.status === 'pending' ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={decidingId === item.id}
                          onClick={() => handleDecide(item.id, 'accept')}
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--nola-success)] px-2.5 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{messages.p2.approveShare}</span>
                        </button>
                        <button
                          type="button"
                          disabled={decidingId === item.id}
                          onClick={() => handleDecide(item.id, 'decline')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-2.5 py-1.5 text-xs font-bold text-[var(--nola-danger)] hover:bg-[var(--nola-danger-soft)] disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{messages.p2.declineShare}</span>
                        </button>
                      </div>
                    ) : (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          item.status === 'accepted'
                            ? 'bg-[var(--nola-success-soft)] text-[var(--nola-success)]'
                            : 'bg-[var(--nola-danger-soft)] text-[var(--nola-danger)]'
                        }`}
                      >
                        {item.status}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-[var(--nola-ink-muted)]">
              {messages.p2.shareToAnotherClass} ({outgoing.length})
            </h3>
            {outgoing.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--nola-border)] p-3 text-xs text-[var(--nola-ink-muted)]">
                {messages.common.noData}
              </p>
            ) : (
              <ul className="space-y-2">
                {outgoing.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[var(--nola-ink)]">
                        {item.challengeTitle}
                      </p>
                      <p className="text-xs text-[var(--nola-ink-muted)]">
                        → {item.targetClassName} ({item.targetClassCode})
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        item.status === 'accepted'
                          ? 'bg-[var(--nola-success-soft)] text-[var(--nola-success)]'
                          : item.status === 'declined'
                            ? 'bg-[var(--nola-danger-soft)] text-[var(--nola-danger)]'
                            : 'bg-[var(--nola-accent-soft)] text-[var(--nola-accent)]'
                      }`}
                    >
                      {item.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
