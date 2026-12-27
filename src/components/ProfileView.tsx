import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowRight,
  Camera,
  Check,
  MessageSquare,
  Pencil,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressImageFile, isValidImageValue } from '../lib/imageUtils';
import {
  acceptFriendRequest,
  deletePost,
  makePairId,
  rejectOrCancelFriendRequest,
  removeFriend,
  sendFriendRequest,
  updateMyProfile,
} from '../lib/socialApi';
import {
  formatRelativeAr,
  FriendRequest,
  Friendship,
  isUserOnline,
  LIMITS,
  Post,
  tsMillis,
  UserProfile,
} from '../types/social';
import { Avatar } from './Avatar';

interface ProfileViewProps {
  me: UserProfile;
  target: UserProfile;
  isAdmin: boolean;
  onBackToMine?: () => void;
  onStartChat: (uid: string) => void;
  onProfileUpdated: (patch: { displayName: string; bio: string; photoURL: string }) => void;
}

export function ProfileView({
  me,
  target,
  isAdmin,
  onBackToMine,
  onStartChat,
  onProfileUpdated,
}: ProfileViewProps) {
  const isMe = target.uid === me.uid;
  const [posts, setPosts] = useState<Post[]>([]);
  const [friendCount, setFriendCount] = useState(0);
  const [myFriendships, setMyFriendships] = useState<Friendship[]>([]);
  const [myRequests, setMyRequests] = useState<FriendRequest[]>([]);

  // Edit state (for own profile)
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(target.displayName);
  const [bio, setBio] = useState(target.bio);
  const [photoURL, setPhotoURL] = useState(target.photoURL);
  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setName(target.displayName);
    setBio(target.bio);
    setPhotoURL(target.photoURL);
    setEditing(false);
    setNotice('');
    setErrorMsg('');
  }, [target.uid, target.displayName, target.bio, target.photoURL]);

  // Posts by target user
  useEffect(() => {
    const q = query(
      collection(db, 'posts'),
      where('visibility', '==', 'public'),
      where('authorId', '==', target.uid),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }))
          .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
        setPosts(list);
      },
      () => {
        // Fallback if composite index missing on target project
        const fallbackQ = query(collection(db, 'posts'), where('visibility', '==', 'public'), limit(60));
        onSnapshot(
          fallbackQ,
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }))
              .filter((p) => p.authorId === target.uid)
              .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
            setPosts(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'posts')
        );
      }
    );
    return unsub;
  }, [target.uid]);

  // Friendships for target user count
  useEffect(() => {
    const q = query(
      collection(db, 'friends'),
      where('participantIds', 'array-contains', target.uid),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setFriendCount(snap.size);
        if (isMe) {
          setMyFriendships(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Friendship, 'id'>) })));
        }
      },
      () => setFriendCount(0)
    );
    return unsub;
  }, [target.uid, isMe]);

  // My friend state when viewing another user
  useEffect(() => {
    if (isMe) return;
    const unsubF = onSnapshot(
      query(collection(db, 'friends'), where('participantIds', 'array-contains', me.uid), limit(100)),
      (snap) => setMyFriendships(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Friendship, 'id'>) }))),
      () => setMyFriendships([])
    );
    const unsubR = onSnapshot(
      query(collection(db, 'friendRequests'), where('participantIds', 'array-contains', me.uid), limit(100)),
      (snap) => setMyRequests(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequest, 'id'>) }))),
      () => setMyRequests([])
    );
    return () => {
      unsubF();
      unsubR();
    };
  }, [isMe, me.uid]);

  const pairId = makePairId(me.uid, target.uid);
  const isFriend = myFriendships.some((f) => f.id === pairId);
  const activeReq = myRequests.find((r) => r.id === pairId && r.status === 'pending');
  const online = isUserOnline(target.lastSeenAt);

  const handleAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setCompressing(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 256,
        quality: 0.72,
        maxDataUrlLength: 120_000,
      });
      setPhotoURL(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر ضغط الصورة.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNotice('');
    if (!name.trim()) {
      setErrorMsg('الاسم مطلوب.');
      return;
    }
    if (!isValidImageValue(photoURL)) {
      setErrorMsg('رابط الصورة يجب أن يبدأ بـ https:// أو يكون صورة مضغوطة من الجهاز.');
      return;
    }
    setSaving(true);
    try {
      const res = await updateMyProfile(me.uid, { displayName: name, bio, photoURL });
      onProfileUpdated({ displayName: name.trim(), bio: bio.trim(), photoURL: photoURL.trim() });
      setEditing(false);
      setNotice(
        res.queued
          ? 'تم حفظ التعديلات محلياً وستُزامن تلقائياً عند عودة الإنترنت.'
          : 'تم تحديث ملفك الشخصي بنجاح.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {!isMe && onBackToMine && (
        <button
          type="button"
          onClick={onBackToMine}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#1C1E21] shadow-sm transition hover:bg-slate-50 dark:bg-[#242526] dark:text-[#E4E6EB]"
        >
          <ArrowRight className="h-4 w-4" />
          العودة إلى ملفي الشخصي
        </button>
      )}

      {/* Profile Header Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <div className="h-24 bg-gradient-to-l from-[#1877F2] via-[#2D88FF] to-[#0D9488] sm:h-32" />
        <div className="px-5 pb-5">
          <div className="-mt-12 flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="rounded-full bg-white p-1 shadow dark:bg-[#242526]">
                <Avatar
                  name={target.displayName}
                  src={editing ? photoURL : target.photoURL}
                  size="xl"
                  isAdmin={target.role === 'admin'}
                  online={online}
                />
              </div>
              <div className="pb-1">
                <h2 className="font-display text-xl font-extrabold text-[#1C1E21] dark:text-[#E4E6EB] sm:text-2xl">
                  {target.displayName}
                </h2>
                <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                  {target.role === 'admin' ? 'مسؤول التطبيق' : 'عضو في واصل'} ·{' '}
                  {online ? (
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      متصل الآن
                    </span>
                  ) : (
                    `آخر ظهور ${formatRelativeAr(target.lastSeenAt)}`
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isMe ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditing((v) => !v);
                    setNotice('');
                  }}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#F0F2F5] px-4 text-sm font-semibold text-[#1C1E21] transition hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                >
                  <Pencil className="h-4 w-4" />
                  {editing ? 'إلغاء' : 'تعديل الملف الشخصي'}
                </button>
              ) : (
                <>
                  {isFriend ? (
                    <button
                      type="button"
                      onClick={() => removeFriend(me.uid, target.uid)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-xs font-semibold text-[#1C1E21] hover:bg-red-50 hover:text-red-600 dark:border-[#4E4F50] dark:text-[#E4E6EB]"
                    >
                      <UserMinus className="h-4 w-4" />
                      إلغاء الصداقة
                    </button>
                  ) : activeReq?.toUid === me.uid ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => acceptFriendRequest(activeReq.id, activeReq.participantIds)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#1877F2] px-4 text-xs font-bold text-white hover:bg-[#166FE5]"
                      >
                        <UserCheck className="h-4 w-4" />
                        قبول الطلب
                      </button>
                      <button
                        type="button"
                        onClick={() => rejectOrCancelFriendRequest(activeReq.id)}
                        className="inline-flex min-h-[42px] items-center rounded-xl border border-slate-300 px-3 text-xs font-semibold dark:border-[#4E4F50]"
                      >
                        رفض
                      </button>
                    </div>
                  ) : activeReq?.fromUid === me.uid ? (
                    <button
                      type="button"
                      onClick={() => rejectOrCancelFriendRequest(activeReq.id)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-xs font-semibold text-[#65676B] dark:border-[#4E4F50] dark:text-[#B0B3B8]"
                    >
                      إلغاء طلب الصداقة
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => sendFriendRequest(me, target)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#1877F2] px-4 text-xs font-bold text-white hover:bg-[#166FE5]"
                    >
                      <UserPlus className="h-4 w-4" />
                      إضافة صديق
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onStartChat(target.uid)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#F0F2F5] px-4 text-xs font-bold text-[#1C1E21] hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  >
                    <MessageSquare className="h-4 w-4 text-[#1877F2]" />
                    مراسلة
                  </button>
                </>
              )}
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-[#1C1E21] dark:text-[#E4E6EB]">
            {target.bio || (isMe ? 'أضف نبذة قصيرة عنك لتعريف أصدقائك بك.' : 'لا توجد نبذة مضافة بعد.')}
          </p>

          <div className="mt-4 flex items-center gap-6 border-t border-slate-200 pt-3 text-sm tabular-nums dark:border-[#3A3B3C]">
            <div>
              <strong className="font-display text-lg text-[#1C1E21] dark:text-[#E4E6EB]">
                {posts.length}
              </strong>{' '}
              <span className="text-xs text-[#65676B] dark:text-[#B0B3B8]">منشور</span>
            </div>
            <div>
              <strong className="font-display text-lg text-[#1C1E21] dark:text-[#E4E6EB]">
                {friendCount}
              </strong>{' '}
              <span className="text-xs text-[#65676B] dark:text-[#B0B3B8]">صديق</span>
            </div>
          </div>

          {notice && (
            <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <Check className="h-4 w-4" />
              {notice}
            </p>
          )}

          {editing && isMe && (
            <form onSubmit={handleSave} className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-[#3A3B3C]">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  الاسم الظاهر
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.NAME_MAX}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  النبذة (Bio)
                </label>
                <textarea
                  rows={2}
                  maxLength={LIMITS.BIO_MAX}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  الصورة الشخصية (من الجهاز أو رابط https://)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#F0F2F5] px-3.5 text-xs font-semibold text-[#1C1E21] hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]">
                    <Camera className="h-4 w-4 text-[#1877F2]" />
                    <span>{compressing ? 'جاري الضغط...' : 'اختر صورة من الجهاز'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleAvatarFile}
                    />
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={photoURL.startsWith('data:image/') ? '' : photoURL}
                    onChange={(e) => setPhotoURL(e.target.value)}
                    placeholder="https://..."
                    className="min-h-[42px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-left text-xs outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
                  />
                </div>
              </div>
              {errorMsg && <p className="text-xs font-medium text-red-600">{errorMsg}</p>}
              <button
                type="submit"
                disabled={saving || compressing}
                className="min-h-[42px] rounded-xl bg-[#1877F2] px-6 text-sm font-bold text-white hover:bg-[#166FE5] disabled:opacity-50"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ التغييرات'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* User's Posts */}
      <div className="space-y-3">
        <h3 className="px-1 font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
          منشورات {isMe ? 'حسابك' : target.displayName} ({posts.length})
        </h3>
        {posts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-[#65676B] shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526] dark:text-[#B0B3B8]">
            لا توجد منشورات بعد.
          </div>
        ) : (
          posts.map((post) => (
            <article
              key={post.id}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]"
            >
              <div className="flex items-start justify-between px-4 pt-4">
                <div className="flex items-center gap-2.5">
                  <Avatar name={post.authorName} src={post.authorPhoto} size="sm" isAdmin={post.authorRole === 'admin'} />
                  <div>
                    <p className="text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">{post.authorName}</p>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                      {formatRelativeAr(post.createdAt)}
                      {post.feeling ? ` · ${post.feeling}` : ''}
                    </p>
                  </div>
                </div>
                {(isAdmin || post.authorId === me.uid) && (
                  <button
                    type="button"
                    onClick={() => deletePost(post.id)}
                    aria-label="حذف المنشور"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#65676B] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="mt-2.5 whitespace-pre-line break-words px-4 pb-3 text-sm leading-relaxed text-[#1C1E21] dark:text-[#E4E6EB]">
                {post.text}
              </p>
              {post.imageUrl && (post.imageUrl.startsWith('https://') || post.imageUrl.startsWith('data:image/')) && (
                <img
                  src={post.imageUrl}
                  alt="صورة المنشور"
                  referrerPolicy="no-referrer"
                  className="max-h-[420px] w-full object-cover"
                />
              )}
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 text-xs tabular-nums text-[#65676B] dark:border-[#3A3B3C] dark:text-[#B0B3B8]">
                <span>{post.likesCount} إعجاب</span>
                <span>{post.commentsCount} تعليق</span>
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
