import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, ShieldCheck, User } from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import { useTaba } from '../../context/TabaContext';

export const AdminLogin: React.FC = () => {
  const {
    settings,
    authReady,
    authError,
    ownerClaimed,
    loginWithCredentials,
    bootstrapOwnerAccount,
    setCurrentView,
  } = useTaba();

  // Sign-In Form State
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-Run Owner Setup State
  const [ownerName, setOwnerName] = useState('');
  const [ownerUsername, setOwnerUsername] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerConfirmPassword, setOwnerConfirmPassword] = useState('');
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);

  const [localError, setLocalError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const displayedError = localError || authError;
  const isCheckingState = !authReady || ownerClaimed === null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLocalError(null);
    setLoading(true);
    const res = await loginWithCredentials(username, password);
    setLoading(false);
    if (!res.ok && res.error) {
      setLocalError(res.error);
    }
  };

  const handleOwnerBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLocalError(null);
    if (ownerPassword !== ownerConfirmPassword) {
      setLocalError('كلمتا المرور غير متطابقتين، يرجى التأكد وإعادة الإدخال.');
      return;
    }
    setLoading(true);
    const res = await bootstrapOwnerAccount({
      name: ownerName,
      username: ownerUsername,
      password: ownerPassword,
    });
    setLoading(false);
    if (!res.ok && res.error) {
      setLocalError(res.error);
    }
  };

  return (
    <div className="min-h-screen bg-[#F1F5F9] flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6 shadow-sm">
        <div className="flex items-center justify-between">
          <BrandLogo
            src={settings.brandLogoUrl}
            alt="شعار معرض طابا"
            priority="high"
            className="h-12 w-auto object-contain"
          />
          <button
            type="button"
            onClick={() => setCurrentView('store')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#1D4ED8] cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للمتجر</span>
          </button>
        </div>

        {isCheckingState ? (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-xs text-slate-600">
            <div className="w-7 h-7 rounded-full border-2 border-[#1D4ED8] border-t-transparent animate-spin" />
            <span>جاري التحقق من حالة بوابة الإدارة...</span>
          </div>
        ) : ownerClaimed === false ? (
          /* First-Run Owner Initialization Flow */
          <>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-slate-900">
                <ShieldCheck className="w-5 h-5 text-[#1D4ED8]" />
                <h1 className="text-xl font-bold">تهيئة حساب المالك الرئيسي</h1>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                الإعداد الأول لمرة واحدة: أنشئ اسم المستخدم وكلمة المرور الخاصة بمالك معرض طابا
                للتحكم الكامل وإضافة حسابات الموظفين والمديرين.
              </p>
            </div>

            <form onSubmit={(e) => void handleOwnerBootstrap(e)} className="space-y-4">
              {displayedError && (
                <div className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg p-3 leading-relaxed">
                  {displayedError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اسم المالك *</label>
                <input
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="مثال: مالك معرض طابا"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اسم المستخدم للمالك *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={ownerUsername}
                    onChange={(e) => setOwnerUsername(e.target.value)}
                    placeholder="owner_taba"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-3.5 py-2.5 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  أحرف إنجليزية صغيرة أو أرقام أو (._-) بدون مسافات أو @ (3 إلى 40 حرفًا).
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  كلمة المرور *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showOwnerPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={ownerPassword}
                    onChange={(e) => setOwnerPassword(e.target.value)}
                    placeholder="8 أحرف على الأقل"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-10 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerPassword((v) => !v)}
                    aria-label={showOwnerPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showOwnerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تأكيد كلمة المرور *
                </label>
                <input
                  type={showOwnerPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={ownerConfirmPassword}
                  onChange={(e) => setOwnerConfirmPassword(e.target.value)}
                  placeholder="أعد كتابة كلمة المرور"
                  dir="ltr"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
              >
                <ShieldCheck className="w-5 h-5" />
                <span>{loading ? 'جاري إنشاء وتأمين حساب المالك...' : 'اعتماد حساب المالك والدخول'}</span>
              </button>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 leading-relaxed">
                يتم حفظ كلمة المرور عبر نظام المصادقة المشفر في Firebase Authentication ولا يتم تخزين
                أي كلمات مرور داخل قاعدة البيانات.
              </div>
            </form>
          </>
        ) : (
          /* Standard Username + Password Login Flow */
          <>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-slate-900">
                <Lock className="w-5 h-5 text-[#1D4ED8]" />
                <h1 className="text-xl font-bold">بوابة إدارة معرض طابا</h1>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                سجّل الدخول باستخدام اسم المستخدم وكلمة المرور المعتمدة من مالك المعرض.
              </p>
            </div>

            <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
              {displayedError && (
                <div className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg p-3 leading-relaxed">
                  {displayedError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اسم المستخدم</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="username"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-3.5 py-2.5 text-sm font-mono focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">كلمة المرور</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-10 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
              >
                <ShieldCheck className="w-5 h-5" />
                <span>{loading ? 'جاري التحقق وتسجيل الدخول...' : 'تسجيل الدخول للوحة الإدارة'}</span>
              </button>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-[11px] text-slate-600 space-y-1 leading-relaxed">
                <div className="font-bold text-slate-800">ملاحظة الصلاحيات والأمان:</div>
                <div>• الحسابات وكلمات المرور تُدار بالكامل من قِبل المالك الرئيسي فقط.</div>
                <div>
                  • يتم التحقق من كل جلسة عبر Firebase Authentication وقواعد حماية Firestore مباشرة.
                </div>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};

