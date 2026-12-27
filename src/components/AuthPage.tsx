import { FormEvent, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, User, WifiOff, X } from 'lucide-react';
import { auth, FIREBASE_CONFIG_PROJECT_ID, googleProvider } from '../lib/firebase';
import { LIMITS } from '../types/social';

interface AuthPageProps {
  onOpenOffline: () => void;
  dark: boolean;
  onToggleDark: () => void;
}

type AuthMode = 'login' | 'signup' | 'reset';

function mapAuthError(err: unknown): { text: string; needsEmailEnableHint?: boolean } {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return { text: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' };
    case 'auth/email-already-in-use':
      return { text: 'هذا البريد مسجل بالفعل، جرب تسجيل الدخول.' };
    case 'auth/weak-password':
      return { text: 'كلمة المرور ضعيفة، يجب أن تكون 6 أحرف على الأقل.' };
    case 'auth/invalid-email':
      return { text: 'صيغة البريد الإلكتروني غير صحيحة.' };
    case 'auth/popup-closed-by-user':
      return { text: 'تم إغلاق نافذة تسجيل الدخول بجوجل.' };
    case 'auth/operation-not-allowed':
      return {
        text: 'تسجيل الدخول بالبريد وكلمة المرور يحتاج تفعيل داخل Firebase Console ← Authentication ← Sign-in method ← Email/Password.',
        needsEmailEnableHint: true,
      };
    case 'auth/network-request-failed':
      return { text: 'لا يوجد اتصال بالإنترنت. يمكنك استخدام وضع الشات بدون نت بالأسفل.' };
    case 'auth/too-many-requests':
      return { text: 'محاولات كثيرة متتالية، انتظر قليلاً ثم أعد المحاولة.' };
    default:
      return { text: 'تعذر إتمام العملية، تأكد من بياناتك وحاول مرة أخرى.' };
  }
}

