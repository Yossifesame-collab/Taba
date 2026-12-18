import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ImagePlus,
  MessageCircle,
  PackagePlus,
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
  buildMissingProductNotes,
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

export const MissingProductModal: React.FC<MissingProductModalProps> = ({
  isOpen,
  initialQuery = '',
  initialMode = 'both',
  onClose,
}) => {
  const { submitMissingProductRequest, settings } = useTaba();

  const [mode, setMode] = useState<MissingProductMode>(initialMode);
  const [productName, setProductName] = useState(initialQuery);
  const [description, setDescription] = useState('');
  const [customerName, setCustomerName] = useState(() => loadSavedCustomerProfile().customerName ?? '');
  const [customerPhone, setCustomerPhone] = useState(() => loadSavedCustomerProfile().customerPhone ?? '');
  const [notes, setNotes] = useState('');
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const saved = loadSavedCustomerProfile();
    setMode(initialMode);
    setProductName(initialQuery || '');
    setDescription('');
    setNotes('');
    setImageUrl(undefined);
    setErrorMsg(null);
    setSubmittedSuccess(false);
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

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('يرجى اختيار ملف صورة صالح (JPG / PNG / WebP).');
      e.target.value = '';
      return;
    }
    setUploadingImage(true);
    setErrorMsg(null);
    try {
      const res = await uploadImageWithFallback(file, 'missing_requests');
      setImageUrl(res.url);
    } catch {
      setErrorMsg('تعذر تجهيز الصورة، يمكنك إرسال الطلب بدون صورة أو اختيار صورة أخرى.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const combinedNotesPreview = buildMissingProductNotes(description, notes);
  const rawCombinedLength =
    (description.trim() ? description.trim().length : 0) +
    (notes.trim() ? notes.trim().length : 0) +
    (description.trim() && notes.trim() ? 18 : 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || uploadingImage) return;
    setErrorMsg(null);

    const cleanName = productName.trim();
    if (cleanName.length < MISSING_PRODUCT_LIMITS.nameMin) {
      setErrorMsg('يرجى كتابة اسم المنتج المطلوب بشكل واضح (حرفين على الأقل).');
      return;
    }
    const phoneDigits = normalizePhoneDigits(customerPhone);
    if (mode !== 'suggest_only' && !/^01[0125][0-9]{8}$/.test(phoneDigits)) {
      setErrorMsg('يرجى إدخال رقم هاتف مصري صحيح (11 رقمًا يبدأ بـ 01) لنتواصل معك عند توفر الطلب.');
      return;
    }
    if (phoneDigits && !/^[0-9]{10,15}$/.test(phoneDigits)) {
      setErrorMsg('رقم الهاتف غير صالح، يرجى إدخال رقم صحيح من 10 إلى 15 رقمًا.');
      return;
    }
    if (rawCombinedLength > MISSING_PRODUCT_LIMITS.notesMax) {
      setErrorMsg(
        `الوصف والملاحظات الإضافية أطول من الحد المسموح (${MISSING_PRODUCT_LIMITS.notesMax} حرفًا).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitMissingProductRequest({
        productName: cleanName,
        mode,
        unitOrSize: description.trim().slice(0, MISSING_PRODUCT_LIMITS.unitMax) || undefined,
        customerName: customerName.trim() || undefined,
        customerPhone: phoneDigits || undefined,
        notes: combinedNotesPreview,
        imageUrl,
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
      setSubmittedSuccess(true);
    } catch {
      setErrorMsg('حدث خطأ غير متوقع أثناء الإرسال، يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetAndClose = () => {
    setSubmittedSuccess(false);
    setErrorMsg(null);
    setProductName('');
    setDescription('');
    setNotes('');
    setImageUrl(undefined);
    onClose();
  };

  const modeOptions: Array<{ id: MissingProductMode; title: string; desc: string }> = [
    {
      id: 'order_only',
      title: 'طلب منتج من معرض طابا',
      desc: 'نطلبه لك من المعرض أو نوفره ونبلغك على هاتفك فورًا',
    },
    {
      id: 'suggest_only',
      title: 'اقتراح إضافة منتج للموقع',
      desc: 'اقتراح لمراجعته من الإدارة وإدراجه ضمن الموقع لاحقًا',
    },
    {
      id: 'both',
      title: 'طلب من المعرض + اقتراح للموقع',
      desc: 'نطلبه لك الآن ونراجعه لإضافته للموقع لتسهيل طلبه دائمًا',
    },
  ];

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
                    مش لاقي المنتج اللي بتدور عليه؟
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    اطلبه مباشرة من معرض طابا أو اقترح إضافته على الموقع - ممكن يكون موجودًا بالمحل بالفعل.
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
              {submittedSuccess ? (
                <div className="py-6 text-center space-y-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    تم استلام طلبك بنجاح!
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
                    وصل طلب «{productName}» ({MISSING_PRODUCT_MODE_LABELS[mode]}) إلى فريق إدارة معرض طابا، وسيتم مراجعته والتواصل معك في أقرب وقت.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <a
                      href={buildGeneralWhatsAppUrl(
                        `مرحبًا معرض طابا، أرسلت (${MISSING_PRODUCT_MODE_LABELS[mode]}): ${productName}${description ? ` — ${description}` : ''}. أرجو المتابعة.`,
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
                      اختر نوع الطلب المناسب لك:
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        اسم المنتج *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={MISSING_PRODUCT_LIMITS.nameMax}
                        value={productName}
                        onChange={(e) => setProductName(e.target.value)}
                        placeholder="مثال: برسيل جل 3 لتر أو حافظات طعام زجاج"
                        className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] px-3 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        وصف أو تفاصيل إضافية (اختياري)
                      </label>
                      <input
                        type="text"
                        maxLength={250}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="مثال: الماركة، الحجم 2 لتر، الرائحة أو اللون المفضل..."
                        className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] px-3 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>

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

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        ملاحظات إضافية (اختياري)
                      </label>
                      <span
                        className={`text-[11px] tabular-nums ${
                          rawCombinedLength > MISSING_PRODUCT_LIMITS.notesMax
                            ? 'text-[#DC2626] font-bold'
                            : 'text-slate-400'
                        }`}
                      >
                        {rawCombinedLength}/{MISSING_PRODUCT_LIMITS.notesMax}
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      maxLength={MISSING_PRODUCT_LIMITS.notesMax}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="اكتب الكمية المطلوبة أو أي ملاحظات تساعد فريق معرض طابا..."
                      className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>

                  {/* Optional Product Image Upload */}
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#29365a] p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <ImagePlus className="w-5 h-5 text-[#1554b9] shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-800 dark:text-white">
                          صورة المنتج (اختيارية)
                        </div>
                        <div className="text-[11px] text-slate-500">
                          يساعدنا إرفاق صورة على توفير نفس المنتج المطلوب بدقة
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {imageUrl && (
                        <>
                          <img
                            src={imageUrl}
                            alt="معاينة"
                            className="w-12 h-12 rounded-lg object-contain border border-slate-200 bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => setImageUrl(undefined)}
                            aria-label="إزالة الصورة"
                            className="p-2 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#1a2542] hover:bg-slate-200 text-xs font-bold cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingImage ? 'جاري التحميل...' : imageUrl ? 'تغيير الصورة' : 'رفع صورة'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={uploadingImage || submitting}
                          onChange={handlePhotoUpload}
                          className="hidden"
                        />
                      </label>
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
                    disabled={submitting || uploadingImage}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#1554b9] hover:bg-[#0b347e] disabled:opacity-60 text-white text-sm font-extrabold cursor-pointer transition-colors disabled:cursor-not-allowed"
                  >
                    <PackagePlus className="w-4 h-4" />
                    <span>{submitting ? 'جاري الإرسال...' : 'إرسال الطلب / الاقتراح للمعرض'}</span>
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
