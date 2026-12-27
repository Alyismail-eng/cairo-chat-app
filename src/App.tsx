import { useEffect, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, signOut, User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  HeartHandshake,
  Home,
  LogOut,
  MessageCircle,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  UserCircle2,
  Users,
  WifiOff,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AuthPage } from './components/AuthPage';
import { Avatar } from './components/Avatar';
import { ChatView } from './components/ChatView';
import { FeedView } from './components/FeedView';
import { FriendsView } from './components/FriendsView';
import { OfflineP2PView } from './components/OfflineP2PView';
import { ProfileView } from './components/ProfileView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SupportView } from './components/SupportView';
import { APP_CONFIG } from './config/appConfig';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { auth, db, handleFirestoreError, OperationType, testConnection } from './lib/firebase';
import {
  countQueuedActions,
  ensureUserProfile,
  flushOfflineQueue,
  isVerifiedBootstrapAdmin,
  pingPresence,
} from './lib/socialApi';
import { AppTab, getUserId, isAdminProfile, isUserOnline, UserProfile } from './types/social';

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
  const [previousTab, setPreviousTab] = useState<AppTab>('feed');
  const [guestOfflineMode, setGuestOfflineMode] = useState(false);
  const [chatTargetUid, setChatTargetUid] = useState<string | null>(null);
  const [chatOverlayOpen, setChatOverlayOpen] = useState(false);
  const [actionToast, setActionToast] = useState('');
  const [profileTargetUid, setProfileTargetUid] = useState<string | null>(null);
  const [verifySent, setVerifySent] = useState(false);
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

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
        setProfileTargetUid(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Track IndexedDB offline queue count and auto-sync when back online
  useEffect(() => {
    let active = true;
    const refreshCount = async () => {
      const c = await countQueuedActions();
      if (active) setQueuedCount(c);
    };
    refreshCount();

    const onQueueChanged = () => {
      refreshCount();
    };
    const onOnline = async () => {
      if (!fbUser) return;
      setSyncing(true);
      try {
        await flushOfflineQueue();
      } finally {
        setSyncing(false);
        refreshCount();
      }
    };

    window.addEventListener('wasel:queue-changed', onQueueChanged);
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      window.removeEventListener('wasel:queue-changed', onQueueChanged);
      window.removeEventListener('online', onOnline);
    };
  }, [fbUser]);

  // Flush queued actions once user authenticates while online
  useEffect(() => {
    if (!authReady || !fbUser || !isOnline) return;
    let cancelled = false;
    (async () => {
      const c = await countQueuedActions();
      if (c > 0 && !cancelled) {
        setSyncing(true);
        try {
          await flushOfflineQueue();
        } finally {
          if (!cancelled) {
            setSyncing(false);
            setQueuedCount(await countQueuedActions());
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, fbUser, isOnline]);

  // Lightweight online presence heartbeat (every 2 minutes while tab is visible)
  useEffect(() => {
    if (!authReady || !fbUser || !isOnline) return;
    const beat = () => {
      if (document.visibilityState === 'visible') {
        pingPresence(fbUser.uid);
      }
    };
    beat();
    const timer = window.setInterval(beat, 2 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [authReady, fbUser, isOnline]);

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

  const isAdmin = Boolean(isAdminProfile(profile) || isVerifiedBootstrapAdmin(fbUser));

  const openChat = (targetUser: Partial<UserProfile> | null | undefined) => {
    setActionToast('');
    if (!targetUser) {
      console.error('openChat called with empty targetUser');
      setActionToast('تعذر تحديد معرف هذا المستخدم لبدء المحادثة.');
      return;
    }
    if (isAdminProfile(targetUser)) {
      console.error('openChat blocked for admin account:', { targetUid: getUserId(targetUser) });
      setActionToast('حساب الأدمن للمتابعة فقط');
      return;
    }
    const uid = getUserId(targetUser);
    if (!uid) {
      console.error('openChat missing uid/id on targetUser:', targetUser);
      setActionToast('تعذر تحديد معرف هذا المستخدم لبدء المحادثة.');
      return;
    }
    if (profile?.isBanned) {
      setActionToast('حسابك موقوف حالياً ولا يمكنك إرسال رسائل.');
      return;
    }
    if (tab !== 'chat') {
      setPreviousTab(tab);
    }
    setChatTargetUid(uid);
    setTab('chat');
  };

  const openProfile = (uid: string) => {
    setChatOverlayOpen(false);
    setProfileTargetUid(uid);
    setTab('profile');
  };

  const handleManualSync = async () => {
    if (syncing || !isOnline) return;
    setSyncing(true);
    try {
      await flushOfflineQueue();
    } finally {
      setSyncing(false);
      setQueuedCount(await countQueuedActions());
    }
  };

  if (!authReady) {
    return (
      <div
        dir="rtl"
        className="flex min-h-dvh flex-col items-center justify-center bg-[#F0F2F5] dark:bg-[#18191A]"
      >
        <div className="font-display text-4xl font-extrabold text-[#1877F2]">
          {APP_CONFIG.APP_NAME}
        </div>
        <p className="mt-2 text-sm text-[#65676B] dark:text-[#B0B3B8]">جاري تجهيز الحساب...</p>
      </div>
    );
  }

  // Allow using Offline Hotspot/Bluetooth Chat even without logging in or having internet
  if (!fbUser && guestOfflineMode) {
    return (
      <div dir="rtl" className="flex min-h-dvh flex-col bg-[#F0F2F5] dark:bg-[#18191A]">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-md dark:border-[#3A3B3C] dark:bg-[#242526]/95">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-4">
            <span className="font-display text-2xl font-extrabold text-[#1877F2] whitespace-nowrap">
              {APP_CONFIG.APP_NAME}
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
        <main className="mx-auto w-full max-w-4xl flex-1 px-3 py-4 sm:px-4">
          <OfflineP2PView />
        </main>
        <footer className="py-4 text-center text-xs text-[#65676B] dark:text-[#B0B3B8]">
          {APP_CONFIG.COPYRIGHT_TEXT}
        </footer>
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

  const desktopNavItems: Array<{ id: AppTab; label: string; icon: typeof Home }> = [
    { id: 'feed', label: 'الرئيسية', icon: Home },
    { id: 'friends', label: 'الأصدقاء', icon: Users },
    { id: 'chat', label: 'الدردشة', icon: MessageCircle },
    { id: 'offline', label: 'بدون نت', icon: WifiOff },
    { id: 'profile', label: 'حسابي', icon: UserCircle2 },
    { id: 'support', label: 'الدعم', icon: HeartHandshake },
    ...(isAdmin ? [{ id: 'admin' as AppTab, label: 'الإدارة', icon: ShieldCheck }] : []),
  ];

  const mobileNavItems: Array<{ id: AppTab; label: string; icon: typeof Home }> = [
    { id: 'feed', label: 'الرئيسية', icon: Home },
    { id: 'friends', label: 'الأصدقاء', icon: Users },
    { id: 'chat', label: 'الدردشة', icon: MessageCircle },
    { id: 'offline', label: 'بدون نت', icon: WifiOff },
    { id: 'profile', label: 'حسابي', icon: UserCircle2 },
  ];

  const activeProfileTarget =
    (profileTargetUid && members.find((m) => m.uid === profileTargetUid)) || profile;

  const needsEmailVerify =
    fbUser.providerData.some((p) => p.providerId === 'password') && !fbUser.emailVerified;

  return (
    <div
      dir="rtl"
      className={`flex min-h-dvh flex-col bg-[#F0F2F5] dark:bg-[#18191A] ${
        chatOverlayOpen ? 'pb-0' : 'pb-20 md:pb-6'
      }`}
    >
      {/* Compact Sticky Top Bar (hidden while full-screen chat is open) */}
      {!chatOverlayOpen && (
      <header className="pt-safe sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-[#3A3B3C] dark:bg-[#242526]/95">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-3 sm:px-5">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setTab('feed')}
            className="font-display shrink-0 whitespace-nowrap text-2xl font-extrabold tracking-tight text-[#1877F2]"
          >
            {APP_CONFIG.APP_NAME}
          </button>

          {/* Zone 2: Desktop Single-Line Nav Tabs */}
          <nav className="hidden items-center gap-0.5 md:flex" aria-label="التنقل الرئيسي">
            {desktopNavItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'profile') setProfileTargetUid(profile.uid);
                    setTab(item.id);
                  }}
                  className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition lg:px-3.5 lg:text-sm ${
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
            {/* Mobile shortcuts for Support & Admin */}
            <button
              type="button"
              onClick={() => setTab('support')}
              aria-label="الدعم الفني"
              title="الدعم الفني"
              className={`flex h-9 w-9 items-center justify-center rounded-full transition md:hidden ${
                tab === 'support'
                  ? 'bg-[#1877F2]/15 text-[#1877F2]'
                  : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]'
              }`}
            >
              <HeartHandshake className="h-4 w-4" />
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setTab('admin')}
                aria-label="لوحة الإدارة"
                title="لوحة الإدارة"
                className={`flex h-9 w-9 items-center justify-center rounded-full transition md:hidden ${
                  tab === 'admin'
                    ? 'bg-[#1877F2]/15 text-[#1877F2]'
                    : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]'
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الداكن'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F0F2F5] text-[#1C1E21] transition hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => openProfile(profile.uid)}
              className="hidden items-center gap-2 rounded-full py-1 pl-3 pr-1 transition hover:bg-black/5 sm:flex dark:hover:bg-white/10"
            >
              <Avatar
                name={profile.displayName}
                src={profile.photoURL}
                size="sm"
                isAdmin={isAdmin}
                online={isOnline}
              />
              <span className="max-w-[100px] truncate text-sm font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
                {profile.displayName}
              </span>
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F0F2F5] text-[#65676B] transition hover:bg-red-50 hover:text-red-600 dark:bg-[#3A3B3C] dark:text-[#B0B3B8] dark:hover:bg-red-950/30"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>
      )}

      {/* Action error notice (e.g. banned user or missing UID when pressing Send Message) */}
      {actionToast && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-3 sm:px-5">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
            <span>{actionToast}</span>
            <button
              type="button"
              onClick={() => setActionToast('')}
              className="font-bold underline"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* Offline Connection or Pending Sync Queue Notice */}
      {(!isOnline || queuedCount > 0) && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            <span>
              {!isOnline
                ? `أنت غير متصل بالإنترنت${queuedCount > 0 ? ` — يوجد ${queuedCount} إجراء في طابور الإرسال للمزامنة تلقائياً عند عودة الاتصال.` : ' — يتم عرض البيانات المحفوظة محلياً.'}`
                : syncing
                  ? `جاري مزامنة ${queuedCount} إجراء من طابور الأوفلاين...`
                  : `يوجد ${queuedCount} إجراء بانتظار المزامنة مع السحابة.`}
            </span>
            <div className="flex items-center gap-2">
              {isOnline && queuedCount > 0 && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={handleManualSync}
                  className="flex items-center gap-1 rounded-lg bg-[#1877F2] px-3 py-1 text-white hover:bg-[#166FE5] disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  مزامنة الآن
                </button>
              )}
              {!isOnline && (
                <button
                  type="button"
                  onClick={() => setTab('offline')}
                  className="rounded-lg bg-amber-600 px-3 py-1 text-white hover:bg-amber-700"
                >
                  افتح شات بدون نت
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Email Verification Reminder for Email/Password accounts */}
      {needsEmailVerify && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-3 sm:px-5">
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
      <main className="mx-auto mt-4 grid w-full max-w-7xl flex-1 gap-5 px-3 sm:px-5 lg:grid-cols-[240px_minmax(0,1fr)_250px]">
        {/* Right Sidebar (RTL start) */}
        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-3">
            <button
              type="button"
              onClick={() => openProfile(profile.uid)}
              className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-right shadow-sm transition hover:border-[#1877F2]/40 dark:border-[#3A3B3C] dark:bg-[#242526]"
            >
              <div className="flex items-center gap-3">
                <Avatar
                  name={profile.displayName}
                  src={profile.photoURL}
                  size="lg"
                  isAdmin={isAdmin}
                  online={isOnline}
                />
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                    {profile.displayName}
                  </p>
                  <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                    {isAdmin ? 'مسؤول التطبيق' : 'عرض الملف الشخصي'}
                  </p>
                </div>
              </div>
              {profile.bio && (
                <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
                  {profile.bio}
                </p>
              )}
            </button>

            <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
              <p className="px-2 pb-2 text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                أقسام التطبيق
              </p>
              <div className="space-y-1">
                {desktopNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === 'profile') setProfileTargetUid(profile.uid);
                        setTab(item.id);
                      }}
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
            <FeedView
              me={profile}
              isAdmin={isAdmin}
              onMessageAuthor={openChat}
              onOpenProfile={openProfile}
            />
          )}
          {tab === 'friends' && (
            <FriendsView
              me={profile}
              members={members}
              onStartChat={openChat}
              onOpenProfile={openProfile}
            />
          )}
          {tab === 'chat' && (
            <ChatView
              me={profile}
              isAdmin={isAdmin}
              members={members}
              initialTargetUid={chatTargetUid}
              onClearTarget={() => setChatTargetUid(null)}
              onOpenProfile={openProfile}
              onThreadOpenChange={setChatOverlayOpen}
              onCloseOverlay={() => {
                setChatOverlayOpen(false);
                setTab(previousTab === 'chat' ? 'feed' : previousTab);
              }}
            />
          )}
          {tab === 'offline' && <OfflineP2PView defaultName={profile.displayName} />}
          {tab === 'profile' && (
            <ProfileView
              me={profile}
              target={activeProfileTarget}
              isAdmin={isAdmin}
              onBackToMine={
                activeProfileTarget.uid !== profile.uid
                  ? () => setProfileTargetUid(profile.uid)
                  : undefined
              }
              onStartChat={openChat}
              onProfileUpdated={(patch) =>
                setProfile((prev) => (prev ? { ...prev, ...patch } : prev))
              }
            />
          )}
          {tab === 'support' && (
            <SupportView me={profile} userEmail={fbUser.email || ''} />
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
                      <div
                        key={m.uid}
                        className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl px-2 py-1 transition hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <button
                          type="button"
                          onClick={() => openProfile(m.uid)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-right"
                        >
                          <Avatar
                            name={m.displayName}
                            src={m.photoURL}
                            size="sm"
                            isAdmin={isAdminProfile(m)}
                            online={isUserOnline(m.lastSeenAt)}
                          />
                          <span className="truncate text-sm font-medium text-[#1C1E21] dark:text-[#E4E6EB]">
                            {m.displayName}
                          </span>
                        </button>
                        {!isAdminProfile(m) && (
                          <button
                            type="button"
                            onClick={() => openChat(m)}
                            aria-label={`مراسلة ${m.displayName}`}
                            title="إرسال رسالة"
                            className="relative z-10 pointer-events-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#65676B] transition hover:bg-[#1877F2]/10 hover:text-[#1877F2] dark:text-[#B0B3B8]"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
              <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                انقطع الإنترنت؟
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
                انتقل فوراً للدردشة المباشرة عبر الواي فاي هوت سبوت أو نفس الجهاز مع الأشخاص القريبين منك.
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

      {/* Global Copyright Footer */}
      <footer className="mx-auto mt-6 w-full max-w-7xl px-4 text-center text-xs text-[#65676B] dark:text-[#B0B3B8]">
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-slate-200/80 py-3 dark:border-[#3A3B3C]">
          <span>{APP_CONFIG.COPYRIGHT_TEXT}</span>
          <span>·</span>
          <button
            type="button"
            onClick={() => setTab('support')}
            className="font-semibold text-[#1877F2] hover:underline dark:text-[#2D88FF]"
          >
            الدعم والمساعدة
          </button>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar (hidden while full-screen chat is open) */}
      {!chatOverlayOpen && (
      <nav
        aria-label="تنقل الهاتف"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden dark:border-[#3A3B3C] dark:bg-[#242526]/95"
      >
        <div className="grid grid-cols-5 items-center">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'profile') setProfileTargetUid(profile.uid);
                  setTab(item.id);
                }}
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
      )}
    </div>
  );
}
