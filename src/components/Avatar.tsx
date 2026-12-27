import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

interface AvatarProps {
  name: string;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isAdmin?: boolean;
  online?: boolean;
}

const SIZE_CLASS: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-20 w-20 text-2xl',
};

const BG_PALETTE = [
  'bg-[#1877F2] text-white',
  'bg-[#0D9488] text-white',
  'bg-[#2563EB] text-white',
  'bg-[#4F46E5] text-white',
  'bg-[#0284C7] text-white',
  'bg-[#059669] text-white',
];

function colorForName(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return BG_PALETTE[sum % BG_PALETTE.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'و';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0].slice(0, 1)}${parts[1].slice(0, 1)}`.toUpperCase();
}

export function Avatar({ name, src, size = 'md', isAdmin, online }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const validSrc =
    src && (src.startsWith('https://') || src.startsWith('data:image/')) && !failed ? src : '';

  return (
    <div className="relative inline-flex shrink-0">
      {validSrc ? (
        <img
          src={validSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`${SIZE_CLASS[size]} rounded-full object-cover ring-1 ring-black/10 dark:ring-white/10`}
        />
      ) : (
        <div
          className={`${SIZE_CLASS[size]} ${colorForName(name)} flex select-none items-center justify-center rounded-full font-display font-bold ring-1 ring-black/5`}
          aria-label={name}
        >
          {getInitials(name)}
        </div>
      )}
      {online && (
        <span
          title="متصل الآن"
          className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#242526]"
        />
      )}
      {isAdmin && (
        <span
          title="مسؤول التطبيق"
          className="absolute -bottom-0.5 -left-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#1877F2] text-white ring-2 ring-white dark:ring-[#242526]"
        >
          <ShieldCheck className="h-2.5 w-2.5" />
        </span>
      )}
    </div>
  );
}
