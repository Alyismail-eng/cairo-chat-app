import { FormEvent, useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { CheckCircle2, Mail, MessageCircle, Send } from 'lucide-react';
import { APP_CONFIG, openSafeExternal } from '../config/appConfig';
import { db } from '../lib/firebase';
import { createSupportTicket } from '../lib/socialApi';
import {
  formatRelativeAr,
  LIMITS,
  SupportTicket,
  SupportTicketCategory,
  tsMillis,
  UserProfile,
} from '../types/social';

interface SupportViewProps {
  me: UserProfile;
  userEmail: string;
}

const CATEGORY_LABELS: Record<SupportTicketCategory, string> = {
  technical: 'مشكلة فنية',
  report: 'بلاغ عن محتوى أو حساب',
  suggestion: 'اقتراح وتطوير',
  inquiry: 'استفسار عام',
};

export function SupportView({ me, userEmail }: SupportViewProps) {
  const [category, setCategory] = useState<SupportTicketCategory>('technical');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [myTickets, setMyTickets] = useState<SupportTicket[]>([]);

  useEffect(() => {
    const q = query(
      collection(db, 'supportTickets'),
      where('authorId', '==', me.uid),
      limit(20)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMyTickets(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicket, 'id'>) }))
            .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt))
        );
      },
      () => setMyTickets([])
    );
    return unsub;
  }, [me.uid]);

  const buildMessageText = () => {
    const lines = [
      `تطبيق ${APP_CONFIG.APP_NAME} — ${CATEGORY_LABELS[category]}`,
      `الاسم: ${me.displayName}`,
      `البريد: ${userEmail || 'غير متوفر'}`,
      subject.trim() ? `الموضوع: ${subject.trim()}` : '',
      body.trim() ? `التفاصيل:\n${body.trim()}` : '',
    ].filter(Boolean);
    return lines.join('\n');
  };

  const handleWhatsApp = () => {
    const text = encodeURIComponent(buildMessageText());
    openSafeExternal(`https://wa.me/${APP_CONFIG.SUPPORT_WHATSAPP}?text=${text}`);
  };

  const handleGmailWeb = () => {
    const su = encodeURIComponent(
      `[واصل] ${subject.trim() || CATEGORY_LABELS[category]}`
    );
    const content = encodeURIComponent(buildMessageText());
    openSafeExternal(
      `https://mail.google.com/mail/?view=cm&fs=1&to=${APP_CONFIG.SUPPORT_EMAIL}&su=${su}&body=${content}`
    );
  };

  const handleMailto = () => {
    const su = encodeURIComponent(
      `[واصل] ${subject.trim() || CATEGORY_LABELS[category]}`
    );
    const content = encodeURIComponent(buildMessageText());
    window.location.href = `mailto:${APP_CONFIG.SUPPORT_EMAIL}?subject=${su}&body=${content}`;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !body.trim() || submitting) return;
    setSubmitting(true);
    setFeedback('');
    try {
      const res = await createSupportTicket(me, userEmail, { category, subject, body });
      setFeedback(
        res.queued
          ? 'تم حفظ بلاغك في طابور الأوفلاين وسيصل لإدارة واصل تلقائياً عند عودة الإنترنت.'
          : 'تم إرسال بلاغك بنجاح وسيظهر للإدارة فوراً للمراجعة.'
      );
      setSubject('');
      setBody('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
        <h2 className="font-display text-xl font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
          الدعم الفني والبلاغات
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#65676B] dark:text-[#B0B3B8]">
          واجهت مشكلة أو لديك اقتراح؟ أرسل تذكرة مباشرة لإدارة التطبيق، أو تواصل فوراً عبر واتساب أو
          Gmail مع نص رسالتك جاهزاً.
        </p>

        {/* Direct Instant Contact Buttons */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={handleWhatsApp}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-bold text-white transition hover:bg-[#1EBE5B]"
          >
            <MessageCircle className="h-4 w-4" />
            تواصل عبر واتساب
          </button>
          <button
            type="button"
            onClick={handleMailto}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#EA4335] px-4 text-sm font-bold text-white transition hover:bg-[#D33828]"
          >
            <Mail className="h-4 w-4" />
            إرسال عبر البريد
          </button>
          <button
            type="button"
            onClick={handleGmailWeb}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#1C1E21] transition hover:bg-slate-50 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          >
            <Mail className="h-4 w-4 text-[#EA4335]" />
            فتح Gmail Web
          </button>
        </div>

        {/* Ticket Form */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-3 border-t border-slate-200 pt-4 dark:border-[#3A3B3C]">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
              نوع الرسالة
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as SupportTicketCategory)}
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
            >
              {(Object.keys(CATEGORY_LABELS) as SupportTicketCategory[]).map((k) => (
                <option key={k} value={k}>
                  {CATEGORY_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
              عنوان البلاغ أو الاقتراح
            </label>
            <input
              type="text"
              required
              maxLength={LIMITS.TICKET_SUBJECT_MAX}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="مثال: مشكلة في رفع الصورة أو اقتراح ميزة"
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
              التفاصيل
            </label>
            <textarea
              required
              rows={4}
              maxLength={LIMITS.TICKET_BODY_MAX}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="اشرح مشكلتك أو فكرتك بوضوح..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#1877F2] dark:border-[#4E4F50] dark:bg-[#3A3B3C]"
            />
          </div>

          {feedback && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!subject.trim() || !body.trim() || submitting}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#1877F2] px-6 text-sm font-bold text-white transition hover:bg-[#166FE5] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {submitting ? 'جاري الإرسال...' : 'إرسال التذكرة للإدارة'}
          </button>
        </form>
      </div>

      {/* Previous user tickets */}
      {myTickets.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526]">
          <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-[#E4E6EB]">
            تذاكرك السابقة ({myTickets.length})
          </h3>
          <div className="mt-3 space-y-2.5">
            {myTickets.map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-slate-200 p-3 dark:border-[#3A3B3C]"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <strong className="text-sm text-[#1C1E21] dark:text-[#E4E6EB]">{t.subject}</strong>
                  <span
                    className={`font-semibold ${
                      t.status === 'resolved'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {t.status === 'resolved' ? 'تم الحل' : 'قيد المراجعة'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#65676B] dark:text-[#B0B3B8]">
                  {CATEGORY_LABELS[t.category]} · {formatRelativeAr(t.createdAt)}
                </p>
                <p className="mt-1.5 whitespace-pre-line text-sm text-[#1C1E21] dark:text-[#E4E6EB]">
                  {t.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Copyright Info */}
      <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 text-center text-xs text-[#65676B] shadow-sm dark:border-[#3A3B3C] dark:bg-[#242526] dark:text-[#B0B3B8]">
        <p className="font-semibold text-[#1C1E21] dark:text-[#E4E6EB]">
          {APP_CONFIG.COPYRIGHT_TEXT}
        </p>
        <p className="mt-1" dir="ltr">
          {APP_CONFIG.SUPPORT_EMAIL} · +{APP_CONFIG.SUPPORT_WHATSAPP}
        </p>
      </div>
    </div>
  );
}
