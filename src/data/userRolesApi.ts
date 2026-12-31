/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { isValidUserRole, type UserRole } from '../lib/roles';

export interface CloudUserAccount {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  createdAt: string;
  lastLoginAt: string;
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function safePhotoUrl(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim().slice(0, 400);
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  return '';
}

function safeEmail(raw: string | null | undefined): string {
  return (raw || '').trim().toLowerCase().slice(0, 160);
}

function safeDisplayName(raw: string | null | undefined, email: string): string {
  const cleaned = (raw || '').trim().slice(0, 120);
  if (cleaned) return cleaned;
  return email.split('@')[0]?.slice(0, 120) || 'Użytkownik';
}

export async function syncUserAccountOnLogin(user: User): Promise<UserRole> {
  const email = safeEmail(user.email);
  const isGoogle = user.providerData?.some((p) => p.providerId === 'google.com');
  if (!email || (!user.emailVerified && !isGoogle)) return 'User';

  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = safeDisplayName(user.displayName, email);
  const photoURL = safePhotoUrl(user.photoURL);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        photoURL,
        role: 'User',
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
      return 'User';
    }

    const existing = snap.data();
    const role: UserRole = isValidUserRole(existing.role) ? existing.role : 'User';
    await updateDoc(ref, {
      displayName,
      photoURL,
      lastLoginAt: serverTimestamp(),
    });
    return role;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listAllUserAccounts(): Promise<CloudUserAccount[]> {
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), limit(200));
    const snap = await getDocs(q);
    const items: CloudUserAccount[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: typeof data.uid === 'string' ? data.uid : d.id,
        email: typeof data.email === 'string' ? data.email : '',
        displayName: typeof data.displayName === 'string' ? data.displayName : 'Użytkownik',
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
        role: isValidUserRole(data.role) ? data.role : 'User',
        createdAt: toIso(data.createdAt),
        lastLoginAt: toIso(data.lastLoginAt),
      };
    });
    items.sort((a, b) => b.lastLoginAt.localeCompare(a.lastLoginAt));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserAccountRole(uid: string, role: UserRole): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), { role });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserAccount(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
