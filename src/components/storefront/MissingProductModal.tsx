import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ImagePlus,
  MessageCircle,
  PackagePlus,
  Plus,
  SearchX,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTaba } from '../../context/TabaContext';
import { MissingProductMode } from '../../types/taba';
import { uploadImageWithFallback } from '../../utils/imageProcessor';
import {
  MISSING_PRODUCT_LIMITS,
  MISSING_PRODUCT_MODE_LABELS,
} from '../../utils/missingProduct';
import { buildGeneralWhatsAppUrl } from '../../utils/whatsapp';
import { normalizePhoneDigits } from '../../utils/phone';
import { loadSavedCustomerProfile, saveCustomerProfile } from '../../utils/customerProfile';

interface MissingProductModalProps {
  isOpen: boolean;
  initialQuery?: string;
  initialMode?: MissingProductMode;
  onClose: () => void;
}

interface DraftSuggestionItem {
  id: string;
  productName: string;
  description: string;
  notes: string;
  imageUrl?: string;
  uploadingImage: boolean;
}

function createEmptyItem(initialName = ''): DraftSuggestionItem {
  return {
    id: `sug-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productName: initialName,
    description: '',
    notes: '',
    imageUrl: undefined,
    uploadingImage: false,
  };
}

export const MissingProductModal: React.FC<MissingProductModalProps> = ({
  isOpen,
  initialQuery = '',
  initialMode = 'both',
  onClose,
}) => {
  const { submitMissingProductRequestsBatch, settings } = useTaba();

  const [mode, setMode] = useState<MissingProductMode>(initialMode);
  const [items, setItems] = useState<DraftSuggestionItem[]>(() => [createEmptyItem(initialQuery)]);
  const [customerName, setCustomerName] = useState(
    () => loadSavedCustomerProfile().customerName ?? ''
  );
  const [customerPhone, setCustomerPhone] = useState(
    () => loadSavedCustomerProfile().customerPhone ?? ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedItems, setSubmittedItems] = useState<Array<{ name: string; desc: string }>>([]);

  const anyUploading = items.some((it) => it.uploadingImage);

  useEffect(() => {
    if (!isOpen) return;
    const saved = loadSavedCustomerProfile();
    setMode(initialMode);
    setItems([createEmptyItem(initialQuery || '')]);
    setErrorMsg(null);
    setSubmittedItems([]);
    if (!customerName && saved.customerName) setCustomerName(saved.customerName);
    if (!customerPhone && saved.customerPhone) setCustomerPhone(saved.customerPhone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialQuery, initialMode]);

  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleResetAndClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  });

  const updateItem = (id: string, patch: Partial<DraftSuggestionItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleAddItem = () => {
    if (items.length >= MISSING_PRODUCT_LIMITS.maxBatchItems) {
      setErrorMsg(
        `الحد الأقصى في الرسالة الواحدة هو ${MISSING_PRODUCT_LIMITS.maxBatchItems} منتجات. أرسل هذه القائمة ثم أضف باقي المنتجات.`
      );
      return;
    }
    setErrorMsg(null);
    setItems((prev) => [...prev, createEmptyItem('')]);
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((it) => it.id !== id)));
    setErrorMsg(null);
  };

  const handlePhotoUpload = async (itemId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('يرجى اختيار ملف صورة صالح (JPG / PNG / WebP).');
      e.target.value = '';
      return;
    }
    updateItem(itemId, { uploadingImage: true });
    setErrorMsg(null);
    try {
      const res = await uploadImageWithFallback(file, 'missing_requests');
      updateItem(itemId, { imageUrl: res.url, uploadingImage: false });
    } catch {
      updateItem(itemId, { uploadingImage: false });
      setErrorMsg('تعذر تجهيز الصورة، يمكنك إرسال المنتج بدون صورة أو اختيار صورة أخرى.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || anyUploading) return;
    setErrorMsg(null);

    const phoneDigits = normalizePhoneDigits(customerPhone);
    if (mode !== 'suggest_only' && !/^01[0125][0-9]{8}$/.test(phoneDigits)) {
      setErrorMsg('يرجى إدخال رقم هاتف مصري صحيح (11 رقمًا يبدأ بـ 01) لنتواصل معك عند توفر الطلب.');
      return;
    }
    if (phoneDigits && !/^[0-9]{10,15}$/.test(phoneDigits)) {
      setErrorMsg('رقم الهاتف غير صالح، يرجى إدخال رقم صحيح من 10 إلى 15 رقمًا.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitMissingProductRequestsBatch({
        mode,
        customerName: customerName.trim() || undefined,
        customerPhone: phoneDigits || undefined,
        items: items.map((it) => ({
          productName: it.productName,
          unitOrSize: it.description.trim().slice(0, MISSING_PRODUCT_LIMITS.unitMax) || undefined,
          description: it.description,
          notes: it.notes,
          imageUrl: it.imageUrl,
        })),
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? 'تعذر إرسال الطلب حاليًا');
        return;
      }
      if (customerName.trim() || phoneDigits) {
        saveCustomerProfile({
          ...(customerName.trim() ? { customerName: customerName.trim() } : {}),
          ...(phoneDigits ? { customerPhone: phoneDigits } : {}),
        });
      }
      setSubmittedItems(
        items.map((it) => ({
          name: it.productName.trim(),
          desc: it.description.trim(),
        }))
      );
    } catch {
      setErrorMsg('حدث خطأ غير متوقع أثناء الإرسال، يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetAndClose = () => {
    setSubmittedItems([]);
    setErrorMsg(null);
    setItems([createEmptyItem('')]);
    onClose();
  };

  const modeOptions: Array<{ id: MissingProductMode; title: string; desc: string }> = [
    {
      id: 'order_only',
      title: 'طلب منتجات من معرض طابا',
      desc: 'نطلبها لك من المعرض أو نوفرها ونبلغك على هاتفك فورًا',
    },
    {
      id: 'suggest_only',
      title: 'اقتراح إضافة منتجات للموقع',
      desc: 'اقتراحات لمراجعتها من الإدارة وإدراجها ضمن الموقع لاحقًا',
    },
    {
      id: 'both',
      title: 'طلب من المعرض + اقتراح للموقع',
      desc: 'نطلبها لك الآن وتراجعها الإدارة لإضافتها للموقع',
    },
  ];

  const submittedSummaryText = submittedItems
    .map((it, idx) => `${idx + 1}. ${it.name}${it.desc ? ` — ${it.desc}` : ''}`)
    .join('\n');

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="missing-prod-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="مش لاقي المنتج اللي بتدور عليه؟"
          onClick={handleResetAndClose}
        >
          <motion.div
            key="missing-prod-card"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-2xl bg-white dark:bg-[#121a2f] text-slate-900 dark:text-[#eaf0fd] rounded-2xl border border-slate-200 dark:border-[#29365a] overflow-hidden my-auto max-h-[92vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#29365a] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-[#1c2847] text-[#1554b9] dark:text-blue-300 flex items-center justify-center shrink-0">
                  <SearchX className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    مش لاقي المنتجات اللي بتدور عليها؟
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    يمكنك اقتراح أو طلب منتج واحد أو عدة منتجات معًا في رسالة واحدة، ولن يُنشر أي منتج قبل مراجعة الإدارة.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleResetAndClose}
                aria-label="إغلاق"
                className="w-9 h-9 rounded-lg border border-slate-200 dark:border-[#29365a] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              {submittedItems.length > 0 ? (
                <div className="py-6 text-center space-y-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    {submittedItems.length === 1
                      ? 'تم استلام طلبك بنجاح!'
                      : `تم استلام ${submittedItems.length} منتجات بنجاح!`}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
                    وصلت قائمتك ({MISSING_PRODUCT_MODE_LABELS[mode]}) إلى فريق إدارة معرض طابا لمراجعة كل منتج بشكل مستقل والتواصل معك في أقرب وقت.
                  </p>
                  <ul className="max-w-md mx-auto rounded-xl border border-slate-200 dark:border-[#29365a] bg-slate-50 dark:bg-[#16203a] p-3.5 text-right space-y-1.5 text-xs sm:text-sm">
                    {submittedItems.map((it, idx) => (
                      <li key={`${it.name}-${idx}`} className="font-semibold text-slate-800 dark:text-slate-100">
                        {idx + 1}. {it.name}
                        {it.desc && (
                          <span className="font-normal text-slate-500 dark:text-slate-400">
                            {' '}
                            — {it.desc}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <a
                      href={buildGeneralWhatsAppUrl(
                        `مرحبًا معرض طابا، أرسلت (${MISSING_PRODUCT_MODE_LABELS[mode]}):\n${submittedSummaryText}\nأرجو المتابعة.`,
                        settings.whatsappNumber,
                        settings.businessHours
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#168b53] hover:bg-[#137445] text-white text-xs sm:text-sm font-bold"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>تأكيد أسرع عبر واتساب</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleResetAndClose}
                      className="px-5 py-2.5 rounded-xl bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold cursor-pointer"
                    >
                      العودة للمتجر
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
                  {/* Mode Selector */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
                      اختر نوع الرسالة المناسب لك:
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {modeOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setMode(opt.id);
                            setErrorMsg(null);
                          }}
                          className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                            mode === opt.id
                              ? 'border-[#1554b9] bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-[#1554b9]'
                              : 'border-slate-200 dark:border-[#29365a] hover:border-slate-300'
                          }`}
                        >
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {opt.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                            {opt.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Multi-Product Items List */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                        المنتجات المقترحة / المطلوبة ({items.length}/{MISSING_PRODUCT_LIMITS.maxBatchItems})
                      </span>
                      <button
                        type="button"
                        onClick={handleAddItem}
                        disabled={items.length >= MISSING_PRODUCT_LIMITS.maxBatchItems || submitting}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-[#1c2847] hover:bg-blue-100 border border-blue-200 dark:border-[#29365a] text-[#1554b9] dark:text-blue-300 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>إضافة منتج آخر</span>
                      </button>
                    </div>

                    {items.map((item, idx) => {
                      const rawCombinedLength =
                        (item.description.trim() ? item.description.trim().length : 0) +
                        (item.notes.trim() ? item.notes.trim().length : 0) +
                        (item.description.trim() && item.notes.trim() ? 18 : 0);
                      const maxVisibleNotes = MISSING_PRODUCT_LIMITS.notesMax - (items.length > 1 ? 40 : 0);
                      return (
                        <div
                          key={item.id}
                          className="rounded-xl border border-slate-200 dark:border-[#29365a] bg-slate-50/70 dark:bg-[#16203a] p-3.5 sm:p-4 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-[#1554b9] dark:text-blue-300">
                              المنتج رقم {idx + 1}
                            </span>
                            {items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(item.id)}
                                aria-label={`حذف المنتج رقم ${idx + 1}`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>حذف</span>
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="sm:col-span-2">
                              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                                اسم المنتج *
                              </label>
                              <input
                                type="text"
                                required
                                maxLength={MISSING_PRODUCT_LIMITS.nameMax}
                                value={item.productName}
                                onChange={(e) =>
                                  updateItem(item.id, { productName: e.target.value })
                                }
                                placeholder="مثال: برسيل جل 3 لتر أو حافظات طعام زجاج"
                                className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                              />
                            </div>

                            <div className="sm:col-span-2">
                              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                                الحجم / الوزن / التفاصيل (اختياري)
                              </label>
                              <input
                                type="text"
                                maxLength={250}
                                value={item.description}
                                onChange={(e) =>
                                  updateItem(item.id, { description: e.target.value })
                                }
                                placeholder="مثال: الماركة، الوزن 2 كيلو أو 3 لتر، الرائحة أو العدد..."
                                className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                              />
                            </div>
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                                ملاحظات إضافية لهذا المنتج (اختياري)
                              </label>
                              <span
                                className={`text-[11px] tabular-nums ${
                                  rawCombinedLength > maxVisibleNotes
                                    ? 'text-[#DC2626] font-bold'
                                    : 'text-slate-400'
                                }`}
                              >
                                {rawCombinedLength}/{maxVisibleNotes}
                              </span>
                            </div>
                            <textarea
                              rows={2}
                              maxLength={maxVisibleNotes}
                              value={item.notes}
                              onChange={(e) => updateItem(item.id, { notes: e.target.value })}
                              placeholder="اكتب الكمية المطلوبة أو أي ملاحظات تساعد فريق معرض طابا..."
                              className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                            />
                          </div>

                          <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#29365a] bg-white/70 dark:bg-[#0d1424]/50 p-2.5 flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2">
                              <ImagePlus className="w-4 h-4 text-[#1554b9] shrink-0" />
                              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                صورة المنتج (اختيارية)
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {item.imageUrl && (
                                <>
                                  <img
                                    src={item.imageUrl}
                                    alt={`معاينة ${item.productName || `منتج ${idx + 1}`}`}
                                    className="w-10 h-10 rounded-lg object-contain border border-slate-200 bg-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => updateItem(item.id, { imageUrl: undefined })}
                                    aria-label="إزالة الصورة"
                                    className="p-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#1a2542] hover:bg-slate-200 text-xs font-bold cursor-pointer">
                                <Upload className="w-3.5 h-3.5" />
                                <span>
                                  {item.uploadingImage
                                    ? 'جاري التحميل...'
                                    : item.imageUrl
                                    ? 'تغيير الصورة'
                                    : 'رفع صورة'}
                                </span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  disabled={item.uploadingImage || submitting}
                                  onChange={(e) => void handlePhotoUpload(item.id, e)}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Customer Info (shared across all items) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        رقم هاتف العميل (واتساب) {mode === 'suggest_only' ? '(اختياري)' : '*'}
                      </label>
                      <input
                        type="tel"
                        required={mode !== 'suggest_only'}
                        inputMode="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="010xxxxxxxx"
                        className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] px-3 py-2.5 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        اسم العميل (اختياري)
                      </label>
                      <input
                        type="text"
                        maxLength={MISSING_PRODUCT_LIMITS.customerNameMax}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="اسمك الكريم"
                        className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] px-3 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>
                  </div>

                  {errorMsg && (
                    <div
                      role="alert"
                      className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs font-bold text-[#DC2626]"
                    >
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || anyUploading}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#1554b9] hover:bg-[#0b347e] disabled:opacity-60 text-white text-sm font-extrabold cursor-pointer transition-colors disabled:cursor-not-allowed"
                  >
                    <PackagePlus className="w-4 h-4" />
                    <span>
                      {submitting
                        ? 'جاري الإرسال...'
                        : items.length === 1
                        ? 'إرسال الطلب / الاقتراح للمعرض'
                        : `إرسال ${items.length} منتجات للمعرض`}
                    </span>
                  </button>
                </form>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
