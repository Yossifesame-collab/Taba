import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
  UserCog,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useTaba } from '../../context/TabaContext';
import { StaffPermissions, StaffRole } from '../../types/taba';

const DEFAULT_EMP_PERMS: StaffPermissions = {
  manageProducts: false,
  manageOrders: true,
  cancelOrders: false,
  manageOffers: false,
  manageHomepage: false,
  manageDelivery: false,
  manageReviews: true,
  viewReports: false,
  manageStaff: false,
  viewAuditLog: false,
};

const DEFAULT_CASHIER_PERMS: StaffPermissions = {
  manageProducts: false,
  manageOrders: true,
  cancelOrders: false,
  manageOffers: false,
  manageHomepage: false,
  manageDelivery: false,
  manageReviews: false,
  viewReports: true,
  manageStaff: false,
  viewAuditLog: false,
};

const DEFAULT_MANAGER_PERMS: StaffPermissions = {
  manageProducts: true,
  manageOrders: true,
  cancelOrders: true,
  manageOffers: true,
  manageHomepage: true,
  manageDelivery: true,
  manageReviews: true,
  viewReports: true,
  manageStaff: false,
  viewAuditLog: false,
};

const PERM_LABELS: Array<{ key: keyof StaffPermissions; label: string }> = [
  { key: 'manageOrders', label: 'متابعة وتحديث الطلبات' },
  { key: 'cancelOrders', label: 'إلغاء الطلبات' },
  { key: 'manageProducts', label: 'إدارة المنتجات والأقسام' },
  { key: 'manageOffers', label: 'إدارة العروض والكوبونات' },
  { key: 'manageHomepage', label: 'تعديل شكل الموقع والبانرات' },
  { key: 'manageDelivery', label: 'التوصيل والإعدادات' },
  { key: 'manageReviews', label: 'مراجعة التقييمات' },
  { key: 'viewReports', label: 'الاطلاع على التقارير' },
  { key: 'viewAuditLog', label: 'عرض سجل التعديلات' },
];

function generateStrongPassword(length = 12): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
  const buf = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < length; i++) {
      buf[i] = Math.floor(Math.random() * 0xffffffff);
    }
  }
  return Array.from(buf, (n) => charset[n % charset.length]).join('');
}

