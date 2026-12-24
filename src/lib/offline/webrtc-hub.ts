/**
 * Offline WebRTC Star Topology Engine (NO internet / NO signaling server required).
 * - Teacher acts as the central hub (1 RTCPeerConnection per student).
 * - Pre-allocates a sendrecv audio transceiver in the initial Offer/Answer so voice
 *   (2-way Teacher <-> Student OR broadcast relay to all students) needs ZERO renegotiation!
 * - All whiteboard state, edit lock (max 1 student), quizzes, attendance, spin wheel,
 *   and voice-request queues travel over a reliable ordered DataChannel ('nola').
 */

import type { BoardElement, LanguageCode } from '@/types';
import type {
  OfflineAttendanceEntry,
  OfflineQuizAnswer,
  OfflineQuizItem,
} from './db';
import type { SignalingPacket } from './qr-codec';

export interface OfflinePeerInfo {
  peerId: string;
  studentId: string;
  name: string;
  nisn?: string | null;
  classCode?: string;
  connectionState: RTCPeerConnectionState;
  joinedAt: string;
  canEdit: boolean;
}

export interface OfflineVoiceState {
  activePeerId: string | null;
  activeStudentName: string | null;
  broadcastAll: boolean;
  queue: Array<{ peerId: string; name: string; requestedAt: string }>;
}

export interface OfflineRoomSnapshot {
  title: string;
  language: LanguageCode;
  elements: BoardElement[];
  components: unknown[];
  attendance: OfflineAttendanceEntry[];
  activeQuiz: OfflineQuizItem | null;
  quizResponses: OfflineQuizAnswer[];
  editGrantedPeerId: string | null;
  voiceState: OfflineVoiceState;
  wheelWinner: string | null;
}

export type OfflineWireMessage =
  | { type: 'hello'; peerId: string; studentId: string; name: string; nisn?: string | null; classCode?: string }
  | { type: 'room_state'; state: OfflineRoomSnapshot }
  | { type: 'board_update'; elements: BoardElement[]; components: unknown[]; fromPeerId: string }
  | { type: 'edit_request'; peerId: string; name: string }
  | { type: 'edit_grant'; peerId: string | null; name: string | null }
  | { type: 'voice_request'; peerId: string; name: string }
  | { type: 'voice_cancel'; peerId: string }
  | { type: 'voice_state'; voiceState: OfflineVoiceState }
  | { type: 'quiz_state'; quiz: OfflineQuizItem | null; responses: OfflineQuizAnswer[] }
  | { type: 'quiz_answer'; peerId: string; studentName: string; quizId: string; answer: string }
  | { type: 'wheel_result'; winner: string; at: string }
  | { type: 'attendance_update'; attendance: OfflineAttendanceEntry[] };

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    }, timeoutMs);
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

function makePeerId(): string {
  return 'p_' + Math.random().toString(36).slice(2, 8);
}

interface HubPeerEntry {
  peerId: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  audioSender: RTCRtpSender | null;
  remoteStream: MediaStream | null;
  info: OfflinePeerInfo;
}

export interface TeacherHubCallbacks {
  onPeersChange: (peers: OfflinePeerInfo[]) => void;
  onBoardFromStudent: (elements: BoardElement[], components: unknown[], peer: OfflinePeerInfo) => void;
  onEditRequest: (peer: OfflinePeerInfo) => void;
  onVoiceStateChange: (voiceState: OfflineVoiceState) => void;
  onQuizAnswer: (payload: { peerId: string; studentName: string; quizId: string; answer: string }) => void;
  onRemoteAudioStream: (peerId: string, stream: MediaStream | null) => void;
}

