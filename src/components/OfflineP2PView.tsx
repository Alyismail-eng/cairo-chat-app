import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  Bluetooth,
  Camera,
  Check,
  Copy,
  Layers,
  Send,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import {
  BluetoothBleClient,
  HotspotP2PPeer,
  isWebBluetoothSupported,
  loadOfflineMessages,
  loadOfflineName,
  OfflineMessage,
  OfflineTransport,
  saveOfflineMessages,
  saveOfflineName,
} from '../lib/offlineP2P';

interface OfflineP2PViewProps {
  defaultName?: string;
}

export function OfflineP2PView({ defaultName }: OfflineP2PViewProps) {
  const [transport, setTransport] = useState<OfflineTransport>('hotspot');
  const [myName, setMyName] = useState(() => loadOfflineName(defaultName));
  const [messages, setMessages] = useState<OfflineMessage[]>(() => loadOfflineMessages());
  const [draft, setDraft] = useState('');

  // Hotspot WebRTC states
  const peerRef = useRef<HotspotP2PPeer | null>(null);
  const [hotspotState, setHotspotState] = useState<'idle' | 'waiting' | 'connected' | 'closed' | 'error'>('idle');
  const [hotspotDetail, setHotspotDetail] = useState('');
  const [offerCode, setOfferCode] = useState('');
  const [offerQr, setOfferQr] = useState('');
  const [answerCode, setAnswerCode] = useState('');
  const [answerQr, setAnswerQr] = useState('');
  const [remoteInput, setRemoteInput] = useState('');
  const [role, setRole] = useState<'none' | 'host' | 'guest'>('none');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busySignal, setBusySignal] = useState(false);

  // QR Camera Scanner
  const [scannerTarget, setScannerTarget] = useState<'offer' | 'answer' | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Bluetooth states
  const bleRef = useRef<BluetoothBleClient | null>(null);
  const btSupported = isWebBluetoothSupported();
  const [btStatus, setBtStatus] = useState<'idle' | 'connecting' | 'connected'>('idle');
  const [btDeviceName, setBtDeviceName] = useState('');
  const [btError, setBtError] = useState('');

  // BroadcastChannel local multi-tab chat
  const bcRef = useRef<BroadcastChannel | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const pushMessage = useCallback((msg: OfflineMessage) => {
    setMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      const next = [...prev, msg].slice(-150);
      saveOfflineMessages(next);
      return next;
    });
  }, []);

  useEffect(() => {
    saveOfflineName(myName);
  }, [myName]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, transport]);

  useEffect(() => {
    const peer = new HotspotP2PPeer(
      (incoming) => {
        pushMessage({
          id: incoming.id,
          senderName: incoming.senderName,
          text: incoming.text,
          timestamp: incoming.timestamp,
          mine: false,
          transport: 'hotspot',
        });
      },
      (st, detail) => {
        setHotspotState(st);
        setHotspotDetail(detail || '');
      }
    );
    peerRef.current = peer;

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('wasel_offline_lan_v1');
      bc.onmessage = (ev) => {
        const data = ev.data as { id?: string; senderName?: string; text?: string; timestamp?: number };
        if (data?.text && data?.id) {
          pushMessage({
            id: data.id,
            senderName: data.senderName || 'تبويب مجاور',
            text: data.text,
            timestamp: data.timestamp || Date.now(),
            mine: false,
            transport: 'local',
          });
        }
      };
      bcRef.current = bc;
    }

    bleRef.current = new BluetoothBleClient();

    return () => {
      peer.close();
      bcRef.current?.close();
      bleRef.current?.disconnect();
    };
  }, [pushMessage]);

  const stopScanner = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScannerTarget(null);
  }, []);

  useEffect(() => {
    if (!scannerTarget) return;
    let cancelled = false;
    let rafId = 0;

    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const scanLoop = () => {
          if (cancelled || !videoRef.current || !scanCanvasRef.current) return;
          const v = videoRef.current;
          if (v.readyState >= 2) {
            const c = scanCanvasRef.current;
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d');
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const img = ctx.getImageData(0, 0, c.width, c.height);
              const code = jsQR(img.data, img.width, img.height);
              if (code?.data) {
                setRemoteInput(code.data);
                stopScanner();
                return;
              }
            }
          }
          rafId = requestAnimationFrame(scanLoop);
        };
        rafId = requestAnimationFrame(scanLoop);
      } catch {
        setHotspotDetail('تعذر فتح الكاميرا — يمكنك لصق الكود يدوياً.');
        stopScanner();
      }
    }

    start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [scannerTarget, stopScanner]);

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const renderQr = async (text: string, setter: (url: string) => void) => {
    try {
      const url = await QRCode.toDataURL(text, {
        width: 240,
        margin: 1,
        errorCorrectionLevel: 'L',
      });
      setter(url);
    } catch {
      setter('');
    }
  };

  const handleCreateOffer = async () => {
    if (!peerRef.current) return;
    setBusySignal(true);
    setHotspotDetail('');
    setAnswerCode('');
    setAnswerQr('');
    setRemoteInput('');
    setRole('host');
    try {
      const code = await peerRef.current.createOfferCode();
      setOfferCode(code);
      if (code.length < 2400) {
        await renderQr(code, setOfferQr);
      } else {
        setOfferQr('');
      }
    } catch (err) {
      setHotspotDetail(err instanceof Error ? err.message : 'تعذر إنشاء كود الدعوة');
    } finally {
      setBusySignal(false);
    }
  };

  const handleAcceptOffer = async () => {
    if (!peerRef.current || !remoteInput.trim()) return;
    setBusySignal(true);
    setHotspotDetail('');
    setRole('guest');
    try {
      const code = await peerRef.current.acceptOfferAndCreateAnswer(remoteInput.trim());
      setAnswerCode(code);
      if (code.length < 2400) {
        await renderQr(code, setAnswerQr);
      } else {
        setAnswerQr('');
      }
    } catch (err) {
      setHotspotDetail(err instanceof Error ? err.message : 'كود الدعوة غير صالح');
    } finally {
      setBusySignal(false);
    }
  };

  const handleApplyAnswer = async () => {
    if (!peerRef.current || !remoteInput.trim()) return;
    setBusySignal(true);
    setHotspotDetail('');
    try {
      await peerRef.current.applyAnswerCode(remoteInput.trim());
    } catch (err) {
      setHotspotDetail(err instanceof Error ? err.message : 'كود الرد غير صالح');
    } finally {
      setBusySignal(false);
    }
  };

  const handleConnectBluetooth = async () => {
    if (!bleRef.current) return;
    setBtError('');
    setBtStatus('connecting');
    try {
      const name = await bleRef.current.connect(
        (incoming) => {
          pushMessage({
            id: `bt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            senderName: incoming.senderName,
            text: incoming.text,
            timestamp: Date.now(),
            mine: false,
            transport: 'bluetooth',
          });
        },
        () => {
          setBtStatus('idle');
          setBtDeviceName('');
        }
      );
      setBtDeviceName(name);
      setBtStatus('connected');
    } catch (err) {
      setBtStatus('idle');
      setBtError(err instanceof Error ? err.message : 'تعذر الاتصال بجهاز البلوتوث.');
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const senderName = myName.trim() || 'مستخدم قريب';
    const msg: OfflineMessage = {
      id: `off_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      senderName,
      text,
      timestamp: Date.now(),
      mine: true,
      transport,
    };

    if (transport === 'hotspot') {
      const ok = peerRef.current?.send({
        id: msg.id,
        senderName: msg.senderName,
        text: msg.text,
        timestamp: msg.timestamp,
      });
      if (!ok) {
        setHotspotDetail('اربط الجهازين أولاً لبدء الإرسال عبر الهوت سبوت.');
        return;
      }
    } else if (transport === 'bluetooth') {
      try {
        await bleRef.current?.send(senderName, text);
      } catch (err) {
        setBtError(err instanceof Error ? err.message : 'لا يوجد جهاز بلوتوث متصل.');
        return;
      }
    } else {
      bcRef.current?.postMessage({
        id: msg.id,
        senderName: msg.senderName,
        text: msg.text,
        timestamp: msg.timestamp,
      });
    }

    pushMessage(msg);
    setDraft('');
  };

  const visibleMessages = messages.filter((m) => m.transport === transport);

  return (
    <div className="space-y-4">
      {/* Header & Mode Selector */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
              الشات بدون نت (اتصال مباشر P2P)
            </h2>
            <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#B0B3B8]">
              رسائلك تُحفظ على جهازك وتصل مباشرة دون باقة إنترنت أو سيرفر خارجي.
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <a
              href="wasel://nearby"
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#1877F2]/30 bg-[#1877F2]/10 px-3.5 text-xs font-bold text-[#1877F2] transition hover:bg-[#1877F2] hover:text-white dark:border-[#2D88FF]/40 dark:bg-[#2D88FF]/15 dark:text-[#2D88FF]"
            >
              <Bluetooth className="h-4 w-4" />
              اتصال قريب
            </a>
            <input
              type="text"
              maxLength={40}
              value={myName}
              onChange={(e) => setMyName(e.target.value)}
              placeholder="اسمك الظاهر للأجهزة القريبة"
              className="min-h-[40px] min-w-[160px] flex-1 rounded-xl border border-slate-300 bg-[#F0F2F5] px-3 text-sm text-[#1C1E21] outline-none focus:border-[#1877F2] sm:w-52 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-xl bg-[#F0F2F5] p-1 dark:bg-[#3A3B3C]">
          <button
            type="button"
            onClick={() => setTransport('hotspot')}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition sm:text-sm ${
              transport === 'hotspot'
                ? 'bg-white text-[#1877F2] shadow-sm dark:bg-[#242526] dark:text-[#2D88FF]'
                : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#B0B3B8]'
            }`}
          >
            <Wifi className="h-4 w-4 shrink-0" />
            <span className="truncate">واي فاي هوت سبوت</span>
          </button>
          <button
            type="button"
            onClick={() => setTransport('bluetooth')}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition sm:text-sm ${
              transport === 'bluetooth'
                ? 'bg-white text-[#1877F2] shadow-sm dark:bg-[#242526] dark:text-[#2D88FF]'
                : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#B0B3B8]'
            }`}
          >
            <Bluetooth className="h-4 w-4 shrink-0" />
            <span className="truncate">البلوتوث</span>
          </button>
          <button
            type="button"
            onClick={() => setTransport('local')}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition sm:text-sm ${
              transport === 'local'
                ? 'bg-white text-[#1877F2] shadow-sm dark:bg-[#242526] dark:text-[#2D88FF]'
                : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#B0B3B8]'
            }`}
          >
            <Layers className="h-4 w-4 shrink-0" />
            <span className="truncate">نفس الجهاز</span>
          </button>
        </div>
      </div>

      {/* Connection Setup Panel */}
      {transport === 'hotspot' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
              ربط جهازين عبر نفس شبكة الهوت سبوت
            </h3>
            <span
              className={`text-xs font-semibold ${
                hotspotState === 'connected'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : hotspotState === 'error'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[#65676B] dark:text-[#B0B3B8]'
              }`}
            >
              {hotspotState === 'connected'
                ? 'متصل الآن وجاهز للشات بدون نت'
                : hotspotState === 'waiting'
                  ? 'بانتظار إتمام الربط من الجهاز الثاني'
                  : hotspotState === 'closed'
                    ? 'انقطع الاتصال'
                    : 'غير متصل'}
            </span>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
            شغّل نقطة الاتصال (Hotspot) على هاتف واحد واتصل بها من الهاتف الثاني (بدون الحاجة لباقة نت)، ثم
            اتبع الخطوتين: الجهاز الأول ينشئ كود الدعوة، والجهاز الثاني يلصقه أو يمسحه بالكاميرا ويرد بكود القبول.
          </p>

          {hotspotState !== 'connected' ? (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {/* Host side */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 dark:border-[#3A3B3C]">
                <p className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                  1. أنا صاحب الغرفة (الهاتف الأول)
                </p>
                <button
                  type="button"
                  onClick={handleCreateOffer}
                  disabled={busySignal}
                  className="min-h-[44px] w-full rounded-xl bg-[#1877F2] px-4 text-sm font-semibold text-white transition hover:bg-[#166FE5] disabled:opacity-60"
                >
                  {busySignal && role === 'host' ? 'جاري التجهيز...' : 'إنشاء كود دعوة جديد'}
                </button>

                {offerCode && (
                  <div className="space-y-2">
                    {offerQr && (
                      <img
                        src={offerQr}
                        alt="QR Code لدعوة الشات"
                        className="mx-auto h-40 w-40 rounded-lg border border-slate-200 bg-white p-1"
                      />
                    )}
                    <div className="flex gap-2">
                      <textarea
                        readOnly
                        dir="ltr"
                        rows={2}
                        value={offerCode}
                        className="flex-1 rounded-lg border border-slate-200 bg-[#F0F2F5] p-2 font-mono text-[11px] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                      />
                      <button
                        type="button"
                        onClick={() => copyText(offerCode, 'offer')}
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                        aria-label="نسخ كود الدعوة"
                      >
                        {copiedKey === 'offer' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {role === 'host' && offerCode && (
                  <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-[#3A3B3C]">
                    <p className="text-xs font-medium text-[#65676B] dark:text-[#B0B3B8]">
                      بعد ما ينسخ صاحبك كود الرد، الصقه هنا:
                    </p>
                    <div className="flex gap-2">
                      <input
                        dir="ltr"
                        type="text"
                        value={remoteInput}
                        onChange={(e) => setRemoteInput(e.target.value)}
                        placeholder="الصق كود الرد..."
                        className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                      />
                      <button
                        type="button"
                        onClick={() => setScannerTarget('answer')}
                        className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-slate-300 bg-white dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                        aria-label="مسح QR"
                      >
                        <Camera className="h-4 w-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyAnswer}
                      disabled={busySignal || !remoteInput.trim()}
                      className="min-h-[42px] w-full rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      تأكيد وبدء الشات
                    </button>
                  </div>
                )}
              </div>

              {/* Guest side */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 dark:border-[#3A3B3C]">
                <p className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                  2. أنا أنضم لصاحبي (الهاتف الثاني)
                </p>
                <div className="flex gap-2">
                  <input
                    dir="ltr"
                    type="text"
                    value={remoteInput}
                    onChange={(e) => setRemoteInput(e.target.value)}
                    placeholder="الصق كود الدعوة من الهاتف الأول..."
                    className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('offer')}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                    aria-label="مسح QR بالكاميرا"
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleAcceptOffer}
                  disabled={busySignal || !remoteInput.trim()}
                  className="min-h-[44px] w-full rounded-xl bg-[#1877F2] px-4 text-sm font-semibold text-white transition hover:bg-[#166FE5] disabled:opacity-50"
                >
                  قبول وإنشاء كود الرد
                </button>

                {answerCode && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-[#65676B] dark:text-[#B0B3B8]">
                      اعرض هذا الكود أو انسخه للهاتف الأول:
                    </p>
                    {answerQr && (
                      <img
                        src={answerQr}
                        alt="QR Code للرد"
                        className="mx-auto h-40 w-40 rounded-lg border border-slate-200 bg-white p-1"
                      />
                    )}
                    <div className="flex gap-2">
                      <textarea
                        readOnly
                        dir="ltr"
                        rows={2}
                        value={answerCode}
                        className="flex-1 rounded-lg border border-slate-200 bg-[#F0F2F5] p-2 font-mono text-[11px] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                      />
                      <button
                        type="button"
                        onClick={() => copyText(answerCode, 'answer')}
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                        aria-label="نسخ كود الرد"
                      >
                        {copiedKey === 'answer' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              <span>الاتصال المباشر نشط عبر الواي فاي هوت سبوت.</span>
              <button
                type="button"
                onClick={() => {
                  peerRef.current?.close();
                  setHotspotState('closed');
                  setOfferCode('');
                  setAnswerCode('');
                  setRole('none');
                }}
                className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-red-600 shadow-sm dark:bg-[#242526]"
              >
                قطع الاتصال
              </button>
            </div>
          )}

          {hotspotDetail && (
            <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-300">
              {hotspotDetail}
            </p>
          )}
        </div>
      )}

      {transport === 'bluetooth' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
          <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            الاتصال عبر البلوتوث (BLE)
          </h3>

          <div className="mt-2 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
            <p>
              ميزة <strong>Web Bluetooth</strong> غير مدعومة على Safari/iPhone ومقيّدة على الويب للاتصال
              بين هاتفين بدون تطبيق أصلي. للحصول على شات فوري بدون إنترنت بين أي هاتفين الآن، انتقل إلى
              وضع <strong>واي فاي هوت سبوت</strong> أو استخدم نسخة <strong>APK</strong> المستقبلية
              ({typeof window !== 'undefined' && window.WaselNative ? 'تم رصد جسر APK الأصلي' : 'في انتظار الترحيل لـ Android APK'}).
            </p>
            <button
              type="button"
              onClick={() => setTransport('hotspot')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1877F2] px-4 text-xs font-bold text-white transition hover:bg-[#166FE5]"
            >
              <Wifi className="h-3.5 w-3.5" />
              التحويل إلى واي فاي هوت سبوت (يعمل على كل الهواتف)
            </button>
          </div>

          {btSupported && (
            <div className="mt-3 space-y-2.5 border-t border-slate-200 pt-3 dark:border-[#3A3B3C]">
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                يدعم متصفحك الحالي الاتصال التجريبي بأجهزة BLE المتوافقة (خدمة 0xFFE0 / 0xFFE1):
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {btStatus !== 'connected' ? (
                  <button
                    type="button"
                    onClick={handleConnectBluetooth}
                    disabled={btStatus === 'connecting'}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-[#1C1E21] hover:bg-slate-50 disabled:opacity-60 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  >
                    <Bluetooth className="h-4 w-4 text-[#1877F2]" />
                    {btStatus === 'connecting' ? 'جاري البحث...' : 'بحث عن جهاز BLE'}
                  </button>
                ) : (
                  <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                    <span>متصل بـ: {btDeviceName}</span>
                    <button
                      type="button"
                      onClick={() => {
                        bleRef.current?.disconnect();
                        setBtStatus('idle');
                        setBtDeviceName('');
                      }}
                      className="text-xs font-semibold text-red-600 underline"
                    >
                      فصل
                    </button>
                  </div>
                )}
              </div>
              {btError && <p className="text-xs text-red-600 dark:text-red-400">{btError}</p>}
            </div>
          )}
        </div>
      )}

      {transport === 'local' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
          <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            دردشة محلية فورية بين تبويبات المتصفح
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
            افتح هذا التطبيق في تبويب أو نافذة ثانية على نفس الجهاز وجرب إرسال رسالة — ستصل فوراً بدون
            إنترنت أو خادم عبر BroadcastChannel.
          </p>
        </div>
      )}

      {/* Offline Chat Stream */}
      <div className="flex h-[360px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-[#3A3B3C]">
          <span className="text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
            الرسائل المحفوظة محلياً
          </span>
          {visibleMessages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const kept = messages.filter((m) => m.transport !== transport);
                setMessages(kept);
                saveOfflineMessages(kept);
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#65676B] hover:bg-black/5 hover:text-red-600 dark:text-[#B0B3B8]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              مسح السجل
            </button>
          )}
        </div>

        <div className="thin-scroll flex-1 space-y-2.5 overflow-y-auto p-4">
          {visibleMessages.length === 0 ? (
            <div className="flex h-full items-center justify-center text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
              لا توجد رسائل في هذا الوضع بعد. اربط جهازاً قريباً وابدأ المحادثة!
            </div>
          ) : (
            visibleMessages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.mine ? 'items-start' : 'items-end'}`}
              >
                <span className="mb-0.5 text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                  {m.mine ? 'أنت' : m.senderName} ·{' '}
                  {new Date(m.timestamp).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                </span>
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                    m.mine
                      ? 'bg-[#1877F2] text-white'
                      : 'bg-[#F0F2F5] text-[#1C1E21] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={handleSend}
          className="flex items-center gap-2 border-t border-slate-200 p-2.5 dark:border-[#3A3B3C]"
        >
          <input
            type="text"
            maxLength={1500}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="اكتب رسالة بدون إنترنت..."
            className="min-h-[44px] flex-1 rounded-full bg-[#F0F2F5] px-4 text-sm text-[#1C1E21] outline-none focus:ring-2 focus:ring-[#1877F2]/30 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#1877F2] text-white transition hover:bg-[#166FE5] disabled:opacity-40"
            aria-label="إرسال"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Camera QR Scanner Modal */}
      {scannerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-sm overflow-hidden rounded-2xl bg-white dark:bg-[#242526]">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-[#3A3B3C]">
              <h4 className="font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                وجّه الكاميرا نحو كود QR
              </h4>
              <button
                type="button"
                onClick={stopScanner}
                className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="إغلاق الماسح"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="relative bg-black">
              <video ref={videoRef} playsInline muted className="h-72 w-full object-cover" />
              <canvas ref={scanCanvasRef} className="hidden" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
