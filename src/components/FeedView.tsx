import { FormEvent, useEffect, useState } from 'react';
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
import {
  Heart,
  Image as ImageIcon,
  Megaphone,
  MessageCircle,
  Pin,
  Send,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  addPostComment,
  createPost,
  deleteAnnouncement,
  deletePost,
  deletePostComment,
  togglePinPost,
  togglePostLike,
} from '../lib/socialApi';
import {
  Announcement,
  formatRelativeAr,
  LIMITS,
  Post,
  PostComment,
  tsMillis,
  UserProfile,
} from '../types/social';
import { Avatar } from './Avatar';

interface FeedViewProps {
  me: UserProfile;
  isAdmin: boolean;
  onMessageAuthor: (uid: string) => void;
}

const FEELINGS = ['', 'سعيد', 'متحمس', 'يفكر', 'ممتن', 'مستريح'];

function CommentsDrawer({
  post,
  me,
  isAdmin,
}: {
  post: Post;
  me: UserProfile;
  isAdmin: boolean;
}) {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const path = `posts/${post.id}/comments`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PostComment, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [post.id]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending || me.isBanned) return;
    setSending(true);
    try {
      await addPostComment(post.id, me, text);
      setText('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="border-t border-slate-200 px-4 py-3 dark:border-[#3A3B3C]">
      <div className="space-y-2.5">
        {comments.length === 0 ? (
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
            كن أول من يعلّق على هذا المنشور.
          </p>
        ) : (
          comments.map((c) => {
            const canDelete = isAdmin || c.authorId === me.uid;
            return (
              <div key={c.id} className="flex items-start gap-2">
                <Avatar name={c.authorName} src={c.authorPhoto} size="xs" />
                <div className="min-w-0 flex-1">
                  <div className="inline-block max-w-full rounded-2xl bg-[#F0F2F5] px-3 py-2 dark:bg-[#3A3B3C]">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                        {c.authorName}
                      </span>
                      <span className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                        {formatRelativeAr(c.createdAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 break-words text-sm leading-relaxed text-[#1C1E21] dark:text-[#E4E6EB]">
                      {c.text}
                    </p>
                  </div>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => deletePostComment(post.id, c.id)}
                    aria-label="حذف التعليق"
                    className="mt-1 flex h-7 w-7 items-center justify-center rounded-lg text-[#65676B] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {!me.isBanned && (
        <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
          <Avatar name={me.displayName} src={me.photoURL} size="xs" />
          <input
            type="text"
            maxLength={LIMITS.COMMENT_TEXT_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="اكتب تعليقاً..."
            className="min-h-[40px] flex-1 rounded-full bg-[#F0F2F5] px-3.5 text-sm text-[#1C1E21] outline-none focus:ring-2 focus:ring-[#1877F2]/30 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-[#1877F2] text-white transition hover:bg-[#166FE5] disabled:opacity-40"
            aria-label="إرسال التعليق"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      )}
    </div>
  );
}

export function FeedView({ me, isAdmin, onMessageAuthor }: FeedViewProps) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});

  // Composer
  const [postText, setPostText] = useState('');
  const [feeling, setFeeling] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [showImageInput, setShowImageInput] = useState(false);
  const [posting, setPosting] = useState(false);
  const [composerError, setComposerError] = useState('');

  useEffect(() => {
    const annQuery = query(
      collection(db, 'announcements'),
      where('visibility', '==', 'public'),
      limit(10)
    );
    const unsubAnn = onSnapshot(
      annQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }))
          .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
        setAnnouncements(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'announcements')
    );

    const postsQuery = query(
      collection(db, 'posts'),
      where('visibility', '==', 'public'),
      limit(40)
    );
    const unsubPosts = onSnapshot(
      postsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }))
          .sort((a, b) => {
            if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
            return tsMillis(b.createdAt) - tsMillis(a.createdAt);
          });
        setPosts(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'posts')
    );

    return () => {
      unsubAnn();
      unsubPosts();
    };
  }, []);

  // Load current user's likes for visible posts once per post-set change
  const postKey = posts.map((p) => p.id).join(',');
  useEffect(() => {
    if (!postKey) return;
    let cancelled = false;
    const ids = postKey.split(',');
    Promise.all(
      ids.map(async (id) => {
        try {
          const snap = await getDoc(doc(db, 'posts', id, 'likes', me.uid));
          return [id, snap.exists()] as const;
        } catch {
          return [id, false] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      const map: Record<string, boolean> = {};
      for (const [id, liked] of entries) map[id] = liked;
      setLikedIds(map);
    });
    return () => {
      cancelled = true;
    };
  }, [postKey, me.uid]);

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    setComposerError('');
    if (!postText.trim()) return;
    if (me.isBanned) {
      setComposerError('حسابك موقوف مؤقتاً من قبل الإدارة.');
      return;
    }
    if (imageUrl.trim() && !imageUrl.trim().startsWith('https://')) {
      setComposerError('رابط الصورة يجب أن يبدأ بـ https://');
      return;
    }

    setPosting(true);
    try {
      await createPost(me, { text: postText, feeling, imageUrl });
      setPostText('');
      setFeeling('');
      setImageUrl('');
      setShowImageInput(false);
    } finally {
      setPosting(false);
    }
  };

  const handleLike = async (post: Post) => {
    if (me.isBanned) return;
    const wasLiked = Boolean(likedIds[post.id]);
    setLikedIds((prev) => ({ ...prev, [post.id]: !wasLiked }));
    try {
      await togglePostLike(post.id, me.uid, wasLiked);
    } catch {
      setLikedIds((prev) => ({ ...prev, [post.id]: wasLiked }));
    }
  };

  return (
    <div className="space-y-4">
      {/* Admin Pinned Announcements */}
      {announcements.map((a) => (
        <div
          key={a.id}
          className="rounded-2xl border border-[#1877F2]/30 bg-[#1877F2]/5 p-4 dark:border-[#2D88FF]/30 dark:bg-[#2D88FF]/10"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Megaphone className="mt-0.5 h-5 w-5 shrink-0 text-[#1877F2] dark:text-[#2D88FF]" />
              <div>
                <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                  {a.title}
                </h3>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-[#1C1E21]/90 dark:text-[#E4E6EB]/90">
                  {a.body}
                </p>
                <p className="mt-1.5 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                  إعلان من الإدارة · {a.authorName} · {formatRelativeAr(a.createdAt)}
                </p>
              </div>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => deleteAnnouncement(a.id)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#65676B] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                aria-label="حذف الإعلان"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      ))}

      {/* Post Composer */}
      {!me.isBanned ? (
        <form
          onSubmit={handlePublish}
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]"
        >
          <div className="flex items-start gap-3">
            <Avatar name={me.displayName} src={me.photoURL} size="md" isAdmin={me.role === 'admin'} />
            <textarea
              rows={2}
              maxLength={LIMITS.POST_TEXT_MAX}
              value={postText}
              onChange={(e) => setPostText(e.target.value)}
              placeholder={`بماذا تفكر يا ${me.displayName.split(' ')[0]}؟`}
              className="w-full resize-none rounded-2xl bg-[#F0F2F5] px-4 py-2.5 text-sm leading-relaxed text-[#1C1E21] outline-none transition focus:ring-2 focus:ring-[#1877F2]/30 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
          </div>

          {showImageInput && (
            <div className="mt-3">
              <input
                type="url"
                dir="ltr"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://example.com/photo.jpg"
                className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-left text-xs outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
              />
            </div>
          )}

          {composerError && (
            <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">{composerError}</p>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-[#3A3B3C]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowImageInput((v) => !v)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-[#65676B] transition hover:bg-black/5 dark:text-[#B0B3B8] dark:hover:bg-white/10"
              >
                <ImageIcon className="h-4 w-4 text-emerald-600" />
                رابط صورة
              </button>
              <select
                value={feeling}
                onChange={(e) => setFeeling(e.target.value)}
                aria-label="الشعور"
                className="min-h-[38px] rounded-lg border border-slate-200 bg-transparent px-2.5 text-xs font-semibold text-[#65676B] outline-none dark:border-[#3A3B3C] dark:text-[#B0B3B8]"
              >
                <option value="">شعور (اختياري)</option>
                {FEELINGS.filter(Boolean).map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={!postText.trim() || posting}
              className="min-h-[40px] rounded-xl bg-[#1877F2] px-6 text-sm font-bold text-white transition hover:bg-[#166FE5] disabled:opacity-45"
            >
              {posting ? 'جاري النشر...' : 'نشر'}
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
          تم إيقاف حسابك مؤقتاً من النشر والتفاعل بواسطة الإدارة.
        </div>
      )}

      {/* Feed Stream */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-[#3A3B3C] dark:bg-[#242526]"
            />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
          <h3 className="font-display text-lg font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            ابدأ أول منشور في مجتمع واصل
          </h3>
          <p className="mt-1 text-sm text-[#65676B] dark:text-[#B0B3B8]">
            شارك فكرة أو خبر أو صورة مع أصدقائك ليبدأ التفاعل فوراً.
          </p>
        </div>
      ) : (
        posts.map((post) => {
          const liked = Boolean(likedIds[post.id]);
          const commentsOpen = Boolean(openComments[post.id]);
          const canDelete = isAdmin || post.authorId === me.uid;
          return (
            <article
              key={post.id}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]"
            >
              <div className="flex items-start justify-between gap-3 px-4 pt-4">
                <div className="flex items-center gap-3">
                  <Avatar
                    name={post.authorName}
                    src={post.authorPhoto}
                    size="md"
                    isAdmin={post.authorRole === 'admin'}
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-sm">
                      <button
                        type="button"
                        onClick={() => {
                          if (post.authorId !== me.uid) onMessageAuthor(post.authorId);
                        }}
                        className="font-bold text-[#1C1E21] hover:underline dark:text-[#E4E6EB]"
                      >
                        {post.authorName}
                      </button>
                      {post.feeling && (
                        <span className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                          · يشعر أنه {post.feeling}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                      <span>{formatRelativeAr(post.createdAt)}</span>
                      {post.isPinned && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5 font-semibold text-[#1877F2] dark:text-[#2D88FF]">
                            <Pin className="h-3 w-3" /> مثبّت
                          </span>
                        </>
                      )}
                      {post.authorRole === 'admin' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>إدارة</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => togglePinPost(post.id, post.isPinned)}
                      aria-label={post.isPinned ? 'إلغاء التثبيت' : 'تثبيت المنشور'}
                      className={`flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-black/5 dark:hover:bg-white/10 ${
                        post.isPinned ? 'text-[#1877F2]' : 'text-[#65676B] dark:text-[#B0B3B8]'
                      }`}
                    >
                      <Pin className="h-4 w-4" />
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => deletePost(post.id)}
                      aria-label="حذف المنشور"
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-[#65676B] transition hover:bg-red-50 hover:text-red-600 dark:text-[#B0B3B8] dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <p className="mt-3 whitespace-pre-line break-words px-4 text-[15px] leading-relaxed text-[#1C1E21] dark:text-[#E4E6EB]">
                {post.text}
              </p>

              {post.imageUrl && post.imageUrl.startsWith('https://') && (
                <div className="mt-3 bg-black/5 dark:bg-black/30">
                  <img
                    src={post.imageUrl}
                    alt="صورة المنشور"
                    referrerPolicy="no-referrer"
                    className="max-h-[460px] w-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                </div>
              )}

              {/* Metrics row (unboxed tabular numerals) */}
              <div className="flex items-center justify-between px-4 py-2 text-xs tabular-nums text-[#65676B] dark:text-[#B0B3B8]">
                <span>{post.likesCount} إعجاب</span>
                <span>{post.commentsCount} تعليق</span>
              </div>

              {/* Action bar */}
              <div className="grid grid-cols-2 border-t border-slate-200 px-2 py-1 dark:border-[#3A3B3C]">
                <button
                  type="button"
                  onClick={() => handleLike(post)}
                  disabled={me.isBanned}
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-semibold transition hover:bg-black/5 dark:hover:bg-white/10 ${
                    liked ? 'text-[#1877F2] dark:text-[#2D88FF]' : 'text-[#65676B] dark:text-[#B0B3B8]'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} />
                  <span>أعجبني</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOpenComments((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                  }
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-semibold text-[#65676B] transition hover:bg-black/5 dark:text-[#B0B3B8] dark:hover:bg-white/10"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>تعليق</span>
                </button>
              </div>

              {commentsOpen && <CommentsDrawer post={post} me={me} isAdmin={isAdmin} />}
            </article>
          );
        })
      )}
    </div>
  );
}
