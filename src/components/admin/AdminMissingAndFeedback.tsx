import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Flame,
  ImagePlus,
  MessageCircle,
  MessageSquareHeart,
  SearchX,
  Send,
  Star,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useTaba } from '../../context/TabaContext';
import {
  MissingProductMode,
  MissingProductRequest,
  MissingProductStatus,
  ProductSizeOption,
  ProductVisualKind,
} from '../../types/taba';
import { uploadImageWithFallback } from '../../utils/imageProcessor';
import {
  MISSING_PRODUCT_MODE_LABELS,
  buildInstantPublishProductPayload,
  extractSuggestionBatchInfo,
  findPossibleCatalogMatches,
  isConfirmedForPrep,
  parseMissingProductDetails,
  stripConfirmedForPrepMarker,
} from '../../utils/missingProduct';
import { isValidCategoryId } from '../../utils/productCategory';
import {
  STANDARD_BAG_SIZE_OPTIONS,
  isBagOrSackCandidate,
  isProductPublishedToStorefront,
} from '../../utils/productVariants';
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

const VISUAL_KIND_LABELS: Record<ProductVisualKind, string> = {
  tissue: 'ورقيات ومناديل',
  detergent: 'منظفات ومساحيق',
  plastic: 'بلاستيكات ومطبخ',
  kitchenware: 'أدوات منزلية ومطبخ',
  personalcare: 'عناية شخصية',
};

interface SuggestionEditDraft {
  req: MissingProductRequest;
  existingProductId?: string;
  name: string;
  categoryId: string;
  subCategory: string;
  brand: string;
  unitOrSize: string;
  visualKind: ProductVisualKind;
  shortDescription: string;
  details: string;
  imageUrl?: string;
  internalPrice: number;
  stockQty: number;
  lowStockThreshold: number;
  availability: 'متوفر' | 'كمية محدودة' | 'غير متوفر';
  requireSizeSelection: boolean;
  sizeOptions: ProductSizeOption[];
  seoTitle: string;
  seoDescription: string;
  imageAlt: string;
}

