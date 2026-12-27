import { useEffect, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, signOut, User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  Home,
  LogOut,
  MessageCircle,
  Moon,
  ShieldCheck,
  Sun,
  Users,
  WifiOff,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AuthPage } from './components/AuthPage';
import { Avatar } from './components/Avatar';
import { ChatView } from './components/ChatView';
import { FeedView } from './components/FeedView';
import { MembersView } from './components/MembersView';
import { OfflineP2PView } from './components/OfflineP2PView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { auth, db, handleFirestoreError, OperationType, testConnection } from './lib/firebase';
import { ensureUserProfile, isVerifiedBootstrapAdmin } from './lib/socialApi';
import { AppTab, UserProfile } from './types/social';

const THEME_KEY = 'wasel_theme_dark_v1';

export default function App() {
  const isOnline = useOnlineStatus();

  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [tab, setTab] = useState<AppTab>('feed');
  const [guestOfflineMode, setGuestOfflineMode] = useState(false);
  const [chatTargetUid, setChatTargetUid] = useState<string | null>(null);
  const [verifySent, setVerifySent] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem(THEME_KEY, dark ? '1' : '0');
    } catch {
      // ignore
    }
  }, [dark]);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFbUser(user);
      if (user) {
        setGuestOfflineMode(false);
        try {
          const prof = await ensureUserProfile(user);
          setProfile(prof);
        } catch (err) {
          console.error('Failed to sync profile:', err);
          setProfile({
            uid: user.uid,
            displayName: user.displayName || user.email?.split('@')[0] || 'مستخدم واصل',
            photoURL: user.photoURL?.startsWith('https://') ? user.photoURL : '',
            bio: '',
            role: isVerifiedBootstrapAdmin(user) ? 'admin' : 'user',
            isBanned: false,
          });
        }
      } else {
        setProfile(null);
        setMembers([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Real-time members list (only when authenticated)
  useEffect(() => {
    if (!authReady || !fbUser) return;
    const q = query(
      collection(db, 'users'),
      where('role', 'in', ['user', 'admin']),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserProfile);
        setMembers(list);
        const mine = list.find((m) => m.uid === fbUser.uid);
        if (mine) setProfile(mine);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );
    return unsub;
  }, [authReady, fbUser]);

  const isAdmin = Boolean(profile?.role === 'admin' || isVerifiedBootstrapAdmin(fbUser));

  const openChatWith = (uid: string) => {
    setChatTargetUid(uid);
    setTab('chat');
  };

  if (!authReady) {
    return (
      <div
        dir="rtl"
        className="flex min-h-dvh flex-col items-center justify-center bg-[#F0F2F5] dark:bg-[#18191A]"
      >
        <div className="font-display text-4xl font-extrabold text-[#1877F2]">واصل</div>
        <p className="mt-2 text-sm text-[#65676B] dark:text-[#B0B3B8]">جاري تجهيز الحساب...</p>
      </div>
    );
  }

  // Allow using Offline Hotspot/Bluetooth Chat even without logging in or having internet
  if (!fbUser && guestOfflineMode) {
    return (
      <div dir="rtl" className="min-h-dvh bg-[#F0F2F5] dark:bg-[#18191A]">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-md dark:border-[#3A3B3C] dark:bg-[#242526]/95">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-4">
            <span className="font-display text-2xl font-extrabold text-[#1877F2] whitespace-nowrap">
              واصل
            </span>
            <button
              type="button"
              onClick={() => setGuestOfflineMode(false)}
              className="min-h-[38px] rounded-xl bg-[#1877F2] px-4 text-xs font-bold text-white hover:bg-[#166FE5] whitespace-nowrap"
            >
              العودة لتسجيل الدخول
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-4xl px-3 py-4 sm:px-4">
          <OfflineP2PView />
        </main>
      </div>
    );
  }

  if (!fbUser || !profile) {
    return (
      <AuthPage
        onOpenOffline={() => setGuestOfflineMode(true)}
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
      />
    );
  }

  const navItems: Array<{ id: AppTab; label: string; icon: typeof Home }> = [
    { id: 'feed', label: 'الرئيسية', icon: Home },
    { id: 'chat', label: 'الدردشة', icon: MessageCircle },
    { id: 'offline', label: 'بدون نت', icon: WifiOff },
    { id: 'members', label: 'الأعضاء', icon: Users },
    ...(isAdmin ? [{ id: 'admin' as AppTab, label: 'الإدارة', icon: ShieldCheck }] : []),
  ];

  const needsEmailVerify =
    fbUser.providerData.some((p) => p.providerId === 'password') && !fbUser.emailVerified;

  return (
    <div dir="rtl" className="min-h-dvh bg-[#F0F2F5] pb-20 md:pb-8 dark:bg-[#18191A]">
      {/* Compact Sticky Top Bar */}
      <header className="pt-safe sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-[#3A3B3C] dark:bg-[#242526]/95">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-3 sm:px-5">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setTab('feed')}
            className="font-display shrink-0 whitespace-nowrap text-2xl font-extrabold tracking-tight text-[#1877F2]"
          >
            واصل
          </button>

          {/* Zone 2: Desktop Single-Line Nav Tabs */}
          <nav className="hidden items-center gap-1 md:flex" aria-label="التنقل الرئيسي">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex min-h-[42px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition ${
                    active
                      ? 'bg-[#1877F2]/10 text-[#1877F2] dark:bg-[#2D88FF]/15 dark:text-[#2D88FF]'
                      : 'text-[#65676B] hover:bg-black/5 dark:text-[#B0B3B8] dark:hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Quick Actions */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الداكن'}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F0F2F5] text-[#1C1E21] transition hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setTab('members')}
              className="hidden items-center gap-2 rounded-full py-1 pl-3 pr-1 transition hover:bg-black/5 sm:flex dark:hover:bg-white/10"
            >
              <Avatar
                name={profile.displayName}
                src={profile.photoURL}
                size="sm"
                isAdmin={isAdmin}
              />
              <span className="max-w-[110px] truncate text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                {profile.displayName}
              </span>
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F0F2F5] text-[#65676B] transition hover:bg-red-50 hover:text-red-600 dark:bg-[#3A3B3C] dark:text-[#B0B3B8] dark:hover:bg-red-950/30"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Offline Connection Notice */}
      {!isOnline && (
        <div className="mx-auto mt-3 max-w-7xl px-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            <span>أنت الآن غير متصل بالإنترنت — يتم عرض البيانات المحفوظة محلياً.</span>
            <button
              type="button"
              onClick={() => setTab('offline')}
              className="rounded-lg bg-amber-600 px-3 py-1 text-white hover:bg-amber-700"
            >
              افتح شات بدون نت
            </button>
          </div>
        </div>
      )}

      {/* Email Verification Reminder for Email/Password accounts */}
      {needsEmailVerify && (
        <div className="mx-auto mt-3 max-w-7xl px-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200">
            <span>
              يرجى تأكيد بريدك الإلكتروني ({fbUser.email}) من رسالة التفعيل لحماية حسابك.
            </span>
            <button
              type="button"
              disabled={verifySent}
              onClick={async () => {
                try {
                  await sendEmailVerification(fbUser);
                  setVerifySent(true);
                } catch {
                  // ignore rate limit
                }
              }}
              className="font-bold underline disabled:opacity-60"
            >
              {verifySent ? 'تم إرسال الرابط' : 'إعادة إرسال رابط التأكيد'}
            </button>
          </div>
        </div>
      )}

      {/* Main Facebook-like 3-Column Desktop Layout */}
      <main className="mx-auto mt-4 grid max-w-7xl gap-5 px-3 sm:px-5 lg:grid-cols-[240px_minmax(0,1fr)_250px]">
        {/* Right Sidebar (RTL start) */}
        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
              <div className="flex items-center gap-3">
                <Avatar
                  name={profile.displayName}
                  src={profile.photoURL}
                  size="lg"
                  isAdmin={isAdmin}
                />
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                    {profile.displayName}
                  </p>
                  <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                    {isAdmin ? 'مسؤول التطبيق' : 'عضو نشط'}
                  </p>
                </div>
              </div>
              {profile.bio && (
                <p className="mt-3 text-xs leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
                  {profile.bio}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
              <p className="px-2 pb-2 text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                أقسام التطبيق
              </p>
              <div className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`flex min-h-[42px] w-full items-center gap-2.5 rounded-xl px-3 text-sm font-semibold transition ${
                        active
                          ? 'bg-[#1877F2]/10 text-[#1877F2] dark:bg-[#2D88FF]/15 dark:text-[#2D88FF]'
                          : 'text-[#1C1E21] hover:bg-black/5 dark:text-[#E4E6EB] dark:hover:bg-white/10'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </aside>

        {/* Center Content Column */}
        <section className="min-w-0">
          {tab === 'feed' && (
            <FeedView me={profile} isAdmin={isAdmin} onMessageAuthor={openChatWith} />
          )}
          {tab === 'chat' && (
            <ChatView
              me={profile}
              isAdmin={isAdmin}
              members={members}
              initialTargetUid={chatTargetUid}
              onClearTarget={() => setChatTargetUid(null)}
            />
          )}
          {tab === 'offline' && <OfflineP2PView defaultName={profile.displayName} />}
          {tab === 'members' && (
            <MembersView
              me={profile}
              members={members}
              onStartChat={openChatWith}
              onProfileUpdated={(patch) => setProfile((prev) => (prev ? { ...prev, ...patch } : prev))}
            />
          )}
          {tab === 'admin' && isAdmin && <AdminPanel me={profile} members={members} />}
        </section>

        {/* Left Sidebar (RTL end): Quick Contacts + Offline shortcut */}
        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
              <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                جهات الاتصال
              </h3>
              <div className="mt-2.5 space-y-1">
                {members.filter((m) => m.uid !== profile.uid).length === 0 ? (
                  <p className="py-2 text-xs leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
                    شارك رابط التطبيق مع أصدقائك ليظهروا هنا وتبدأوا الدردشة الفورية.
                  </p>
                ) : (
                  members
                    .filter((m) => m.uid !== profile.uid)
                    .slice(0, 10)
                    .map((m) => (
                      <button
                        key={m.uid}
                        type="button"
                        onClick={() => openChatWith(m.uid)}
                        className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-right transition hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <Avatar
                          name={m.displayName}
                          src={m.photoURL}
                          size="sm"
                          isAdmin={m.role === 'admin'}
                        />
                        <span className="truncate text-sm font-medium text-[#1C1E21] dark:text-[#E4E6EB]">
                          {m.displayName}
                        </span>
                      </button>
                    ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
              <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                انقطع الإنترنت؟
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
                انتقل فوراً للدردشة المباشرة عبر الواي فاي هوت سبوت أو البلوتوث مع الأشخاص القريبين منك.
              </p>
              <button
                type="button"
                onClick={() => setTab('offline')}
                className="mt-3 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-[#F0F2F5] text-xs font-bold text-[#1877F2] transition hover:bg-[#1877F2] hover:text-white dark:bg-[#3A3B3C] dark:text-[#2D88FF]"
              >
                <WifiOff className="h-4 w-4" />
                وضع بدون نت
              </button>
              <div className="mt-2">
                <PWAInstallButton />
              </div>
            </div>
          </div>
        </aside>
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="تنقل الهاتف"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden dark:border-[#3A3B3C] dark:bg-[#242526]/95"
      >
        <div
          className={`grid ${isAdmin ? 'grid-cols-5' : 'grid-cols-4'} items-center`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition ${
                  active
                    ? 'text-[#1877F2] dark:text-[#2D88FF]'
                    : 'text-[#65676B] dark:text-[#B0B3B8]'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
