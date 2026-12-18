import React, { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Flame,
  MessageCircle,
  MessageSquareHeart,
  PackagePlus,
  SearchX,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useTaba } from '../../context/TabaContext';
import {
  MissingProductMode,
  MissingProductRequest,
  MissingProductStatus,
} from '../../types/taba';
import { MISSING_PRODUCT_MODE_LABELS } from '../../utils/missingProduct';
import { buildGeneralWhatsAppUrl } from '../../utils/whatsapp';

interface AdminMissingAndFeedbackProps {
  onAddProductFromMissing?: (req: MissingProductRequest) => void;
}

const MISSING_STATUS_OPTIONS: MissingProductStatus[] = [
  'جديد',
  'قيد المراجعة',
  'تم التوفير بالمحل',
  'تمت الإضافة للموقع',
  'مرفوض',
];

export const AdminMissingAndFeedback: React.FC<AdminMissingAndFeedbackProps> = ({
  onAddProductFromMissing,
}) => {
  const {
    missingProductRequests,
    updateMissingProductStatus,
    deleteMissingProductRequest,
    siteFeedback,
    markSiteFeedbackReviewed,
    stockAlerts,
    updateStockAlertStatus,
    products,
    settings,
    currentStaff,
  } = useTaba();

  const canManageProducts = Boolean(
    currentStaff && (currentStaff.role === 'owner' || currentStaff.permissions.manageProducts)
  );
  const canManageRequests = Boolean(
    currentStaff &&
      (currentStaff.role === 'owner' ||
        currentStaff.permissions.manageProducts ||
        currentStaff.permissions.manageOrders)
  );

  const [tab, setTab] = useState<'missing' | 'feedback' | 'restock'>('missing');
  const [statusFilter, setStatusFilter] = useState<'all' | MissingProductStatus>('all');
  const [modeFilter, setModeFilter] = useState<'all' | MissingProductMode>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [feedbackNotes, setFeedbackNotes] = useState<Record<string, string>>({});
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [reqFeedback, setReqFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Analytics: most frequently requested missing products grouped by normalizedName
  const topMissingDemand = useMemo(() => {
    const map = new Map<
      string,
      { label: string; count: number; latestAt: string; latestStatus: MissingProductStatus }
    >();
    for (const req of missingProductRequests) {
      const key = (req.normalizedName || req.productName).trim().toLowerCase();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          label: req.productName,
          count: 1,
          latestAt: req.createdAt,
          latestStatus: req.status,
        });
      } else {
        existing.count += 1;
        if (new Date(req.createdAt).getTime() > new Date(existing.latestAt).getTime()) {
          existing.latestAt = req.createdAt;
          existing.latestStatus = req.status;
        }
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [missingProductRequests]);

  const filteredMissing = useMemo(() => {
    return missingProductRequests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (modeFilter !== 'all' && r.mode !== modeFilter) return false;
      return true;
    });
  }, [missingProductRequests, statusFilter, modeFilter]);

  const handleStatusUpdate = async (
    req: MissingProductRequest,
    nextStatus: MissingProductStatus,
    note?: string
  ) => {
    if (!canManageRequests || busyReqId) return;
    setBusyReqId(req.id);
    setReqFeedback(null);
    try {
      const res = await updateMissingProductStatus(req.id, nextStatus, note);
      if (!res.ok) {
        setReqFeedback({ ok: false, text: res.error ?? 'تعذر تحديث حالة الطلب.' });
      } else {
        setReqFeedback({
          ok: true,
          text: `تم تحديث طلب «${req.productName}» إلى حالة: ${nextStatus}.`,
        });
      }
    } finally {
      setBusyReqId(null);
    }
  };

  const feedbackStats = useMemo(() => {
    if (siteFeedback.length === 0) {
      return { avgOverall: '0.0', avgEase: '0.0', total: 0, unreviewed: 0 };
    }
    const sumOverall = siteFeedback.reduce((s, f) => s + f.rating, 0);
    const sumEase = siteFeedback.reduce((s, f) => s + f.easeOfUseRating, 0);
    return {
      avgOverall: (sumOverall / siteFeedback.length).toFixed(1),
      avgEase: (sumEase / siteFeedback.length).toFixed(1),
      total: siteFeedback.length,
      unreviewed: siteFeedback.filter((f) => f.status === 'new').length,
    };
  }, [siteFeedback]);

  const pendingMissingCount = missingProductRequests.filter(
    (r) => r.status === 'جديد' || r.status === 'قيد المراجعة'
  ).length;
  const pendingRestockCount = stockAlerts.filter((a) => a.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">طلبات واقتراحات المنتجات</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            مراجعة طلبات العملاء واقتراحاتهم، قبول أو رفض الاقتراح، وتجهيز بيانات المنتج يدويًا قبل نشره — وتنبيهات التوفر وتقييمات الموقع.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('missing')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'missing'
                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            <SearchX className="w-4 h-4" />
            <span>طلبات واقتراحات المنتجات</span>
            {pendingMissingCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-white text-[10px] tabular-nums">
                {pendingMissingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('restock')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'restock'
                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            <BellRing className="w-4 h-4" />
            <span>تنبيهات التوفر</span>
            {pendingRestockCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] tabular-nums">
                {pendingRestockCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('feedback')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'feedback'
                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            <MessageSquareHeart className="w-4 h-4" />
            <span>تقييمات تجربة الموقع</span>
            {feedbackStats.unreviewed > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] tabular-nums">
                {feedbackStats.unreviewed}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Tab 1: Missing Products */}
      {tab === 'missing' && (
        <div className="space-y-5">
          {topMissingDemand.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5">
              <div className="text-xs sm:text-sm font-extrabold text-amber-950 flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-[#d9273e]" />
                <span>الأكثر طلبًا من المنتجات الناقصة (تقرير الطلب المتكرر)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {topMissingDemand.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-lg bg-white border border-amber-200 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-bold text-slate-900 truncate">{item.label}</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#d9273e] text-white font-bold tabular-nums shrink-0">
                      {item.count} طلب
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {reqFeedback && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-2.5 text-xs font-bold ${
                reqFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-[#DC2626]'
              }`}
            >
              {reqFeedback.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-bold text-slate-600">
              إجمالي الطلبات والاقتراحات: <span className="tabular-nums">{filteredMissing.length}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="تصفية حسب نوع الطلب"
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value as 'all' | MissingProductMode)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold"
              >
                <option value="all">جميع الأنواع</option>
                <option value="order_only">{MISSING_PRODUCT_MODE_LABELS.order_only}</option>
                <option value="suggest_only">{MISSING_PRODUCT_MODE_LABELS.suggest_only}</option>
                <option value="both">{MISSING_PRODUCT_MODE_LABELS.both}</option>
              </select>
              <select
                aria-label="تصفية حسب الحالة"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | MissingProductStatus)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold"
              >
                <option value="all">جميع الحالات</option>
                {MISSING_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredMissing.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              لا توجد طلبات منتجات ناقصة في هذا الفلتر.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredMissing.map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      {req.imageUrl && (
                        <div className="w-20 h-20 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center">
                          <img
                            src={req.imageUrl}
                            alt={req.productName}
                            className="w-full h-full object-contain p-1"
                          />
                        </div>
                      )}
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm sm:text-base font-extrabold text-slate-900">
                            {req.productName}
                          </span>
                          {req.unitOrSize && (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                              {req.unitOrSize}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#1D4ED8] text-[11px] font-bold">
                            {MISSING_PRODUCT_MODE_LABELS[req.mode]}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                          <span>{req.customerName || 'عميل'}</span>
                          {req.customerPhone && (
                            <>
                              <span>·</span>
                              <span className="tabular-nums font-semibold text-slate-700">
                                {req.customerPhone}
                              </span>
                            </>
                          )}
                          <span>·</span>
                          <span className="tabular-nums">
                            {new Date(req.createdAt).toLocaleString('ar-EG')}
                          </span>
                        </div>
                        {req.notes && (
                          <p className="text-xs sm:text-sm text-slate-700 bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                            {req.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {onAddProductFromMissing && canManageProducts && (
                        <button
                          type="button"
                          onClick={() => onAddProductFromMissing(req)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold cursor-pointer"
                        >
                          <PackagePlus className="w-3.5 h-3.5" />
                          <span>قبول وتجهيز المنتج</span>
                        </button>
                      )}

                      {canManageRequests && req.status !== 'مرفوض' && (
                        <button
                          type="button"
                          disabled={busyReqId === req.id}
                          onClick={() =>
                            void handleStatusUpdate(
                              req,
                              'مرفوض',
                              replyDrafts[req.id] ?? req.adminReply ?? 'تم رفض الاقتراح بعد المراجعة.'
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-60 text-[#DC2626] text-xs font-bold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>رفض</span>
                        </button>
                      )}

                      {req.customerPhone && (
                        <a
                          href={buildGeneralWhatsAppUrl(
                            `مرحبًا ${req.customerName || ''}، بخصوص طلبك للمنتج غير المتوفر (${req.productName}) من معرض طابا:`,
                            req.customerPhone,
                            settings.businessHours
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#168b53] text-white text-xs font-bold"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>واتساب العميل</span>
                        </a>
                      )}

                      {canManageRequests &&
                        (confirmDeleteId === req.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyReqId === req.id}
                              onClick={async () => {
                                setBusyReqId(req.id);
                                try {
                                  await deleteMissingProductRequest(req.id);
                                  setReqFeedback({
                                    ok: true,
                                    text: `تم حذف طلب «${req.productName}».`,
                                  });
                                } finally {
                                  setBusyReqId(null);
                                  setConfirmDeleteId(null);
                                }
                              }}
                              className="px-2 py-1 rounded-lg bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer"
                            >
                              تأكيد الحذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-bold cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busyReqId === req.id}
                            onClick={() => setConfirmDeleteId(req.id)}
                            aria-label="حذف الطلب"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-[#DC2626] disabled:opacity-60 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ))}
                    </div>
                  </div>

                  {canManageRequests && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <select
                        disabled={busyReqId === req.id}
                        value={req.status}
                        onChange={(e) =>
                          void handleStatusUpdate(
                            req,
                            e.target.value as MissingProductStatus,
                            replyDrafts[req.id] ?? req.adminReply
                          )
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold disabled:opacity-60"
                      >
                        {MISSING_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>

                      <input
                        type="text"
                        maxLength={600}
                        value={replyDrafts[req.id] ?? req.adminReply ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="ملاحظة الإدارة (مثال: تم توفيره في فرع القناطر أو سبب الرفض)"
                        className="flex-1 min-w-[200px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                      />

                      <button
                        type="button"
                        disabled={busyReqId === req.id}
                        onClick={() =>
                          void handleStatusUpdate(
                            req,
                            req.status,
                            replyDrafts[req.id] ?? req.adminReply ?? ''
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-slate-900 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                      >
                        {busyReqId === req.id ? 'جاري الحفظ...' : 'حفظ الملاحظة'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Restock Stock Alerts */}
      {tab === 'restock' && (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {stockAlerts.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              لا توجد طلبات تنبيه لتوفر المنتجات حاليًا.
            </div>
          ) : (
            stockAlerts.map((alert) => {
              const prod = products.find((p) => p.id === alert.productId);
              const isNowAvailable = prod && prod.availability !== 'غير متوفر';
              return (
                <div
                  key={alert.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                      <span>{alert.productName}</span>
                      {isNowAvailable ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                          متوفر الآن بالموقع!
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">
                          {prod?.availability ?? 'غير متوفر'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                      <span>{alert.customerName}</span>
                      <span>·</span>
                      <span className="tabular-nums font-bold text-slate-700">
                        {alert.customerPhone}
                      </span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {new Date(alert.createdAt).toLocaleString('ar-EG')}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={buildGeneralWhatsAppUrl(
                        `السلام عليكم ${alert.customerName}، نُبشرك بأن المنتج (${alert.productName}) الذي طلبت تنبيهًا له أصبح متوفرًا الآن في معرض طابا!`,
                        alert.customerPhone,
                        settings.businessHours
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#168b53] text-white text-xs font-bold"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>إشعار العميل واتساب</span>
                    </a>

                    {alert.status === 'pending' ? (
                      <button
                        type="button"
                        onClick={() => void updateStockAlertStatus(alert.id, 'notified')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تحديد كـ تم الإشعار</span>
                      </button>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold">
                        تم إشعاره
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 3: Site Experience Feedback */}
      {tab === 'feedback' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">متوسط التقييم العام للموقع</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-600 flex items-center gap-1.5 tabular-nums">
                <Star className="w-5 h-5 fill-amber-400 text-amber-500" />
                <span>{feedbackStats.avgOverall} / 5</span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">متوسط سهولة الاستخدام</div>
              <div className="mt-1 text-2xl font-extrabold text-[#1D4ED8] tabular-nums">
                {feedbackStats.avgEase} / 5
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">إجمالي التقييمات والملاحظات</div>
              <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                {feedbackStats.total}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            {siteFeedback.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                لا توجد تقييمات لتجربة الموقع حتى الآن.
              </div>
            ) : (
              siteFeedback.map((fb) => (
                <div key={fb.id} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                      <span className="font-bold text-slate-900">{fb.customerName}</span>
                      {fb.customerPhone && (
                        <span className="text-slate-500 tabular-nums">({fb.customerPhone})</span>
                      )}
                      <span className="inline-flex items-center gap-0.5 text-amber-500 font-bold tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-amber-400" />
                        عام: {fb.rating}/5
                      </span>
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-[#1D4ED8] text-[11px] font-bold tabular-nums">
                        السهولة: {fb.easeOfUseRating}/5
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {new Date(fb.createdAt).toLocaleString('ar-EG')}
                    </span>
                  </div>

                  {fb.comment && (
                    <p className="text-xs sm:text-sm text-slate-700 bg-slate-50 rounded-lg p-3 border border-slate-100">
                      {fb.comment}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={feedbackNotes[fb.id] ?? fb.adminNote ?? ''}
                      onChange={(e) =>
                        setFeedbackNotes((prev) => ({ ...prev, [fb.id]: e.target.value }))
                      }
                      placeholder="ملاحظة داخلية للإدارة..."
                      className="flex-1 min-w-[180px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void markSiteFeedbackReviewed(
                          fb.id,
                          feedbackNotes[fb.id] ?? fb.adminNote
                        )
                      }
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        fb.status === 'reviewed'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-900 text-white'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{fb.status === 'reviewed' ? 'تمت المراجعة ✓' : 'تحديد كمراجع'}</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
