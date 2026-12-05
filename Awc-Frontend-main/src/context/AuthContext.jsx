import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  getApiAuthHeaders,
  setApiAuthToken,
} from '../lib/awcFirestore';

export const API = '/api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [adminStatus, setAdminStatus] = useState({
    claimed: true,
    hasEnvPasscode: false,
  });

  const refreshAdminStatus = async () => {
    try {
      const status = await apiFetch('/auth/admin-status');
      setAdminStatus(status);
      return status;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      await refreshAdminStatus();
      try {
        const res = await apiFetch('/auth/me');
        if (mounted && res?.user) {
          setUser(res.user);
        }
      } catch {
        if (mounted) setUser(null);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    init();
    return () => {
      mounted = false;
    };
  }, []);

  const claimAdmin = async ({ email, password, name }) => {
    const res = await apiFetch('/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify({
        email: String(email || '').trim().toLowerCase(),
        password: String(password || ''),
        name: String(name || 'AWC Administrator').trim(),
      }),
    });
    if (res?.access_token) setApiAuthToken(res.access_token);
    setUser(res.user);
    await refreshAdminStatus();
    return res.user;
  };

  const loginWithEmail = async (email, password) => {
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: String(email || '').trim().toLowerCase(),
          password: String(password || ''),
        }),
      });
      if (res?.access_token) setApiAuthToken(res.access_token);
      setUser(res.user);
      return res.user;
    } catch (err) {
      const wrapped = new Error(
        err?.message || 'Invalid email or password. Please check your credentials and try again.'
      );
      if (err?.data?.needsSetup) {
        wrapped.needsSetup = true;
      }
      throw wrapped;
    }
  };

  const registerStudent = async ({
    name,
    email,
    password,
    register_no,
    department,
    year,
    phone,
  }) => {
    const res = await apiFetch('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: String(name || '').trim().slice(0, 120) || 'AWC Member',
        email: String(email || '').trim().toLowerCase(),
        password: String(password || ''),
        register_no,
        department,
        year,
        phone,
      }),
    });
    if (res?.access_token) setApiAuthToken(res.access_token);
    setUser(res.user);
    return res.user;
  };

  const refreshAuthUser = async () => {
    try {
      const res = await apiFetch('/auth/me');
      setUser(res?.user || null);
      return res?.user || null;
    } catch {
      return null;
    }
  };

  const resetPassword = async (email) => {
    return apiFetch('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email: String(email || '').trim().toLowerCase() }),
    });
  };

  const confirmResetPassword = async (email, code, newPassword) => {
    return apiFetch('/auth/reset-password/confirm', {
      method: 'POST',
      body: JSON.stringify({
        email: String(email || '').trim().toLowerCase(),
        code: String(code || '').trim(),
        new_password: String(newPassword || ''),
      }),
    });
  };

  const updateStudentProfile = async (updates) => {
    const res = await apiFetch('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({
        name: String(updates.name ?? user?.name ?? '').trim().slice(0, 120) || 'AWC Member',
        register_no: String(updates.register_no ?? '').trim().toUpperCase().slice(0, 40),
        department: String(updates.department ?? '').trim().slice(0, 140),
        year: String(updates.year ?? '').trim().slice(0, 60),
        phone: String(updates.phone ?? '').trim().slice(0, 30),
      }),
    });
    if (res?.user) {
      setUser(res.user);
    }
  };

  const changeAdminPassword = async (currentPassword, newPassword) => {
    const cleanNew = String(newPassword || '');
    if (cleanNew.length < 6) {
      throw new Error('New password must be at least 6 characters long.');
    }
    const res = await apiFetch('/admin/credentials', {
      method: 'PUT',
      body: JSON.stringify({
        current_password: String(currentPassword || ''),
        new_password: cleanNew,
      }),
    });
    if (res?.access_token) setApiAuthToken(res.access_token);
    if (res?.user) setUser(res.user);
  };

  const changeAdminEmail = async (newEmail, currentPassword) => {
    const cleanNewEmail = String(newEmail || '').trim().toLowerCase();
    if (!cleanNewEmail || !cleanNewEmail.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }
    if (user?.email && cleanNewEmail === user.email.toLowerCase()) {
      throw new Error('New email must be different from your current email.');
    }

    const res = await apiFetch('/admin/credentials', {
      method: 'PUT',
      body: JSON.stringify({
        email: cleanNewEmail,
        current_password: String(currentPassword || ''),
      }),
    });
    if (res?.access_token) setApiAuthToken(res.access_token);
    if (res?.user) setUser(res.user);
    return { pendingVerification: false, newEmail: cleanNewEmail };
  };

  const logout = async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
    setApiAuthToken(null);
    setUser(null);
  };

  const authHeader = () => getApiAuthHeaders();

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        adminStatus,
        claimAdmin,
        loginWithEmail,
        registerStudent,
        refreshAuthUser,
        resetPassword,
        confirmResetPassword,
        updateStudentProfile,
        changeAdminPassword,
        changeAdminEmail,
        logout,
        authHeader,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