export class TeacherOfflineHub {
  private peers = new Map<string, HubPeerEntry>();
  private snapshot: OfflineRoomSnapshot;
  private callbacks: TeacherHubCallbacks;
  private teacherMicStream: MediaStream | null = null;
  private teacherMicTrack: MediaStreamTrack | null = null;
  private teacherMicEnabled = false;
  private activeStudentAudioTrack: MediaStreamTrack | null = null;
  private relayAudioCtx: AudioContext | null = null;
  private relayDest: MediaStreamAudioDestinationNode | null = null;
  private relaySources: MediaStreamAudioSourceNode[] = [];
  private roomSid = 'nola_' + Math.random().toString(36).slice(2, 8);

  constructor(initial: OfflineRoomSnapshot, callbacks: TeacherHubCallbacks) {
    this.snapshot = initial;
    this.callbacks = callbacks;
  }

  getRoomSid(): string {
    return this.roomSid;
  }

  getPeers(): OfflinePeerInfo[] {
    return Array.from(this.peers.values()).map((e) => e.info);
  }

  updateSnapshot(next: Partial<OfflineRoomSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next };
  }

  async createOfferForStudent(teacherName: string): Promise<{ peerId: string; packet: SignalingPacket }> {
    const peerId = makePeerId();
    const pc = new RTCPeerConnection({ iceServers: [] });

    // Pre-allocate bidirectional audio transceiver so voice works with ZERO renegotiation!
    const audioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
    const audioSender = audioTransceiver.sender;
    const dc = pc.createDataChannel('nola', { ordered: true });

    const entry: HubPeerEntry = {
      peerId,
      pc,
      dc,
      audioSender,
      remoteStream: null,
      info: {
        peerId,
        studentId: peerId,
        name: 'Menunggu scan...',
        connectionState: pc.connectionState,
        joinedAt: new Date().toISOString(),
        canEdit: false,
      },
    };
    this.peers.set(peerId, entry);

    this.wireHubPeer(entry);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, 2500);

    const localSdp = pc.localDescription?.sdp || offer.sdp || '';
    this.emitPeers();

    return {
      peerId,
      packet: {
        t: 'offer',
        sid: this.roomSid,
        peerId,
        sdp: localSdp,
        name: teacherName,
      },
    };
  }

  async acceptAnswer(packet: SignalingPacket): Promise<boolean> {
    const entry = this.peers.get(packet.peerId);
    if (!entry) return false;
    await entry.pc.setRemoteDescription({ type: 'answer', sdp: packet.sdp });
    return true;
  }

  cancelPendingPeer(peerId: string): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    try {
      entry.dc?.close();
      entry.pc.close();
    } catch {
      // ignore close errors
    }
    this.peers.delete(peerId);
    this.emitPeers();
  }

  private wireHubPeer(entry: HubPeerEntry): void {
    const { pc, peerId } = entry;

    pc.onconnectionstatechange = () => {
      entry.info = { ...entry.info, connectionState: pc.connectionState };
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (this.snapshot.voiceState.activePeerId === peerId) {
          this.endActiveVoice();
        }
        if (this.snapshot.editGrantedPeerId === peerId) {
          this.setEditGrant(null);
        }
      }
      this.emitPeers();
    };

    pc.ontrack = (ev) => {
      if (ev.track.kind !== 'audio') return;
      const stream = ev.streams[0] || new MediaStream([ev.track]);
      entry.remoteStream = stream;
      if (this.snapshot.voiceState.activePeerId === peerId) {
        this.activeStudentAudioTrack = ev.track;
        this.callbacks.onRemoteAudioStream(peerId, stream);
        void this.refreshAudioRouting();
      }
    };

    const dc = entry.dc;
    if (dc) {
      dc.onopen = () => {
        this.sendToPeer(peerId, { type: 'room_state', state: this.snapshot });
        this.emitPeers();
      };
      dc.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as OfflineWireMessage;
          this.handleStudentMessage(entry, msg);
        } catch {
          // ignore malformed packet
        }
      };
    }
  }

  private handleStudentMessage(entry: HubPeerEntry, msg: OfflineWireMessage): void {
    const { peerId } = entry;
    switch (msg.type) {
      case 'hello': {
        entry.info = {
          ...entry.info,
          studentId: msg.studentId,
          name: msg.name,
          nisn: msg.nisn ?? null,
          classCode: msg.classCode,
        };
        const exists = this.snapshot.attendance.some((a) => a.studentId === msg.studentId);
        if (!exists) {
          const attendance: OfflineAttendanceEntry[] = [
            ...this.snapshot.attendance,
            {
              id: `off_att_${Date.now()}_${peerId}`,
              sessionId: this.roomSid,
              studentId: msg.studentId,
              studentNickname: msg.name,
              status: 'present',
              joinedAt: new Date().toISOString(),
            },
          ];
          this.snapshot = { ...this.snapshot, attendance };
          this.broadcast({ type: 'attendance_update', attendance });
        }
        this.emitPeers();
        break;
      }
      case 'edit_request': {
        this.callbacks.onEditRequest(entry.info);
        break;
      }
      case 'board_update': {
        if (this.snapshot.editGrantedPeerId !== peerId) return;
        this.snapshot = {
          ...this.snapshot,
          elements: msg.elements,
          components: msg.components,
        };
        this.callbacks.onBoardFromStudent(msg.elements, msg.components, entry.info);
        this.broadcastExcept(peerId, {
          type: 'board_update',
          elements: msg.elements,
          components: msg.components,
          fromPeerId: peerId,
        });
        break;
      }
      case 'voice_request': {
        const q = this.snapshot.voiceState.queue;
        if (!q.some((item) => item.peerId === peerId)) {
          const voiceState: OfflineVoiceState = {
            ...this.snapshot.voiceState,
            queue: [...q, { peerId, name: msg.name || entry.info.name, requestedAt: new Date().toISOString() }],
          };
          this.snapshot = { ...this.snapshot, voiceState };
          this.callbacks.onVoiceStateChange(voiceState);
          this.broadcast({ type: 'voice_state', voiceState });
        }
        break;
      }
      case 'voice_cancel': {
        const voiceState: OfflineVoiceState = {
          ...this.snapshot.voiceState,
          queue: this.snapshot.voiceState.queue.filter((item) => item.peerId !== peerId),
        };
        this.snapshot = { ...this.snapshot, voiceState };
        this.callbacks.onVoiceStateChange(voiceState);
        this.broadcast({ type: 'voice_state', voiceState });
        break;
      }
      case 'quiz_answer': {
        this.callbacks.onQuizAnswer({
          peerId,
          studentName: msg.studentName || entry.info.name,
          quizId: msg.quizId,
          answer: msg.answer,
        });
        break;
      }
      default:
        break;
    }
  }

  private emitPeers(): void {
    this.callbacks.onPeersChange(this.getPeers());
  }

  private sendToPeer(peerId: string, msg: OfflineWireMessage): void {
    const entry = this.peers.get(peerId);
    if (entry?.dc && entry.dc.readyState === 'open') {
      try {
        entry.dc.send(JSON.stringify(msg));
      } catch {
        // ignore closed channel race
      }
    }
  }

  broadcast(msg: OfflineWireMessage): void {
    for (const peerId of this.peers.keys()) {
      this.sendToPeer(peerId, msg);
    }
  }

  broadcastExcept(excludePeerId: string, msg: OfflineWireMessage): void {
    for (const peerId of this.peers.keys()) {
      if (peerId !== excludePeerId) this.sendToPeer(peerId, msg);
    }
  }

  broadcastBoard(elements: BoardElement[], components: unknown[]): void {
    this.snapshot = { ...this.snapshot, elements, components };
    this.broadcast({ type: 'board_update', elements, components, fromPeerId: 'teacher' });
  }

  setEditGrant(peerId: string | null): void {
    for (const entry of this.peers.values()) {
      entry.info = { ...entry.info, canEdit: entry.peerId === peerId };
    }
    const targetName = peerId ? this.peers.get(peerId)?.info.name ?? null : null;
    this.snapshot = { ...this.snapshot, editGrantedPeerId: peerId };
    this.broadcast({ type: 'edit_grant', peerId, name: targetName });
    this.emitPeers();
  }

  broadcastQuiz(quiz: OfflineQuizItem | null, responses: OfflineQuizAnswer[]): void {
    this.snapshot = { ...this.snapshot, activeQuiz: quiz, quizResponses: responses };
    this.broadcast({ type: 'quiz_state', quiz, responses });
  }

  broadcastWheelWinner(winner: string): void {
    const at = new Date().toISOString();
    this.snapshot = { ...this.snapshot, wheelWinner: winner };
    this.broadcast({ type: 'wheel_result', winner, at });
  }

  async setTeacherMicEnabled(enabled: boolean): Promise<boolean> {
    this.teacherMicEnabled = enabled;
    if (enabled && !this.teacherMicStream) {
      try {
        this.teacherMicStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.teacherMicTrack = this.teacherMicStream.getAudioTracks()[0] ?? null;
      } catch {
        this.teacherMicEnabled = false;
        return false;
      }
    }
    if (this.teacherMicTrack) {
      this.teacherMicTrack.enabled = enabled;
    }
    await this.refreshAudioRouting();
    return this.teacherMicEnabled;
  }

  setVoiceBroadcastAll(broadcastAll: boolean): void {
    const voiceState: OfflineVoiceState = {
      ...this.snapshot.voiceState,
      broadcastAll,
    };
    this.snapshot = { ...this.snapshot, voiceState };
    this.callbacks.onVoiceStateChange(voiceState);
    this.broadcast({ type: 'voice_state', voiceState });
    void this.refreshAudioRouting();
  }

  grantVoiceToPeer(peerId: string): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    const voiceState: OfflineVoiceState = {
      activePeerId: peerId,
      activeStudentName: entry.info.name,
      broadcastAll: this.snapshot.voiceState.broadcastAll,
      queue: this.snapshot.voiceState.queue.filter((q) => q.peerId !== peerId),
    };
    this.snapshot = { ...this.snapshot, voiceState };
    this.activeStudentAudioTrack = entry.remoteStream?.getAudioTracks()[0] ?? null;
    this.callbacks.onRemoteAudioStream(peerId, entry.remoteStream);
    this.callbacks.onVoiceStateChange(voiceState);
    this.broadcast({ type: 'voice_state', voiceState });
    void this.refreshAudioRouting();
  }

  endActiveVoice(): void {
    const prev = this.snapshot.voiceState.activePeerId;
    const voiceState: OfflineVoiceState = {
      ...this.snapshot.voiceState,
      activePeerId: null,
      activeStudentName: null,
    };
    this.snapshot = { ...this.snapshot, voiceState };
    this.activeStudentAudioTrack = null;
    if (prev) this.callbacks.onRemoteAudioStream(prev, null);
    this.callbacks.onVoiceStateChange(voiceState);
    this.broadcast({ type: 'voice_state', voiceState });
    void this.refreshAudioRouting();
  }

  private async refreshAudioRouting(): Promise<void> {
    const { activePeerId, broadcastAll } = this.snapshot.voiceState;

    // Clean old relay graph
    for (const s of this.relaySources) {
      try {
        s.disconnect();
      } catch {
        // ignore
      }
    }
    this.relaySources = [];

    let relayTrack: MediaStreamTrack | null = null;
    const teacherActive = this.teacherMicEnabled ? this.teacherMicTrack : null;

    if (broadcastAll && this.activeStudentAudioTrack) {
      if (teacherActive) {
        try {
          if (!this.relayAudioCtx) this.relayAudioCtx = new AudioContext();
          if (!this.relayDest) this.relayDest = this.relayAudioCtx.createMediaStreamDestination();
          const s1 = this.relayAudioCtx.createMediaStreamSource(new MediaStream([teacherActive]));
          const s2 = this.relayAudioCtx.createMediaStreamSource(new MediaStream([this.activeStudentAudioTrack]));
          s1.connect(this.relayDest);
          s2.connect(this.relayDest);
          this.relaySources.push(s1, s2);
          relayTrack = this.relayDest.stream.getAudioTracks()[0] ?? null;
        } catch {
          relayTrack = this.activeStudentAudioTrack;
        }
      } else {
        relayTrack = this.activeStudentAudioTrack;
      }
    }

    for (const entry of this.peers.values()) {
      if (!entry.audioSender) continue;
      let targetTrack: MediaStreamTrack | null = null;
      if (entry.peerId === activePeerId) {
        // Active student always gets teacher mic (2-way)
        targetTrack = teacherActive;
      } else if (broadcastAll && relayTrack) {
        // Broadcast ON: other students hear student (and teacher if teacher mic is ON)
        targetTrack = relayTrack;
      } else {
        // Broadcast OFF: strictly 2-way Teacher <-> Active Student; others still hear teacher mic if ON
        targetTrack = teacherActive;
      }
      try {
        await entry.audioSender.replaceTrack(targetTrack);
      } catch {
        // ignore renegotiation edge errors
      }
    }
  }

  destroy(): void {
    this.teacherMicStream?.getTracks().forEach((t) => t.stop());
    this.teacherMicStream = null;
    this.teacherMicTrack = null;
    for (const entry of this.peers.values()) {
      try {
        entry.dc?.close();
        entry.pc.close();
      } catch {
        // ignore
      }
    }
    this.peers.clear();
    try {
      void this.relayAudioCtx?.close();
    } catch {
      // ignore
    }
  }
}

