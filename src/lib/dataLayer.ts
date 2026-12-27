import { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { APP_CONFIG, getNativeBridge, isNativeApk } from '../config/appConfig';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  isAdminProfile,
  LIMITS,
  SupportTicketCategory,
  SupportTicketStatus,
  UserProfile,
  UserRole,
} from '../types/social';
import {
  db,
  handleFirestoreError,
  OperationType,
  sanitizeImageValue,
  sanitizeText,
} from './firebase';
import {
  countQueuedActions,
  enqueueOfflineAction,
  listQueuedActions,
  removeQueuedAction,
} from './offlineQueue';

/**
 * Unified Data Layer for Wasel (Firestore + IndexedDB Offline Queue + APK bridge hooks).
 * Keeping all persistence here makes migrating to an Android APK wrapper straightforward.
 */
export function getDataLayerEnvironment() {
  return {
    isNativeApk: isNativeApk(),
    nativeBridge: getNativeBridge(),
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
  };
}

export function isVerifiedBootstrapAdmin(user: User | null): boolean {
  if (!user) return false;
  return (
    user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() &&
    user.emailVerified === true
  );
}

export function makePairId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function makeConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function makeFollowId(followerUid: string, targetUid: string): string {
  return `${followerUid}_${targetUid}`;
}

export function formatChatErrorAr(error: unknown, fallback = 'تعذر إتمام العملية، حاول مرة أخرى.'): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return 'لا توجد صلاحية كافية لإتمام هذه العملية (راجع قواعد Firestore أو حالة الحساب).';
  }
  if (lower.includes('المتابعة فقط')) {
    return 'حساب الأدمن للمتابعة فقط';
  }
  if (lower.includes('banned') || lower.includes('موقوف')) {
    return 'حسابك موقوف حالياً ولا يمكنك إرسال رسائل.';
  }
  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return 'لا يوجد اتصال مستقر بالإنترنت — تحقق من الشبكة وحاول مجدداً.';
  }
  return fallback;
}

function isOfflineFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('unavailable') ||
    msg.includes('failed to fetch')
  );
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'userPrivate', user.uid);
  const adminRef = doc(db, 'admins', user.uid);

  const shouldBeBootstrapAdmin = isVerifiedBootstrapAdmin(user);

  if (shouldBeBootstrapAdmin) {
    try {
      const existingAdmin = await getDoc(adminRef);
      if (!existingAdmin.exists()) {
        await setDoc(adminRef, {
          uid: user.uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `admins/${user.uid}`);
    }
  }

  let profileData: UserProfile;
  try {
    const snap = await getDoc(userRef);
    const fallbackName = sanitizeText(
      user.displayName || user.email?.split('@')[0] || 'مستخدم واصل',
      LIMITS.NAME_MAX
    );
    const safePhoto = sanitizeImageValue(user.photoURL, LIMITS.AVATAR_DATA_MAX);

    if (!snap.exists()) {
      const initialRole: UserRole = shouldBeBootstrapAdmin ? 'admin' : 'user';
      await setDoc(userRef, {
        uid: user.uid,
        displayName: fallbackName,
        photoURL: safePhoto,
        bio: '',
        role: initialRole,
        isBanned: false,
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
      profileData = {
        uid: user.uid,
        displayName: fallbackName,
        photoURL: safePhoto,
        bio: '',
        role: initialRole,
        isBanned: false,
      };
    } else {
      const data = snap.data() as UserProfile;
      const patch: Record<string, unknown> = {
        lastSeenAt: serverTimestamp(),
      };
      if (shouldBeBootstrapAdmin && data.role !== 'admin') {
        patch.role = 'admin';
      }
      if (!data.photoURL && safePhoto) {
        patch.photoURL = safePhoto;
      }
      await updateDoc(userRef, patch);
      profileData = {
        ...data,
        role: shouldBeBootstrapAdmin ? 'admin' : data.role,
        photoURL: data.photoURL || safePhoto,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }

  try {
    const providerId = user.providerData[0]?.providerId || 'password';
    const safeEmail = sanitizeText(user.email || 'no-email@local', LIMITS.EMAIL_MAX);
    const privSnap = await getDoc(privateRef);
    if (!privSnap.exists()) {
      await setDoc(privateRef, {
        uid: user.uid,
        email: safeEmail,
        provider: sanitizeText(providerId, 40),
        updatedAt: serverTimestamp(),
      });
    } else if (privSnap.data().email !== safeEmail || privSnap.data().provider !== providerId) {
      await updateDoc(privateRef, {
        email: safeEmail,
        provider: sanitizeText(providerId, 40),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `userPrivate/${user.uid}`);
  }

  return profileData;
}

export async function pingPresence(uid: string): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await updateDoc(doc(db, 'users', uid), { lastSeenAt: serverTimestamp() });
  } catch {
    // Non-fatal presence heartbeat
  }
}

export async function updateMyProfile(
  uid: string,
  payload: { displayName: string; bio: string; photoURL: string }
): Promise<{ queued?: boolean }> {
  const cleanPayload = {
    displayName: sanitizeText(payload.displayName, LIMITS.NAME_MAX) || 'مستخدم واصل',
    bio: sanitizeText(payload.bio, LIMITS.BIO_MAX),
    photoURL: sanitizeImageValue(payload.photoURL, LIMITS.AVATAR_DATA_MAX),
  };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOfflineAction('updateProfile', { uid, ...cleanPayload });
    return { queued: true };
  }
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...cleanPayload,
      lastSeenAt: serverTimestamp(),
    });
    return { queued: false };
  } catch (error) {
    if (isOfflineFailure(error)) {
      await enqueueOfflineAction('updateProfile', { uid, ...cleanPayload });
      return { queued: true };
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createPost(
  author: UserProfile,
  payload: { text: string; feeling?: string; imageUrl?: string }
): Promise<{ queued?: boolean }> {
  const text = sanitizeText(payload.text, LIMITS.POST_TEXT_MAX);
  if (!text) return {};
  const clean = {
    authorId: author.uid,
    authorName: sanitizeText(author.displayName, LIMITS.NAME_MAX),
    authorPhoto: sanitizeImageValue(author.photoURL, LIMITS.AVATAR_DATA_MAX),
    authorRole: author.role,
    text,
    feeling: sanitizeText(payload.feeling || '', LIMITS.FEELING_MAX),
    imageUrl: sanitizeImageValue(payload.imageUrl || '', LIMITS.IMAGE_DATA_MAX),
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOfflineAction('createPost', clean);
    return { queued: true };
  }

  try {
    await addDoc(collection(db, 'posts'), {
      ...clean,
      visibility: 'public',
      likesCount: 0,
      commentsCount: 0,
      isPinned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { queued: false };
  } catch (error) {
    if (isOfflineFailure(error)) {
      await enqueueOfflineAction('createPost', clean);
      return { queued: true };
    }
    handleFirestoreError(error, OperationType.CREATE, 'posts');
  }
}

export async function togglePostLike(
  postId: string,
  uid: string,
  currentlyLiked: boolean
): Promise<void> {
  const postRef = doc(db, 'posts', postId);
  const likeRef = doc(db, 'posts', postId, 'likes', uid);
  try {
    const batch = writeBatch(db);
    if (currentlyLiked) {
      batch.delete(likeRef);
      batch.update(postRef, { likesCount: increment(-1) });
    } else {
      batch.set(likeRef, {
        userId: uid,
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, { likesCount: increment(1) });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `posts/${postId}/likes/${uid}`);
  }
}

export async function deletePost(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${postId}`);
  }
}

export async function togglePinPost(postId: string, isPinned: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      isPinned: !isPinned,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function addPostComment(
  postId: string,
  author: UserProfile,
  rawText: string
): Promise<{ queued?: boolean }> {
  const text = sanitizeText(rawText, LIMITS.COMMENT_TEXT_MAX);
  if (!text) return {};
  const clean = {
    postId,
    authorId: author.uid,
    authorName: sanitizeText(author.displayName, LIMITS.NAME_MAX),
    authorPhoto: sanitizeImageValue(author.photoURL, LIMITS.AVATAR_DATA_MAX),
    text,
  };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOfflineAction('addComment', clean);
    return { queued: true };
  }
  const postRef = doc(db, 'posts', postId);
  const commentRef = doc(collection(db, 'posts', postId, 'comments'));
  try {
    const batch = writeBatch(db);
    batch.set(commentRef, {
      authorId: clean.authorId,
      authorName: clean.authorName,
      authorPhoto: clean.authorPhoto,
      text: clean.text,
      createdAt: serverTimestamp(),
    });
    batch.update(postRef, { commentsCount: increment(1) });
    await batch.commit();
    return { queued: false };
  } catch (error) {
    if (isOfflineFailure(error)) {
      await enqueueOfflineAction('addComment', clean);
      return { queued: true };
    }
    handleFirestoreError(error, OperationType.WRITE, `posts/${postId}/comments`);
  }
}

export async function deletePostComment(postId: string, commentId: string): Promise<void> {
  const postRef = doc(db, 'posts', postId);
  const commentRef = doc(db, 'posts', postId, 'comments', commentId);
  try {
    const batch = writeBatch(db);
    batch.delete(commentRef);
    batch.update(postRef, { commentsCount: increment(-1) });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${postId}/comments/${commentId}`);
  }
}

export async function sendLoungeMessage(
  sender: UserProfile,
  rawText: string
): Promise<{ queued?: boolean }> {
  const text = sanitizeText(rawText, LIMITS.MESSAGE_TEXT_MAX);
  if (!text) return {};
  const clean = {
    senderId: sender.uid,
    senderName: sanitizeText(sender.displayName, LIMITS.NAME_MAX) || 'مستخدم واصل',
    senderPhoto: sanitizeImageValue(sender.photoURL, LIMITS.AVATAR_DATA_MAX),
    senderRole: sender.role === 'admin' ? 'admin' : 'user',
    text,
  };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOfflineAction('sendLounge', clean);
    return { queued: true };
  }
  try {
    await addDoc(collection(db, 'lounge'), {
      ...clean,
      channel: 'general',
      createdAt: serverTimestamp(),
    });
    return { queued: false };
  } catch (error) {
    console.error('sendLoungeMessage failed:', { path: 'lounge', senderId: sender.uid, error });
    if (isOfflineFailure(error)) {
      await enqueueOfflineAction('sendLounge', clean);
      return { queued: true };
    }
    handleFirestoreError(error, OperationType.CREATE, 'lounge');
  }
}

export async function deleteLoungeMessage(msgId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'lounge', msgId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `lounge/${msgId}`);
  }
}

export async function getOrCreateDmConversation(
  me: UserProfile,
  other: UserProfile
): Promise<string> {
  if (isAdminProfile(other)) {
    const err = new Error('حساب الأدمن للمتابعة فقط');
    console.error('getOrCreateDmConversation blocked (admin recipient):', { toUid: other.uid });
    throw err;
  }
  const convId = makeConversationId(me.uid, other.uid);
  const convRef = doc(db, 'conversations', convId);
  try {
    const snap = await getDoc(convRef);
    if (!snap.exists()) {
      await setDoc(convRef, {
        type: 'dm',
        title: '',
        participantIds: [me.uid, other.uid].sort(),
        createdBy: me.uid,
        lastMessage: '',
        lastSenderId: me.uid,
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
    }
    return convId;
  } catch (error) {
    console.error('getOrCreateDmConversation failed:', { convId, error });
    handleFirestoreError(error, OperationType.WRITE, `conversations/${convId}`);
  }
}

export async function sendDirectMessage(
  convId: string,
  sender: UserProfile,
  rawText: string,
  recipient?: Partial<UserProfile> | null
): Promise<{ queued?: boolean }> {
  if (isAdminProfile(recipient)) {
    const err = new Error('حساب الأدمن للمتابعة فقط');
    console.error('sendDirectMessage blocked (admin recipient):', { convId, toUid: recipient?.uid || recipient?.id });
    throw err;
  }
  const text = sanitizeText(rawText, LIMITS.MESSAGE_TEXT_MAX);
  if (!text) return {};
  const clean = {
    convId,
    senderId: sender.uid,
    senderName: sanitizeText(sender.displayName, LIMITS.NAME_MAX) || 'مستخدم واصل',
    text,
  };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOfflineAction('sendDm', clean);
    return { queued: true };
  }
  const convRef = doc(db, 'conversations', convId);
  const msgRef = doc(collection(db, 'conversations', convId, 'messages'));
  try {
    const batch = writeBatch(db);
    batch.set(msgRef, {
      senderId: clean.senderId,
      senderName: clean.senderName,
      text: clean.text,
      createdAt: serverTimestamp(),
    });
    batch.update(convRef, {
      lastMessage: text.slice(0, LIMITS.LAST_MSG_MAX),
      lastSenderId: clean.senderId,
      lastMessageAt: serverTimestamp(),
    });
    await batch.commit();
    return { queued: false };
  } catch (error) {
    console.error('sendDirectMessage failed:', { convId, senderId: sender.uid, error });
    if (isOfflineFailure(error)) {
      await enqueueOfflineAction('sendDm', clean);
      return { queued: true };
    }
    handleFirestoreError(error, OperationType.WRITE, `conversations/${convId}/messages`);
  }
}

export async function deleteDirectMessage(convId: string, msgId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'conversations', convId, 'messages', msgId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `conversations/${convId}/messages/${msgId}`);
  }
}

/* ---------- Friends System ---------- */

export async function sendFriendRequest(me: UserProfile, target: UserProfile): Promise<void> {
  if (me.uid === target.uid) return;
  if (isAdminProfile(target)) {
    throw new Error('حساب الإدارة للمتابعة فقط ولا يقبل طلبات صداقة.');
  }
  const reqId = makePairId(me.uid, target.uid);
  const reqRef = doc(db, 'friendRequests', reqId);
  try {
    await setDoc(reqRef, {
      fromUid: me.uid,
      fromName: sanitizeText(me.displayName, LIMITS.NAME_MAX),
      fromPhoto: sanitizeImageValue(me.photoURL, LIMITS.AVATAR_DATA_MAX),
      toUid: target.uid,
      toName: sanitizeText(target.displayName, LIMITS.NAME_MAX),
      toPhoto: sanitizeImageValue(target.photoURL, LIMITS.AVATAR_DATA_MAX),
      participantIds: [me.uid, target.uid].sort(),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.error('sendFriendRequest failed:', { reqId, toUid: target.uid, error });
    handleFirestoreError(error, OperationType.WRITE, `friendRequests/${reqId}`);
  }
}

export async function followUser(me: UserProfile, target: UserProfile): Promise<void> {
  if (me.uid === target.uid) return;
  const followId = makeFollowId(me.uid, target.uid);
  try {
    await setDoc(doc(db, 'follows', followId), {
      followerUid: me.uid,
      targetUid: target.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.error('followUser failed:', { followId, error });
    handleFirestoreError(error, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function unfollowUser(followerUid: string, targetUid: string): Promise<void> {
  const followId = makeFollowId(followerUid, targetUid);
  try {
    await deleteDoc(doc(db, 'follows', followId));
  } catch (error) {
    console.error('unfollowUser failed:', { followId, error });
    handleFirestoreError(error, OperationType.DELETE, `follows/${followId}`);
  }
}

export async function acceptFriendRequest(reqId: string, participantIds: string[]): Promise<void> {
  const sorted = [...participantIds].sort();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'friendRequests', reqId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'friends', reqId), {
      participantIds: sorted,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `friendRequests/${reqId}`);
  }
}

export async function rejectOrCancelFriendRequest(reqId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'friendRequests', reqId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friendRequests/${reqId}`);
  }
}

export async function removeFriend(uidA: string, uidB: string): Promise<void> {
  const pairId = makePairId(uidA, uidB);
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'friends', pairId));
    batch.delete(doc(db, 'friendRequests', pairId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friends/${pairId}`);
  }
}

/* ---------- Support Tickets ---------- */

export async function createSupportTicket(
  author: UserProfile,
  authorEmail: string,
  payload: { category: SupportTicketCategory; subject: string; body: string }
): Promise<{ queued?: boolean }> {
  const subject = sanitizeText(payload.subject, LIMITS.TICKET_SUBJECT_MAX);
  const body = sanitizeText(payload.body, LIMITS.TICKET_BODY_MAX);
  if (!subject || !body) return {};
  const clean = {
    authorId: author.uid,
    authorName: sanitizeText(author.displayName, LIMITS.NAME_MAX),
    authorEmail: sanitizeText(authorEmail || 'unknown@local', LIMITS.EMAIL_MAX),
    category: payload.category,
    subject,
    body,
  };

  // Optional non-blocking webhook hook for future WhatsApp Cloud API integration
  if (APP_CONFIG.SUPPORT_WEBHOOK_URL && typeof navigator !== 'undefined' && navigator.onLine) {
    fetch(APP_CONFIG.SUPPORT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(clean),
    }).catch(() => {
      // Never break support UX if optional webhook fails
    });
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOfflineAction('createTicket', clean);
    return { queued: true };
  }

  try {
    await addDoc(collection(db, 'supportTickets'), {
      ...clean,
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { queued: false };
  } catch (error) {
    if (isOfflineFailure(error)) {
      await enqueueOfflineAction('createTicket', clean);
      return { queued: true };
    }
    handleFirestoreError(error, OperationType.CREATE, 'supportTickets');
  }
}

export async function updateSupportTicketStatus(
  ticketId: string,
  status: SupportTicketStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'supportTickets', ticketId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `supportTickets/${ticketId}`);
  }
}

export async function deleteSupportTicket(ticketId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'supportTickets', ticketId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `supportTickets/${ticketId}`);
  }
}

/* ---------- Announcements & Admin ---------- */

export async function createAnnouncement(
  admin: UserProfile,
  payload: { title: string; body: string }
): Promise<void> {
  const title = sanitizeText(payload.title, LIMITS.ANNOUNCEMENT_TITLE_MAX);
  const body = sanitizeText(payload.body, LIMITS.ANNOUNCEMENT_BODY_MAX);
  if (!title || !body) return;
  try {
    await addDoc(collection(db, 'announcements'), {
      authorId: admin.uid,
      authorName: sanitizeText(admin.displayName, LIMITS.NAME_MAX),
      title,
      body,
      visibility: 'public',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'announcements');
  }
}

export async function deleteAnnouncement(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'announcements', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `announcements/${id}`);
  }
}