export const AdminMissingAndFeedback: React.FC<AdminMissingAndFeedbackProps> = () => {
  const {
    missingProductRequests,
    updateMissingProductStatus,
    deleteMissingProductRequest,
    siteFeedback,
    markSiteFeedbackReviewed,
    stockAlerts,
    updateStockAlertStatus,
    products,
    categories,
    saveProduct,
    settings,
    currentStaff,
    hasMoreMissingRequests,
    loadMoreMissingRequests,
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

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const [tab, setTab] = useState<'missing' | 'feedback' | 'restock'>('missing');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'confirmed_prep' | MissingProductStatus
  >('all');
  const [modeFilter, setModeFilter] = useState<'all' | MissingProductMode>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [feedbackNotes, setFeedbackNotes] = useState<Record<string, string>>({});
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [reqFeedback, setReqFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewImage, setPreviewImage] = useState<{ src: string; alt: string } | null>(null);

  // Integrated Edit & Publish modal state (stays inside AdminMissingAndFeedback)
  const [editDraft, setEditDraft] = useState<SuggestionEditDraft | null>(null);
  const [editUploadingImg, setEditUploadingImg] = useState(false);
  const [editBusyMode, setEditBusyMode] = useState<'draft' | 'publish' | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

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
          count: Math.max(1, req.occurrenceCount || 1),
          latestAt: req.createdAt,
          latestStatus: req.status,
        });
      } else {
        existing.count += Math.max(1, req.occurrenceCount || 1);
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
      if (statusFilter === 'confirmed_prep') {
        if (!isConfirmedForPrep(r)) return false;
      } else if (statusFilter !== 'all' && r.status !== statusFilter) {
        return false;
      }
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

  /**
   * One-click «تأكيد»: immediately publishes the product on the storefront
   * (isVisible: true, catalogReviewStatus: 'approved') and marks the suggestion
   * as 'تمت الإضافة للموقع' without opening any form or asking for a second confirmation.
   */
  const handleInstantConfirmPublish = async (req: MissingProductRequest) => {
    if (!canManageProducts || busyReqId) return;
    const existingLinked = req.linkedProductId
      ? products.find((p) => p.id === req.linkedProductId)
      : undefined;

    const built = buildInstantPublishProductPayload(req, categories, existingLinked);
    if (!built.ok) {
      setReqFeedback({
        ok: false,
        text: 'error' in built ? built.error : 'تعذر تجهيز المنتج للنشر الفوري.',
      });
      return;
    }

    setBusyReqId(req.id);
    setReqFeedback(null);
    try {
      const prodRes = await saveProduct(built.value.payload);
      if (!prodRes.ok) {
        setReqFeedback({
          ok: false,
          text: `تعذر نشر المنتج «${req.productName}»: ${prodRes.error ?? 'خطأ غير متوقع.'}`,
        });
        return;
      }

      const publishedId = prodRes.productId ?? existingLinked?.id;
      const cleanNote =
        stripConfirmedForPrepMarker(replyDrafts[req.id] ?? req.adminReply) ||
        'تم تأكيد الاقتراح ونشر المنتج فورًا على الموقع.';
      const statusRes = await updateMissingProductStatus(
        req.id,
        'تمت الإضافة للموقع',
        cleanNote,
        publishedId
      );

      if (!statusRes.ok) {
        setReqFeedback({
          ok: false,
          text: `تم نشر المنتج «${built.value.payload.name}» على الموقع للعملاء، لكن تعذر تحديث حالة الاقتراح: ${statusRes.error ?? ''}`,
        });
      } else {
        setReqFeedback({
          ok: true,
          text: `تم نشر المنتج «${built.value.payload.name}» فورًا على الموقع للعملاء في قسم «${built.value.resolvedCategoryName}». يمكنك تعديل أي تفاصيل لاحقًا عبر زر «تعديل».`,
        });
      }
    } finally {
      setBusyReqId(null);
    }
  };

  const openEditModal = (req: MissingProductRequest) => {
    if (!canManageProducts) return;
    const parsed = parseMissingProductDetails(req);
    const linked = req.linkedProductId
      ? products.find((p) => p.id === req.linkedProductId)
      : undefined;

    const cleanDetails =
      linked?.details ??
      [
        parsed.description ? `الوصف: ${parsed.description}` : '',
        parsed.customerNotes ? `ملاحظات: ${parsed.customerNotes}` : '',
      ]
        .filter(Boolean)
        .join('\n');

    setEditError(null);
    setEditDraft({
      req,
      existingProductId: linked?.id,
      name: linked?.name ?? req.productName.trim(),
      categoryId: linked?.categoryId ?? '',
      subCategory: linked?.subCategory ?? '',
      brand: linked?.brand ?? parsed.brandHint,
      unitOrSize: linked?.unitOrSize ?? parsed.sizeOrWeight,
      visualKind: linked?.visualKind ?? 'tissue',
      shortDescription: linked?.shortDescription ?? parsed.description.slice(0, 350),
      details: cleanDetails,
      imageUrl: linked?.imageUrl ?? req.imageUrl ?? undefined,
      internalPrice: linked?.internalPrice ?? 0,
      stockQty: linked?.stockQty ?? 0,
      lowStockThreshold: linked?.lowStockThreshold ?? 5,
      availability: linked?.availability ?? 'غير متوفر',
      requireSizeSelection: Boolean(linked?.requireSizeSelection),
      sizeOptions: linked?.sizeOptions ? [...linked.sizeOptions] : [],
      seoTitle: linked?.seoTitle ?? `${req.productName.trim()} | معرض طابا`,
      seoDescription: linked?.seoDescription ?? parsed.description.slice(0, 280),
      imageAlt: linked?.imageAlt ?? `صورة ${req.productName.trim()}`,
    });
  };

  const handleEditImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editDraft) return;
    if (!file.type.startsWith('image/')) {
      setEditError('يرجى اختيار ملف صورة صالح (JPG / PNG / WebP).');
      e.target.value = '';
      return;
    }
    setEditUploadingImg(true);
    setEditError(null);
    try {
      const res = await uploadImageWithFallback(file, 'products');
      setEditDraft((prev) => (prev ? { ...prev, imageUrl: res.url } : null));
    } catch {
      setEditError('تعذر تجهيز الصورة، يرجى اختيار صورة أخرى بحجم أصغر.');
    } finally {
      setEditUploadingImg(false);
      e.target.value = '';
    }
  };

  const handleSaveFromModal = async (mode: 'draft' | 'publish') => {
    if (!editDraft || !canManageProducts || editBusyMode || editUploadingImg) return;
    setEditError(null);

    const cleanName = editDraft.name.trim();
    if (cleanName.length < 2) {
      setEditError('يرجى إدخال اسم المنتج بشكل واضح (حرفين على الأقل).');
      return;
    }
    if (!isValidCategoryId(editDraft.categoryId, categories)) {
      setEditError('يرجى اختيار القسم الصحيح من الأقسام الحالية قبل الحفظ أو النشر.');
      return;
    }
    if (!Number.isFinite(editDraft.internalPrice) || editDraft.internalPrice < 0) {
      setEditError('يرجى إدخال سعر داخلي صحيح (0 أو أكثر).');
      return;
    }
    if (!Number.isFinite(editDraft.stockQty) || editDraft.stockQty < 0) {
      setEditError('يرجى إدخال كمية مخزون صحيحة (0 أو أكثر).');
      return;
    }

    const isPublishing = mode === 'publish';
    setEditBusyMode(mode);
    try {
      const prodRes = await saveProduct({
        id: editDraft.existingProductId,
        name: cleanName.slice(0, 160),
        shortDescription: editDraft.shortDescription.trim().slice(0, 400),
        categoryId: editDraft.categoryId.trim(),
        subCategory: editDraft.subCategory.trim().slice(0, 100) || undefined,
        brand: editDraft.brand.trim().slice(0, 100) || undefined,
        unitOrSize: editDraft.unitOrSize.trim().slice(0, 80) || undefined,
        details: editDraft.details.trim().slice(0, 1200) || undefined,
        availability: editDraft.availability,
        stockQty: Math.max(0, Math.floor(editDraft.stockQty)),
        lowStockThreshold: Math.max(0, Math.floor(editDraft.lowStockThreshold || 5)),
        internalPrice: Math.max(0, Number(editDraft.internalPrice) || 0),
        isNew: true,
        isOffer: false,
        isFeaturedPick: false,
        isVisible: isPublishing,
        visualKind: editDraft.visualKind,
        requireSizeSelection: editDraft.requireSizeSelection || undefined,
        sizeOptions: editDraft.sizeOptions.length > 0 ? editDraft.sizeOptions : undefined,
        catalogReviewStatus: isPublishing ? 'approved' : 'needs_review',
        seoTitle: editDraft.seoTitle.trim().slice(0, 160) || undefined,
        seoDescription: editDraft.seoDescription.trim().slice(0, 320) || undefined,
        imageAlt: editDraft.imageAlt.trim().slice(0, 180) || undefined,
        missingInfoNotes: isPublishing
          ? undefined
          : 'مسودة محفوظة من اقتراح عميل — مخفية عن العملاء حتى مراجعتها ونشرها يدويًا.',
        imageUrl: editDraft.imageUrl || undefined,
      });

      if (!prodRes.ok) {
        setEditError(prodRes.error ?? 'تعذر حفظ المنتج في الكتالوج.');
        return;
      }

      const linkedId = prodRes.productId ?? editDraft.existingProductId;
      const nextStatus: MissingProductStatus = isPublishing ? 'تمت الإضافة للموقع' : 'قيد المراجعة';
      const nextReply = isPublishing
        ? stripConfirmedForPrepMarker(editDraft.req.adminReply) || 'تمت مراجعة الاقتراح ونشر المنتج على الموقع.'
        : stripConfirmedForPrepMarker(editDraft.req.adminReply) || 'تم حفظ مسودة مخفية من اقتراح العميل للمراجعة لاحقًا.';

      const statusRes = await updateMissingProductStatus(
        editDraft.req.id,
        nextStatus,
        nextReply,
        linkedId
      );

      if (!statusRes.ok) {
        setReqFeedback({
          ok: false,
          text: `تم حفظ المنتج «${cleanName}» لكن تعذر تحديث حالة الاقتراح: ${statusRes.error ?? ''}`,
        });
      } else {
        setReqFeedback({
          ok: true,
          text: isPublishing
            ? `تم نشر المنتج «${cleanName}» في الكتالوج وتحديث حالة الاقتراح إلى «تمت الإضافة للموقع».`
            : `تم حفظ المنتج «${cleanName}» كمسودة مخفية عن العملاء وربطه بالاقتراح.`,
        });
      }
      setEditDraft(null);
    } finally {
      setEditBusyMode(null);
    }
  };

  const editDraftMatches = useMemo(() => {
    if (!editDraft) return [];
    return findPossibleCatalogMatches(
      editDraft.name,
      products.filter((p) => p.id !== editDraft.existingProductId),
      5
    );
  }, [editDraft, products]);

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
  const confirmedPrepCount = missingProductRequests.filter((r) => isConfirmedForPrep(r)).length;
  const pendingRestockCount = stockAlerts.filter((a) => a.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">طلبات واقتراحات المنتجات</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            اضغط «تأكيد» لنشر المنتج فورًا على الموقع للعملاء، أو «تعديل» لفتح نموذج تعديل البيانات ثم النشر من داخله.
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

      {/* Tab 1: Missing Products & Suggestions */}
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
            <div className="text-xs font-bold text-slate-600 flex flex-wrap items-center gap-3">
              <span>
                إجمالي الطلبات والاقتراحات: <span className="tabular-nums">{filteredMissing.length}</span>
              </span>
              {confirmedPrepCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 tabular-nums">
                  مؤكد — جاهز للتجهيز: {confirmedPrepCount}
                </span>
              )}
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
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'confirmed_prep' | MissingProductStatus)
                }
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold"
              >
                <option value="all">جميع الحالات</option>
                <option value="confirmed_prep">مؤكد — جاهز للتجهيز</option>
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
            <div className="space-y-4">
              {filteredMissing.map((req) => {
                const parsed = parseMissingProductDetails(req);
                const { info: batchInfo } = extractSuggestionBatchInfo(req.notes);
                const confirmedPrep = isConfirmedForPrep(req);
                const linkedProduct = req.linkedProductId
                  ? products.find((p) => p.id === req.linkedProductId)
                  : undefined;
                const similarMatches =
                  req.status !== 'تمت الإضافة للموقع'
                    ? findPossibleCatalogMatches(req.productName, products, 3)
                    : [];
                const editableReply =
                  replyDrafts[req.id] !== undefined
                    ? replyDrafts[req.id]
                    : stripConfirmedForPrepMarker(req.adminReply);

                return (
                  <div
                    key={req.id}
                    className={`rounded-xl border bg-white p-4 sm:p-5 space-y-4 ${
                      confirmedPrep ? 'border-indigo-300 ring-1 ring-indigo-100' : 'border-slate-200'
                    }`}
                  >
                    {/* Header Row: Title, Badges, Primary Action Buttons */}
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        {req.imageUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewImage({ src: req.imageUrl!, alt: req.productName })
                            }
                            aria-label={`معاينة صورة ${req.productName}`}
                            className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer hover:border-[#1D4ED8]"
                          >
                            <img
                              src={req.imageUrl}
                              alt={req.productName}
                              className="w-full h-full object-contain p-1"
                            />
                          </button>
                        ) : (
                          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border border-dashed border-slate-200 bg-slate-50 shrink-0 flex flex-col items-center justify-center text-[10px] text-slate-400 text-center px-1">
                            <ImagePlus className="w-4 h-4 mb-0.5 text-slate-300" />
                            <span>بدون صورة</span>
                          </div>
                        )}

                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                              {req.productName}
                            </h3>
                            <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#1D4ED8] text-[11px] font-bold">
                              {MISSING_PRODUCT_MODE_LABELS[req.mode]}
                            </span>
                            {confirmedPrep ? (
                              <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-200 text-[11px] font-extrabold inline-flex items-center gap-1">
                                <ClipboardCheck className="w-3.5 h-3.5" />
                                <span>مؤكد — جاهز للتجهيز</span>
                              </span>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  req.status === 'تمت الإضافة للموقع'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : req.status === 'مرفوض'
                                    ? 'bg-red-100 text-[#DC2626]'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {req.status}
                              </span>
                            )}
                            {req.occurrenceCount > 1 && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold tabular-nums">
                                تكرر {req.occurrenceCount} مرات
                              </span>
                            )}
                            {batchInfo && (
                              <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-900 border border-sky-200 text-[11px] font-bold tabular-nums">
                                ضمن رسالة واحدة ({batchInfo.index}/{batchInfo.total})
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                            <span>العميل: {req.customerName || 'غير مسجل'}</span>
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
                              تاريخ الإرسال: {new Date(req.createdAt).toLocaleString('ar-EG')}
                            </span>
                          </div>

                          {linkedProduct && (
                            <div className="text-[11px] font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5">
                              <span>مرتبط بالمنتج: {linkedProduct.name}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded ${
                                  isProductPublishedToStorefront(linkedProduct)
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                {isProductPublishedToStorefront(linkedProduct)
                                  ? 'منشور للعملاء'
                                  : 'مسودة مخفية'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Primary Action Buttons: تأكيد (نشر فوري) + تعديل + رفض/واتساب/حذف */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canManageProducts &&
                          req.status !== 'مرفوض' &&
                          (req.status !== 'تمت الإضافة للموقع' ||
                            Boolean(linkedProduct && !isProductPublishedToStorefront(linkedProduct))) && (
                            <button
                              type="button"
                              disabled={busyReqId === req.id}
                              onClick={() => void handleInstantConfirmPublish(req)}
                              title="نشر المنتج فورًا على الموقع للعملاء"
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{busyReqId === req.id ? 'جاري النشر...' : 'تأكيد'}</span>
                            </button>
                          )}

                        {canManageProducts && (
                          <button
                            type="button"
                            onClick={() => openEditModal(req)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>تعديل</span>
                          </button>
                        )}

                        {canManageRequests &&
                          req.status !== 'مرفوض' &&
                          req.status !== 'تمت الإضافة للموقع' && (
                            <button
                              type="button"
                              disabled={busyReqId === req.id}
                              onClick={() =>
                                void handleStatusUpdate(
                                  req,
                                  'مرفوض',
                                  editableReply || 'تم رفض الاقتراح بعد المراجعة.'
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
                            <span>واتساب</span>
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

                    {/* Structured Lossless Customer Details Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 bg-slate-50/80 border border-slate-100 rounded-xl p-3 text-xs">
                      <div>
                        <span className="text-[11px] font-bold text-slate-500 block">
                          الماركة / الشركة المصنعة
                        </span>
                        <span className="font-semibold text-slate-900">
                          {parsed.brandHint || 'غير محددة من العميل — تُستكمل عند التعديل'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-slate-500 block">
                          الحجم والوزن
                        </span>
                        <span className="font-semibold text-slate-900">
                          {parsed.sizeOrWeight || 'غير محدد من العميل'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-slate-500 block">
                          النوع والمواصفات
                        </span>
                        <span className="font-semibold text-slate-900">
                          {parsed.specsHint || 'تُحدّد عند التعديل'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-slate-500 block">
                          حالة الاقتراح
                        </span>
                        <span className="font-semibold text-slate-900">
                          {confirmedPrep ? 'قيد المراجعة (مؤكد — جاهز للتجهيز)' : req.status}
                        </span>
                      </div>

                      {parsed.description && (
                        <div className="sm:col-span-2 lg:col-span-4 pt-1 border-t border-slate-200/70">
                          <span className="text-[11px] font-bold text-slate-500 block mb-0.5">
                            الوصف والتفاصيل التي كتبها العميل
                          </span>
                          <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                            {parsed.description}
                          </p>
                        </div>
                      )}

                      {parsed.customerNotes && (
                        <div className="sm:col-span-2 lg:col-span-4 pt-1 border-t border-slate-200/70">
                          <span className="text-[11px] font-bold text-slate-500 block mb-0.5">
                            ملاحظات العميل
                          </span>
                          <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                            {parsed.customerNotes}
                          </p>
                        </div>
                      )}

                      {!parsed.description && !parsed.customerNotes && parsed.rawNotes && (
                        <div className="sm:col-span-2 lg:col-span-4 pt-1 border-t border-slate-200/70">
                          <span className="text-[11px] font-bold text-slate-500 block mb-0.5">
                            النص الكامل المرسل من العميل
                          </span>
                          <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                            {parsed.rawNotes}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Possible Duplicate Warning */}
                    {similarMatches.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 flex flex-wrap items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                        <span className="font-bold">تنبيه احتمال تكرار في الكتالوج:</span>
                        <span className="flex flex-wrap gap-1.5">
                          {similarMatches.map((m) => (
                            <span
                              key={m.id}
                              className="px-2 py-0.5 rounded bg-white border border-amber-200 font-semibold"
                            >
                              {m.name} ({m.isVisible ? 'منشور' : 'مخفي'})
                            </span>
                          ))}
                        </span>
                      </div>
                    )}

                    {/* Status Selector & Internal Note */}
                    {canManageRequests && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        <select
                          aria-label="تحديث حالة الاقتراح"
                          disabled={busyReqId === req.id}
                          value={req.status}
                          onChange={(e) => {
                            const nextSt = e.target.value as MissingProductStatus;
                            void handleStatusUpdate(req, nextSt, editableReply);
                          }}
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
                          maxLength={560}
                          value={editableReply}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          placeholder="ملاحظة الإدارة (تُحفظ مع حالة الاقتراح ولا تظهر للعميل)"
                          className="flex-1 min-w-[200px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                        />

                        <button
                          type="button"
                          disabled={busyReqId === req.id}
                          onClick={() => void handleStatusUpdate(req, req.status, editableReply)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                        >
                          {busyReqId === req.id ? 'جاري الحفظ...' : 'حفظ الملاحظة'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {hasMoreMissingRequests && (
                <div className="p-3 bg-slate-50 text-center">
                  <button
                    type="button"
                    onClick={loadMoreMissingRequests}
                    className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-[#1D4ED8] cursor-pointer"
                  >
                    تحميل المزيد من الطلبات والاقتراحات (عرض {missingProductRequests.length}+)
                  </button>
                </div>
              )}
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

      {/* In-Page Image Preview Modal */}
      {previewImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="معاينة صورة الاقتراح"
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl p-4 max-w-lg w-full space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 truncate">{previewImage.alt}</span>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                aria-label="إغلاق المعاينة"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewImage.src}
              alt={previewImage.alt}
              className="w-full max-h-[70vh] object-contain rounded-xl bg-slate-50 border border-slate-100"
            />
          </div>
        </div>
      )}

      {/* Integrated Admin Edit & Explicit Publish Modal */}
      {editDraft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تعديل ونشر المنتج من اقتراح العميل"
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={() => !editBusyMode && setEditDraft(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                  تعديل وتجهيز المنتج من اقتراح العميل
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  عدّل بيانات المنتج كما تريد، ثم اضغط «نشر» داخل النموذج لإظهاره للعملاء على الموقع، أو «حفظ كمسودة مخفية» للحفظ بدون نشر.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(editBusyMode)}
                onClick={() => setEditDraft(null)}
                aria-label="إغلاق نموذج التعديل"
                className="w-9 h-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Customer Original Submission Reference */}
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs space-y-1">
                <div className="font-extrabold text-indigo-950">
                  مرجع الاقتراح الأصلي: {editDraft.req.productName}
                </div>
                {editDraft.req.notes && (
                  <div className="text-indigo-900/90 whitespace-pre-wrap">{editDraft.req.notes}</div>
                )}
                {editDraft.req.adminReply && (
                  <div className="text-[11px] text-indigo-800">
                    ملاحظة الإدارة: {stripConfirmedForPrepMarker(editDraft.req.adminReply)}
                  </div>
                )}
              </div>

              {/* Duplicate Warning */}
              {editDraftMatches.length > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
                  <div className="font-extrabold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700" />
                    <span>تحذير: توجد منتجات مطابقة أو مشابهة في الكتالوج</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {editDraftMatches.map((m) => (
                      <span
                        key={m.id}
                        className="px-2 py-0.5 rounded bg-white border border-amber-200 font-semibold"
                      >
                        {m.name} ({m.matchType === 'exact' ? 'تطابق تام' : 'مشابه'} ·{' '}
                        {m.isVisible ? 'منشور' : 'مخفي'})
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">اسم المنتج *</label>
                  <input
                    type="text"
                    maxLength={160}
                    value={editDraft.name}
                    onChange={(e) => setEditDraft((prev) => (prev ? { ...prev, name: e.target.value } : null))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">القسم *</label>
                  <select
                    value={editDraft.categoryId}
                    onChange={(e) =>
                      setEditDraft((prev) => (prev ? { ...prev, categoryId: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">— اختر القسم —</option>
                    {sortedCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">القسم الفرعي</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={editDraft.subCategory}
                    onChange={(e) =>
                      setEditDraft((prev) => (prev ? { ...prev, subCategory: e.target.value } : null))
                    }
                    placeholder="مثال: المنظفات والمساحيق"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الماركة / الشركة المصنعة
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={editDraft.brand}
                    onChange={(e) =>
                      setEditDraft((prev) => (prev ? { ...prev, brand: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الحجم والوزن
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={editDraft.unitOrSize}
                    onChange={(e) =>
                      setEditDraft((prev) => (prev ? { ...prev, unitOrSize: e.target.value } : null))
                    }
                    placeholder="مثال: 3 كيلو / 500 منديل"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">النوع</label>
                  <select
                    value={editDraft.visualKind}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev ? { ...prev, visualKind: e.target.value as ProductVisualKind } : null
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    {(Object.keys(VISUAL_KIND_LABELS) as ProductVisualKind[]).map((k) => (
                      <option key={k} value={k}>
                        {VISUAL_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">حالة التوفر</label>
                  <select
                    value={editDraft.availability}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              availability: e.target.value as 'متوفر' | 'كمية محدودة' | 'غير متوفر',
                            }
                          : null
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="متوفر">متوفر</option>
                    <option value="كمية محدودة">كمية محدودة</option>
                    <option value="غير متوفر">غير متوفر</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    السعر الداخلي (سري للإدارة فقط)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={editDraft.internalPrice}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev ? { ...prev, internalPrice: Math.max(0, Number(e.target.value) || 0) } : null
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الكمية بالمخزون (سري للإدارة فقط)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={editDraft.stockQty}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev ? { ...prev, stockQty: Math.max(0, Math.floor(Number(e.target.value) || 0)) } : null
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الوصف القصير (يظهر للعملاء عند النشر)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={editDraft.shortDescription}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev ? { ...prev, shortDescription: e.target.value } : null
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    تفاصيل ومواصفات إضافية
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1200}
                    value={editDraft.details}
                    onChange={(e) =>
                      setEditDraft((prev) => (prev ? { ...prev, details: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                {isBagOrSackCandidate(editDraft) && (
                  <div className="sm:col-span-2 rounded-lg border border-blue-200 bg-blue-50/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <label className="inline-flex items-center gap-2 font-bold text-blue-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editDraft.requireSizeSelection}
                        onChange={(e) =>
                          setEditDraft((prev) =>
                            prev ? { ...prev, requireSizeSelection: e.target.checked } : null
                          )
                        }
                      />
                      <span>تفعيل اختيار المقاس الإلزامي (للشنط والأكياس)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setEditDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                requireSizeSelection: true,
                                sizeOptions: [...STANDARD_BAG_SIZE_OPTIONS],
                              }
                            : null
                        )
                      }
                      className="px-2.5 py-1 rounded bg-[#1D4ED8] text-white font-bold cursor-pointer"
                    >
                      إضافة مقاسات (صغير / وسط / كبير)
                    </button>
                  </div>
                )}

                {/* Product Image */}
                <div className="sm:col-span-2 rounded-xl border border-dashed border-slate-300 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {editDraft.imageUrl ? (
                      <img
                        src={editDraft.imageUrl}
                        alt={editDraft.name}
                        className="w-14 h-14 rounded-lg object-contain border border-slate-200 bg-slate-50"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400">
                        <ImagePlus className="w-5 h-5" />
                      </div>
                    )}
                    <div className="text-xs">
                      <div className="font-bold text-slate-800">صورة المنتج</div>
                      <div className="text-slate-500">
                        {editDraft.imageUrl
                          ? 'صورة جاهزة — يمكنك استبدالها أو إزالتها.'
                          : 'بدون صورة — ارفع صورة أصلية للمنتج من المعرض.'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {editDraft.imageUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditDraft((prev) => (prev ? { ...prev, imageUrl: undefined } : null))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-red-200 text-[#DC2626] text-xs font-bold cursor-pointer"
                      >
                        إزالة الصورة
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{editUploadingImg ? 'جاري التجهيز...' : 'رفع / تغيير'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={editUploadingImg || Boolean(editBusyMode)}
                        onChange={handleEditImageUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {/* Optional SEO Fields */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    عنوان SEO (اختياري)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={editDraft.seoTitle}
                    onChange={(e) =>
                      setEditDraft((prev) => (prev ? { ...prev, seoTitle: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    النص البديل للصورة Alt (اختياري)
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    value={editDraft.imageAlt}
                    onChange={(e) =>
                      setEditDraft((prev) => (prev ? { ...prev, imageAlt: e.target.value } : null))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              {editError && (
                <div
                  role="alert"
                  className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-bold text-[#DC2626]"
                >
                  {editError}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                disabled={Boolean(editBusyMode)}
                onClick={() => setEditDraft(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                إلغاء
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(editBusyMode) || editUploadingImg}
                  onClick={() => void handleSaveFromModal('draft')}
                  className="px-4 py-2 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {editBusyMode === 'draft' ? 'جاري حفظ المسودة...' : 'حفظ كمسودة مخفية'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(editBusyMode) || editUploadingImg}
                  onClick={() => void handleSaveFromModal('publish')}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{editBusyMode === 'publish' ? 'جاري النشر...' : 'نشر'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