export interface StudentPeerCallbacks {
  onConnectionState: (state: RTCPeerConnectionState) => void;
  onRoomState: (state: OfflineRoomSnapshot) => void;
  onBoardUpdate: (elements: BoardElement[], components: unknown[]) => void;
  onEditGrant: (canEdit: boolean, granteeName: string | null) => void;
  onVoiceState: (voiceState: OfflineVoiceState, isSelfActive: boolean) => void;
  onQuizState: (quiz: OfflineQuizItem | null, responses: OfflineQuizAnswer[]) => void;
  onWheelResult: (winner: string) => void;
  onAttendanceUpdate: (attendance: OfflineAttendanceEntry[]) => void;
  onRemoteAudioStream: (stream: MediaStream | null) => void;
}

export class StudentOfflinePeer {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private audioSender: RTCRtpSender | null = null;
  private micStream: MediaStream | null = null;
  private peerId = '';
  private identity: { studentId: string; name: string; nisn?: string | null; classCode?: string };
  private callbacks: StudentPeerCallbacks;

  constructor(
    identity: { studentId: string; name: string; nisn?: string | null; classCode?: string },
    callbacks: StudentPeerCallbacks
  ) {
    this.identity = identity;
    this.callbacks = callbacks;
  }

  getPeerId(): string {
    return this.peerId;
  }

