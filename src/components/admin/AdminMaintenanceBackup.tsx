import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Download,
  FileCheck2,
  PauseCircle,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { BackupRestoreScope, useTaba } from '../../context/TabaContext';
import { BackupVerificationReport } from '../../types/taba';
import {
  AppErrorRecord,
  clearAppErrorLogs,
  exportAppErrorLogsJson,
  getAppErrorLogs,
  subscribeErrorLogs,
} from '../../utils/errorMonitor';

export const AdminMaintenanceBackup: React.FC = () => {
  const {
    settings,
    backupSnapshots,
    updateSettings,
    exportJsonBackup,
    verifyBackupJson,
    importJsonBackup,
    createBackupSnapshot,
    restoreFromSnapshot,
    deleteBackupSnapshot,
  } = useTaba();

  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [restoreScope, setRestoreScope] = useState<BackupRestoreScope>('all');
  const [uploadedFileText, setUploadedFileText] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [verificationReport, setVerificationReport] = useState<{
    sourceLabel: string;
    report: BackupVerificationReport;
  } | null>(null);
  const [actionMessage, setActionMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteSnapId, setConfirmDeleteSnapId] = useState<string | null>(null);
  const [errorLogs, setErrorLogs] = useState<AppErrorRecord[]>(() => getAppErrorLogs());

  useEffect(() => {
    setErrorLogs(getAppErrorLogs());
    return subscribeErrorLogs((nextLogs) => {
      setErrorLogs(nextLogs);
    });
  }, []);

  const handleDownloadErrorLogs = () => {
    const json = exportAppErrorLogsJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `taba-error-log-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setActionMessage({ ok: true, text: 'تم تصدير سجل الأخطاء التشخيصي بنجاح.' });
  };

  const handleDownloadJsonFile = (jsonText?: string, prefix = 'taba-backup') => {
    const content = jsonText ?? exportJsonBackup();
    const blob = new Blob([content], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setActionMessage({ ok: true, text: 'تم تصدير وتحميل ملف النسخة الاحتياطية بنجاح.' });
  };

  const handleSaveManualSnapshot = async () => {
    setBusy(true);
    try {
      const res = await createBackupSnapshot(snapshotLabel || undefined, 'manual');
      if (!res.ok || !res.snapshot) {
        setActionMessage({
          ok: false,
          text: res.error ?? 'تعذر حفظ النسخة الاحتياطية على السحابة.',
        });
        return;
      }
      setSnapshotLabel('');
      setActionMessage({
        ok: true,
        text: `تم حفظ نسخة احتياطية فورية (${res.snapshot.label}) ويمكنك اختبار استرجاعها أو تنزيلها.`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestSnapshot = (label: string, jsonText: string) => {
    const report = verifyBackupJson(jsonText);
    setVerificationReport({ sourceLabel: label, report });
    setActionMessage({
      ok: report.valid,
      text: report.valid
        ? `نجح اختبار الاسترجاع للنسخة «${label}» والملف سليم وجاهز للاستعادة دون تعديل البيانات الحالية.`
        : `فشل اختبار الاسترجاع للنسخة «${label}» بسبب تلف أو نقص في البيانات.`,
    });
  };

  const handleSelectUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result);
      setUploadedFileText(text);
      setUploadedFileName(file.name);
      const report = verifyBackupJson(text);
      setVerificationReport({ sourceLabel: `ملف خارجي: ${file.name}`, report });
      setActionMessage({
        ok: report.valid,
        text: report.valid
          ? `تم فحص الملف «${file.name}» بنجاح (اختبار استرجاع ناجح) — اضغط زر الاستعادة للتطبيق.`
          : `الملف «${file.name}» غير صالح للاسترجاع.`,
      });
    };
    reader.readAsText(file);
  };

  const handleRestoreSnapshot = async (snapId: string, label: string) => {
    setBusy(true);
    try {
      const res = await restoreFromSnapshot(snapId, restoreScope);
      setActionMessage({
        ok: res.ok,
        text: res.ok
          ? `تمت استعادة البيانات (${
              restoreScope === 'all'
                ? 'الكاملة'
                : restoreScope === 'products'
                ? 'المنتجات والأقسام'
                : restoreScope === 'orders'
                ? 'الطلبات والمرتجعات'
                : 'الإعدادات'
            }) من النسخة «${label}» بنجاح.`
          : res.error ?? 'تعذرت الاستعادة',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreUploaded = async () => {
    if (!uploadedFileText) return;
    setBusy(true);
    try {
      const res = await importJsonBackup(uploadedFileText, restoreScope);
      setActionMessage({
        ok: res.ok,
        text: res.ok
          ? `تمت استعادة البيانات من الملف «${uploadedFileName}» بنجاح.`
          : res.error ?? 'تعذرت الاستعادة',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">وضع الصيانة والنسخ الاحتياطي والاستعادة</h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          إيقاف الموقع أو الطلبات مؤقتًا وقت التحديثات، مع إدارة النسخ الاحتياطية الدورية واختبار صلاحية استرجاعها قبل التطبيق.
        </p>
      </div>

      {actionMessage && (
        <div
          className={`rounded-xl border p-3.5 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 ${
            actionMessage.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-[#DC2626]'
          }`}
        >
          <span>{actionMessage.text}</span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-xs underline cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* 1. Maintenance Mode & Order Pause Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                settings.isMaintenanceMode ? 'bg-red-100 text-[#DC2626]' : 'bg-blue-50 text-[#1D4ED8]'
              }`}
            >
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                وضع الصيانة الكامل للمتجر
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                عند تفعيله تظهر صفحة صيانة رسمية للعملاء وتُمنع أي طلبات جديدة، بينما تظل لوحة الإدارة متاحة لك بالكامل.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => updateSettings({ isMaintenanceMode: !settings.isMaintenanceMode })}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
              settings.isMaintenanceMode
                ? 'bg-[#DC2626] hover:bg-red-700 text-white'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            {settings.isMaintenanceMode
              ? 'وضع الصيانة مُفعّل الآن (اضغط لإنهاء الصيانة)'
              : 'تفعيل وضع الصيانة الآن'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              عنوان شاشة الصيانة للعملاء
            </label>
            <input
              type="text"
              value={settings.maintenanceTitle}
              onChange={(e) => updateSettings({ maintenanceTitle: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              الوقت المتوقع للعودة
            </label>
            <input
              type="text"
              value={settings.maintenanceExpectedReturn}
              onChange={(e) => updateSettings({ maintenanceExpectedReturn: e.target.value })}
              placeholder="مثال: نعود للعمل خلال ساعتين"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1">
              رسالة التوضيح التي تظهر للعميل أثناء الصيانة
            </label>
            <textarea
              rows={2}
              value={settings.maintenanceMessage}
              onChange={(e) => updateSettings({ maintenanceMessage: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.maintenanceAllowTracking}
              onChange={(e) => updateSettings({ maintenanceAllowTracking: e.target.checked })}
            />
            <span>السماح للعملاء بمتابعة طلباتهم السابقة أثناء الصيانة</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.maintenanceAllowWhatsApp}
              onChange={(e) => updateSettings({ maintenanceAllowWhatsApp: e.target.checked })}
            />
            <span>إظهار زر التواصل عبر واتساب أثناء الصيانة</span>
          </label>
        </div>

        {/* Order-only Pause Mode */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <PauseCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs sm:text-sm font-bold text-slate-900">
                إيقاف استقبال الطلبات فقط (مع بقاء تصفح المنتجات مفتوحًا)
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                مفيد في أوقات الضغط أو الإجازات القصيرة مع استمرار تصفح الكتالوج.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => updateSettings({ isAcceptingOrders: !settings.isAcceptingOrders })}
            className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              settings.isAcceptingOrders
                ? 'bg-emerald-700 text-white'
                : 'bg-amber-600 text-white'
            }`}
          >
            {settings.isAcceptingOrders
              ? 'الطلبات مفتوحة حاليًا (إيقاف مؤقت)'
              : 'الطلبات متوقفة حاليًا (إعادة فتح)'}
          </button>
        </div>
      </div>

      {/* 2. Periodic Backup & Restore Testing */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1D4ED8] flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                النسخ الاحتياطي الدوري واختبار الاستعادة
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                حفظ نسخ دورية تلقائية ويدوية للطلبات والمنتجات والإعدادات مع اختبار سلامة الاسترجاع قبل التنفيذ.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoBackupEnabled}
                onChange={(e) => updateSettings({ autoBackupEnabled: e.target.checked })}
              />
              <span>نسخ دوري تلقائي كل</span>
            </label>
            <select
              value={settings.autoBackupIntervalHours}
              onChange={(e) =>
                updateSettings({ autoBackupIntervalHours: Number(e.target.value) || 6 })
              }
              disabled={!settings.autoBackupEnabled}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-bold"
            >
              <option value={1}>ساعة واحدة</option>
              <option value={6}>6 ساعات</option>
              <option value={12}>12 ساعة</option>
              <option value={24}>24 ساعة (يوميًا)</option>
            </select>
          </div>
        </div>

        {/* Create Immediate Snapshot / Download / Upload Test */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="text-xs font-bold text-slate-800">إنشاء أو تنزيل نسخة احتياطية فورية</div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
                placeholder="اسم مميز للنسخة (اختياري)..."
                className="flex-1 min-w-[160px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveManualSnapshot()}
                className="px-3.5 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {busy ? 'جاري التنفيذ...' : 'حفظ نسخة بالنظام'}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadJsonFile()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>تصدير JSON</span>
              </button>
            </div>
            {(() => {
              let localAutoTs: string | undefined;
              try {
                localAutoTs = localStorage.getItem('taba_last_auto_backup_at_v1') || undefined;
              } catch {
                localAutoTs = undefined;
              }
              const latestAutoSnapTs = backupSnapshots.find((s) => s.kind === 'auto')?.createdAt;
              const resolvedLastAutoAt = settings.lastAutoBackupAt || latestAutoSnapTs || localAutoTs;
              if (!resolvedLastAutoAt) return null;
              return (
                <div className="text-[11px] text-slate-500 flex items-center gap-1.5 tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    آخر نسخة دورية تلقائية:{' '}
                    {new Date(resolvedLastAutoAt).toLocaleString('ar-EG')}
                  </span>
                </div>
              );
            })()}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="text-xs font-bold text-slate-800">
              استعادة واختبار ملف نسخة احتياطية خارجي (JSON)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>{uploadedFileName ? uploadedFileName : 'اختيار ملف JSON للفحص والاستعادة'}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleSelectUploadFile}
                  className="hidden"
                />
              </label>

              {uploadedFileText && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRestoreUploaded()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{busy ? 'جاري الاستعادة...' : 'تنفيذ الاستعادة من الملف'}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-700">نطاق الاستعادة:</span>
              <select
                value={restoreScope}
                onChange={(e) => setRestoreScope(e.target.value as BackupRestoreScope)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold"
              >
                <option value="all">استعادة كاملة للنظام</option>
                <option value="products">المنتجات والأقسام فقط</option>
                <option value="orders">الطلبات والمرتجعات والشكاوى فقط</option>
                <option value="settings">الإعدادات والمظهر والبانرات فقط</option>
              </select>
            </div>
          </div>
        </div>

        {/* Dry-Run Verification Report */}
        {verificationReport && (
          <div
            className={`rounded-xl border p-4 space-y-2.5 text-xs ${
              verificationReport.report.valid
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-red-50 border-red-200 text-red-950'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-extrabold flex items-center gap-2 text-sm">
                {verificationReport.report.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#DC2626]" />
                )}
                <span>تقرير اختبار إمكانية الاسترجاع — {verificationReport.sourceLabel}</span>
              </div>
              <span className="text-[11px] opacity-75 tabular-nums">
                {new Date(verificationReport.report.checkedAt).toLocaleTimeString('ar-EG')}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 tabular-nums">
              <div className="rounded-lg bg-white/80 p-2 border border-black/5">
                المنتجات: <strong>{verificationReport.report.summary.products}</strong>
              </div>
              <div className="rounded-lg bg-white/80 p-2 border border-black/5">
                الأقسام: <strong>{verificationReport.report.summary.categories}</strong>
              </div>
              <div className="rounded-lg bg-white/80 p-2 border border-black/5">
                الطلبات: <strong>{verificationReport.report.summary.orders}</strong>
              </div>
              <div className="rounded-lg bg-white/80 p-2 border border-black/5">
                المرتجعات: <strong>{verificationReport.report.summary.returns}</strong>
              </div>
            </div>

            {verificationReport.report.errors.length > 0 && (
              <ul className="list-disc pr-5 text-[#DC2626] font-semibold">
                {verificationReport.report.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}

            {verificationReport.report.warnings.length > 0 && (
              <ul className="list-disc pr-5 text-amber-800">
                {verificationReport.report.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Saved Snapshots History */}
        <div className="space-y-2.5">
          <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
            <span>سجل النسخ الاحتياطية المحفوظة ({backupSnapshots.length})</span>
          </div>

          {backupSnapshots.length === 0 ? (
            <p className="text-xs text-slate-500">لا توجد نسخ احتياطية محفوظة بعد.</p>
          ) : (
            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
              {backupSnapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          snap.kind === 'auto'
                            ? 'bg-blue-100 text-[#0b347e]'
                            : 'bg-slate-200 text-slate-800'
                        }`}
                      >
                        {snap.kind === 'auto' ? 'نسخة دورية' : 'نسخة يدوية'}
                      </span>
                      <span className="font-bold text-slate-900">{snap.label}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {snap.stats.products} منتج · {snap.stats.orders} طلب · {snap.stats.returns}{' '}
                      مرتجع · {snap.stats.categories} قسم · بواسطة {snap.createdBy}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleTestSnapshot(snap.label, snap.payloadJson)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-[#0b347e] font-bold hover:bg-blue-100 cursor-pointer"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      <span>اختبار الاسترجاع</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRestoreSnapshot(snap.id, snap.label)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>استعادة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadJsonFile(snap.payloadJson, `taba-snapshot-${snap.kind}`)
                      }
                      title="تحميل ملف JSON"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteSnapId === snap.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            void deleteBackupSnapshot(snap.id);
                            setConfirmDeleteSnapId(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#DC2626] text-white text-[11px] font-bold cursor-pointer"
                        >
                          تأكيد الحذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSnapId(null)}
                          className="px-2 py-1 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSnapId(snap.id)}
                        title="حذف النسخة"
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 3. Runtime Error Monitor & Diagnostics Log (Admin-Only) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                أداة مراقبة الأخطاء وسجل التشخيص الفني ({errorLogs.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                تسجيل تلقائي لأي أعطال اتصال أو أخطاء واجهة أو قواعد أمان أو رفع صور على هذا الجهاز (لا يظهر للعملاء).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setErrorLogs(getAppErrorLogs())}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              تحديث السجل
            </button>
            <button
              type="button"
              disabled={errorLogs.length === 0}
              onClick={handleDownloadErrorLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-bold text-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>تصدير التقرير JSON</span>
            </button>
            <button
              type="button"
              disabled={errorLogs.length === 0}
              onClick={() => {
                clearAppErrorLogs();
                setErrorLogs([]);
                setActionMessage({ ok: true, text: 'تم مسح سجل الأخطاء التشخيصي على هذا المتصفح.' });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-xs font-bold text-[#DC2626] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>مسح السجل</span>
            </button>
          </div>
        </div>

        {errorLogs.length === 0 ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-900 flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>لم يتم تسجيل أي أخطاء تشغيل أو اتصال على هذا المتصفح حتى الآن.</span>
          </div>
        ) : (
          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {errorLogs.map((entry) => (
              <div key={entry.id} className="p-3.5 space-y-1 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                      {entry.source}
                    </span>
                    {entry.code && (
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-mono text-[10px]">
                        {entry.code}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-[#0b347e] font-bold text-[10px]">
                      {entry.view === 'admin' ? 'لوحة الإدارة' : 'واجهة المتجر'}
                    </span>
                    {entry.occurrences > 1 && (
                      <span className="px-2 py-0.5 rounded bg-red-50 text-[#DC2626] font-bold text-[10px] tabular-nums">
                        تكرر {entry.occurrences}×
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {new Date(entry.timestamp).toLocaleString('ar-EG')}
                  </span>
                </div>
                <div className="font-bold text-slate-900">{entry.messageAr}</div>
                {entry.details && (
                  <div
                    dir="ltr"
                    className="text-[11px] font-mono text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 break-all"
                  >
                    {entry.details}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
