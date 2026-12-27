import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { ArrowRight, Send, Trash2, Users } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  deleteDirectMessage,
  deleteLoungeMessage,
  getOrCreateDmConversation,
  sendDirectMessage,
  sendLoungeMessage,
} from '../lib/socialApi';
import {
  Conversation,
  DirectMessage,
  formatRelativeAr,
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
}

export function ChatView({
  me,
  isAdmin,
  members,
  initialTargetUid,
  onClearTarget,
  onOpenProfile,
}: ChatViewProps) {
  const [selectedMode, setSelectedMode] = useState<'lounge' | 'dm'>('lounge');
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [activeOtherUser, setActiveOtherUser] = useState<UserProfile | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loungeMsgs, setLoungeMsgs] = useState<LoungeMessage[]>([]);
  const [dmMsgs, setDmMsgs] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [search, setSearch] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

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
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }))
          .sort((a, b) => tsMillis(b.lastMessageAt) - tsMillis(a.lastMessageAt));
        setConversations(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations')
    );
    return unsub;
  }, [me.uid]);

  // Subscribe to public lounge
  useEffect(() => {
    if (selectedMode !== 'lounge') return;
    const q = query(
      collection(db, 'lounge'),
      where('channel', '==', 'general'),
      limit(80)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<LoungeMessage, 'id'>) }))
          .sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));
        setLoungeMsgs(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'lounge')
    );
    return unsub;
  }, [selectedMode]);

  // Subscribe to selected DM thread
  useEffect(() => {
    if (selectedMode !== 'dm' || !activeConvId) return;
    const path = `conversations/${activeConvId}/messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(80));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setDmMsgs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DirectMessage, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [selectedMode, activeConvId]);

  const openDmWith = async (other: UserProfile) => {
    if (other.uid === me.uid) return;
    const convId = await getOrCreateDmConversation(me, other);
    setActiveOtherUser(other);
    setActiveConvId(convId);
    setSelectedMode('dm');
    setMobileShowThread(true);
  };

  // Auto-open DM if navigated from Feed or Members
  useEffect(() => {
    if (!initialTargetUid) return;
    const found = members.find((m) => m.uid === initialTargetUid);
    if (found) {
      openDmWith(found).finally(() => onClearTarget?.());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTargetUid, members.length]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [loungeMsgs.length, dmMsgs.length, selectedMode, activeConvId]);

  const membersById = useMemo(() => {
    const map: Record<string, UserProfile> = {};
    for (const m of members) map[m.uid] = m;
    return map;
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter(
      (m) => m.uid !== me.uid && (!q || m.displayName.toLowerCase().includes(q))
    );
  }, [members, me.uid, search]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || sending || me.isBanned) return;
    const text = draft;
    setDraft('');
    setSending(true);
    try {
      if (selectedMode === 'lounge') {
        await sendLoungeMessage(me, text);
      } else if (activeConvId) {
        await sendDirectMessage(activeConvId, me, text);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid h-[calc(100dvh-148px)] min-h-[480px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:grid-cols-[280px_1fr] dark:border-[#3A3B3C] dark:bg-[#242526]">
      {/* Conversations & People Sidebar */}
      <aside
        className={`${
          mobileShowThread ? 'hidden md:flex' : 'flex'
        } flex-col border-l border-slate-200 dark:border-[#3A3B3C]`}
      >
        <div className="border-b border-slate-200 p-3 dark:border-[#3A3B3C]">
          <h2 className="font-display text-lg font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            الدردشات
          </h2>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث عن صديق..."
            className="mt-2 min-h-[38px] w-full rounded-full bg-[#F0F2F5] px-3.5 text-xs outline-none focus:ring-2 focus:ring-[#1877F2]/30 dark:bg-[#3A3B3C]"
          />
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto p-2">
          {/* Public Lounge room */}
          <button
            type="button"
            onClick={() => {
              setSelectedMode('lounge');
              setMobileShowThread(true);
            }}
            className={`flex min-h-[60px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-right transition ${
              selectedMode === 'lounge'
                ? 'bg-[#1877F2]/10 text-[#1877F2] dark:bg-[#2D88FF]/15 dark:text-[#2D88FF]'
                : 'hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-white">
              <Users className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                غرفة الجميع
              </p>
              <p className="truncate text-xs text-[#65676B] dark:text-[#B0B3B8]">
                دردشة عامة فورية لكل الأعضاء
              </p>
            </div>
          </button>

          {/* Existing DMs */}
          {conversations.length > 0 && (
            <div className="mt-3">
              <p className="px-2.5 pb-1 text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                محادثاتك الخاصة
              </p>
              {conversations.map((conv) => {
                const otherUid = conv.participantIds.find((id) => id !== me.uid) || '';
                const other = membersById[otherUid];
                const isSelected = selectedMode === 'dm' && activeConvId === conv.id;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setActiveConvId(conv.id);
                      setActiveOtherUser(other || null);
                      setSelectedMode('dm');
                      setMobileShowThread(true);
                    }}
                    className={`flex min-h-[60px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-right transition ${
                      isSelected
                        ? 'bg-[#1877F2]/10 dark:bg-[#2D88FF]/15'
                        : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <Avatar
                      name={other?.displayName || 'مستخدم'}
                      src={other?.photoURL}
                      size="md"
                      isAdmin={other?.role === 'admin'}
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
          <div className="mt-3">
            <p className="px-2.5 pb-1 text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
              الأعضاء
            </p>
            {filteredMembers.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                لا يوجد أعضاء آخرون مسجلون حالياً. شارك رابط التطبيق مع أصدقائك!
              </p>
            ) : (
              filteredMembers.map((m) => (
                <button
                  key={m.uid}
                  type="button"
                  onClick={() => openDmWith(m)}
                  className="flex min-h-[52px] w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-right transition hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Avatar
                    name={m.displayName}
                    src={m.photoURL}
                    size="sm"
                    isAdmin={m.role === 'admin'}
                    online={isUserOnline(m.lastSeenAt)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#1C1E21] dark:text-[#E4E6EB]">
                      {m.displayName}
                    </p>
                    <p className="truncate text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                      {m.role === 'admin' ? 'إدارة التطبيق' : m.bio || 'اضغط للمراسلة'}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </aside>

      {/* Active Chat Thread */}
      <section
        className={`${
          mobileShowThread ? 'flex' : 'hidden md:flex'
        } min-h-0 flex-col`}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-[#3A3B3C]">
          <button
            type="button"
            onClick={() => setMobileShowThread(false)}
            className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-black/5 md:hidden dark:hover:bg-white/10"
            aria-label="العودة للمحادثات"
          >
            <ArrowRight className="h-5 w-5" />
          </button>

          {selectedMode === 'lounge' ? (
            <>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-white">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                  غرفة الجميع
                </h3>
                <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                  {members.length} عضو مسجل · فوري ومباشر
                </p>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => activeOtherUser && onOpenProfile?.(activeOtherUser.uid)}
              className="flex items-center gap-3 rounded-xl px-1 py-0.5 text-right transition hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Avatar
                name={activeOtherUser?.displayName || 'مستخدم'}
                src={activeOtherUser?.photoURL}
                size="md"
                isAdmin={activeOtherUser?.role === 'admin'}
                online={isUserOnline(activeOtherUser?.lastSeenAt)}
              />
              <div>
                <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                  {activeOtherUser?.displayName || 'محادثة خاصة'}
                </h3>
                <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                  {isUserOnline(activeOtherUser?.lastSeenAt) ? 'متصل الآن' : 'محادثة خاصة'}
                </p>
              </div>
            </button>
          )}
        </div>

        <div className="thin-scroll flex-1 space-y-3 overflow-y-auto p-4">
          {selectedMode === 'lounge' ? (
            loungeMsgs.length === 0 ? (
              <div className="flex h-full items-center justify-center text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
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
                        onClick={() => onOpenProfile?.(msg.senderId)}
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
                    <div className={`flex max-w-[78%] flex-col ${mine ? 'items-start' : 'items-end'}`}>
                      <span className="mb-0.5 text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                        {mine ? (
                          'أنت'
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenProfile?.(msg.senderId)}
                            className="font-semibold hover:underline"
                          >
                            {msg.senderName}
                          </button>
                        )}{' '}
                        · {formatRelativeAr(msg.createdAt)}
                      </span>
                      <div className="group flex items-center gap-1.5">
                        <div
                          className={`break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                            mine
                              ? 'bg-[#1877F2] text-white'
                              : 'bg-[#F0F2F5] text-[#1C1E21] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                          }`}
                        >
                          {msg.text}
                        </div>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => deleteLoungeMessage(msg.id)}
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
            <div className="flex h-full items-center justify-center text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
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
                  <div className="flex max-w-[78%] items-center gap-1.5">
                    <div
                      className={`break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                        mine
                          ? 'bg-[#1877F2] text-white'
                          : 'bg-[#F0F2F5] text-[#1C1E21] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                      }`}
                    >
                      {msg.text}
                    </div>
                    {canDelete && activeConvId && (
                      <button
                        type="button"
                        onClick={() => deleteDirectMessage(activeConvId, msg.id)}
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

        {me.isBanned ? (
          <div className="border-t border-slate-200 px-4 py-3 text-center text-xs font-semibold text-red-600 dark:border-[#3A3B3C]">
            حسابك موقوف من إرسال الرسائل حالياً.
          </div>
        ) : (
          <form
            onSubmit={handleSend}
            className="flex items-center gap-2 border-t border-slate-200 p-2.5 dark:border-[#3A3B3C]"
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
              className="min-h-[44px] flex-1 rounded-full bg-[#F0F2F5] px-4 text-sm text-[#1C1E21] outline-none focus:ring-2 focus:ring-[#1877F2]/30 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending}
              aria-label="إرسال"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#1877F2] text-white transition hover:bg-[#166FE5] disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
