import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mail,
  Lock,
  UserPlus,
  LogIn,
  ShieldCheck,
  Eye,
  EyeOff,
} from 'lucide-react';
import { AwcLogoMark } from '../components/AwcLogo';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/use-toast';

const DEPARTMENTS = [
  'Computer Science and Engineering (CSE)',
  'Information Technology (IT)',
  'Mechanical Engineering',
  'Electrical & Electronics Engineering (EEE)',
  'Electronics & Communication Engineering (ECE)',
  'Biotechnology',
  'Biomedical Engineering',
  'Civil Engineering',
  'Production Engineering',
  'Metallurgical Engineering',
  'Fashion Technology',
  'Robotics and Automation',
  'Applied Science / Mathematics',
  'Other Department',
];

const STUDY_YEARS = [
  '1st Year',
  '2nd Year',
  '3rd Year',
  '4th Year',
  'Postgraduate / Research Scholar',
];

const Login = () => {
  const {
    loginWithEmail,
    registerStudent,
    claimAdmin,
    resetPassword,
    confirmResetPassword,
    adminStatus,
    user,
    loading,
  } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot' | 'claim'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showClaimPassword, setShowClaimPassword] = useState(false);

  const [loginForm, setLoginForm] = useState({
    email: '',
    password: '',
  });

  const [regForm, setRegForm] = useState({
    name: '',
    register_no: '',
    department: DEPARTMENTS[0],
    year: STUDY_YEARS[0],
    phone: '',
    email: '',
    password: '',
  });

  const [claimForm, setClaimForm] = useState({
    email: '',
    password: '',
    confirmPassword: '',
  });

  const [resetEmail, setResetEmail] = useState('');
  const [resetStep, setResetStep] = useState('request'); // 'request' | 'verify'
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetInfo, setResetInfo] = useState('');

  useEffect(() => {
    if (!loading && user) {
      if (user.role === 'admin') {
        navigate('/admin', { replace: true });
      } else {
        const redirect = location.state?.from || '/dashboard';
        navigate(redirect, { replace: true });
      }
    }
  }, [user, loading, navigate, location.state]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const signedIn = await loginWithEmail(loginForm.email, loginForm.password);
      toast({
        title: signedIn.role === 'admin' ? 'Admin Access Verified' : 'Welcome back!',
        description: `Signed in as ${signedIn.name || signedIn.email}`,
      });
      if (signedIn.role === 'admin') {
        navigate('/admin', { replace: true });
      } else {
        const redirect = location.state?.from || '/dashboard';
        navigate(redirect, { replace: true });
      }
    } catch (err) {
      if (err?.needsSetup) {
        setClaimForm((prev) => ({ ...prev, email: loginForm.email }));
        setMode('claim');
      }
      setError(err?.message || 'Sign in failed. Please check your email and password.');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimAdmin = async (e) => {
    e.preventDefault();
    setError('');
    if (claimForm.password.length < 6) {
      setError('Admin password must be at least 6 characters long.');
      return;
    }
    if (claimForm.password !== claimForm.confirmPassword) {
      setError('Admin password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      const adminUser = await claimAdmin({
        email: claimForm.email,
        password: claimForm.password,
      });
      toast({
        title: 'Admin Account Initialized',
        description: `Signed in as ${adminUser.email}`,
      });
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err?.message || 'Could not set up primary admin password.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');

    if (!regForm.name.trim() || !regForm.register_no.trim()) {
      setError('Please enter your Full Name and Roll / Register Number.');
      return;
    }
    if (regForm.password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    setBusy(true);
    try {
      const created = await registerStudent(regForm);
      toast({
        title: 'Account Created!',
        description: `Welcome confirmation sent to ${created.email} & your Student Dashboard.`,
      });
      if (created.role === 'admin') {
        navigate('/admin', { replace: true });
      } else {
        const redirect = location.state?.from || '/dashboard';
        navigate(redirect, { replace: true });
      }
    } catch (err) {
      setError(err?.message || 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    setError('');
    setResetInfo('');
    setBusy(true);
    try {
      const res = await resetPassword(resetEmail);
      const msg =
        res?.message ||
        `A 6-digit verification code has been sent to ${resetEmail}. Check your inbox.`;
      setResetInfo(msg);
      setResetStep('verify');
      toast({
        title: 'Verification Code Sent',
        description: msg,
      });
    } catch (err) {
      setError(err?.message || 'Could not send verification code.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(resetCode.trim())) {
      setError('Please enter the 6-digit code sent to your email.');
      return;
    }
    if (resetNewPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    setBusy(true);
    try {
      const res = await confirmResetPassword(resetEmail, resetCode, resetNewPassword);
      toast({
        title: 'Password Updated!',
        description: res?.message || 'Sign in with your new password.',
      });
      setLoginForm((prev) => ({ ...prev, email: resetEmail, password: '' }));
      setResetCode('');
      setResetNewPassword('');
      setResetStep('request');
      setResetInfo('');
      setMode('login');
    } catch (err) {
      setError(err?.message || 'Could not reset password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pt-24 sm:pt-28 pb-16 sm:pb-20 min-h-screen w-full bg-[#efe6cf] text-[#1e3a2a] flex flex-col justify-center items-center px-3.5 sm:px-6">
      <div className="w-full max-w-lg mx-auto">
        <div className="bg-[#efe6cf] rounded-2xl sm:rounded-3xl border border-[#1e3a2a]/20 p-5 sm:p-8 shadow-sm">
          <div className="flex flex-col items-center mb-6 text-center">
            <AwcLogoMark size={64} className="drop-shadow-sm mb-3" />
            <h1 className="font-serif-display text-2xl sm:text-3xl text-[#1e3a2a]">
              Animal Welfare Club
            </h1>
            <p className="text-[11px] text-[#1e3a2a]/60 uppercase tracking-widest font-semibold mt-1">
              PSG College of Technology · Portal Login
            </p>
          </div>

          {/* Mode Switch Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[#1e3a2a]/10 mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                mode === 'login' || mode === 'forgot' || mode === 'claim'
                  ? 'bg-[#1e3a2a] text-[#efe6cf] shadow-sm'
                  : 'text-[#1e3a2a]/75 hover:text-[#1e3a2a]'
              }`}
            >
              <LogIn size={14} /> Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`py-2.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#1e3a2a] text-[#efe6cf] shadow-sm'
                  : 'text-[#1e3a2a]/75 hover:text-[#1e3a2a]'
              }`}
            >
              <UserPlus size={14} /> Student Sign Up
            </button>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-100/80 border border-red-300 text-red-800 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertCircle size={16} className="shrink-0 text-red-600 mt-0.5" />
                <span className="font-medium leading-snug">{error}</span>
              </div>
            </div>
          )}

              {mode === 'login' && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1.5">
                      Email Address *
                    </label>
                    <div className="relative">
                      <Mail
                        size={15}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#1e3a2a]/45"
                      />
                      <input
                        required
                        type="email"
                        placeholder="you@psgtech.ac.in"
                        value={loginForm.email}
                        onChange={(e) =>
                          setLoginForm({ ...loginForm, email: e.target.value })
                        }
                        className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm focus:outline-none focus:ring-2 focus:ring-[#1e3a2a]/25"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75">
                        Password *
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetEmail(loginForm.email);
                          setResetStep('request');
                          setResetCode('');
                          setResetNewPassword('');
                          setResetInfo('');
                          setMode('forgot');
                          setError('');
                        }}
                        className="text-[11px] font-semibold text-[#e89670] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock
                        size={15}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#1e3a2a]/45"
                      />
                      <input
                        required
                        type={showLoginPassword ? 'text' : 'password'}
                        placeholder="Enter your password"
                        value={loginForm.password}
                        onChange={(e) =>
                          setLoginForm({ ...loginForm, password: e.target.value })
                        }
                        className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm focus:outline-none focus:ring-2 focus:ring-[#1e3a2a]/25"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((v) => !v)}
                        aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1e3a2a]/55 hover:text-[#1e3a2a] cursor-pointer"
                      >
                        {showLoginPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 bg-[#1e3a2a] hover:bg-[#284d3a] disabled:opacity-60 text-[#efe6cf] px-6 py-3.5 rounded-full text-sm font-semibold transition-all cursor-pointer shadow-md"
                  >
                    {busy ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> Signing In…
                      </>
                    ) : (
                      <>
                        <span>Sign In</span>
                        <ArrowRight size={15} />
                      </>
                    )}
                  </button>

                  {adminStatus && !adminStatus.claimed && (
                    <div className="text-center pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('claim');
                          setError('');
                        }}
                        className="text-[11px] font-semibold text-[#1e3a2a]/70 hover:text-[#1e3a2a] underline cursor-pointer"
                      >
                        First-Time Admin Setup
                      </button>
                    </div>
                  )}
                </form>
              )}

              {mode === 'claim' && (
                <form onSubmit={handleClaimAdmin} className="space-y-4">
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-center gap-2">
                    <ShieldCheck size={16} className="shrink-0 text-amber-700" />
                    <span>Set up the primary Admin email and password once.</span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1.5">
                      Admin Email Address *
                    </label>
                    <input
                      required
                      type="email"
                      placeholder="admin@psgtech.ac.in"
                      value={claimForm.email}
                      onChange={(e) => setClaimForm({ ...claimForm, email: e.target.value })}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1.5">
                      Admin Password (6+ chars) *
                    </label>
                    <div className="relative">
                      <input
                        required
                        type={showClaimPassword ? 'text' : 'password'}
                        minLength={6}
                        placeholder="Create admin password"
                        value={claimForm.password}
                        onChange={(e) => setClaimForm({ ...claimForm, password: e.target.value })}
                        className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowClaimPassword((v) => !v)}
                        aria-label={showClaimPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1e3a2a]/55 hover:text-[#1e3a2a] cursor-pointer"
                      >
                        {showClaimPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1.5">
                      Confirm Password *
                    </label>
                    <input
                      required
                      type={showClaimPassword ? 'text' : 'password'}
                      minLength={6}
                      placeholder="Re-enter admin password"
                      value={claimForm.confirmPassword}
                      onChange={(e) => setClaimForm({ ...claimForm, confirmPassword: e.target.value })}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex-1 bg-[#1e3a2a] text-[#efe6cf] py-3 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {busy ? 'Saving…' : 'Set Admin Password'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError('');
                      }}
                      className="px-4 py-3 rounded-full border border-[#1e3a2a]/25 text-xs font-semibold cursor-pointer"
                    >
                      Back
                    </button>
                  </div>
                </form>
              )}

              {mode === 'register' && (
                <form onSubmit={handleRegister} className="space-y-3.5">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Full Name *
                      </label>
                      <input
                        required
                        type="text"
                        placeholder="e.g. Karthik R"
                        value={regForm.name}
                        onChange={(e) =>
                          setRegForm({ ...regForm, name: e.target.value })
                        }
                        className="w-full h-10 px-3 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Roll / Register No *
                      </label>
                      <input
                        required
                        type="text"
                        placeholder="e.g. 23L145"
                        value={regForm.register_no}
                        onChange={(e) =>
                          setRegForm({
                            ...regForm,
                            register_no: e.target.value.toUpperCase(),
                          })
                        }
                        className="w-full h-10 px-3 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm font-mono uppercase"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                      Department
                    </label>
                    <select
                      value={regForm.department}
                      onChange={(e) =>
                        setRegForm({ ...regForm, department: e.target.value })
                      }
                      className="w-full h-10 px-3 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                    >
                      {DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Year of Study
                      </label>
                      <select
                        value={regForm.year}
                        onChange={(e) =>
                          setRegForm({ ...regForm, year: e.target.value })
                        }
                        className="w-full h-10 px-3 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                      >
                        {STUDY_YEARS.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Phone Number
                      </label>
                      <input
                        type="tel"
                        placeholder="+91 98765 43210"
                        value={regForm.phone}
                        onChange={(e) =>
                          setRegForm({ ...regForm, phone: e.target.value })
                        }
                        className="w-full h-10 px-3 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Email Address *
                      </label>
                      <input
                        required
                        type="email"
                        placeholder="you@psgtech.ac.in"
                        value={regForm.email}
                        onChange={(e) =>
                          setRegForm({ ...regForm, email: e.target.value })
                        }
                        className="w-full h-10 px-3 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Password (6+ chars) *
                      </label>
                      <div className="relative">
                        <input
                          required
                          type={showRegPassword ? 'text' : 'password'}
                          minLength={6}
                          placeholder="Create password"
                          value={regForm.password}
                          onChange={(e) =>
                            setRegForm({ ...regForm, password: e.target.value })
                          }
                          className="w-full h-10 pl-3 pr-9 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRegPassword((v) => !v)}
                          aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#1e3a2a]/55 hover:text-[#1e3a2a] cursor-pointer"
                        >
                          {showRegPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 bg-[#1e3a2a] hover:bg-[#284d3a] disabled:opacity-60 text-[#efe6cf] px-6 py-3.5 rounded-full text-sm font-semibold cursor-pointer shadow-md mt-2"
                  >
                    {busy ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> Creating Account…
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={16} /> Create Student Account
                      </>
                    )}
                  </button>
                </form>
              )}

              {mode === 'forgot' && (
                resetStep === 'request' ? (
                  <form onSubmit={handleForgot} className="space-y-4">
                    <p className="text-xs text-[#1e3a2a]/75">
                      Enter your registered student email address to receive a 6-digit password reset code.
                    </p>
                    <input
                      required
                      type="email"
                      placeholder="you@psgtech.ac.in"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 bg-[#1e3a2a] text-[#efe6cf] py-3 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {busy ? 'Sending Code…' : 'Send 6-Digit Code'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          setError('');
                        }}
                        className="px-4 py-3 rounded-full border border-[#1e3a2a]/25 text-xs font-semibold cursor-pointer"
                      >
                        Back
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleConfirmReset} className="space-y-4">
                    {resetInfo && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                        {resetInfo}
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        6-Digit Verification Code *
                      </label>
                      <input
                        required
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Enter 6-digit code from email"
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="w-full h-11 px-3.5 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm font-mono tracking-widest"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        New Password (6+ chars) *
                      </label>
                      <div className="relative">
                        <input
                          required
                          minLength={6}
                          type={showResetPassword ? 'text' : 'password'}
                          placeholder="Create new password"
                          value={resetNewPassword}
                          onChange={(e) => setResetNewPassword(e.target.value)}
                          className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-[#fbf8f0] border border-[#1e3a2a]/20 text-[#1e3a2a] text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetPassword((v) => !v)}
                          aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1e3a2a]/55 hover:text-[#1e3a2a] cursor-pointer"
                        >
                          {showResetPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 bg-[#1e3a2a] text-[#efe6cf] py-3 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {busy ? 'Updating…' : 'Verify & Update Password'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setResetStep('request')}
                        className="px-4 py-3 rounded-full border border-[#1e3a2a]/25 text-xs font-semibold cursor-pointer"
                      >
                        Resend
                      </button>
                    </div>
                  </form>
                )
              )}
        </div>

        <div className="text-center mt-6">
          <Link to="/" className="text-xs text-[#1e3a2a]/70 hover:text-[#1e3a2a] transition-colors">
            ← Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
};

export default Login;