  async acceptOfferAndCreateAnswer(offerPacket: SignalingPacket): Promise<SignalingPacket> {
    this.destroy();
    this.peerId = offerPacket.peerId;
    const pc = new RTCPeerConnection({ iceServers: [] });
    this.pc = pc;

    pc.onconnectionstatechange = () => {
      this.callbacks.onConnectionState(pc.connectionState);
    };

    pc.ontrack = (ev) => {
      if (ev.track.kind !== 'audio') return;
      const stream = ev.streams[0] || new MediaStream([ev.track]);
      this.callbacks.onRemoteAudioStream(stream);
    };

    pc.ondatachannel = (ev) => {
      const dc = ev.channel;
      this.dc = dc;
      dc.onopen = () => {
        this.send({
          type: 'hello',
          peerId: this.peerId,
          studentId: this.identity.studentId,
          name: this.identity.name,
          nisn: this.identity.nisn ?? null,
          classCode: this.identity.classCode,
        });
      };
      dc.onmessage = (msgEv) => {
        try {
          this.handleMessage(JSON.parse(String(msgEv.data)) as OfflineWireMessage);
        } catch {
          // ignore
        }
      };
    };

    await pc.setRemoteDescription({ type: 'offer', sdp: offerPacket.sdp });
    const audioTransceiver = pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio');
    if (audioTransceiver) {
      audioTransceiver.direction = 'sendrecv';
      this.audioSender = audioTransceiver.sender;
    }

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc, 2500);

