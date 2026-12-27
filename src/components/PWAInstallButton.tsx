import { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-[#1C1E21] transition hover:bg-slate-50 dark:border-[#4E4F50] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
      >
        {isInstallable ? <Download className="h-4 w-4 text-[#1877F2]" /> : <Smartphone className="h-4 w-4 text-[#1877F2]" />}
        <span>{isIOS ? 'تثبيت التطبيق على الآيفون' : 'تثبيت التطبيق على الهاتف'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            dir="rtl"
            className="w-full max-w-sm rounded-2xl bg-white p-5 text-[#1C1E21] shadow-xl dark:bg-[#242526] dark:text-[#E4E6EB]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-base font-bold">تثبيت واصل على هاتفك</h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center gap-2.5 rounded-xl bg-[#F0F2F5] p-3 dark:bg-[#3A3B3C]">
                <Share className="h-4 w-4 shrink-0 text-[#1877F2]" />
                <span>اضغط زر المشاركة (Share) في شريط المتصفح بالأسفل.</span>
              </div>
              <div className="flex items-center gap-2.5 rounded-xl bg-[#F0F2F5] p-3 dark:bg-[#3A3B3C]">
                <PlusSquare className="h-4 w-4 shrink-0 text-[#1877F2]" />
                <span>اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</span>
              </div>
              <div className="flex items-center gap-2.5 rounded-xl bg-[#F0F2F5] p-3 dark:bg-[#3A3B3C]">
                <Smartphone className="h-4 w-4 shrink-0 text-[#1877F2]" />
                <span>اضغط «إضافة» وسيعمل معك كتطبيق مستقل حتى بدون إنترنت.</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 min-h-[42px] w-full rounded-xl bg-[#1877F2] text-sm font-bold text-white hover:bg-[#166FE5]"
            >
              تمام
            </button>
          </div>
        </div>
      )}
    </>
  );
}
