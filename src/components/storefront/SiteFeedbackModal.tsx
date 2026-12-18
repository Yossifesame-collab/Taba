import React, { useEffect, useState } from 'react';
import { CheckCircle2, MessageSquareHeart, Send, Star, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTaba } from '../../context/TabaContext';

interface SiteFeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SiteFeedbackModal: React.FC<SiteFeedbackModalProps> = ({ isOpen, onClose }) => {
  const { submitSiteFeedback } = useTaba();
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [rating, setRating] = useState(5);
  const [easeOfUseRating, setEaseOfUseRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await submitSiteFeedback({
        customerName,
        customerPhone,
        rating,
        easeOfUseRating,
        comment,
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? 'تعذر إرسال التقييم حاليًا');
        return;
      }
      setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSubmitted(false);
    setErrorMsg(null);
    setComment('');
    onClose();
  };

  const renderStarPicker = (value: number, onChange: (n: number) => void, label: string) => (
    <div className="space-y-1.5">
      <div className="text-xs font-bold text-slate-700 dark:text-slate-200">{label}</div>
      <div className="flex items-center gap-1.5">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => onChange(star)}
            aria-label={`${star} نجوم`}
            className="p-1 cursor-pointer transition-transform hover:scale-110"
          >
            <Star
              className={`w-6 h-6 ${
                star <= value
                  ? 'text-amber-500 fill-amber-400'
                  : 'text-slate-300 dark:text-slate-600'
              }`}
            />
          </button>
        ))}
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300 mr-2 tabular-nums">
          {value} / 5
        </span>
      </div>
    </div>
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="site-feedback-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="تقييم تجربة الموقع"
          onClick={handleClose}
        >
          <motion.div
            key="site-feedback-card"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-lg bg-white dark:bg-[#121a2f] text-slate-900 dark:text-[#eaf0fd] rounded-2xl border border-slate-200 dark:border-[#29365a] overflow-hidden my-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#29365a] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-[#1c2847] text-[#1554b9] dark:text-blue-300 flex items-center justify-center shrink-0">
                  <MessageSquareHeart className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                    قيّم تجربتك على موقع طابا
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    رأيك وملاحظاتك تساعدنا في تحسين الخدمة وتسهيل طلبك
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="إغلاق"
                className="w-9 h-9 rounded-lg border border-slate-200 dark:border-[#29365a] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6">
              {submitted ? (
                <div className="py-6 text-center space-y-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    شكرًا لمشاركتك رأيك!
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    وصل تقييمك بنجاح إلى إدارة معرض طابا، ونقدّر وقتك وملاحظاتك لتطوير الموقع.
                  </p>
                  <button
                    type="button"
                    onClick={handleClose}
                    className="px-6 py-2.5 rounded-xl bg-[#1554b9] text-white text-sm font-bold cursor-pointer"
                  >
                    العودة للمتجر
                  </button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        الاسم *
                      </label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="مثال: كريم محمد"
                        className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        رقم الهاتف (اختياري)
                      </label>
                      <input
                        type="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="010xxxxxxxx"
                        className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] px-3 py-2 text-sm tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-[#16203a] border border-slate-200 dark:border-[#29365a] p-3.5 space-y-3">
                    {renderStarPicker(rating, setRating, 'التقييم العام لتجربتك في الموقع:')}
                    {renderStarPicker(
                      easeOfUseRating,
                      setEaseOfUseRating,
                      'مدى سهولة التصفح وإتمام الطلب:'
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      ملاحظاتك أو اقتراحاتك لتطوير الموقع *
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="شاركنا رأيك في السرعة، الوضوح، المنتجات أو أي ملاحظة تود إضافتها..."
                      className="w-full rounded-xl border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#16203a] px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>

                  {errorMsg && (
                    <div className="rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs font-bold text-[#DC2626]">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#1554b9] hover:bg-[#0b347e] disabled:opacity-60 text-white text-sm font-extrabold cursor-pointer transition-colors"
                  >
                    <Send className="w-4 h-4" />
                    <span>{submitting ? 'جاري الإرسال...' : 'إرسال التقييم والملاحظات'}</span>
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
