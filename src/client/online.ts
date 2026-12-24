/**
 * Thin WebSocket transport for the mirror-hall duel server.
 * The server is authoritative: this client only sends InputCommands at 30 Hz
 * and consumes 30 Hz snapshots / event batches.
 */
import { parseServerMessage, type ClientMessage, type ServerMessage } from '../online/protocol.ts';

export interface OnlineCloseInfo {
  wasOpen: boolean;
  code?: number;
  reason?: string;
}

export class OnlineClient {
  onOpen: () => void = () => {};
  onMessage: (msg: ServerMessage) => void = () => {};
  onClose: (info: OnlineCloseInfo) => void = () => {};
  private ws: WebSocket | null = null;
  private openFlag = false;
  private intentionallyClosed = false;
  private everOpened = false;

  url(): string {
    try {
      const q = new URLSearchParams(location.search).get('ws');
      if (q) return q;
      if (location.protocol === 'file:') return 'ws://localhost:8787/ws';
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${location.host}/ws`;
    } catch {
      return 'ws://localhost:8787/ws';
    }
  }

  isOpen(): boolean {
    return this.openFlag && !!this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return;
    }
    this.intentionallyClosed = false;
    this.everOpened = false;
    let sock: WebSocket;
    try {
      sock = new WebSocket(this.url());
    } catch {
      window.setTimeout(() => {
        if (!this.intentionallyClosed) this.onClose({ wasOpen: false, reason: 'bad-url' });
      }, 0);
      return;
    }
    this.ws = sock;
    this.openFlag = false;

    sock.onopen = () => {
      if (this.ws !== sock) return;
      this.openFlag = true;
      this.everOpened = true;
      this.onOpen();
    };
    sock.onmessage = (ev) => {
      if (this.ws !== sock) return;
      const msg = parseServerMessage(String(ev.data));
      if (msg) this.onMessage(msg);
    };
    sock.onclose = (ev) => {
      if (this.ws !== sock) return;
      const wasOpen = this.everOpened;
      this.ws = null;
      this.openFlag = false;
      if (!this.intentionallyClosed) {
        this.onClose({ wasOpen, code: ev.code, reason: ev.reason });
      }
    };
    sock.onerror = () => {
      // onclose will follow; errors are reported there.
    };
  }

  send(msg: ClientMessage): boolean {
    if (!this.isOpen() || !this.ws) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  close(): void {
    this.intentionallyClosed = true;
    const sock = this.ws;
    this.ws = null;
    this.openFlag = false;
    if (sock) {
      try {
        sock.close();
      } catch {
        /* ignore */
      }
    }
  }
}
