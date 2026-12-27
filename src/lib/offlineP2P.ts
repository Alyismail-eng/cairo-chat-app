export type OfflineTransport = 'hotspot' | 'bluetooth' | 'local';

export interface OfflineMessage {
  id: string;
  senderName: string;
  text: string;
  timestamp: number;
  mine: boolean;
  transport: OfflineTransport;
}

const STORAGE_KEY = 'wasel_offline_messages_v1';
const NAME_KEY = 'wasel_offline_display_name_v1';

export function loadOfflineMessages(): OfflineMessage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-150) : [];
  } catch {
    return [];
  }
}

export function saveOfflineMessages(messages: OfflineMessage[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-150)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadOfflineName(fallback = ''): string {
  try {
    return localStorage.getItem(NAME_KEY) || fallback || 'مستخدم قريب';
  } catch {
    return fallback || 'مستخدم قريب';
  }
}

export function saveOfflineName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name.trim().slice(0, 40));
  } catch {
    // Ignore storage errors
  }
}

/** Encode WebRTC SDP cleanly for QR / copy-paste offline pairing */
function encodeSignal(desc: RTCSessionDescriptionInit): string {
  const payload = JSON.stringify({ t: desc.type, s: desc.sdp });
  const bytes = new TextEncoder().encode(payload);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeSignal(code: string): RTCSessionDescriptionInit {
  const cleaned = code.trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = cleaned.length % 4 === 0 ? '' : '='.repeat(4 - (cleaned.length % 4));
  const bin = atob(cleaned + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const obj = JSON.parse(new TextDecoder().decode(bytes)) as { t: RTCSdpType; s: string };
  if (!obj.t || !obj.s) throw new Error('كود الربط غير صالح');
  return { type: obj.t, sdp: obj.s };
}

function waitForIceComplete(pc: RTCPeerConnection, timeoutMs = 2600): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

/**
 * Serverless LAN / Wi-Fi Hotspot WebRTC DataChannel peer.
 * Uses zero external STUN/TURN servers — works 100% offline over the same Wi-Fi hotspot.
 */
export class HotspotP2PPeer {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private onMessage: (msg: { senderName: string; text: string; id: string; timestamp: number }) => void;
  private onState: (state: 'idle' | 'waiting' | 'connected' | 'closed' | 'error', detail?: string) => void;

  constructor(
    onMessage: (msg: { senderName: string; text: string; id: string; timestamp: number }) => void,
    onState: (state: 'idle' | 'waiting' | 'connected' | 'closed' | 'error', detail?: string) => void
  ) {
    this.onMessage = onMessage;
    this.onState = onState;
  }

  private setupPeer() {
    this.close();
    const pc = new RTCPeerConnection({ iceServers: [] });
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.onState('connected');
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        this.onState('closed');
      } else if (pc.connectionState === 'failed') {
        this.onState('error', 'فشل الاتصال المباشر — تأكد أن الجهازين على نفس شبكة الهوت سبوت');
      }
    };
    this.pc = pc;
    return pc;
  }

  private bindChannel(dc: RTCDataChannel) {
    this.dc = dc;
    dc.onopen = () => this.onState('connected');
    dc.onclose = () => this.onState('closed');
    dc.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as {
          id?: string;
          senderName?: string;
          text?: string;
          timestamp?: number;
        };
        if (parsed.text) {
          this.onMessage({
            id: parsed.id || `p2p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            senderName: (parsed.senderName || 'صديق قريب').slice(0, 40),
            text: parsed.text.slice(0, 1500),
            timestamp: parsed.timestamp || Date.now(),
          });
        }
      } catch {
        // Ignore malformed packets
      }
    };
  }

  async createOfferCode(): Promise<string> {
    const pc = this.setupPeer();
    const dc = pc.createDataChannel('wasel-offline-chat', { ordered: true });
    this.bindChannel(dc);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceComplete(pc);
    this.onState('waiting');
    if (!pc.localDescription) throw new Error('تعذر إنشاء كود الدعوة');
    return encodeSignal(pc.localDescription);
  }

  async acceptOfferAndCreateAnswer(offerCode: string): Promise<string> {
    const pc = this.setupPeer();
    pc.ondatachannel = (ev) => this.bindChannel(ev.channel);
    const offerDesc = decodeSignal(offerCode);
    await pc.setRemoteDescription(offerDesc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceComplete(pc);
    this.onState('waiting');
    if (!pc.localDescription) throw new Error('تعذر إنشاء كود الرد');
    return encodeSignal(pc.localDescription);
  }

  async applyAnswerCode(answerCode: string): Promise<void> {
    if (!this.pc) throw new Error('أنشئ كود الدعوة أولاً');
    const answerDesc = decodeSignal(answerCode);
    await this.pc.setRemoteDescription(answerDesc);
  }

  send(payload: { id: string; senderName: string; text: string; timestamp: number }): boolean {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    this.dc.send(JSON.stringify(payload));
    return true;
  }

  isOpen(): boolean {
    return this.dc?.readyState === 'open';
  }

  close(): void {
    try {
      this.dc?.close();
    } catch {
      // ignore
    }
    try {
      this.pc?.close();
    } catch {
      // ignore
    }
    this.dc = null;
    this.pc = null;
  }
}

/* ---------- Web Bluetooth (BLE GATT Direct Chat where supported) ---------- */
const BLE_SERVICE_UUID = 0xffe0;
const BLE_CHAR_UUID = 0xffe1;

interface BluetoothNavigator extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: (number | string)[];
    }) => Promise<BluetoothDeviceLike>;
  };
}

interface BluetoothDeviceLike {
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{
      getPrimaryService: (uuid: number | string) => Promise<{
        getCharacteristic: (uuid: number | string) => Promise<{
          startNotifications: () => Promise<unknown>;
          addEventListener: (ev: string, fn: (e: { target: { value?: DataView } }) => void) => void;
          writeValue: (data: BufferSource) => Promise<void>;
        }>;
      }>;
    }>;
    disconnect: () => void;
  };
  addEventListener: (ev: string, fn: () => void) => void;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as BluetoothNavigator).bluetooth);
}

export class BluetoothBleClient {
  private device: BluetoothDeviceLike | null = null;
  private characteristic: { writeValue: (data: BufferSource) => Promise<void> } | null = null;
  private buffer = '';

  async connect(
    onMessage: (msg: { senderName: string; text: string }) => void,
    onDisconnect: () => void
  ): Promise<string> {
    const bt = (navigator as BluetoothNavigator).bluetooth;
    if (!bt) {
      throw new Error('المتصفح الحالي لا يدعم Web Bluetooth — استخدم وضع الواي فاي هوت سبوت (يعمل على كل الهواتف).');
    }

    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: [BLE_SERVICE_UUID],
    });
    this.device = device;
    device.addEventListener('gattserverdisconnected', () => {
      this.characteristic = null;
      onDisconnect();
    });

    if (!device.gatt) throw new Error('الجهاز لا يدعم اتصال GATT');
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(BLE_SERVICE_UUID);
    const char = await service.getCharacteristic(BLE_CHAR_UUID);
    this.characteristic = char;

    await char.startNotifications();
    const decoder = new TextDecoder();
    char.addEventListener('characteristicvaluechanged', (ev) => {
      const value = ev.target.value;
      if (!value) return;
      this.buffer += decoder.decode(value, { stream: true });
      const lines = this.buffer.split('\n');
      this.buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line) as { n?: string; t?: string };
          if (parsed.t) {
            onMessage({ senderName: parsed.n || device.name || 'جهاز بلوتوث', text: parsed.t });
          }
        } catch {
          onMessage({ senderName: device.name || 'جهاز بلوتوث', text: line.trim() });
        }
      }
    });

    return device.name || 'جهاز بلوتوث متصل';
  }

  async send(senderName: string, text: string): Promise<void> {
    if (!this.characteristic) throw new Error('لا يوجد جهاز بلوتوث متصل');
    const encoder = new TextEncoder();
    const bytes = encoder.encode(`${JSON.stringify({ n: senderName, t: text })}\n`);
    const chunkSize = 20;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      await this.characteristic.writeValue(bytes.slice(i, i + chunkSize));
    }
  }

  disconnect(): void {
    try {
      if (this.device?.gatt?.connected) {
        this.device.gatt.disconnect();
      }
    } catch {
      // ignore
    }
    this.device = null;
    this.characteristic = null;
  }
}
