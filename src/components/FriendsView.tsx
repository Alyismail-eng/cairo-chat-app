import { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  Check,
  MessageSquare,
  Search,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  acceptFriendRequest,
  followUser,
  formatChatErrorAr,
  makeFollowId,
  makePairId,
  rejectOrCancelFriendRequest,
  removeFriend,
  sendFriendRequest,
  unfollowUser,
} from '../lib/socialApi';
import {
  Follow,
  formatRelativeAr,
  FriendRequest,
  Friendship,
  getUserId,
  isAdminProfile,
  isUserOnline,
  UserProfile,
} from '../types/social';
import { Avatar } from './Avatar';

interface FriendsViewProps {
  me: UserProfile;
  members: UserProfile[];
  onStartChat: (targetUser: Partial<UserProfile>) => void;
  onOpenProfile: (uid: string) => void;
}

export function FriendsView({ me, members, onStartChat, onOpenProfile }: FriendsViewProps) {
  const [search, setSearch] = useState('');
  const [subTab, setSubTab] = useState<'all' | 'friends' | 'requests'>('all');
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [myFollows, setMyFollows] = useState<Follow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    const unsubF = onSnapshot(
      query(collection(db, 'friends'), where('participantIds', 'array-contains', me.uid), limit(100)),
      (snap) => {
        setFriendships(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Friendship, 'id'>) })));
      },
      () => setFriendships([])
    );

    const unsubR = onSnapshot(
      query(collection(db, 'friendRequests'), where('participantIds', 'array-contains', me.uid), limit(100)),
      (snap) => {
        setRequests(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequest, 'id'>) })));
      },
      () => setRequests([])
    );

    const unsubFollows = onSnapshot(
      query(collection(db, 'follows'), where('followerUid', '==', me.uid), limit(100)),
      (snap) => {
        setMyFollows(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Follow, 'id'>) })));
      },
      () => setMyFollows([])
    );

    return () => {
      unsubF();
      unsubR();
      unsubFollows();
    };
  }, [me.uid]);

  const membersById = useMemo(() => {
    const map: Record<string, UserProfile> = {};
    for (const m of members) map[m.uid] = m;
    return map;
  }, [members]);

  const friendUids = useMemo(() => {
    const set = new Set<string>();
    for (const f of friendships) {
      const other = f.participantIds.find((id) => id !== me.uid);
      if (other) set.add(other);
    }
    return set;
  }, [friendships, me.uid]);

  const incomingRequests = requests.filter((r) => r.status === 'pending' && r.toUid === me.uid);
  const outgoingByPair = useMemo(() => {
    const map: Record<string, FriendRequest> = {};
    for (const r of requests) {
      if (r.status === 'pending') map[r.id] = r;
    }
    return map;
  }, [requests]);

  const runAction = async (id: string, fn: () => Promise<void>) => {
    setActionError('');
    setBusyId(id);
    try {
      await fn();
    } catch (err) {
      console.error('FriendsView action failed:', err);
      setActionError(formatChatErrorAr(err, 'تعذر إتمام الطلب، حاول مرة أخرى.'));
    } finally {
      setBusyId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const visibleMembers = members
    .filter((m) => m.uid !== me.uid)
    .filter((m) => {
      if (subTab === 'friends' && !friendUids.has(m.uid)) return false;
      return !q || m.displayName.toLowerCase().includes(q) || m.bio.toLowerCase().includes(q);
    });

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
              الأصدقاء والأعضاء
            </h2>
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
              {friendUids.size} صديق · {incomingRequests.length} طلب وارد · {members.length} عضو
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث عن عضو..."
              className="min-h-[42px] w-full rounded-full bg-[#F0F2F5] pr-9 pl-3 text-sm outline-none focus:ring-2 focus:ring-[#1877F2]/30 dark:bg-[#3A3B3C]"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-xl bg-[#F0F2F5] p-1 dark:bg-[#3A3B3C]">
          <button
            type="button"
            onClick={() => setSubTab('all')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition sm:text-sm ${
              subTab === 'all'
                ? 'bg-white text-[#1877F2] shadow-sm dark:bg-[#242526] dark:text-[#2D88FF]'
                : 'text-[#65676B] dark:text-[#B0B3B8]'
            }`}
          >
            الكل ({Math.max(0, members.length - 1)})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('friends')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition sm:text-sm ${
              subTab === 'friends'
                ? 'bg-white text-[#1877F2] shadow-sm dark:bg-[#242526] dark:text-[#2D88FF]'
                : 'text-[#65676B] dark:text-[#B0B3B8]'
            }`}
          >
            أصدقائي ({friendUids.size})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition sm:text-sm ${
              subTab === 'requests'
                ? 'bg-white text-[#1877F2] shadow-sm dark:bg-[#242526] dark:text-[#2D88FF]'
                : 'text-[#65676B] dark:text-[#B0B3B8]'
            }`}
          >
            الطلبات ({incomingRequests.length})
          </button>
        </div>

        {actionError && (
          <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {actionError}
          </p>
        )}
      </div>

      {/* Incoming Friend Requests */}
      {(subTab === 'requests' || (subTab === 'all' && incomingRequests.length > 0)) && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
          <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            طلبات الصداقة الواردة ({incomingRequests.length})
          </h3>
          {incomingRequests.length === 0 ? (
            <p className="mt-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
              لا توجد طلبات صداقة حالياً.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {incomingRequests.map((req) => {
                const sender = membersById[req.fromUid];
                return (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-[#3A3B3C]"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile(req.fromUid)}
                      className="flex items-center gap-3 text-right"
                    >
                      <Avatar
                        name={sender?.displayName || req.fromName}
                        src={sender?.photoURL || req.fromPhoto}
                        size="md"
                        isAdmin={sender?.role === 'admin'}
                        online={isUserOnline(sender?.lastSeenAt)}
                      />
                      <div>
                        <p className="text-sm font-bold text-[#1C1E21] hover:underline dark:text-[#E4E6EB]">
                          {sender?.displayName || req.fromName}
                        </p>
                        <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                          أرسل طلب صداقة · {formatRelativeAr(req.createdAt)}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() =>
                          runAction(req.id, () => acceptFriendRequest(req.id, req.participantIds))
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#1877F2] px-4 text-xs font-bold text-white hover:bg-[#166FE5] disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        قبول
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() =>
                          runAction(req.id, () => rejectOrCancelFriendRequest(req.id))
                        }
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-300 px-3 text-xs font-semibold hover:bg-red-50 hover:text-red-600 dark:border-[#4E4F50]"
                      >
                        <X className="h-3.5 w-3.5" />
                        رفض
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Members / Friends Grid */}
      {subTab !== 'requests' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
          <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            {subTab === 'friends' ? 'قائمة أصدقائك' : 'كل الأعضاء'}
          </h3>
          {visibleMembers.length === 0 ? (
            <p className="mt-3 text-sm text-[#65676B] dark:text-[#B0B3B8]">
              {subTab === 'friends'
                ? 'لم تُضف أصدقاء بعد. أرسل طلب صداقة لأي عضو من تبويب «الكل».'
                : 'لا توجد نتائج مطابقة لبحثك.'}
            </p>
          ) : (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {visibleMembers.map((m) => {
                const pairId = makePairId(me.uid, m.uid);
                const isFriend = friendUids.has(m.uid);
                const pendingReq = outgoingByPair[pairId];
                const online = isUserOnline(m.lastSeenAt);

                return (
                  <div
                    key={m.uid}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-[#3A3B3C]"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile(m.uid)}
                      className="flex items-center gap-3 text-right"
                    >
                      <Avatar
                        name={m.displayName}
                        src={m.photoURL}
                        size="md"
                        isAdmin={m.role === 'admin'}
                        online={online}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-[#1C1E21] hover:underline dark:text-[#E4E6EB]">
                          {m.displayName}
                        </p>
                        <p className="truncate text-xs text-[#65676B] dark:text-[#B0B3B8]">
                          {online ? (
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              متصل الآن
                            </span>
                          ) : (
                            `غير متصل · ${formatRelativeAr(m.lastSeenAt)}`
                          )}
                        </p>
                      </div>
                    </button>

                    <div className="relative z-10 flex items-center gap-2 pointer-events-auto">
                      {isAdminProfile(m) ? (
                        (() => {
                          const followId = makeFollowId(me.uid, m.uid);
                          const following = myFollows.some((f) => f.id === followId);
                          return (
                            <button
                              type="button"
                              disabled={busyId === followId}
                              onClick={() =>
                                runAction(followId, () =>
                                  following ? unfollowUser(me.uid, m.uid) : followUser(me, m)
                                )
                              }
                              className={`inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-bold transition disabled:opacity-50 ${
                                following
                                  ? 'border border-slate-300 bg-white text-[#1C1E21] hover:bg-slate-50 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                                  : 'bg-[#1877F2] text-white hover:bg-[#166FE5]'
                              }`}
                            >
                              {following ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  متابَع
                                </>
                              ) : (
                                <>
                                  <UserPlus className="h-3.5 w-3.5" />
                                  متابعة
                                </>
                              )}
                            </button>
                          );
                        })()
                      ) : isFriend ? (
                        <button
                          type="button"
                          disabled={busyId === pairId}
                          onClick={() => runAction(pairId, () => removeFriend(me.uid, m.uid))}
                          className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold hover:bg-red-50 hover:text-red-600 dark:border-[#4E4F50]"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                          إزالة
                        </button>
                      ) : pendingReq?.fromUid === me.uid ? (
                        <button
                          type="button"
                          disabled={busyId === pairId}
                          onClick={() =>
                            runAction(pairId, () => rejectOrCancelFriendRequest(pairId))
                          }
                          className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold text-[#65676B] dark:border-[#4E4F50] dark:text-[#B0B3B8]"
                        >
                          إلغاء الطلب
                        </button>
                      ) : pendingReq?.toUid === me.uid ? (
                        <button
                          type="button"
                          disabled={busyId === pairId}
                          onClick={() =>
                            runAction(pairId, () =>
                              acceptFriendRequest(pairId, pendingReq.participantIds)
                            )
                          }
                          className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#1877F2] px-2.5 text-xs font-bold text-white hover:bg-[#166FE5]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          قبول
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === pairId}
                          onClick={() => runAction(pairId, () => sendFriendRequest(me, m))}
                          className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#1877F2] px-2.5 text-xs font-bold text-white hover:bg-[#166FE5]"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          إضافة صديق
                        </button>
                      )}

                      {!isAdminProfile(m) && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionError('');
                            if (me.isBanned) {
                              setActionError('حسابك موقوف حالياً ولا يمكنك إرسال رسائل.');
                              return;
                            }
                            const targetUid = getUserId(m);
                            if (!targetUid) {
                              setActionError('تعذر تحديد معرف هذا المستخدم.');
                              console.error('FriendsView openChat missing target UID:', m);
                              return;
                            }
                            onStartChat(m);
                          }}
                          className="relative z-10 pointer-events-auto inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-[#F0F2F5] px-3 text-xs font-semibold text-[#1C1E21] hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                        >
                          <MessageSquare className="h-3.5 w-3.5 text-[#1877F2]" />
                          إرسال رسالة
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
