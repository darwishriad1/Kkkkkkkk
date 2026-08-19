import React, { useState, useEffect, useRef } from 'react';
import { 
  User, 
  Lock, 
  Eye, 
  EyeOff, 
  Moon, 
  Sun, 
  ShieldCheck, 
  AlertCircle, 
  Loader2,
  X,
  HelpCircle,
  LogIn,
  CheckCircle2,
  LockKeyhole,
  Clock,
  Sparkles,
  History,
  ChevronDown,
  Trash2
} from 'lucide-react';

interface LoginPageProps {
  loginUsername: string;
  setLoginUsername: (val: string) => void;
  loginPassword: string;
  setLoginPassword: (val: string) => void;
  loginError: string;
  loadingAuth: boolean;
  handleLogin?: (e: React.FormEvent) => void;
  handleLocalLogin?: (e: React.FormEvent) => void;
  handleGoogleLogin?: () => void;
  otpEnabled?: boolean;
  setOtpEnabled?: (val: boolean) => void;
  otpValue?: string;
  setOtpValue?: (val: string) => void;
}

const RECENT_ACCOUNTS_KEY = 'recent_logged_in_accounts';

export const LoginPage: React.FC<LoginPageProps> = ({
  loginUsername,
  setLoginUsername,
  loginPassword,
  setLoginPassword,
  loginError,
  loadingAuth,
  handleLogin,
  handleLocalLogin,
}) => {
  const submitHandler = handleLogin || handleLocalLogin;
  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [capsLockActive, setCapsLockActive] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [currentTime, setCurrentTime] = useState<string>('');
  
  // Recent Accounts State
  const [recentAccounts, setRecentAccounts] = useState<string[]>([]);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  
  // Long-Press Deletion State
  const [accountPendingDelete, setAccountPendingDelete] = useState<string | null>(null);
  const [holdingAccount, setHoldingAccount] = useState<string | null>(null);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressTriggeredRef = useRef(false);

  const passwordInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Load saved accounts from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(RECENT_ACCOUNTS_KEY);
      if (saved) {
        const parsed: string[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setRecentAccounts(parsed);
          // Pre-fill with the latest used account if empty
          if (!loginUsername) {
            setLoginUsername(parsed[0]);
          }
        }
      }
    } catch (e) {
      console.error('Error loading recent accounts', e);
    }
  }, []);

  // Save an account to recent list
  const saveRecentAccount = (username: string) => {
    if (!username || !username.trim()) return;
    const cleanUsername = username.trim();
    setRecentAccounts(prev => {
      const updated = [cleanUsername, ...prev.filter(u => u !== cleanUsername)].slice(0, 6);
      try {
        localStorage.setItem(RECENT_ACCOUNTS_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error('Error saving recent accounts', e);
      }
      return updated;
    });
  };

  // Remove a specific account from history
  const confirmRemoveRecentAccount = (usernameToRemove: string) => {
    setRecentAccounts(prev => {
      const updated = prev.filter(u => u !== usernameToRemove);
      try {
        localStorage.setItem(RECENT_ACCOUNTS_KEY, JSON.stringify(updated));
      } catch (err) {
        console.error('Error removing recent account', err);
      }
      return updated;
    });
    setAccountPendingDelete(null);
    if (loginUsername === usernameToRemove) {
      setLoginUsername('');
    }
  };

  // Long-press handlers
  const handlePressStart = (acc: string) => {
    isLongPressTriggeredRef.current = false;
    setHoldingAccount(acc);
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    
    longPressTimerRef.current = setTimeout(() => {
      isLongPressTriggeredRef.current = true;
      setHoldingAccount(null);
      setAccountPendingDelete(acc);
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(50);
      }
    }, 550); // 550ms for long press
  };

  const handlePressEnd = (acc: string) => {
    setHoldingAccount(null);
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    // If it was not a long press and no delete confirmation is open for this item, select it
    if (!isLongPressTriggeredRef.current && accountPendingDelete !== acc) {
      handleSelectAccount(acc);
    }
  };

  const handlePressCancel = () => {
    setHoldingAccount(null);
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // Select an account from the list
  const handleSelectAccount = (acc: string) => {
    setLoginUsername(acc);
    setIsDropdownOpen(false);
    // Automatically focus password input for fast login
    setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 50);
  };

  // Handle Form Submission
  const onFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loginUsername) {
      saveRecentAccount(loginUsername);
    }
    if (submitHandler) {
      submitHandler(e);
    }
  };

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
        setAccountPendingDelete(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Live Clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString('ar-YE', { 
          hour: '2-digit', 
          minute: '2-digit', 
          second: '2-digit',
          hour12: true 
        })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Initialize theme
  useEffect(() => {
    const savedTheme = localStorage.getItem('theme') as 'dark' | 'light' | null;
    if (savedTheme === 'dark') {
      setTheme('dark');
      document.body.classList.remove('light-mode');
    } else {
      setTheme('light');
      document.body.classList.add('light-mode');
    }
  }, []);

  const toggleTheme = () => {
    if (theme === 'light') {
      setTheme('dark');
      document.body.classList.remove('light-mode');
      localStorage.setItem('theme', 'dark');
    } else {
      setTheme('light');
      document.body.classList.add('light-mode');
      localStorage.setItem('theme', 'light');
    }
  };

  return (
    <div 
      className={`min-h-screen min-h-[100dvh] w-full flex flex-col justify-between items-center p-4 sm:p-6 lg:p-8 font-sans selection:bg-amber-500 selection:text-slate-950 relative overflow-x-hidden transition-colors duration-500 ${
        theme === 'light' 
          ? 'bg-gradient-to-br from-[#f8fafc] via-[#f1f5f9] to-[#e2e8f0] text-slate-900' 
          : 'bg-gradient-to-br from-[#0a0f1d] via-[#111c35] to-[#0c1527] text-white'
      }`}
      dir="rtl"
    >
      {/* Ambient Background Glow for Glassmorphic Depth */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <div className={`absolute -top-[15%] -left-[10%] w-[55vw] h-[55vw] max-w-[650px] max-h-[650px] rounded-full blur-[120px] transition-opacity duration-500 ${
          theme === 'light' ? 'bg-sky-200/50 opacity-80' : 'bg-blue-600/15 opacity-100'
        }`} />
        <div className={`absolute top-[30%] -right-[15%] w-[50vw] h-[50vw] max-w-[600px] max-h-[600px] rounded-full blur-[130px] transition-opacity duration-500 ${
          theme === 'light' ? 'bg-amber-200/45 opacity-80' : 'bg-amber-500/10 opacity-100'
        }`} />
        <div className={`absolute -bottom-[20%] left-[20%] w-[60vw] h-[60vw] max-w-[700px] max-h-[700px] rounded-full blur-[140px] transition-opacity duration-500 ${
          theme === 'light' ? 'bg-emerald-100/60 opacity-80' : 'bg-emerald-600/10 opacity-100'
        }`} />
      </div>

      {/* Top Header Bar */}
      <header className="relative z-20 w-full max-w-5xl mx-auto flex items-center justify-between py-2 px-2 sm:px-4">
        <div className={`flex items-center gap-3 py-2 px-4 rounded-2xl backdrop-blur-xl border shadow-sm transition-colors duration-300 ${
          theme === 'light' 
            ? 'bg-white/80 border-slate-200/80 shadow-slate-200/50' 
            : 'bg-slate-900/60 border-white/10'
        }`}>
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-500 to-amber-600 flex items-center justify-center text-slate-950 shadow-md">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className={`text-xs sm:text-sm font-bold tracking-tight ${theme === 'light' ? 'text-slate-900' : 'text-white'}`}>
              منظومة شؤون الأفراد والسيطرة
            </h2>
            <p className={`text-[10px] sm:text-[11px] font-medium ${theme === 'light' ? 'text-slate-500' : 'text-slate-300'}`}>
              بوابة الدخول الموحدة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {currentTime && (
            <div className={`hidden sm:flex items-center gap-2 py-2 px-3.5 rounded-2xl text-xs font-mono backdrop-blur-xl border shadow-sm transition-colors duration-300 ${
              theme === 'light' 
                ? 'bg-white/80 border-slate-200/80 text-slate-700' 
                : 'bg-slate-900/60 border-white/10 text-slate-200'
            }`}>
              <Clock className="w-3.5 h-3.5 text-amber-500" />
              <span>{currentTime}</span>
            </div>
          )}

          {/* Theme Switcher Button */}
          <button
            type="button"
            onClick={toggleTheme}
            className={`w-10 h-10 rounded-2xl backdrop-blur-xl border flex items-center justify-center transition-all hover:scale-105 active:scale-95 shadow-sm cursor-pointer ${
              theme === 'light'
                ? 'bg-white/90 border-slate-200 text-amber-600 hover:bg-white shadow-slate-200/60'
                : 'bg-slate-900/70 border-white/10 text-amber-400 hover:bg-slate-900'
            }`}
            title="تبديل المظهر (نهاري / ليلي)"
          >
            {theme === 'light' ? <Moon className="w-4 h-4 text-slate-700" /> : <Sun className="w-4 h-4 text-amber-400" />}
          </button>
        </div>
      </header>

      {/* Main Daylight Glass Card */}
      <main className="relative z-10 w-full max-w-[440px] my-auto py-6">
        <div className={`rounded-[2.25rem] p-7 sm:p-9 backdrop-blur-2xl border transition-all duration-300 relative overflow-visible ${
          theme === 'light'
            ? 'bg-white/90 border-white/90 shadow-[0_20px_50px_rgba(15,23,42,0.08)]'
            : 'bg-slate-900/70 border-white/15 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.6)]'
        }`}>
          
          {/* Subtle Top Border Glass Highlight */}
          <div className="absolute top-0 inset-x-0 h-[1.5px] bg-gradient-to-r from-transparent via-white/80 to-transparent pointer-events-none" />

          {/* Emblem & Main Title */}
          <div className="text-center mb-6">
            <div className="inline-flex relative mb-3.5">
              <div className={`w-16 h-16 rounded-2xl flex items-center justify-center border shadow-sm transition-colors ${
                theme === 'light'
                  ? 'bg-gradient-to-br from-amber-50 to-amber-100/70 border-amber-200/80 text-amber-600'
                  : 'bg-gradient-to-br from-amber-400/20 via-amber-500/10 to-transparent border-amber-400/30 text-amber-400'
              }`}>
                <ShieldCheck className="w-8 h-8 drop-shadow-sm" />
              </div>
              <div className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 shadow-sm">
                <Sparkles className="w-3 h-3" />
              </div>
            </div>

            <h1 className={`text-2xl sm:text-3xl font-extrabold tracking-tight ${
              theme === 'light' ? 'text-slate-900' : 'text-white'
            }`}>
              تسجيل الدخول
            </h1>
            <p className={`text-xs sm:text-sm mt-1 font-medium leading-relaxed ${
              theme === 'light' ? 'text-slate-600' : 'text-slate-300'
            }`}>
              أدخل بيانات الاعتماد للمتابعة إلى المنظومة
            </p>
          </div>

          {/* Login Form */}
          <form onSubmit={onFormSubmit} className="space-y-4 sm:space-y-4.5">
            
            {/* Username / Military Number Input with Saved Accounts Dropdown */}
            <div className="space-y-1.5 text-right relative" ref={dropdownRef}>
              <div className="flex items-center justify-between">
                <label className={`block text-xs font-bold tracking-wide ${
                  theme === 'light' ? 'text-slate-800' : 'text-slate-200'
                }`}>
                  الرقم العسكري أو اسم المستخدم
                </label>
                
                {recentAccounts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                    className={`text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                      theme === 'light' ? 'text-amber-700 hover:text-amber-800' : 'text-amber-400 hover:text-amber-300'
                    }`}
                  >
                    <History className="w-3 h-3" />
                    <span>الحسابات السابقة ({recentAccounts.length})</span>
                    <ChevronDown className={`w-3 h-3 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </div>

              <div className="relative group">
                <input
                  type="text"
                  required
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  onFocus={() => {
                    if (recentAccounts.length > 0) setIsDropdownOpen(true);
                  }}
                  placeholder="أدخل الرقم العسكري أو اسم المستخدم"
                  autoComplete="username"
                  className={`w-full py-3.5 pr-11 pl-10 rounded-2xl text-sm font-medium outline-none transition-all duration-200 shadow-sm ${
                    theme === 'light'
                      ? 'bg-slate-50/90 border border-slate-200/90 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-amber-500 focus:ring-4 focus:ring-amber-500/15'
                      : 'bg-slate-950/75 border border-slate-700/80 text-white placeholder:text-slate-400 focus:border-amber-400 focus:ring-4 focus:ring-amber-400/20'
                  }`}
                />
                <User className={`absolute right-3.5 top-1/2 -translate-y-1/2 w-5 h-5 pointer-events-none transition-colors ${
                  theme === 'light' ? 'text-amber-600' : 'text-amber-400'
                }`} />

                {recentAccounts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                    className={`absolute left-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-colors cursor-pointer ${
                      theme === 'light' ? 'text-slate-400 hover:text-slate-700' : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="عرض الحسابات الأخيرة"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Saved Accounts Interactive Dropdown (No static X button, long-press to reveal delete) */}
              {isDropdownOpen && recentAccounts.length > 0 && (
                <div className={`absolute top-full right-0 left-0 mt-1.5 z-50 rounded-2xl p-1.5 border shadow-2xl backdrop-blur-2xl animate-fadeIn ${
                  theme === 'light'
                    ? 'bg-white/95 border-slate-200 text-slate-900 shadow-slate-300/60'
                    : 'bg-slate-900/95 border-slate-700 text-white shadow-black/80'
                }`}>
                  <div className="px-3 py-1.5 text-[11px] font-bold text-slate-400 flex items-center justify-between border-b border-slate-100 pb-1 mb-1">
                    <span>اختر حساباً للدخول:</span>
                    <span className="text-[10px] text-amber-500 font-normal">
                      اضغط مطولاً على الحساب للحذف
                    </span>
                  </div>

                  <div className="max-h-48 overflow-y-auto space-y-1 custom-scrollbar">
                    {recentAccounts.map((acc, index) => {
                      const isHolding = holdingAccount === acc;
                      const isPendingDelete = accountPendingDelete === acc;
                      const isSelected = loginUsername === acc;

                      return (
                        <div
                          key={acc}
                          onMouseDown={() => handlePressStart(acc)}
                          onMouseUp={() => handlePressEnd(acc)}
                          onMouseLeave={handlePressCancel}
                          onTouchStart={() => handlePressStart(acc)}
                          onTouchEnd={() => handlePressEnd(acc)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setAccountPendingDelete(acc);
                          }}
                          className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold select-none cursor-pointer transition-all ${
                            isPendingDelete
                              ? 'bg-red-500/15 border border-red-500/40 text-red-500'
                              : isHolding
                                ? 'scale-[0.98] bg-amber-500/20 ring-2 ring-amber-400'
                                : isSelected
                                  ? (theme === 'light' ? 'bg-amber-50 text-amber-900 border border-amber-200' : 'bg-amber-500/20 text-amber-300 border border-amber-500/30')
                                  : (theme === 'light' ? 'hover:bg-slate-100 text-slate-800' : 'hover:bg-slate-800 text-slate-200')
                          }`}
                        >
                          {/* Account Info or Confirmation View */}
                          {isPendingDelete ? (
                            <div className="flex items-center justify-between w-full gap-2 animate-fadeIn" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-1.5 text-red-600 font-bold text-xs truncate">
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>حذف {acc}؟</span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => confirmRemoveRecentAccount(acc)}
                                  className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white rounded-lg text-[10px] font-bold transition-all shadow-xs cursor-pointer"
                                >
                                  تأكيد الحذف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAccountPendingDelete(null)}
                                  className="px-2 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
                                >
                                  إلغاء
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                  theme === 'light' ? 'bg-slate-200 text-slate-700' : 'bg-slate-800 text-slate-300'
                                }`}>
                                  <User className="w-3.5 h-3.5" />
                                </div>
                                <span className="font-mono text-xs truncate">{acc}</span>
                                {index === 0 && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                                    الأحدث
                                  </span>
                                )}
                              </div>

                              <span className="text-[10px] text-slate-400 font-normal">
                                {isHolding ? 'جاري الفتح للحذف...' : 'انقر للدخول'}
                              </span>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quick Clickable Badges / Chips under the username input (clean, no visible X, long-press to delete) */}
              {recentAccounts.length > 0 && !isDropdownOpen && (
                <div className="flex items-center gap-1.5 pt-1 overflow-x-auto no-scrollbar py-0.5">
                  <span className="text-[10px] font-bold text-slate-400 shrink-0">سريع:</span>
                  {recentAccounts.slice(0, 3).map((acc) => {
                    const isPendingDelete = accountPendingDelete === acc;
                    const isHolding = holdingAccount === acc;
                    const isSelected = loginUsername === acc;

                    return isPendingDelete ? (
                      <div 
                        key={acc} 
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 animate-fadeIn text-[11px]"
                      >
                        <span className="font-bold font-mono">حذف {acc}؟</span>
                        <button
                          type="button"
                          onClick={() => confirmRemoveRecentAccount(acc)}
                          className="px-1.5 py-0.5 bg-red-600 text-white rounded text-[9px] font-bold cursor-pointer"
                        >
                          نعم
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccountPendingDelete(null)}
                          className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded text-[9px] font-bold cursor-pointer"
                        >
                          لا
                        </button>
                      </div>
                    ) : (
                      <button
                        key={acc}
                        type="button"
                        onMouseDown={() => handlePressStart(acc)}
                        onMouseUp={() => handlePressEnd(acc)}
                        onMouseLeave={handlePressCancel}
                        onTouchStart={() => handlePressStart(acc)}
                        onTouchEnd={() => handlePressEnd(acc)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setAccountPendingDelete(acc);
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border select-none transition-all cursor-pointer active:scale-95 ${
                          isHolding
                            ? 'scale-[0.97] bg-amber-500/25 ring-2 ring-amber-400'
                            : isSelected
                              ? (theme === 'light' ? 'bg-amber-100/80 border-amber-300 text-amber-900 shadow-xs' : 'bg-amber-500/20 border-amber-400 text-amber-300')
                              : (theme === 'light' ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700')
                        }`}
                        title="انقر للاختيار • اضغط مطولاً للحذف"
                      >
                        <User className="w-3 h-3 text-amber-500" />
                        <span className="font-mono">{acc}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Password Input */}
            <div className="space-y-1.5 text-right">
              <label className={`block text-xs font-bold tracking-wide ${
                theme === 'light' ? 'text-slate-800' : 'text-slate-200'
              }`}>
                كلمة المرور
              </label>
              <div className="relative group">
                <input
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  onKeyDown={(e) => {
                    const isCaps = e.getModifierState && e.getModifierState('CapsLock');
                    setCapsLockActive(Boolean(isCaps));
                  }}
                  onKeyUp={(e) => {
                    const isCaps = e.getModifierState && e.getModifierState('CapsLock');
                    setCapsLockActive(Boolean(isCaps));
                  }}
                  placeholder="••••••••••••"
                  autoComplete="current-password"
                  className={`w-full py-3.5 pr-11 pl-11 rounded-2xl text-sm font-medium outline-none transition-all duration-200 shadow-sm ${
                    theme === 'light'
                      ? 'bg-slate-50/90 border border-slate-200/90 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-amber-500 focus:ring-4 focus:ring-amber-500/15'
                      : 'bg-slate-950/75 border border-slate-700/80 text-white placeholder:text-slate-400 focus:border-amber-400 focus:ring-4 focus:ring-amber-400/20'
                  }`}
                />
                <Lock className={`absolute right-3.5 top-1/2 -translate-y-1/2 w-5 h-5 pointer-events-none transition-colors ${
                  theme === 'light' ? 'text-amber-600' : 'text-amber-400'
                }`} />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className={`absolute left-3 top-1/2 -translate-y-1/2 transition-colors p-1.5 cursor-pointer rounded-lg ${
                    theme === 'light'
                      ? 'text-slate-400 hover:text-slate-800'
                      : 'text-slate-300 hover:text-white'
                  }`}
                  title={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* CapsLock Alert Banner */}
            {capsLockActive && (
              <div className={`px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2 border animate-fadeIn font-semibold ${
                theme === 'light'
                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}>
                <AlertCircle className={`w-4 h-4 shrink-0 ${theme === 'light' ? 'text-amber-600' : 'text-amber-400'}`} />
                <span>تنبيه: زر الحروف الكبيرة (Caps Lock) مفعّل حالياً</span>
              </div>
            )}

            {/* Remember Me & Help Options */}
            <div className="flex items-center justify-between text-xs pt-0.5">
              <label className={`flex items-center gap-2 cursor-pointer select-none font-semibold ${
                theme === 'light' ? 'text-slate-700' : 'text-slate-200'
              }`}>
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded-md border-slate-300 bg-white text-amber-500 focus:ring-amber-400 focus:ring-offset-0 cursor-pointer"
                />
                <span>تذكر بيانات الدخول</span>
              </label>

              <button
                type="button"
                onClick={() => setShowSupportModal(true)}
                className={`font-bold hover:underline flex items-center gap-1 cursor-pointer transition-colors ${
                  theme === 'light'
                    ? 'text-amber-700 hover:text-amber-800'
                    : 'text-amber-400 hover:text-amber-300'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>مساعدة الدخول</span>
              </button>
            </div>

            {/* Error Banner with High Contrast */}
            {loginError && (
              <div className="text-red-800 bg-red-50 border border-red-200 px-4 py-3 rounded-2xl text-xs flex items-center gap-2.5 leading-relaxed animate-fadeIn font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                <span>{loginError}</span>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loadingAuth}
              className="w-full py-3.5 px-6 rounded-2xl font-bold text-sm bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 shadow-lg shadow-amber-500/25 active:scale-[0.99] disabled:opacity-60 disabled:pointer-events-none transition-all flex items-center justify-center gap-2 cursor-pointer mt-2"
            >
              {loadingAuth ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>جارٍ التحقق وتأكيد الدخول...</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>دخول المنظومة</span>
                </>
              )}
            </button>
          </form>

          {/* Card Footer */}
          <div className={`mt-6 pt-4 border-t text-center flex items-center justify-center gap-2 text-[11px] font-medium ${
            theme === 'light'
              ? 'border-slate-200/80 text-slate-500'
              : 'border-white/10 text-slate-300'
          }`}>
            <LockKeyhole className="w-3.5 h-3.5 text-emerald-600" />
            <span>بوابة رسمية مشفرة ومؤمنة بالكامل</span>
          </div>

        </div>
      </main>

      {/* Official Bottom Footer */}
      <footer className={`relative z-20 w-full text-center py-2 text-xs font-medium ${
        theme === 'light' ? 'text-slate-500' : 'text-slate-300'
      }`}>
        <span>منظومة إدارة شؤون الأفراد والسيطرة • جميع الحقوق محفوظة © {new Date().getFullYear()}</span>
      </footer>

      {/* Support / Password Assistance Modal */}
      {showSupportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm animate-fadeIn" dir="rtl">
          <div className={`w-full max-w-md border rounded-3xl p-6 sm:p-7 shadow-2xl relative backdrop-blur-xl ${
            theme === 'light'
              ? 'bg-white border-slate-200 text-slate-900'
              : 'bg-slate-900/95 border-white/15 text-white'
          }`}>
            <button
              type="button"
              onClick={() => setShowSupportModal(false)}
              className={`absolute top-4 left-4 p-1.5 rounded-xl transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'text-slate-400 hover:text-slate-900 hover:bg-slate-100'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 text-amber-700 font-bold border-b border-slate-200 pb-3 mb-4 text-sm">
              <ShieldCheck className="w-5 h-5" />
              <span>إرشادات الدخول والدعم الفني</span>
            </div>

            <div className={`space-y-3.5 text-xs leading-relaxed font-medium ${
              theme === 'light' ? 'text-slate-700' : 'text-slate-200'
            }`}>
              <p>
                لتسجيل الدخول، يرجى كتابة الرقم العسكري أو اسم المستخدم مع كلمة المرور الخاصة بحسابك في قاعدة البيانات السحابية.
              </p>
              <div className={`p-4 rounded-2xl border space-y-2.5 ${
                theme === 'light'
                  ? 'bg-slate-50 border-slate-200/80 text-slate-800'
                  : 'bg-slate-950/70 border-white/10 text-slate-200'
              }`}>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>في حال نسيان كلمة المرور، يرجى التواصل مع مسؤول شؤون الأفراد أو مسؤول النظام المعتمد.</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>تأكد من إدخال الأحرف بدقة والتحقق من حالة مفتاح الحروف الكبيرة (Caps Lock).</span>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setShowSupportModal(false)}
                className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default LoginPage;
