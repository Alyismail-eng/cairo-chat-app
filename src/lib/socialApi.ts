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
import {
  BOOTSTRAP_ADMIN_EMAIL,
  LIMITS,
  UserProfile,
  UserRole,
} from '../types/social';
import {
  db,
  handleFirestoreError,
  OperationType,
  sanitizeHttpsUrl,
  sanitizeText,
} from './firebase';

export function isVerifiedBootstrapAdmin(user: User | null): boolean {
  if (!user) return false;
  return (
    user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() &&
    user.emailVerified === true
  );
}

export function makeConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'userPrivate', user.uid);
  const adminRef = doc(db, 'admins', user.uid);

  const shouldBeBootstrapAdmin = isVerifiedBootstrapAdmin(user);

  // Register admin lookup record for verified bootstrap admin email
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
    const safePhoto = sanitizeHttpsUrl(user.photoURL);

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

  // Sync private PII record (owner/admin only)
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

export async function updateMyProfile(
  uid: string,
  payload: { displayName: string; bio: string; photoURL: string }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: sanitizeText(payload.displayName, LIMITS.NAME_MAX) || 'مستخدم واصل',
      bio: sanitizeText(payload.bio, LIMITS.BIO_MAX),
      photoURL: sanitizeHttpsUrl(payload.photoURL),
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createPost(
  author: UserProfile,
  payload: { text: string; feeling?: string; imageUrl?: string }
): Promise<void> {
  const text = sanitizeText(payload.text, LIMITS.POST_TEXT_MAX);
  if (!text) return;
  try {
    await addDoc(collection(db, 'posts'), {
      authorId: author.uid,
      authorName: sanitizeText(author.displayName, LIMITS.NAME_MAX),
      authorPhoto: sanitizeHttpsUrl(author.photoURL),
      authorRole: author.role,
      text,
      feeling: sanitizeText(payload.feeling || '', LIMITS.FEELING_MAX),
      imageUrl: sanitizeHttpsUrl(payload.imageUrl || ''),
      visibility: 'public',
      likesCount: 0,
      commentsCount: 0,
      isPinned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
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
): Promise<void> {
  const text = sanitizeText(rawText, LIMITS.COMMENT_TEXT_MAX);
  if (!text) return;
  const postRef = doc(db, 'posts', postId);
  const commentRef = doc(collection(db, 'posts', postId, 'comments'));
  try {
    const batch = writeBatch(db);
    batch.set(commentRef, {
      authorId: author.uid,
      authorName: sanitizeText(author.displayName, LIMITS.NAME_MAX),
      authorPhoto: sanitizeHttpsUrl(author.photoURL),
      text,
      createdAt: serverTimestamp(),
    });
    batch.update(postRef, { commentsCount: increment(1) });
    await batch.commit();
  } catch (error) {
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

export async function sendLoungeMessage(sender: UserProfile, rawText: string): Promise<void> {
  const text = sanitizeText(rawText, LIMITS.MESSAGE_TEXT_MAX);
  if (!text) return;
  try {
    await addDoc(collection(db, 'lounge'), {
      senderId: sender.uid,
      senderName: sanitizeText(sender.displayName, LIMITS.NAME_MAX),
      senderPhoto: sanitizeHttpsUrl(sender.photoURL),
      senderRole: sender.role,
      text,
      channel: 'general',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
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
    handleFirestoreError(error, OperationType.WRITE, `conversations/${convId}`);
  }
}

export async function sendDirectMessage(
  convId: string,
  sender: UserProfile,
  rawText: string
): Promise<void> {
  const text = sanitizeText(rawText, LIMITS.MESSAGE_TEXT_MAX);
  if (!text) return;
  const convRef = doc(db, 'conversations', convId);
  const msgRef = doc(collection(db, 'conversations', convId, 'messages'));
  try {
    const batch = writeBatch(db);
    batch.set(msgRef, {
      senderId: sender.uid,
      senderName: sanitizeText(sender.displayName, LIMITS.NAME_MAX),
      text,
      createdAt: serverTimestamp(),
    });
    batch.update(convRef, {
      lastMessage: text.slice(0, LIMITS.LAST_MSG_MAX),
      lastSenderId: sender.uid,
      lastMessageAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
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
