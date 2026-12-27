import { Timestamp } from 'firebase/firestore';

export type UserRole = 'user' | 'admin';

export const LIMITS = {
  ID_MAX: 128,
  NAME_MAX: 60,
  BIO_MAX: 240,
  URL_MAX: 500,
  EMAIL_MAX: 180,
  ANNOUNCEMENT_TITLE_MAX: 120,
  ANNOUNCEMENT_BODY_MAX: 600,
  POST_TEXT_MAX: 2000,
  FEELING_MAX: 40,
  COMMENT_TEXT_MAX: 600,
  MESSAGE_TEXT_MAX: 1500,
  CONV_TITLE_MAX: 60,
  LAST_MSG_MAX: 200,
} as const;

export const BOOTSTRAP_ADMIN_EMAIL = 'aspicy27@gmail.com';
export const FIREBASE_PROJECT_ID = 'silicon-adviser-33zd3';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  bio: string;
  role: UserRole;
  isBanned: boolean;
  createdAt?: Timestamp | null;
  lastSeenAt?: Timestamp | null;
}

export interface UserPrivate {
  uid: string;
  email: string;
  provider: string;
  updatedAt?: Timestamp | null;
}

export interface Announcement {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
  visibility: 'public';
  createdAt?: Timestamp | null;
}

export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  authorRole: UserRole;
  text: string;
  feeling: string;
  imageUrl: string;
  visibility: 'public';
  likesCount: number;
  commentsCount: number;
  isPinned: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PostComment {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  text: string;
  createdAt?: Timestamp | null;
}

export interface LoungeMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderPhoto: string;
  senderRole: UserRole;
  text: string;
  channel: 'general';
  createdAt?: Timestamp | null;
}

export interface Conversation {
  id: string;
  type: 'dm' | 'group';
  title: string;
  participantIds: string[];
  createdBy: string;
  lastMessage: string;
  lastSenderId: string;
  lastMessageAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt?: Timestamp | null;
}

export type AppTab = 'feed' | 'chat' | 'offline' | 'members' | 'admin';

export function formatRelativeAr(ts?: Timestamp | null): string {
  if (!ts) return 'الآن';
  const ms = typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now();
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return 'الآن';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} س`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `منذ ${diffDay} ي`;
  return new Date(ms).toLocaleDateString('ar-EG', { month: 'short', day: 'numeric' });
}

export function tsMillis(ts?: Timestamp | null): number {
  if (!ts || typeof ts.toMillis !== 'function') return Date.now();
  return ts.toMillis();
}