    return {
      t: 'answer',
      sid: offerPacket.sid,
      peerId: offerPacket.peerId,
      sdp: pc.localDescription?.sdp || answer.sdp || '',
      name: this.identity.name,
    };
  }

  private handleMessage(msg: OfflineWireMessage): void {
    switch (msg.type) {
      case 'room_state':
        this.callbacks.onRoomState(msg.state);
        this.callbacks.onEditGrant(msg.state.editGrantedPeerId === this.peerId, null);
        this.callbacks.onVoiceState(msg.state.voiceState, msg.state.voiceState.activePeerId === this.peerId);
        break;
      case 'board_update':
        this.callbacks.onBoardUpdate(msg.elements, msg.components);
        break;
      case 'edit_grant':
        this.callbacks.onEditGrant(msg.peerId === this.peerId, msg.name);
        break;
      case 'voice_state': {
        const isSelfActive = msg.voiceState.activePeerId === this.peerId;
        this.callbacks.onVoiceState(msg.voiceState, isSelfActive);
        void this.syncMicWithState(isSelfActive);
        break;
      }
      case 'quiz_state':
        this.callbacks.onQuizState(msg.quiz, msg.responses);
        break;
      case 'wheel_result':
        this.callbacks.onWheelResult(msg.winner);
        break;
      case 'attendance_update':
        this.callbacks.onAttendanceUpdate(msg.attendance);
        break;
      default:
        break;
    }
  }

  private async syncMicWithState(active: boolean): Promise<void> {
    if (!this.audioSender) return;
    if (active) {
      try {
        if (!this.micStream) {
          this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        const track = this.micStream.getAudioTracks()[0] ?? null;
        if (track) track.enabled = true;
        await this.audioSender.replaceTrack(track);
      } catch {
        // user denied mic permission
      }
    } else {
      try {
        await this.audioSender.replaceTrack(null);
      } catch {
        // ignore
      }
      if (this.micStream) {
        this.micStream.getTracks().forEach((t) => t.stop());
        this.micStream = null;
      }
    }
  }

  private send(msg: OfflineWireMessage): void {
    if (this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(JSON.stringify(msg));
      } catch {
        // ignore
      }
    }
  }

  sendBoardUpdate(elements: BoardElement[], components: unknown[]): void {
    this.send({ type: 'board_update', elements, components, fromPeerId: this.peerId });
  }

  requestEdit(): void {
    this.send({ type: 'edit_request', peerId: this.peerId, name: this.identity.name });
  }

  requestVoice(): void {
    this.send({ type: 'voice_request', peerId: this.peerId, name: this.identity.name });
  }

  cancelVoice(): void {
    this.send({ type: 'voice_cancel', peerId: this.peerId });
  }

  submitQuizAnswer(quizId: string, answer: string): void {
    this.send({
      type: 'quiz_answer',
      peerId: this.peerId,
      studentName: this.identity.name,
      quizId,
      answer,
    });
  }

  destroy(): void {
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
    try {
      this.dc?.close();
      this.pc?.close();
    } catch {
      // ignore
    }
    this.dc = null;
    this.pc = null;
    this.audioSender = null;
  }
}
