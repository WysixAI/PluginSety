/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { syncUserAccountOnLogin } from '../data/userRolesApi';
import { auth, db } from '../lib/firebase';
import { isOwnerEmail } from '../lib/owner';
import { isValidUserRole, type UserRole } from '../lib/roles';

interface AuthContextValue {
  user: User | null;
  isOwner: boolean;
  userRole: UserRole;
  roleReady: boolean;
  authReady: boolean;
  isSigningIn: boolean;
  authError: string | null;
  authErrorCode: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getAuthErrorMessage(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Logowanie zostało anulowane (okno zostało zamknięte).';
    case 'auth/cancelled-popup-request':
      return 'Poprzednie okno logowania zostało anulowane. Spróbuj ponownie.';
    case 'auth/popup-blocked':
      return 'Przeglądarka zablokowała okno logowania Google. Zezwól na wyskakujące okna (pop-up) dla tej strony i spróbuj ponownie.';
    case 'auth/unauthorized-domain':
      return `Domena „${hostname}" nie jest dodana do autoryzowanych domen w Firebase Authentication. Dodaj ją w Firebase Console → Authentication → Settings → Authorized domains (kod: ${code}).`;
    case 'auth/operation-not-allowed':
      return `Logowanie przez Google nie jest włączone w projekcie Firebase (kod: ${code}).`;
    case 'auth/network-request-failed':
      return `Błąd połączenia sieciowego podczas logowania Google (kod: ${code}). Sprawdź połączenie lub blokery reklam.`;
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return `Błąd konfiguracji Firebase dla tej domeny (kod: ${code}).`;
    default: {
      const detail = error instanceof Error ? error.message : '';
      return code
        ? `Nie udało się zalogować przez Google (kod: ${code}).`
        : detail
          ? `Nie udało się zalogować przez Google: ${detail}`
          : 'Nie udało się zalogować przez Google.';
    }
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<UserRole>('User');
  const [roleReady, setRoleReady] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setUserRole('User');
        setRoleReady(true);
      } else {
        setRoleReady(false);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const ownerAccount = isOwnerEmail(user.email, user.emailVerified);

    if (ownerAccount) {
      setUserRole('Ultra');
      setRoleReady(true);
    }

    // Ensure profile exists in /users/{uid} (new accounts always start as User)
    void syncUserAccountOnLogin(user)
      .then((role) => {
        if (active && !ownerAccount) {
          setUserRole(role);
          setRoleReady(true);
        }
      })
      .catch(() => {
        if (active) {
          setRoleReady(true);
        }
      });

    // Live sync role changes made in Admin Panel
    const unsubDoc = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (!active || ownerAccount) return;
        if (snap.exists()) {
          const role = snap.data().role;
          setUserRole(isValidUserRole(role) ? role : 'User');
        } else {
          setUserRole('User');
        }
        setRoleReady(true);
      },
      () => {
        if (active) setRoleReady(true);
      },
    );

    return () => {
      active = false;
      unsubDoc();
    };
  }, [user]);

  const signInWithGoogle = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error('Google Sign-In error:', error);
      const code =
        typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
          ? error.code
          : null;
      setAuthErrorCode(code);
      setAuthError(getAuthErrorMessage(error));
    } finally {
      setIsSigningIn(false);
    }
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
  };

  const isOwner = user ? isOwnerEmail(user.email, user.emailVerified) : false;

  return (
    <AuthContext.Provider
      value={{
        user,
        isOwner,
        userRole,
        roleReady,
        authReady,
        isSigningIn,
        authError,
        authErrorCode,
        signInWithGoogle,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return context;
}
