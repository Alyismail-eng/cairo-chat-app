import { FormEvent, useEffect, useState } from 'react';
import {
  collection,
  getCountFromServer,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LifeBuoy,
  Loader2,
  Megaphone,
  Pin,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { APP_CONFIG, openSafeExternal } from '../config/appConfig';
import {
  auth,
  db,
  FIREBASE_CONFIG_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  createAnnouncement,
  deleteAnnouncement,
  deletePost,
  deleteSupportTicket,
  setUserBanned,
  setUserRole,
  togglePinPost,
  updateSupportTicketStatus,
} from '../lib/socialApi';
import {
  Announcement,
  formatRelativeAr,
  LIMITS,
  Post,
  SupportTicket,
  tsMillis,
  UserPrivate,
  UserProfile,
} from '../types/social';
import { Avatar } from './Avatar';

interface AdminPanelProps {
  me: UserProfile;
  members: UserProfile[];
}

export function AdminPanel({ me, members }: AdminPanelProps) {
  const [privateMap, setPrivateMap] = useState<Record<string, UserPrivate>>({});
  const [posts, setPosts] = useState<Post[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loungeCount, setLoungeCount] = useState<number>(0);

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [publishing, setPublishing] = useState(false);

  // Per-user password reset state (admin only)
  const [resettingUid, setResettingUid] = useState<string | null>(null);
  const [resetCooldowns, setResetCooldowns] = useState<Record<string, number>>({});
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));
  const [resetFeedback, setResetFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    const hasActive = Object.values(resetCooldowns).some((until) => until > nowSec);
    if (!hasActive) return;
    const t = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [resetCooldowns, nowSec]);

  const handleAdminSendReset = async (uid: string, displayName: string, email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail || cleanEmail === '—' || !cleanEmail.includes('@')) {
      setResetFeedback({
        type: 'error',
        text: `لا يوجد بريد إلكتروني مسجل للعضو ${displayName}.`,
      });
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    if ((resetCooldowns[uid] || 0) > now || resettingUid === uid) return;

    setResetFeedback(null);
    setResettingUid(uid);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      const until = Math.floor(Date.now() / 1000) + 30;
      setNowSec(Math.floor(Date.now() / 1000));
      setResetCooldowns((prev) => ({ ...prev, [uid]: until }));
      setResetFeedback({
        type: 'success',
        text: `تم إرسال رابط إعادة التعيين إلى ${cleanEmail} (${displayName}) — راجع Inbox وSpam.`,
      });
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const msg =
        code === 'auth/user-not-found'
          ? `الحساب غير موجود في Firebase Auth للبريد ${cleanEmail}.`
          : code === 'auth/invalid-email'
            ? `صيغة البريد غير صحيحة: ${cleanEmail}.`
            : code === 'auth/too-many-requests'
              ? 'تم تجاوز حد الإرسال مؤقتاً، انتظر قليلاً ثم أعد المحاولة.'
              : code === 'auth/network-request-failed'
                ? 'تعذر الاتصال بالإنترنت. تحقق من الشبكة.'
                : `فشل إرسال رابط إعادة التعيين إلى ${cleanEmail}.`;
      setResetFeedback({ type: 'error', text: msg });
    } finally {
      setResettingUid(null);
    }
  };

  useEffect(() => {
    const unsubPriv = onSnapshot(
      query(collection(db, 'userPrivate'), limit(100)),
      (snap) => {
        const map: Record<string, UserPrivate> = {};
        for (const d of snap.docs) {
          map[d.id] = d.data() as UserPrivate;
        }
        setPrivateMap(map);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'userPrivate')
    );

    const unsubPosts = onSnapshot(
      query(collection(db, 'posts'), where('visibility', '==', 'public'), limit(40)),
      (snap) => {
        setPosts(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }))
            .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'posts')
    );

    const unsubAnn = onSnapshot(
      query(collection(db, 'announcements'), where('visibility', '==', 'public'), limit(15)),
      (snap) => {
        setAnnouncements(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }))
            .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'announcements')
    );

    const unsubTickets = onSnapshot(
      query(collection(db, 'supportTickets'), limit(50)),
      (snap) => {
        setTickets(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicket, 'id'>) }))
            .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt))
        );
      },
      () => setTickets([])
    );

    getCountFromServer(query(collection(db, 'lounge'), where('channel', '==', 'general')))
      .then((res) => setLoungeCount(res.data().count))
      .catch(() => setLoungeCount(0));

    return () => {
      unsubPriv();
      unsubPosts();
      unsubAnn();
      unsubTickets();
    };
  }, []);

  const handlePublishAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim() || publishing) return;
    setPublishing(true);
    try {
      await createAnnouncement(me, { title: annTitle, body: annBody });
      setAnnTitle('');
      setAnnBody('');
    } finally {
      setPublishing(false);
    }
  };

  const bannedCount = members.filter((m) => m.isBanned).length;
  const firebaseBase = `https://console.firebase.google.com/project/${FIREBASE_CONFIG_PROJECT_ID}`;

  return (
    <div className="space-y-4">
      {/* Header & KPI strip */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
              لوحة تحكم الأدمن
            </h2>
            <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#B0B3B8]">
              تحكم كامل في الأعضاء، المنشورات، الإعلانات المثبتة، وروابط Firebase Console.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={`${firebaseBase}/firestore/databases/${FIRESTORE_DATABASE_ID}/data`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-[#1C1E21] hover:bg-slate-50 dark:border-[#4E4F50] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
            >
              قاعدة بيانات Firebase
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={`${firebaseBase}/authentication/providers`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-[#1C1E21] hover:bg-slate-50 dark:border-[#4E4F50] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
            >
              إعدادات تسجيل الدخول
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-[#F0F2F5] p-3 dark:bg-[#3A3B3C]">
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">الأعضاء</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#1C1E21] dark:text-[#E4E6EB]">
              {members.length}
            </p>
          </div>
          <div className="rounded-xl bg-[#F0F2F5] p-3 dark:bg-[#3A3B3C]">
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">المنشورات</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#1C1E21] dark:text-[#E4E6EB]">
              {posts.length}
            </p>
          </div>
          <div className="rounded-xl bg-[#F0F2F5] p-3 dark:bg-[#3A3B3C]">
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">رسائل الغرفة</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#1C1E21] dark:text-[#E4E6EB]">
              {loungeCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#F0F2F5] p-3 dark:bg-[#3A3B3C]">
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">الموقوفون</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
              {bannedCount}
            </p>
          </div>
        </div>
      </div>

      {/* Create Pinned Announcement */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <h3 className="flex items-center gap-2 font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
          <Megaphone className="h-4 w-4 text-[#1877F2]" />
          نشر إعلان مثبت أعلى الصفحة
        </h3>
        <form onSubmit={handlePublishAnnouncement} className="mt-3 space-y-2.5">
          <input
            type="text"
            maxLength={LIMITS.ANNOUNCEMENT_TITLE_MAX}
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            placeholder="عنوان الإعلان"
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
          />
          <textarea
            rows={2}
            maxLength={LIMITS.ANNOUNCEMENT_BODY_MAX}
            value={annBody}
            onChange={(e) => setAnnBody(e.target.value)}
            placeholder="محتوى الإعلان للجميع..."
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
          />
          <button
            type="submit"
            disabled={!annTitle.trim() || !annBody.trim() || publishing}
            className="min-h-[42px] rounded-xl bg-[#1877F2] px-5 text-sm font-bold text-white hover:bg-[#166FE5] disabled:opacity-50"
          >
            {publishing ? 'جاري النشر...' : 'نشر الإعلان'}
          </button>
        </form>

        {announcements.length > 0 && (
          <div className="mt-4 space-y-2 border-t border-slate-200 pt-3 dark:border-[#3A3B3C]">
            {announcements.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[#F0F2F5] px-3 py-2 text-xs dark:bg-[#3A3B3C]"
              >
                <div className="min-w-0">
                  <strong className="block truncate text-[#1C1E21] dark:text-[#E4E6EB]">
                    {a.title}
                  </strong>
                  <span className="truncate text-[#65676B] dark:text-[#B0B3B8]">{a.body}</span>
                </div>
                <button
                  type="button"
                  onClick={() => deleteAnnouncement(a.id)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                  aria-label="حذف الإعلان"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Members Management */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
          إدارة الأعضاء
        </h3>
        {resetFeedback && (
          <div
            className={`mt-3 flex items-start gap-2 rounded-xl border p-3 text-xs leading-relaxed ${
              resetFeedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200'
            }`}
          >
            {resetFeedback.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <p>{resetFeedback.text}</p>
          </div>
        )}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[660px] text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-[#65676B] dark:border-[#3A3B3C] dark:text-[#B0B3B8]">
                <th className="py-2 font-semibold">العضو</th>
                <th className="py-2 font-semibold">البريد الإلكتروني</th>
                <th className="py-2 font-semibold">الحالة</th>
                <th className="py-2 font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#3A3B3C]">
              {members.map((m) => {
                const email = privateMap[m.uid]?.email || '—';
                const isSelf = m.uid === me.uid;
                return (
                  <tr key={m.uid}>
                    <td className="py-2.5">
                      <div className="flex items-center gap-2.5">
                        <Avatar
                          name={m.displayName}
                          src={m.photoURL}
                          size="sm"
                          isAdmin={m.role === 'admin'}
                        />
                        <div>
                          <p className="font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                            {m.displayName}
                          </p>
                          <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                            {m.role === 'admin' ? 'مسؤول' : 'عضو'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td dir="ltr" className="py-2.5 text-left text-xs text-[#65676B] dark:text-[#B0B3B8]">
                      {email}
                    </td>
                    <td className="py-2.5 text-xs font-semibold">
                      {m.isBanned ? (
                        <span className="text-red-600 dark:text-red-400">موقوف</span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400">نشط</span>
                      )}
                    </td>
                    <td className="py-2.5">
                      {(() => {
                        const hasEmail = Boolean(email && email !== '—' && email.includes('@'));
                        const remaining = Math.max(0, (resetCooldowns[m.uid] || 0) - nowSec);
                        const isSendingReset = resettingUid === m.uid;
                        return (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!hasEmail || isSendingReset || remaining > 0}
                              onClick={() => handleAdminSendReset(m.uid, m.displayName, email)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-blue-300 bg-blue-50/60 px-2.5 text-xs font-semibold text-[#1877F2] transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-55 dark:border-blue-800 dark:bg-blue-950/30 dark:text-[#2D88FF]"
                            >
                              {isSendingReset ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <KeyRound className="h-3.5 w-3.5" />
                              )}
                              {isSendingReset
                                ? 'جاري الإرسال...'
                                : remaining > 0
                                  ? `إعادة بعد ${remaining}ث`
                                  : 'إرسال رابط Reset'}
                            </button>
                            {!isSelf ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setUserBanned(m.uid, !m.isBanned)}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold hover:bg-red-50 hover:text-red-600 dark:border-[#4E4F50] dark:hover:bg-red-950/30"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                  {m.isBanned ? 'فك الإيقاف' : 'إيقاف'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setUserRole(m.uid, m.role === 'admin' ? 'user' : 'admin')
                                  }
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold hover:bg-[#1877F2]/10 hover:text-[#1877F2] dark:border-[#4E4F50]"
                                >
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  {m.role === 'admin' ? 'سحب الإشراف' : 'ترقية أدمن'}
                                </button>
                              </>
                            ) : (
                              <span className="px-1 text-xs text-[#65676B]">حسابك</span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Posts Moderation */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
          إدارة المنشورات ({posts.length})
        </h3>
        <div className="mt-3 space-y-2">
          {posts.length === 0 ? (
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">لا توجد منشورات بعد.</p>
          ) : (
            posts.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-[#3A3B3C]"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                    {p.authorName} · {formatRelativeAr(p.createdAt)}
                  </p>
                  <p className="truncate text-sm text-[#65676B] dark:text-[#B0B3B8]">{p.text}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => togglePinPost(p.id, p.isPinned)}
                    className={`flex h-9 w-9 items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 ${
                      p.isPinned ? 'text-[#1877F2]' : 'text-[#65676B]'
                    }`}
                    aria-label="تثبيت"
                  >
                    <Pin className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePost(p.id)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    aria-label="حذف"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
      {/* Support Tickets (Admin Only) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <h3 className="flex items-center gap-2 font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
          <LifeBuoy className="h-4 w-4 text-[#1877F2]" />
          تذاكر الدعم والبلاغات ({tickets.length})
        </h3>
        <div className="mt-3 space-y-2.5">
          {tickets.length === 0 ? (
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
              لا توجد بلاغات أو اقتراحات حالياً.
            </p>
          ) : (
            tickets.map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-slate-200 p-3.5 dark:border-[#3A3B3C]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                      {t.subject}
                    </p>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                      {t.authorName} ({t.authorEmail}) · {formatRelativeAr(t.createdAt)} ·{' '}
                      <span
                        className={
                          t.status === 'resolved'
                            ? 'font-semibold text-emerald-600'
                            : 'font-semibold text-amber-600'
                        }
                      >
                        {t.status === 'resolved' ? 'تم الحل' : 'مفتوحة'}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateSupportTicketStatus(
                          t.id,
                          t.status === 'resolved' ? 'open' : 'resolved'
                        )
                      }
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold hover:bg-emerald-50 hover:text-emerald-700 dark:border-[#4E4F50]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t.status === 'resolved' ? 'إعادة فتح' : 'تم الحل'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const su = encodeURIComponent(`رد على: ${t.subject}`);
                        openSafeExternal(`mailto:${t.authorEmail}?subject=${su}`);
                      }}
                      className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-300 px-2.5 text-xs font-semibold hover:bg-black/5 dark:border-[#4E4F50]"
                    >
                      رد بالإيميل
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSupportTicket(t.id)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      aria-label="حذف التذكرة"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-line text-sm text-[#1C1E21] dark:text-[#E4E6EB]">
                  {t.body}
                </p>
              </div>
            ))
          )}
        </div>
        <p className="mt-3 text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
          {APP_CONFIG.COPYRIGHT_TEXT}
        </p>
      </div>
    </div>
  );
}