export const AdminStaffAudit: React.FC = () => {
  const {
    currentStaff,
    primaryOwnerUid,
    staffUsers,
    auditLog,
    createStaffAccount,
    updateStaffAccount,
    resetStaffPassword,
    changeOwnPassword,
    removeOwnOwnerAccount,
    deleteStaffAccount,
    updateOwnProfile,
    hasMoreAuditLog,
    loadMoreAuditLog,
  } = useTaba();

  const isOwner = currentStaff?.role === 'owner';
  const isSelfPrimaryOwner = Boolean(
    primaryOwnerUid && currentStaff?.authUid && currentStaff.authUid === primaryOwnerUid
  );
  const otherActiveOwners = staffUsers.filter(
    (u) =>
      u.role === 'owner' &&
      u.isActive &&
      u.authUid &&
      u.authUid !== currentStaff?.authUid
  );

  // Owner profile update
  const [ownerName, setOwnerName] = useState(currentStaff?.name ?? '');
  const [ownerFeedback, setOwnerFeedback] = useState<string | null>(null);

  // Owner password change
  const ownerPasswordFormRef = useRef<HTMLFormElement | null>(null);
  const ownerCurrentPwInputRef = useRef<HTMLInputElement | null>(null);
  const [currentOwnerPw, setCurrentOwnerPw] = useState('');
  const [newOwnerPw, setNewOwnerPw] = useState('');
  const [confirmOwnerPw, setConfirmOwnerPw] = useState('');
  const [showOwnerPws, setShowOwnerPws] = useState(false);
  const [savingOwnerPw, setSavingOwnerPw] = useState(false);
  const [ownerPwFeedback, setOwnerPwFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Owner self-removal
  const selfRemovalBoxRef = useRef<HTMLDivElement | null>(null);
  const [showSelfDeletePanel, setShowSelfDeletePanel] = useState(false);
  const [selfDeletePassword, setSelfDeletePassword] = useState('');
  const [showSelfDeletePw, setShowSelfDeletePw] = useState(false);
  const [successorOwnerId, setSuccessorOwnerId] = useState('');
  const [selfDeleteConfirmChecked, setSelfDeleteConfirmChecked] = useState(false);
  const [removingSelf, setRemovingSelf] = useState(false);
  const [selfDeleteFeedback, setSelfDeleteFeedback] = useState<string | null>(null);

  // Create Staff Account state
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showCreatePw, setShowCreatePw] = useState(false);
  const [role, setRole] = useState<StaffRole>('employee');
  const [perms, setPerms] = useState<StaffPermissions>(DEFAULT_EMP_PERMS);
  const [creating, setCreating] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [createdCredentials, setCreatedCredentials] = useState<{
    name: string;
    username: string;
    password: string;
    role: StaffRole;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Existing accounts management & password reset
  const [rowFeedback, setRowFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);
  const [resettingPw, setResettingPw] = useState(false);
  const [auditSecurityOnly, setAuditSecurityOnly] = useState(false);

  const handleSaveOwnerProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerFeedback(null);
    const res = await updateOwnProfile({
      name: ownerName,
    });
    if (!res.ok) {
      setOwnerFeedback(res.error ?? 'تعذر تحديث اسم المالك');
      return;
    }
    setOwnerFeedback('تم تحديث اسم العرض الخاص بالمالك بنجاح.');
  };

  const handleChangeOwnerPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingOwnerPw) return;
    setOwnerPwFeedback(null);
    if (newOwnerPw !== confirmOwnerPw) {
      setOwnerPwFeedback({ ok: false, text: 'كلمتا المرور الجديدة غير متطابقتين.' });
      return;
    }
    setSavingOwnerPw(true);
    const res = await changeOwnPassword(currentOwnerPw, newOwnerPw);
    setSavingOwnerPw(false);
    if (!res.ok) {
      setOwnerPwFeedback({ ok: false, text: res.error ?? 'تعذر تغيير كلمة المرور.' });
      return;
    }
    setCurrentOwnerPw('');
    setNewOwnerPw('');
    setConfirmOwnerPw('');
    setOwnerPwFeedback({ ok: true, text: 'تم تحديث كلمة مرور حسابك بنجاح وتأمين الجلسة.' });
  };

  const handleRemoveOwnOwnerAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (removingSelf) return;
    setSelfDeleteFeedback(null);
    if (!selfDeleteConfirmChecked) {
      setSelfDeleteFeedback('يرجى تحديد مربع تأكيد إزالة الحساب نهائيًا قبل المتابعة.');
      return;
    }
    const chosenSuccessor =
      successorOwnerId || (otherActiveOwners.length === 1 ? otherActiveOwners[0].id : '');
    if (isSelfPrimaryOwner && !chosenSuccessor) {
      setSelfDeleteFeedback('يرجى اختيار المالك الشريك الذي ستُنقل إليه الصلاحية الرئيسية.');
      return;
    }
    setRemovingSelf(true);
    const res = await removeOwnOwnerAccount(
      selfDeletePassword,
      isSelfPrimaryOwner ? chosenSuccessor : undefined
    );
    setRemovingSelf(false);
    if (!res.ok) {
      setSelfDeleteFeedback(res.error ?? 'تعذر إزالة الحساب، يرجى المحاولة مرة أخرى.');
    }
  };

  const jumpToSelfPasswordChange = () => {
    ownerPasswordFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => ownerCurrentPwInputRef.current?.focus(), 250);
  };

  const jumpToSelfRemoval = () => {
    setShowSelfDeletePanel(true);
    window.setTimeout(() => {
      selfRemovalBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const FULL_OWNER_UI_PERMS: StaffPermissions = {
    manageProducts: true,
    manageOrders: true,
    cancelOrders: true,
    manageOffers: true,
    manageHomepage: true,
    manageDelivery: true,
    manageReviews: true,
    viewReports: true,
    manageStaff: true,
    viewAuditLog: true,
  };

  const handleRolePreset = (nextRole: StaffRole, cashierPreset = false) => {
    setRole(nextRole);
    if (nextRole === 'owner') {
      setPerms(FULL_OWNER_UI_PERMS);
    } else if (cashierPreset) {
      setPerms(DEFAULT_CASHIER_PERMS);
    } else {
      setPerms(nextRole === 'manager' ? DEFAULT_MANAGER_PERMS : DEFAULT_EMP_PERMS);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setFormFeedback(null);
    setCreatedCredentials(null);
    setCreating(true);
    const cleanName = name.trim();
    const cleanUsername = username.trim().toLowerCase();
    const rawPassword = password;
    const res = await createStaffAccount({
      name: cleanName,
      username: cleanUsername,
      password: rawPassword,
      role,
      permissions: perms,
    });
    setCreating(false);
    if (!res.ok) {
      setFormFeedback({ ok: false, text: res.error ?? 'تعذر إضافة الحساب' });
    } else {
      setCreatedCredentials({
        name: cleanName,
        username: res.username || cleanUsername,
        password: rawPassword,
        role,
      });
      setName('');
      setUsername('');
      setPassword('');
      setRole('employee');
      setPerms(DEFAULT_EMP_PERMS);
      setFormFeedback({
        ok: true,
        text: 'تم إنشاء الحساب في نظام المصادقة المشفر بنجاح ويمكن للموظف الدخول فورًا باسم المستخدم وكلمة المرور.',
      });
    }
  };

  const handleCopyCredentials = async () => {
    if (!createdCredentials) return;
    const adminUrl =
      typeof window !== 'undefined' ? `${window.location.origin}/#/admin` : '#/admin';
    const roleLabel =
      createdCredentials.role === 'owner'
        ? 'مالك شريك (صلاحيات كاملة)'
        : createdCredentials.role === 'manager'
        ? 'مدير'
        : 'موظف';
    const text = `بيانات الدخول للوحة إدارة معرض طابا (${roleLabel}):\nالاسم: ${createdCredentials.name}\nاسم المستخدم: ${createdCredentials.username}\nكلمة المرور: ${createdCredentials.password}\nرابط الإدارة: ${adminUrl}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      window.setTimeout(() => setCopiedCreds(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSubmitStaffPasswordReset = async (staffId: string, staffName: string) => {
    if (resettingPw) return;
    setRowFeedback(null);
    setResettingPw(true);
    const res = await resetStaffPassword(staffId, resetPwValue);
    setResettingPw(false);
    if (!res.ok) {
      setRowFeedback({ ok: false, text: res.error ?? 'تعذر إعادة تعيين كلمة المرور' });
      return;
    }
    setResetTargetId(null);
    setResetPwValue('');
    setRowFeedback({
      ok: true,
      text: `تم تعيين كلمة مرور جديدة لحساب (${staffName}) وإبطال أي جلسة دخول سابقة له فورًا.`,
    });
  };

  const handleDeleteStaff = async (staffId: string, staffName: string) => {
    setRowFeedback(null);
    const res = await deleteStaffAccount(staffId);
    setConfirmDeleteId(null);
    if (!res.ok) {
      setRowFeedback({ ok: false, text: res.error ?? 'تعذر حذف الحساب' });
      return;
    }
    setRowFeedback({
      ok: true,
      text: `تم حذف حساب (${staffName}) وإلغاء جميع صلاحيات دخوله نهائيًا.`,
    });
  };

  const displayedAudit = auditSecurityOnly
    ? auditLog.filter((a) => a.isSecurityEvent)
    : auditLog;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">
          إدارة حسابات الموظفين والمديرين وسجل التعديلات
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          إنشاء حسابات مستقلة (اسم مستخدم + كلمة مرور) وتحديد الصلاحيات وإيقاف الحسابات أو إعادة
          تعيين كلمات المرور صلاحية حصرية للمالك فقط.
        </p>
      </div>

      {!isOwner && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm font-semibold text-amber-900 flex items-center gap-2.5">
          <Lock className="w-5 h-5 text-amber-700 shrink-0" />
          <span>
            إضافة حسابات الموظفين أو تعديل صلاحياتهم وإعادة تعيين كلمات المرور متاح للمالك الرئيسي
            فقط.
          </span>
        </div>
      )}

      {/* Owner Exclusive Sections */}
      {isOwner && (
        <>
          {/* 1. Owner Profile & Owner Password Change */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleSaveOwnerProfile}
              className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <UserCog className="w-4 h-4 text-[#1D4ED8]" />
                <span>
                  {isSelfPrimaryOwner
                    ? 'بيانات حسابك (المالك المؤسس)'
                    : 'بيانات حسابك (مالك شريك)'}
                </span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">اسم العرض</label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    اسم المستخدم الخاص بك
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={currentStaff?.username || currentStaff?.id || ''}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm font-mono text-slate-700"
                    dir="ltr"
                  />
                </div>
              </div>

              {ownerFeedback && (
                <div className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                  {ownerFeedback}
                </div>
              )}

              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                حفظ الاسم
              </button>
            </form>

            <form
              ref={ownerPasswordFormRef}
              onSubmit={(e) => void handleChangeOwnerPassword(e)}
              className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#1D4ED8]" />
                  <span>تغيير كلمة المرور لحسابك</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowOwnerPws((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {showOwnerPws ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showOwnerPws ? 'إخفاء' : 'إظهار'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    كلمة المرور الحالية
                  </label>
                  <input
                    ref={ownerCurrentPwInputRef}
                    type={showOwnerPws ? 'text' : 'password'}
                    required
                    value={currentOwnerPw}
                    onChange={(e) => setCurrentOwnerPw(e.target.value)}
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    كلمة المرور الجديدة
                  </label>
                  <input
                    type={showOwnerPws ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newOwnerPw}
                    onChange={(e) => setNewOwnerPw(e.target.value)}
                    placeholder="8 أحرف على الأقل"
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    تأكيد الجديدة
                  </label>
                  <input
                    type={showOwnerPws ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmOwnerPw}
                    onChange={(e) => setConfirmOwnerPw(e.target.value)}
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {ownerPwFeedback && (
                <div
                  className={`text-xs font-medium rounded-lg p-2.5 border ${
                    ownerPwFeedback.ok
                      ? 'text-emerald-900 bg-emerald-50 border-emerald-200'
                      : 'text-[#DC2626] bg-red-50 border-red-200'
                  }`}
                >
                  {ownerPwFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={savingOwnerPw}
                className="px-4 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {savingOwnerPw ? 'جاري التحديث...' : 'تحديث كلمة مروري'}
              </button>
            </form>
          </div>

          {/* 1b. Owner Self-Removal (with Safe Handover) */}
          <div
            ref={selfRemovalBoxRef}
            className="rounded-xl border border-red-200 bg-white p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#991B1B] flex items-center gap-2">
                  <UserMinus className="w-4 h-4 text-[#DC2626]" />
                  <span>إزالة حسابك من إدارة الموقع نهائيًا</span>
                </h3>
                <p className="text-xs text-slate-600">
                  يمكن لصاحب الموقع إزالة حسابه الشخصي بأمان طالما يوجد مالك شريك نشط آخر لإدارة المتجر.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowSelfDeletePanel((v) => !v);
                  setSelfDeleteFeedback(null);
                }}
                className="px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#B91C1C] text-xs font-bold cursor-pointer"
              >
                {showSelfDeletePanel ? 'إغلاق خيار الإزالة' : 'إزالة حسابي الآن'}
              </button>
            </div>

            {showSelfDeletePanel && (
              <div className="border-t border-red-100 pt-4">
                {otherActiveOwners.length === 0 ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 font-semibold flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      أنت المالك النشط الوحيد في الموقع حاليًا. حتى لا ينقطع التحكم بلوحة الإدارة،
                      أضف أولًا حساب «مالك شريك» من النموذج أدناه ثم عُد لإزالة حسابك بأمان.
                    </span>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleRemoveOwnOwnerAccount(e)} className="space-y-3.5">
                    {isSelfPrimaryOwner && (
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1">
                          نقل الصلاحية الرئيسية (المالك المؤسس) إلى: *
                        </label>
                        <select
                          required
                          value={
                            successorOwnerId ||
                            (otherActiveOwners.length === 1 ? otherActiveOwners[0].id : '')
                          }
                          onChange={(e) => setSuccessorOwnerId(e.target.value)}
                          className="w-full sm:w-96 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm"
                        >
                          {otherActiveOwners.length > 1 && (
                            <option value="">-- اختر المالك الشريك البديل --</option>
                          )}
                          {otherActiveOwners.map((ownerUser) => (
                            <option key={ownerUser.id} value={ownerUser.id}>
                              {ownerUser.name} (@{ownerUser.username})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="max-w-sm">
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-slate-800">
                          كلمة المرور الحالية للتأكيد *
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowSelfDeletePw((v) => !v)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showSelfDeletePw ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                          <span>{showSelfDeletePw ? 'إخفاء' : 'إظهار'}</span>
                        </button>
                      </div>
                      <input
                        type={showSelfDeletePw ? 'text' : 'password'}
                        required
                        value={selfDeletePassword}
                        onChange={(e) => setSelfDeletePassword(e.target.value)}
                        placeholder="أدخل كلمة مرورك الحالية"
                        dir="ltr"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>

                    <label className="inline-flex items-start gap-2 text-xs text-slate-700 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selfDeleteConfirmChecked}
                        onChange={(e) => setSelfDeleteConfirmChecked(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        أؤكد إزالة حسابي (@{currentStaff?.username}) نهائيًا من نظام الإدارة وتسجيل الخروج فورًا.
                      </span>
                    </label>

                    {selfDeleteFeedback && (
                      <div className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg p-2.5">
                        {selfDeleteFeedback}
                      </div>
                    )}

                    <div>
                      <button
                        type="submit"
                        disabled={removingSelf}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                      >
                        <UserMinus className="w-4 h-4" />
                        <span>
                          {removingSelf
                            ? 'جاري إزالة الحساب...'
                            : isSelfPrimaryOwner
                            ? 'نقل الملكية وإزالة حسابي نهائيًا'
                            : 'تأكيد إزالة حسابي نهائيًا'}
                        </span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs sm:text-sm font-bold text-emerald-950 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <span>تأمين كلمات المرور والجلسات (مُفعّل سحابيًا)</span>
              </div>
              <p className="text-xs text-emerald-900/90 leading-relaxed">
                يتم حفظ جميع كلمات المرور داخل نظام Firebase Authentication المشفر ولا يتم تخزين أي
                كلمات مرور في Firestore، كما تُفرض جميع الصلاحيات وإيقاف الحسابات مباشرة عبر قواعد
                قاعدة البيانات.
              </p>
            </div>
          </div>

          {/* 2. Create New Staff / Manager Account by Owner */}
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#1D4ED8]" />
                <span>إنشاء حساب موظف أو مدير جديد</span>
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRolePreset('employee', false)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                    role === 'employee' && !perms.viewReports
                      ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  قالب صلاحيات موظف
                </button>
                <button
                  type="button"
                  onClick={() => handleRolePreset('employee', true)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                    role === 'employee' && perms.viewReports && !perms.manageProducts
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  قالب صلاحيات كاشير
                </button>
                  <button
                    type="button"
                    onClick={() => handleRolePreset('manager', false)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                      role === 'manager'
                        ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    قالب صلاحيات مدير
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRolePreset('owner', false)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                      role === 'owner'
                        ? 'bg-[#0b347e] text-white border-[#0b347e]'
                        : 'bg-blue-50 text-[#0b347e] border-blue-200'
                    }`}
                  >
                    قالب مالك شريك (صلاحيات كاملة)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الاسم الكامل *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: أحمد علي"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    اسم المستخدم *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ahmed_sales"
                      className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm font-mono"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">كلمة المرور *</label>
                    <button
                      type="button"
                      onClick={() => {
                        setPassword(generateStrongPassword());
                        setShowCreatePw(true);
                      }}
                      className="text-[11px] font-bold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      توليد كلمة قوية
                    </button>
                  </div>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showCreatePw ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="8 أحرف على الأقل"
                      className="w-full rounded-lg border border-slate-200 pl-9 pr-9 py-2 text-sm"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCreatePw((v) => !v)}
                      aria-label={showCreatePw ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showCreatePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الدور الوظيفي</label>
                  <select
                    value={role}
                    onChange={(e) => handleRolePreset(e.target.value as StaffRole)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="employee">موظف (Employee)</option>
                    <option value="manager">مدير (Manager)</option>
                    <option value="owner">مالك شريك (Owner — صلاحيات كاملة)</option>
                  </select>
                </div>
              </div>

              {role === 'owner' ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-[#0b347e] font-semibold">
                  يحصل «المالك الشريك» على جميع صلاحيات الإدارة والأمان والنسخ الاحتياطي وإضافة الموظفين بشكل كامل، مع بقاء حساب المالك المؤسس محميًا من التعديل أو الحذف.
                </div>
              ) : (
                <div className="border-t border-slate-100 pt-3">
                  <div className="text-xs font-bold text-slate-700 mb-2">
                    صلاحيات الحساب داخل لوحة الإدارة:
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    {PERM_LABELS.map((item) => (
                      <label
                        key={item.key}
                        className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={perms[item.key]}
                          onChange={(e) => setPerms({ ...perms, [item.key]: e.target.checked })}
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

            {formFeedback && (
              <div
                className={`text-xs font-medium rounded-lg p-3 border ${
                  formFeedback.ok
                    ? 'text-emerald-900 bg-emerald-50 border-emerald-200'
                    : 'text-[#DC2626] bg-red-50 border-red-200'
                }`}
              >
                {formFeedback.text}
              </div>
            )}

            {createdCredentials && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div className="font-bold text-[#0b347e]">
                    بيانات دخول الحساب الجديد ({createdCredentials.name}) — تظهر مرة واحدة فقط للنسخ:
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-slate-800">
                    <span>
                      اسم المستخدم:{' '}
                      <code className="bg-white px-2 py-0.5 rounded border border-blue-200 font-mono">
                        {createdCredentials.username}
                      </code>
                    </span>
                    <span>
                      كلمة المرور:{' '}
                      <code className="bg-white px-2 py-0.5 rounded border border-blue-200 font-mono">
                        {createdCredentials.password}
                      </code>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyCredentials()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
                >
                  {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCreds ? 'تم النسخ!' : 'نسخ بيانات الدخول للموظف'}</span>
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              {creating ? 'جاري إنشاء الحساب...' : 'إنشاء الحساب ومنح الصلاحية'}
            </button>
          </form>

          {/* 3. Existing Accounts Matrix (Owner Full Control) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              حسابات الفريق الحالية والتحكم بالصلاحيات وكلمات المرور ({staffUsers.length})
            </h3>
            {rowFeedback && (
              <div
                className={`text-xs font-medium rounded-lg p-2.5 border ${
                  rowFeedback.ok
                    ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                    : 'text-[#DC2626] bg-red-50 border-red-200'
                }`}
              >
                {rowFeedback.text}
              </div>
            )}
            <div className="space-y-4">
              {staffUsers.map((u) => {
                const isFounderOwner = Boolean(primaryOwnerUid && u.authUid === primaryOwnerUid);
                const isSelfAccount = Boolean(currentStaff?.authUid && u.authUid === currentStaff.authUid);
                const canManageRow = !isFounderOwner && !isSelfAccount;
                return (
                <div key={u.id} className="rounded-xl border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-slate-900 flex flex-wrap items-center gap-2">
                        <span>{u.name}</span>
                        <span className="text-xs font-mono text-slate-500" dir="ltr">
                          @{u.username}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            u.role === 'owner'
                              ? 'bg-blue-100 text-[#0b347e]'
                              : u.role === 'manager'
                              ? 'bg-slate-200 text-slate-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {u.role === 'owner'
                            ? isFounderOwner
                              ? 'المالك المؤسس (محمي)'
                              : 'مالك شريك'
                            : u.role === 'manager'
                            ? 'مدير'
                            : 'موظف'}
                        </span>
                        {isSelfAccount && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">
                            جلستك الحالية
                          </span>
                        )}
                        {!u.isActive && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-red-100 text-[#DC2626]">
                            حساب موقوف
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 mt-0.5 tabular-nums">
                        {u.lastLoginAt && (
                          <span>آخر دخول: {new Date(u.lastLoginAt).toLocaleString('ar-EG')}</span>
                        )}
                        {u.passwordUpdatedAt && (
                          <span>
                            آخر تحديث كلمة مرور:{' '}
                            {new Date(u.passwordUpdatedAt).toLocaleDateString('ar-EG')}
                          </span>
                        )}
                      </div>
                    </div>

                    {isSelfAccount && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={jumpToSelfPasswordChange}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-[#1D4ED8] cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>تغيير كلمة المرور</span>
                        </button>
                        <button
                          type="button"
                          onClick={jumpToSelfRemoval}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-bold text-[#DC2626] cursor-pointer"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                          <span>إزالة حسابي</span>
                        </button>
                      </div>
                    )}

                    {canManageRow && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={u.role}
                          onChange={(e) => {
                            const nextRole = e.target.value as StaffRole;
                            void updateStaffAccount(u.id, { role: nextRole }).then((res) => {
                              if (!res.ok) {
                                setRowFeedback({ ok: false, text: res.error ?? 'تعذر تغيير الدور' });
                              } else {
                                setRowFeedback({
                                  ok: true,
                                  text: `تم تحديث دور (${u.name}) إلى (${nextRole === 'owner' ? 'مالك شريك' : nextRole === 'manager' ? 'مدير' : 'موظف'}).`,
                                });
                              }
                            });
                          }}
                          aria-label={`تغيير دور ${u.name}`}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                        >
                          <option value="employee">موظف</option>
                          <option value="manager">مدير</option>
                          <option value="owner">مالك شريك</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => {
                            if (resetTargetId === u.id) {
                              setResetTargetId(null);
                              setResetPwValue('');
                            } else {
                              setResetTargetId(u.id);
                              setResetPwValue('');
                              setShowResetPw(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:border-[#1D4ED8] hover:text-[#1D4ED8] text-xs font-bold text-slate-700 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>تغيير كلمة المرور</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void updateStaffAccount(u.id, { isActive: !u.isActive })}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                            u.isActive
                              ? 'bg-red-50 text-[#DC2626] border border-red-200'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {u.isActive ? 'إيقاف الحساب' : 'إعادة تفعيل'}
                        </button>

                        {confirmDeleteId === u.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteStaff(u.id, u.name)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
                            >
                              تأكيد الحذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
                            >
                              تراجع
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(u.id)}
                            aria-label={`حذف حساب ${u.name}`}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-[#DC2626] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {canManageRow && resetTargetId === u.id && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 flex flex-wrap items-end gap-2.5">
                      <div className="flex-1 min-w-[200px]">
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-[#0b347e]">
                            كلمة المرور الجديدة لحساب ({u.name})
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setResetPwValue(generateStrongPassword());
                              setShowResetPw(true);
                            }}
                            className="text-[11px] font-bold text-[#1D4ED8] hover:underline cursor-pointer"
                          >
                            توليد عشوائي
                          </button>
                        </div>
                        <div className="relative">
                          <input
                            type={showResetPw ? 'text' : 'password'}
                            value={resetPwValue}
                            onChange={(e) => setResetPwValue(e.target.value)}
                            placeholder="8 أحرف على الأقل"
                            dir="ltr"
                            className="w-full rounded-lg border border-blue-200 bg-white px-3 py-1.5 pr-9 text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowResetPw((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {showResetPw ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={resettingPw || resetPwValue.length < 8}
                        onClick={() => void handleSubmitStaffPasswordReset(u.id, u.name)}
                        className="px-3.5 py-1.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                      >
                        {resettingPw ? 'جاري التعيين...' : 'اعتماد وإبطال الجلسة القديمة'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetTargetId(null);
                          setResetPwValue('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-600 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}

                  {u.role !== 'owner' && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-2 border-t border-slate-100">
                      {PERM_LABELS.map((item) => (
                        <label
                          key={item.key}
                          className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={u.permissions[item.key]}
                            onChange={(e) =>
                              void updateStaffAccount(u.id, {
                                permissions: { ...u.permissions, [item.key]: e.target.checked },
                              })
                            }
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Audit Log */}
      {(isOwner || currentStaff?.permissions.viewAuditLog) && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <History className="w-4 h-4 text-[#1D4ED8]" />
              <span>سجل التعديلات والأمان ({displayedAudit.length})</span>
            </h3>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={auditSecurityOnly}
                onChange={(e) => setAuditSecurityOnly(e.target.checked)}
              />
              <span>عرض أحداث الأمان والدخول فقط</span>
            </label>
          </div>
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {displayedAudit.map((entry) => (
              <div
                key={entry.id}
                className="py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    {entry.isSecurityEvent && (
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    )}
                    <span>
                      {entry.actorName} — {entry.action}
                    </span>
                  </div>
                  <div className="text-slate-600">{entry.details}</div>
                </div>
                <span className="text-slate-400 tabular-nums shrink-0">
                  {new Date(entry.timestamp).toLocaleString('ar-EG')}
                </span>
              </div>
            ))}
          </div>
          {hasMoreAuditLog && (
            <button
              type="button"
              onClick={loadMoreAuditLog}
              className="w-full py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-[#1D4ED8] cursor-pointer"
            >
              تحميل المزيد من السجل (عرض {auditLog.length}+)
            </button>
          )}
        </div>
      )}
    </div>
  );
};

