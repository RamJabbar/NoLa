/**
 * Explicit Deterministic State Machine for Continuous Adaptive Live Pronunciation Sessions.
 * Transitions:
 *   IDLE -> INITIALIZING -> CALIBRATING -> PREPARING -> LISTENING -> ANALYZING -> FEEDBACK -> NEXT_EXERCISE -> PREPARING
 *   Any active state can transition to PAUSED, STOPPED, ERROR, or RECOVERING.
 */

import type { PracticeSessionState } from './types';

const ALLOWED_TRANSITIONS: Record<PracticeSessionState, PracticeSessionState[]> = {
  IDLE: ['INITIALIZING', 'STOPPED'],
  INITIALIZING: ['CALIBRATING', 'PREPARING', 'ERROR', 'STOPPED', 'PAUSED'],
  CALIBRATING: ['PREPARING', 'LISTENING', 'ERROR', 'RECOVERING', 'PAUSED', 'STOPPED'],
  PREPARING: ['LISTENING', 'ERROR', 'RECOVERING', 'PAUSED', 'STOPPED'],
  LISTENING: ['ANALYZING', 'PREPARING', 'RECOVERING', 'ERROR', 'PAUSED', 'STOPPED'],
  ANALYZING: ['FEEDBACK', 'RECOVERING', 'ERROR', 'PAUSED', 'STOPPED'],
  FEEDBACK: ['NEXT_EXERCISE', 'PREPARING', 'LISTENING', 'PAUSED', 'STOPPED'],
  NEXT_EXERCISE: ['PREPARING', 'PAUSED', 'STOPPED', 'ERROR'],
  PAUSED: ['PREPARING', 'LISTENING', 'CALIBRATING', 'STOPPED', 'IDLE'],
  RECOVERING: ['CALIBRATING', 'PREPARING', 'LISTENING', 'ERROR', 'STOPPED', 'PAUSED'],
  ERROR: ['RECOVERING', 'INITIALIZING', 'IDLE', 'STOPPED'],
  STOPPED: ['IDLE', 'INITIALIZING'],
};

export interface StateTransitionEvent {
  from: PracticeSessionState;
  to: PracticeSessionState;
  reason?: string;
  at: string;
}

export class PracticeSessionFsm {
  private current: PracticeSessionState = 'IDLE';
  private resumeTarget: PracticeSessionState = 'PREPARING';
  private history: StateTransitionEvent[] = [];

  getState(): PracticeSessionState {
    return this.current;
  }

  getHistory(): StateTransitionEvent[] {
    return [...this.history];
  }

  canTransition(to: PracticeSessionState): boolean {
    if (this.current === to) return true;
    return ALLOWED_TRANSITIONS[this.current].includes(to);
  }

  transition(to: PracticeSessionState, reason?: string): PracticeSessionState {
    if (this.current === to) return this.current;
    if (!this.canTransition(to)) {
      throw new Error(`Invalid Live Pronunciation state transition: ${this.current} -> ${to}`);
    }
    const from = this.current;
    if (to === 'PAUSED' && from !== 'IDLE' && from !== 'STOPPED' && from !== 'ERROR') {
      this.resumeTarget =
        from === 'ANALYZING' || from === 'FEEDBACK' || from === 'NEXT_EXERCISE'
          ? 'PREPARING'
          : from;
    }
    this.current = to;
    this.history.push({ from, to, reason, at: new Date().toISOString() });
    if (this.history.length > 40) this.history.shift();
    return to;
  }

  resume(): PracticeSessionState {
    if (this.current !== 'PAUSED') return this.current;
    return this.transition(this.resumeTarget, 'resumed');
  }

  stop(reason = 'user_stop'): PracticeSessionState {
    if (this.current === 'STOPPED') return this.current;
    return this.transition('STOPPED', reason);
  }

  reset(): PracticeSessionState {
    this.resumeTarget = 'PREPARING';
    this.history = [];
    this.current = 'IDLE';
    return this.current;
  }
}
