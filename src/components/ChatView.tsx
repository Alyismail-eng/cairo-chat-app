import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { AlertCircle, ArrowRight, Send, Trash2, Users, X } from 'lucide-react';
import { db } from '../lib/firebase';
import {
  deleteDirectMessage,
  deleteLoungeMessage,
  formatChatErrorAr,
  getOrCreateDmConversation,
  makeConversationId,
  sendDirectMessage,
  sendLoungeMessage,
} from '../lib/socialApi';
import {
  Conversation,
  DirectMessage,
  formatRelativeAr,
  isAdminProfile,
  isUserOnline,
  LIMITS,
  LoungeMessage,
  tsMillis,
  UserProfile,
} from '../types/social';
import { Avatar } from './Avatar';

interface ChatViewProps {
  me: UserProfile;
  isAdmin: boolean;
  members: UserProfile[];
  initialTargetUid?: string | null;
  onClearTarget?: () => void;
  onOpenProfile?: (uid: string) => void;
  /** Called whenever a standalone full-screen thread opens or closes */
  onThreadOpenChange?: (isOpen: boolean) => void;
  /** Called when closing a chat opened directly from a profile/card */
  onCloseOverlay?: () => void;
}

export function ChatView({
  me,
  isAdmin,
  members,
  initialTargetUid,
  onClearTarget,
  onOpenProfile,
  onThreadOpenChange,
  onCloseOverlay,
}: ChatViewProps) {
  const [selectedMode, setSelectedMode] = useState<'lounge' | 'dm'>('lounge');
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [convReady, setConvReady] = useState(false);
  const [activeOtherUser, setActiveOtherUser] = useState<UserProfile | null>(null);
  const [threadOpen, setThreadOpen] = useState(Boolean(initialTargetUid));
  const [openedFromDirectLink, setOpenedFromDirectLink] = useState(Boolean(initialTargetUid));

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loungeMsgs, setLoungeMsgs] = useState<LoungeMessage[]>([]);
  const [dmMsgs, setDmMsgs] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [search, setSearch] = useState('');
  const [chatError, setChatError] = useState('');
  const [listError, setListError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onThreadOpenChange?.(threadOpen);
    return () => {
      onThreadOpenChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadOpen]);

  // Subscribe to user's conversations
  useEffect(() => {
    const q = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', me.uid),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setListError('');
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }))
          .sort((a, b) => tsMillis(b.lastMessageAt) - tsMillis(a.lastMessageAt));
        setConversations(list);
      },
      (err) => {
        console.error('conversations onSnapshot error:', err);
        setListError(formatChatErrorAr(err, 'تعذر تحميل قائمة المحادثات حالياً.'));
      }
    );
    return unsub;
  }, [me.uid]);

  // Subscribe to public lounge when thread is open in lounge mode
  useEffect(() => {
    if (!threadOpen || selectedMode !== 'lounge') return;
    const q = query(
      collection(db, 'lounge'),
      where('channel', '==', 'general'),
      limit(80)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setChatError('');
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<LoungeMessage, 'id'>) }))
          .sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));
        setLoungeMsgs(list);
      },
      (err) => {
        console.error('lounge onSnapshot error:', err);
        setChatError(formatChatErrorAr(err, 'تعذر تحميل رسائل غرفة الجميع.'));
      }
    );
    return unsub;
  }, [threadOpen, selectedMode]);

  // Subscribe to selected DM thread (ONLY after parent conversation doc exists)
  useEffect(() => {
    if (!threadOpen || selectedMode !== 'dm' || !activeConvId || !convReady) return;
    const path = `conversations/${activeConvId}/messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setChatError('');
        setDmMsgs(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DirectMessage, 'id'>) }))
        );
      },
      (err) => {
        console.error(`DM messages onSnapshot error (${path}):`, err);
        setChatError(formatChatErrorAr(err, 'تعذر تحميل رسائل هذه المحادثة.'));
      }
    );
    return unsub;
  }, [threadOpen, selectedMode, activeConvId, convReady]);

  const openDmWith = async (other: UserProfile, fromExternal = false) => {
    setChatError('');
    setListError('');
    if (isAdminProfile(other)) {
      const msg = 'حساب الأدمن للمتابعة فقط';
      console.error('openDmWith blocked (admin recipient):', { toUid: other.uid });
      setListError(msg);
      setChatError(msg);
      setThreadOpen(false);
      if (fromExternal && onCloseOverlay) onCloseOverlay();
      return;
    }
    if (me.isBanned) {
      setListError('حسابك موقوف حالياً ولا يمكنك بدء محادثات جديدة.');
      setChatError('حسابك موقوف حالياً ولا يمكنك إرسال رسائل.');
      return;
    }
    if (!other?.uid || other.uid === me.uid) return;

    const unifiedId = makeConversationId(me.uid, other.uid);
    setActiveOtherUser(other);
    setActiveConvId(unifiedId);
    setConvReady(false);
    setDmMsgs([]);
    setSelectedMode('dm');
    setOpenedFromDirectLink(fromExternal);
    setThreadOpen(true);

    try {
      await getOrCreateDmConversation(me, other);
      setConvReady(true);
    } catch (err) {
      console.error('getOrCreateDmConversation failed:', {
        path: `conversations/${unifiedId}`,
        err,
      });
      setChatError(
        formatChatErrorAr(
          err,
          'تعذر فتح هذه المحادثة (قد تكون هناك مشكلة صلاحية أو اتصال).'
        )
      );
    }
  };

  // Auto-open DM if navigated from Profile / Feed / Friends / Sidebar
  useEffect(() => {
    if (!initialTargetUid) return;
    let cancelled = false;
    (async () => {
      try {
        let target = members.find((m) => m.uid === initialTargetUid) || null;
        if (!target) {
          const snap = await getDoc(doc(db, 'users', initialTargetUid));
          if (snap.exists()) {
            target = snap.data() as UserProfile;
          }
        }
        if (cancelled) return;
        if (target) {
          await openDmWith(target, true);
        } else {
          setListError('تعذر العثور على هذا المستخدم لبدء المحادثة.');
        }
      } catch (err) {
        console.error('Failed to resolve DM target user:', { initialTargetUid, err });
        if (!cancelled) {
          setListError(formatChatErrorAr(err, 'تعذر فتح المحادثة مع هذا المستخدم.'));
        }
      } finally {
        if (!cancelled) onClearTarget?.();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTargetUid]);

  useEffect(() => {
    if (!threadOpen) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [loungeMsgs.length, dmMsgs.length, selectedMode, activeConvId, threadOpen]);

  const membersById = useMemo(() => {
    const map: Record<string, UserProfile> = {};
    for (const m of members) map[m.uid] = m;
    return map;
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter(
      (m) =>
        m.uid !== me.uid &&
        !isAdminProfile(m) &&
        (!q || m.displayName.toLowerCase().includes(q))
    );
  }, [members, me.uid, search]);

  const handleCloseThread = () => {
    setChatError('');
    setThreadOpen(false);
    if (openedFromDirectLink && onCloseOverlay) {
      setOpenedFromDirectLink(false);
      onCloseOverlay();
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const rawText = draft;
    if (!rawText.trim() || sending) return;
    if (me.isBanned) {
      setChatError('حسابك موقوف حالياً ولا يمكنك إرسال رسائل.');
      return;
    }

    setChatError('');
    setDraft('');
    setSending(true);
    try {
      if (selectedMode === 'lounge') {
        await sendLoungeMessage(me, rawText);
      } else if (activeConvId) {
        if (isAdminProfile(activeOtherUser)) {
          setDraft(rawText);
          setChatError('حساب الأدمن للمتابعة فقط');
          return;
        }
        if (!convReady && activeOtherUser) {
          await getOrCreateDmConversation(me, activeOtherUser);
          setConvReady(true);
        }
        await sendDirectMessage(activeConvId, me, rawText, activeOtherUser);
      }
    } catch (err) {
      console.error('Failed to send message:', { selectedMode, activeConvId, err });
      setDraft(rawText);
      setChatError(formatChatErrorAr(err, 'فشل إرسال الرسالة. تم الاحتفاظ بالنص لإعادة المحاولة.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {/* Conversations & People Directory */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <div className="border-b border-slate-200 p-4 dark:border-[#3A3B3C]">
          <h2 className="font-display text-lg font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            الدردشات
          </h2>
          <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#B0B3B8]">
            اختر محادثة لفتحها بملء الشاشة
          </p>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث عن عضو أو صديق..."
            className="mt-3 min-h-[42px] w-full rounded-full bg-[#F0F2F5] px-4 text-sm text-[#1C1E21] outline-none focus:ring-2 focus:ring-[#1877F2]/30 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
        </div>

        {listError && (
          <div className="mx-3 mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="flex-1">{listError}</p>
            <button type="button" onClick={() => setListError('')} aria-label="إغلاق التنبيه">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="divide-y divide-slate-100 p-2 dark:divide-[#3A3B3C]">
          {/* Public Lounge room */}
          <button
            type="button"
            onClick={() => {
              setChatError('');
              setSelectedMode('lounge');
              setOpenedFromDirectLink(false);
              setThreadOpen(true);
            }}
            className="flex min-h-[64px] w-full items-center gap-3 rounded-xl px-3 py-2 text-right transition hover:bg-black/5 dark:hover:bg-white/5"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-white">
              <Users className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                غرفة الجميع
              </p>
              <p className="truncate text-xs text-[#65676B] dark:text-[#B0B3B8]">
                دردشة عامة فورية لكل الأعضاء ({members.length})
              </p>
            </div>
          </button>

          {/* Existing DMs */}
          {conversations.length > 0 && (
            <div className="py-2">
              <p className="px-3 pb-1 text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                محادثاتك الخاصة
              </p>
              {conversations.map((conv) => {
                const otherUid = conv.participantIds.find((id) => id !== me.uid) || '';
                const other = membersById[otherUid];
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      if (isAdminProfile(other)) {
                        setListError('حساب الأدمن للمتابعة فقط');
                        console.error('Blocked opening existing DM with admin:', { otherUid });
                        return;
                      }
                      setChatError('');
                      setListError('');
                      setActiveConvId(conv.id);
                      setConvReady(true);
                      setActiveOtherUser(
                        other || {
                          uid: otherUid,
                          displayName: 'مستخدم واصل',
                          photoURL: '',
                          bio: '',
                          role: 'user',
                          isBanned: false,
                        }
                      );
                      setSelectedMode('dm');
                      setOpenedFromDirectLink(false);
                      setThreadOpen(true);
                    }}
                    className="flex min-h-[64px] w-full items-center gap-3 rounded-xl px-3 py-2 text-right transition hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    <Avatar
                      name={other?.displayName || 'مستخدم'}
                      src={other?.photoURL}
                      size="md"
                      isAdmin={isAdminProfile(other)}
                      online={isUserOnline(other?.lastSeenAt)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                          {other?.displayName || 'مستخدم'}
                        </span>
                        <span className="shrink-0 text-[10px] text-[#65676B] dark:text-[#B0B3B8]">
                          {formatRelativeAr(conv.lastMessageAt)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-[#65676B] dark:text-[#B0B3B8]">
                        {conv.lastMessage || 'ابدأ المحادثة...'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Start chat with members */}
          <div className="py-2">
            <p className="px-3 pb-1 text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
              ابدأ محادثة جديدة
            </p>
            {filteredMembers.length === 0 ? (
              <p className="px-3 py-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                لا يوجد أعضاء مطابقون لبحثك حالياً.
              </p>
            ) : (
              filteredMembers.map((m) => (
                <button
                  key={m.uid}
                  type="button"
                  onClick={() => openDmWith(m, false)}
                  className="flex min-h-[56px] w-full items-center gap-3 rounded-xl px-3 py-2 text-right transition hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Avatar
                    name={m.displayName}
                    src={m.photoURL}
                    size="sm"
                    isAdmin={isAdminProfile(m)}
                    online={isUserOnline(m.lastSeenAt)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#1C1E21] dark:text-[#E4E6EB]">
                      {m.displayName}
                    </p>
                    <p className="truncate text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                      {isAdminProfile(m) ? 'إدارة التطبيق' : m.bio || 'اضغط لبدء المراسلة'}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Standalone Full-Screen Chat Overlay */}
      {threadOpen && (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[9999] flex h-[100dvh] w-full flex-col bg-[#F0F2F5] dark:bg-[#18191A]"
        >
          {/* Sticky Chat Header with Clear Back Button */}
          <header className="pt-safe shrink-0 border-b border-slate-200 bg-white px-3 pb-2.5 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
            <div className="mx-auto flex h-12 max-w-4xl items-center gap-2.5">
              <button
                type="button"
                onClick={handleCloseThread}
                aria-label="رجوع"
                className="flex h-10 shrink-0 items-center gap-1 rounded-xl bg-[#F0F2F5] px-3 text-xs font-bold text-[#1C1E21] transition hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
              >
                <ArrowRight className="h-4 w-4" />
                <span>رجوع</span>
              </button>

              {selectedMode === 'lounge' ? (
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-white">
                    <Users className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                      غرفة الجميع
                    </h3>
                    <p className="truncate text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                      {members.length} عضو مسجل · دردشة عامة فورية
                    </p>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (activeOtherUser && onOpenProfile) {
                      onThreadOpenChange?.(false);
                      onOpenProfile(activeOtherUser.uid);
                    }
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1 py-0.5 text-right transition hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Avatar
                    name={activeOtherUser?.displayName || 'مستخدم'}
                    src={activeOtherUser?.photoURL}
                    size="sm"
                    isAdmin={isAdminProfile(activeOtherUser)}
                    online={isUserOnline(activeOtherUser?.lastSeenAt)}
                  />
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                      {activeOtherUser?.displayName || 'محادثة خاصة'}
                    </h3>
                    <p className="truncate text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                      {isUserOnline(activeOtherUser?.lastSeenAt) ? 'متصل الآن' : 'محادثة خاصة'}
                    </p>
                  </div>
                </button>
              )}
            </div>
          </header>

          {/* Error Banner inside Chat */}
          {chatError && (
            <div className="shrink-0 bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/60 dark:text-red-200">
              <div className="mx-auto flex max-w-4xl items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="flex-1 leading-relaxed">{chatError}</p>
                <button type="button" onClick={() => setChatError('')} aria-label="إغلاق التنبيه">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Scrollable Messages Area */}
          <div className="chat-scroll thin-scroll flex-1 overflow-y-auto overscroll-contain px-3 py-4">
            <div className="mx-auto flex min-h-full max-w-4xl flex-col justify-end space-y-3">
              {selectedMode === 'lounge' ? (
                loungeMsgs.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                    ابدأ أول رسالة في غرفة الجميع!
                  </div>
                ) : (
                  loungeMsgs.map((msg) => {
                    const mine = msg.senderId === me.uid;
                    const canDelete = isAdmin || mine;
                    return (
                      <div
                        key={msg.id}
                        className={`flex items-end gap-2 ${mine ? 'justify-start' : 'justify-end'}`}
                      >
                        {!mine && (
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenProfile) {
                                onThreadOpenChange?.(false);
                                onOpenProfile(msg.senderId);
                              }
                            }}
                            className="shrink-0"
                            aria-label={`عرض ملف ${msg.senderName}`}
                          >
                            <Avatar
                              name={msg.senderName}
                              src={msg.senderPhoto}
                              size="xs"
                              isAdmin={msg.senderRole === 'admin'}
                            />
                          </button>
                        )}
                        <div className={`flex max-w-[80%] flex-col ${mine ? 'items-start' : 'items-end'}`}>
                          <span className="mb-0.5 text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                            {mine ? (
                              'أنت'
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (onOpenProfile) {
                                    onThreadOpenChange?.(false);
                                    onOpenProfile(msg.senderId);
                                  }
                                }}
                                className="font-semibold hover:underline"
                              >
                                {msg.senderName}
                              </button>
                            )}{' '}
                            · {formatRelativeAr(msg.createdAt)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <div
                              className={`whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                                mine
                                  ? 'bg-[#1877F2] text-white'
                                  : 'bg-white text-[#1C1E21] shadow-sm dark:bg-[#242526] dark:text-[#E4E6EB]'
                              }`}
                            >
                              {msg.text}
                            </div>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() =>
                                  deleteLoungeMessage(msg.id).catch((err) => {
                                    console.error('deleteLoungeMessage failed:', err);
                                    setChatError(formatChatErrorAr(err, 'تعذر حذف الرسالة.'));
                                  })
                                }
                                aria-label="حذف الرسالة"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#65676B] opacity-70 transition hover:bg-red-50 hover:text-red-600 hover:opacity-100 dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )
              ) : dmMsgs.length === 0 ? (
                <div className="flex flex-1 items-center justify-center text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                  لا توجد رسائل بعد. قل مرحباً!
                </div>
              ) : (
                dmMsgs.map((msg) => {
                  const mine = msg.senderId === me.uid;
                  const canDelete = isAdmin || (mine && Boolean(activeConvId));
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${mine ? 'items-start' : 'items-end'}`}
                    >
                      <span className="mb-0.5 text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                        {mine ? 'أنت' : msg.senderName} · {formatRelativeAr(msg.createdAt)}
                      </span>
                      <div className="flex max-w-[80%] items-center gap-1.5">
                        <div
                          className={`whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                            mine
                              ? 'bg-[#1877F2] text-white'
                              : 'bg-white text-[#1C1E21] shadow-sm dark:bg-[#242526] dark:text-[#E4E6EB]'
                          }`}
                        >
                          {msg.text}
                        </div>
                        {canDelete && activeConvId && (
                          <button
                            type="button"
                            onClick={() =>
                              deleteDirectMessage(activeConvId, msg.id).catch((err) => {
                                console.error('deleteDirectMessage failed:', err);
                                setChatError(formatChatErrorAr(err, 'تعذر حذف الرسالة.'));
                              })
                            }
                            aria-label="حذف الرسالة"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#65676B] opacity-70 transition hover:bg-red-50 hover:text-red-600 hover:opacity-100 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Fixed Bottom Composer with Safe Area Inset */}
          <div className="pb-safe-chat shrink-0 border-t border-slate-200 bg-white px-3 pt-2.5 dark:border-[#3A3B3C] dark:bg-[#242526]">
            {me.isBanned ? (
              <div className="mx-auto max-w-4xl py-2 text-center text-xs font-semibold text-red-600">
                حسابك موقوف من إرسال الرسائل حالياً.
              </div>
            ) : (
              <form
                onSubmit={handleSend}
                className="mx-auto flex max-w-4xl items-center gap-2"
              >
                <input
                  type="text"
                  maxLength={LIMITS.MESSAGE_TEXT_MAX}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    selectedMode === 'lounge'
                      ? 'اكتب رسالة لغرفة الجميع...'
                      : `اكتب رسالة إلى ${activeOtherUser?.displayName || 'صديقك'}...`
                  }
                  className="min-h-[46px] flex-1 rounded-full bg-[#F0F2F5] px-4 text-sm text-[#1C1E21] outline-none focus:ring-2 focus:ring-[#1877F2]/30 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  aria-label="إرسال"
                  className="flex min-h-[46px] min-w-[46px] shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-white transition hover:bg-[#166FE5] disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