export function AuthPage({ onOpenOffline, dark, onToggleDark }: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showConsoleLink, setShowConsoleLink] = useState(false);

  // Quick password reset modal state
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');

  const openResetModal = () => {
    setResetEmail(email.trim());
    setResetError('');
    setResetSuccess('');
    setResetModalOpen(true);
  };

  const handleSendReset = async (e: FormEvent) => {
    e.preventDefault();
    setResetError('');
    setResetSuccess('');
    const targetEmail = resetEmail.trim();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      setResetError('أدخل بريداً إلكترونياً صحيحاً أولاً.');
      return;
    }
    setResetBusy(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      setEmail(targetEmail);
      setResetSuccess('تم إرسال رابط إعادة التعيين إلى بريدك — راجع Inbox وSpam');
      setSuccessMsg('تم إرسال رابط إعادة التعيين إلى بريدك — راجع Inbox وSpam');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/user-not-found') {
        setResetError('لا يوجد حساب مسجل بهذا البريد الإلكتروني.');
      } else if (code === 'auth/invalid-email') {
        setResetError('صيغة البريد الإلكتروني غير صحيحة.');
      } else if (code === 'auth/too-many-requests') {
        setResetError('تم إرسال محاولات كثيرة متتالية، انتظر قليلاً ثم أعد المحاولة.');
      } else if (code === 'auth/network-request-failed') {
        setResetError('تعذر الاتصال بالإنترنت. تحقق من الشبكة وحاول مجدداً.');
      } else {
        setResetError('تعذر إرسال رابط إعادة التعيين. تأكد من البريد وحاول مرة أخرى.');
      }
    } finally {
      setResetBusy(false);
    }
  };

  const handleGoogle = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setShowConsoleLink(false);
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const mapped = mapAuthError(err);
      setErrorMsg(mapped.text);
      setShowConsoleLink(Boolean(mapped.needsEmailEnableHint));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setShowConsoleLink(false);
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('اكتب بريدك الإلكتروني أولاً.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, cleanEmail);
        setSuccessMsg('تم إرسال رابط إعادة التعيين إلى بريدك — راجع Inbox وSpam');
      } else if (mode === 'login') {
        if (!password) {
          setErrorMsg('اكتب كلمة المرور.');
          setBusy(false);
          return;
        }
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      } else {
        if (displayName.trim().length < 2) {
          setErrorMsg('اكتب اسمك الكامل (حرفين على الأقل).');
          setBusy(false);
          return;
        }
        if (password.length < 6) {
          setErrorMsg('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
          setBusy(false);
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, {
          displayName: displayName.trim().slice(0, LIMITS.NAME_MAX),
        });
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Non-fatal: user can resend verification later
        }
      }
    } catch (err) {
      const mapped = mapAuthError(err);
      setErrorMsg(mapped.text);
      setShowConsoleLink(Boolean(mapped.needsEmailEnableHint));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="flex min-h-dvh flex-col justify-between bg-[#F0F2F5] px-4 py-6 dark:bg-[#18191A]"
    >
      <div className="mx-auto flex w-full max-w-5xl items-center justify-end">
        <button
          type="button"
          onClick={onToggleDark}
          className="min-h-[40px] rounded-lg px-3 py-1.5 text-sm font-medium text-[#65676B] transition hover:bg-black/5 dark:text-[#B0B3B8] dark:hover:bg-white/10"
        >
          {dark ? 'الوضع الفاتح' : 'الوضع الداكن'}
        </button>
      </div>

      <main className="mx-auto grid w-full max-w-5xl items-center gap-10 py-6 lg:grid-cols-2 lg:gap-16">
        {/* Brand column */}
        <section className="text-center lg:text-right">
          <h1 className="font-display text-5xl font-extrabold tracking-tight text-[#1877F2] sm:text-6xl">
            واصل
          </h1>
          <p className="mt-4 max-w-md text-xl font-medium leading-relaxed text-[#1C1E21] max-lg:mx-auto dark:text-[#E4E6EB] sm:text-2xl">
            تواصل مع أصدقائك وشارك يومياتك في مجتمع واحد — أونلاين أو حتى بدون إنترنت.
          </p>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-[#65676B] max-lg:mx-auto dark:text-[#B0B3B8]">
            منشورات وتفاعلات فورية، شات خاص وجماعي مربوط بـ Firebase، لوحة تحكم كاملة للأدمن، ووضع
            تواصل مباشر عبر الواي فاي هوت سبوت والبلوتوث.
          </p>

          <button
            type="button"
            onClick={onOpenOffline}
            className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1E21] transition hover:bg-slate-50 dark:border-[#3A3B3C] dark:bg-[#242526] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
          >
            <WifiOff className="h-4 w-4 text-[#1877F2]" />
            افتح الشات بدون نت (هوت سبوت / بلوتوث)
          </button>
        </section>

        {/* Auth Card */}
        <section className="mx-auto w-full max-w-[420px] rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526] sm:p-7">
          {/* Segmented mode tabs */}
          {mode !== 'reset' && (
            <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-[#F0F2F5] p-1 dark:bg-[#3A3B3C]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                className={`min-h-[40px] rounded-lg text-sm font-semibold transition ${
                  mode === 'login'
                    ? 'bg-white text-[#1877F2] shadow-sm dark:bg-[#242526] dark:text-[#2D88FF]'
                    : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#B0B3B8]'
                }`}
              >
                تسجيل الدخول
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                className={`min-h-[40px] rounded-lg text-sm font-semibold transition ${
                  mode === 'signup'
                    ? 'bg-white text-[#1877F2] shadow-sm dark:bg-[#242526] dark:text-[#2D88FF]'
                    : 'text-[#65676B] hover:text-[#1C1E21] dark:text-[#B0B3B8]'
                }`}
              >
                إنشاء حساب
              </button>
            </div>
          )}

          {mode === 'reset' && (
            <div className="mb-4">
              <h2 className="font-display text-lg font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
                استعادة كلمة المرور
              </h2>
              <p className="mt-1 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                أدخل بريدك وسنرسل لك رابطاً لتعيين كلمة مرور جديدة.
              </p>
            </div>
          )}

          {/* Google Sign In */}
          {mode !== 'reset' && (
            <>
              <button
                type="button"
                onClick={handleGoogle}
                disabled={busy}
                className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#1C1E21] transition hover:bg-slate-50 disabled:opacity-60 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                المتابعة باستخدام حساب جوجل
              </button>

              <div className="my-5 flex items-center gap-3 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                <div className="h-px flex-1 bg-slate-200 dark:bg-[#3A3B3C]" />
                <span>أو بالبريد الإلكتروني</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-[#3A3B3C]" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  الاسم الكامل
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                  <input
                    id="auth-name"
                    type="text"
                    required
                    maxLength={LIMITS.NAME_MAX}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="مثال: أحمد محمد"
                    className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white pr-10 pl-3 text-sm text-[#1C1E21] outline-none transition focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                البريد الإلكتروني
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white pr-10 pl-3 text-left text-sm text-[#1C1E21] outline-none transition focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <label htmlFor="auth-password" className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  كلمة المرور
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                  <input
                    id="auth-password"
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white pr-10 pl-10 text-left text-sm text-[#1C1E21] outline-none transition focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#65676B] hover:bg-black/5 dark:text-[#B0B3B8]"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs leading-relaxed text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p>{errorMsg}</p>
                  {showConsoleLink && (
                    <a
                      href={`https://console.firebase.google.com/project/${FIREBASE_CONFIG_PROJECT_ID}/authentication/providers`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block font-semibold underline"
                    >
                      افتح إعدادات تسجيل الدخول في Firebase Console
                    </a>
                  )}
                </div>
              </div>
            )}

            {successMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs leading-relaxed text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <p>{successMsg}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="min-h-[48px] w-full rounded-xl bg-[#1877F2] text-sm font-bold text-white transition hover:bg-[#166FE5] active:scale-[0.99] disabled:opacity-60"
            >
              {busy
                ? 'جاري التنفيذ...'
                : mode === 'login'
                  ? 'دخول'
                  : mode === 'signup'
                    ? 'إنشاء حساب جديد'
                    : 'إرسال رابط الاستعادة'}
            </button>
          </form>

          <div className="mt-4 text-center text-xs text-[#65676B] dark:text-[#B0B3B8]">
            {mode === 'login' ? (
              <button
                type="button"
                onClick={openResetModal}
                className="font-semibold text-[#1877F2] hover:underline dark:text-[#2D88FF]"
              >
                نسيت كلمة المرور؟
              </button>
            ) : mode === 'reset' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                  setSuccessMsg('');
                }}
                className="font-semibold text-[#1877F2] hover:underline dark:text-[#2D88FF]"
              >
                العودة إلى تسجيل الدخول
              </button>
            ) : (
              <span>بإنشاء الحساب ستصلك رسالة تأكيد على بريدك الإلكتروني.</span>
            )}
          </div>
        </section>
      </main>

      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-modal-title"
          onClick={() => !resetBusy && setResetModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-[#3A3B3C] dark:bg-[#242526]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="reset-modal-title"
                className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]"
              >
                إعادة تعيين كلمة المرور
              </h2>
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => setResetModalOpen(false)}
                aria-label="إغلاق"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#65676B] hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
              أدخل بريدك الإلكتروني المسجل وسنرسل لك رابطاً آمناً لتغيير كلمة المرور.
            </p>
            <form onSubmit={handleSendReset} className="mt-4 space-y-3">
              <div className="relative">
                <Mail className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                <input
                  type="email"
                  required
                  autoFocus
                  dir="ltr"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pr-10 pl-3 text-left text-sm text-[#1C1E21] outline-none focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                />
              </div>

              {resetError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs leading-relaxed text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>{resetError}</p>
                </div>
              )}

              {resetSuccess && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs leading-relaxed text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>{resetSuccess}</p>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#1877F2] px-4 text-xs font-bold text-white hover:bg-[#166FE5] disabled:opacity-60"
                >
                  {resetBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {resetBusy ? 'جاري الإرسال...' : 'إرسال رابط إعادة التعيين'}
                </button>
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={() => setResetModalOpen(false)}
                  className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-[#1C1E21] hover:bg-slate-50 dark:border-[#4E4F50] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
                >
                  إغلاق
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <footer className="mx-auto w-full max-w-5xl py-3 text-center text-xs text-[#65676B] dark:text-[#B0B3B8]">
        © 2026 واصل — تطوير وإدارة: Ali Ismail
      </footer>
    </div>
  );
}