export async function setUserBanned(uid: string, isBanned: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), { isBanned });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function setUserRole(uid: string, role: UserRole): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), { role });
    if (role === 'admin') {
      batch.set(doc(db, 'admins', uid), { uid, createdAt: serverTimestamp() });
    } else {
      batch.delete(doc(db, 'admins', uid));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

/* ---------- Automatic IndexedDB Offline Queue Flush ---------- */

export async function flushOfflineQueue(): Promise<{ synced: number; remaining: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, remaining: await countQueuedActions() };
  }
  const items = await listQueuedActions();
  let synced = 0;

  for (const item of items) {
    try {
      const p = item.payload;
      if (item.type === 'createPost') {
        await addDoc(collection(db, 'posts'), {
          ...p,
          visibility: 'public',
          likesCount: 0,
          commentsCount: 0,
          isPinned: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (item.type === 'addComment') {
        const postId = String(p.postId);
        const batch = writeBatch(db);
        batch.set(doc(collection(db, 'posts', postId, 'comments')), {
          authorId: p.authorId,
          authorName: p.authorName,
          authorPhoto: p.authorPhoto,
          text: p.text,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'posts', postId), { commentsCount: increment(1) });
        await batch.commit();
      } else if (item.type === 'sendLounge') {
        await addDoc(collection(db, 'lounge'), {
          ...p,
          channel: 'general',
          createdAt: serverTimestamp(),
        });
      } else if (item.type === 'sendDm') {
        const convId = String(p.convId);
        const text = String(p.text);
        const batch = writeBatch(db);
        batch.set(doc(collection(db, 'conversations', convId, 'messages')), {
          senderId: p.senderId,
          senderName: p.senderName,
          text,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'conversations', convId), {
          lastMessage: text.slice(0, LIMITS.LAST_MSG_MAX),
          lastSenderId: p.senderId,
          lastMessageAt: serverTimestamp(),
        });
        await batch.commit();
      } else if (item.type === 'updateProfile') {
        const uid = String(p.uid);
        await updateDoc(doc(db, 'users', uid), {
          displayName: p.displayName,
          bio: p.bio,
          photoURL: p.photoURL,
          lastSeenAt: serverTimestamp(),
        });
      } else if (item.type === 'createTicket') {
        await addDoc(collection(db, 'supportTickets'), {
          ...p,
          status: 'open',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await removeQueuedAction(item.id);
      synced += 1;
    } catch {
      // Stop on network error to preserve ordering
      break;
    }
  }

  return { synced, remaining: await countQueuedActions() };
}

export { countQueuedActions };
