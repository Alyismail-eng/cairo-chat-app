import { FormEvent, useState } from 'react';
import { Check, MessageSquare, Pencil, Search } from 'lucide-react';
import { updateMyProfile } from '../lib/socialApi';
import { getUserId, isAdminProfile, LIMITS, UserProfile } from '../types/social';
import { Avatar } from './Avatar';

interface MembersViewProps {
  me: UserProfile;
  members: UserProfile[];
  onStartChat: (targetUser: Partial<UserProfile>) => void;
  onProfileUpdated: (patch: { displayName: string; bio: string; photoURL: string }) => void;
}

export function MembersView({ me, members, onStartChat, onProfileUpdated }: MembersViewProps) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [photoURL, setPhotoURL] = useState(me.photoURL);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [err, setErr] = useState('');

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!name.trim()) {
      setErr('الاسم مطلوب.');
      return;
    }
    if (photoURL.trim() && !photoURL.trim().startsWith('https://')) {
      setErr('رابط الصورة يجب أن يبدأ بـ https://');
      return;
    }
    setSaving(true);
    try {
      await updateMyProfile(me.uid, { displayName: name, bio, photoURL });
      onProfileUpdated({ displayName: name.trim(), bio: bio.trim(), photoURL: photoURL.trim() });
      setEditing(false);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  const filtered = members.filter((m) => {
    const q = search.trim().toLowerCase();
    return !q || m.displayName.toLowerCase().includes(q) || m.bio.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-4">
      {/* My Profile Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Avatar name={me.displayName} src={me.photoURL} size="xl" isAdmin={me.role === 'admin'} />
            <div>
              <h2 className="font-display text-xl font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                {me.displayName}
              </h2>
              <p className="mt-0.5 text-sm text-[#65676B] dark:text-[#B0B3B8]">
                {me.bio || 'أضف نبذة قصيرة عنك ليظهر ملفك بشكل أجمل للأصدقاء.'}
              </p>
              <p className="mt-1 text-xs font-medium text-[#1877F2] dark:text-[#2D88FF]">
                {me.role === 'admin' ? 'مسؤول التطبيق (أدمن)' : 'عضو'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setName(me.displayName);
              setBio(me.bio);
              setPhotoURL(me.photoURL);
              setEditing((v) => !v);
            }}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#F0F2F5] px-4 text-sm font-semibold text-[#1C1E21] transition hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]"
          >
            <Pencil className="h-4 w-4" />
            {editing ? 'إلغاء التعديل' : 'تعديل الملف الشخصي'}
          </button>
        </div>

        {savedNotice && (
          <p className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <Check className="h-4 w-4" /> تم تحديث ملفك الشخصي بنجاح.
          </p>
        )}

        {editing && (
          <form onSubmit={handleSave} className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-[#3A3B3C]">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                الاسم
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
                نبذة عنك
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
                رابط الصورة الشخصية (https://...)
              </label>
              <input
                type="url"
                dir="ltr"
                value={photoURL}
                onChange={(e) => setPhotoURL(e.target.value)}
                placeholder="https://..."
                className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-left text-xs outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
              />
            </div>
            {err && <p className="text-xs font-medium text-red-600">{err}</p>}
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] rounded-xl bg-[#1877F2] px-6 text-sm font-bold text-white hover:bg-[#166FE5] disabled:opacity-50"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ التغييرات'}
            </button>
          </form>
        )}
      </div>

      {/* Directory */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-lg font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            الأعضاء المسجلون ({members.length})
          </h3>
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث بالاسم..."
              className="min-h-[40px] w-full rounded-full bg-[#F0F2F5] pr-9 pl-3 text-sm outline-none focus:ring-2 focus:ring-[#1877F2]/30 dark:bg-[#3A3B3C]"
            />
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {filtered.map((m) => (
            <div
              key={m.uid}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-[#3A3B3C]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={m.displayName} src={m.photoURL} size="md" isAdmin={m.role === 'admin'} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                    {m.displayName}
                  </p>
                  <p className="truncate text-xs text-[#65676B] dark:text-[#B0B3B8]">
                    {m.role === 'admin' ? 'إدارة' : m.bio || 'عضو في واصل'}
                  </p>
                </div>
              </div>
              {getUserId(m) !== me.uid && !isAdminProfile(m) && (
                <button
                  type="button"
                  onClick={() => onStartChat(m)}
                  className="relative z-10 pointer-events-auto inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg bg-[#1877F2]/10 px-3 text-xs font-semibold text-[#1877F2] transition hover:bg-[#1877F2] hover:text-white dark:bg-[#2D88FF]/15 dark:text-[#2D88FF] dark:hover:bg-[#2D88FF] dark:hover:text-white"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  إرسال رسالة
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
