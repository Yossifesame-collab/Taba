import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  PackageSearch,
  Pause,
  Play,
  Search,
  ShoppingBag,
  Video,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

interface GuideVideoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartShopping: () => void;
  onOpenTracking: () => void;
  onOpenMissingProduct: () => void;
}

interface GuideLesson {
  id: string;
  title: string;
  durationLabel: string;
  summary: string;
  steps: Array<{
    stepTitle: string;
    caption: string;
    highlightBox: string;
    tip: string;
  }>;
}

const GUIDE_LESSONS: GuideLesson[] = [
  {
    id: 'browse-search',
    title: '1. تصفح الأقسام والبحث عن المنتجات',
    durationLabel: '0:45',
    summary: 'شرح سريع للوصول لأي منتج بالاسم أو القسم ومشاهدة الصور الكاملة والتفاصيل والبدائل.',
    steps: [
      {
        stepTitle: 'اختر القسم المناسب من الشريط الرئيسي',
        caption: 'تصفح أقسام المنظفات والورقيات والبلاستيك والعناية الشخصية، أو اضغط على «عروض خاصة» باللون الأحمر.',
        highlightBox: 'الأقسام ← جميع الأصناف مصنّفة بوضوح مع عدد المنتجات',
        tip: 'يمكنك استخدام زر «عرض الكل» لعرض كل منتجات القسم مرة واحدة.',
      },
      {
        stepTitle: 'استخدم البحث الذكي في أعلى الصفحة',
        caption: 'اكتب اسم المنتج أو النوع في خانة البحث لتظهر لك النتائج الفورية أثناء الكتابة مع حالة التوفر.',
        highlightBox: 'شريط البحث ← نتائج فورية + زر «مش لاقي المنتج؟» لو الصنف غير ظاهر',
        tip: 'لو لم تجد المنتج، اضغط مباشرة على «مش لاقي المنتج؟» لطلبه من المحل.',
      },
      {
        stepTitle: 'افتح صفحة تفاصيل المنتج كاملة',
        caption: 'اضغط على أي كارت لرؤية الصورة كاملة بدون قص (ويمكنك تكبيرها)، مع الحجم، الكمية، والبدائل المشابهة.',
        highlightBox: 'كارت المنتج ← صورة واضحة + بدائل متاحة + تنبيه عند التوفر',
        tip: 'إذا كان المنتج غير متوفر مؤقتًا، يمكنك تسجيل هاتفك ليصلك تنبيه فور توفره.',
      },
    ],
  },
  {
    id: 'cart-checkout',
    title: '2. إضافة السلة وتسجيل الطلب بنجاح',
    durationLabel: '0:55',
    summary: 'خطوات إضافة المنتجات للسلة، إدخال العنوان بوضوح، وتأكيد رقم الطلب.',
    steps: [
      {
        stepTitle: 'أضف الكميات المطلوبة للسلة',
        caption: 'اضغط «أضف للسلة» من أي كارت أو داخل صفحة المنتج وعدّل الكميات بحرية داخل السلة.',
        highlightBox: 'السلة تُحفظ تلقائيًا حتى لو أغلقت الصفحة ورجعت لاحقًا',
        tip: 'يمكنك إدخال كود كوبون خصم داخل السلة إذا كان لديك كوبون سارٍ.',
      },
      {
        stepTitle: 'املأ بيانات التوصيل بسهولة',
        caption: 'اكتب اسمك، رقم الموبايل، واختر المنطقة (مثل القناطر الخيرية والقرى المجاورة) مع تفاصيل العنوان.',
        highlightBox: 'خيار حفظ العنوان ← يوفر عليك كتابة بياناتك في الطلبات القادمة',
        tip: 'يمكنك الضغط على «تحديد موقعي تلقائيًا» لإضافة رابط GPS لدقة توصيل أسرع.',
      },
      {
        stepTitle: 'اضغط تسجيل الطلب واحفظ رقم التتبع',
        caption: 'فور نجاح الإرسال يظهر لك رقم الطلب (مثل TABA-1042) لتتمكن من متابعة أو تعديل طلبك برقم الطلب ورقم الهاتف لاحقًا.',
        highlightBox: 'الدفع عند الاستلام ← بعد مراجعة وتأكيد الفاتورة عبر واتساب أو الهاتف',
        tip: 'لا حاجة للدفع الإلكتروني المسبق — الدفع يكون عند استلام طلبك.',
      },
    ],
  },
  {
    id: 'track-missing',
    title: '3. متابعة الطلب وطلب المنتجات غير الموجودة',
    durationLabel: '0:40',
    summary: 'كيف تتابع حالة طلبك خطوة بخطوة وتستقبل تنبيهات التجهيز والتوصيل.',
    steps: [
      {
        stepTitle: 'متابعة وتعديل طلبك بنفسك',
        caption: 'افتح «متابعة طلب» من أعلى الصفحة أو من قائمة الثلاث شرط لمشاهدة مرحلة التجهيز والتوصيل لحظة بلحظة.',
        highlightBox: 'مراحل الطلب: طلب جديد ← تم التأكيد ← جاري التجهيز ← خرج للتوصيل ← تم التسليم',
        tip: 'تظهر لك نافذة تنبيه أعلى الموقع تلقائيًا إذا تغيرت حالة أي طلب محفوظ لديك.',
      },
      {
        stepTitle: 'الموافقة على البدائل المقترحة أو تعديل الطلب',
        caption: 'إذا اقترحت الإدارة بديلًا لمنتج أو راجعت السعر الإجمالي، يمكنك الموافقة أو التعديل بضغطة واحدة.',
        highlightBox: 'تحكم كامل بالطلب قبل التجهيز والشحن',
        tip: 'تحتفظ خدمة العملاء بحق تأكيد الأسعار قبل خروج المندوب.',
      },
      {
        stepTitle: 'خدمة «مش لاقي المنتج؟»',
        caption: 'إذا بحثت عن منتج ولم تجده على الموقع، ارسل اسمه أو صورته من نافذة «مش لاقي المنتج؟» ليتم توفيره وإضافته.',
        highlightBox: 'أرسل الاسم أو الصورة ← نتواصل معك فور توفره بالمحل',
        tip: 'الكثير من الأصناف متوفر بالفعل داخل المعرض ويتم إضافتها تباعًا بناءً على طلباتكم.',
      },
    ],
  },
];

export const GuideVideoModal: React.FC<GuideVideoModalProps> = ({
  isOpen,
  onClose,
  onStartShopping,
  onOpenTracking,
  onOpenMissingProduct,
}) => {
  const [lessonIdx, setLessonIdx] = useState(0);
  const [stepIdx, setStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  const activeLesson = GUIDE_LESSONS[lessonIdx] ?? GUIDE_LESSONS[0];
  const activeStep = activeLesson.steps[stepIdx] ?? activeLesson.steps[0];

  useEffect(() => {
    if (!isOpen || !isPlaying) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev + 1 < activeLesson.steps.length) return prev + 1;
        return 0;
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isOpen, isPlaying, activeLesson.steps.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  const handleSwitchLesson = (idx: number) => {
    setLessonIdx(idx);
    setStepIdx(0);
    setIsPlaying(true);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="guide-video-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="فيديوهات شرح استخدام موقع طابا"
          onClick={onClose}
        >
          <motion.div
            key="guide-video-card"
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 14 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-4xl bg-white dark:bg-[#121a2f] text-slate-900 dark:text-[#eaf0fd] rounded-2xl border border-slate-200 dark:border-[#29365a] overflow-hidden my-auto max-h-[92vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#29365a] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-[#1c2847] text-[#1554b9] dark:text-blue-300 flex items-center justify-center shrink-0">
                  <Video className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                    شروحات الفيديو التفاعلية لاستخدام موقع طابا
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    دليل سريع ومصور يوضح طريقة التصفح والطلب ومتابعة طلبك خطوة بخطوة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                className="w-9 h-9 rounded-lg border border-slate-200 dark:border-[#29365a] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
              {/* Lesson Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {GUIDE_LESSONS.map((lesson, idx) => (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => handleSwitchLesson(idx)}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                      lessonIdx === idx
                        ? 'border-[#1554b9] bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-[#1554b9]'
                        : 'border-slate-200 dark:border-[#29365a] hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-[#1554b9] dark:text-blue-300">
                      <span>الدرس {idx + 1}</span>
                      <span className="tabular-nums">{lesson.durationLabel}</span>
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white mt-1 line-clamp-1">
                      {lesson.title.replace(/^\d+\.\s*/, '')}
                    </div>
                  </button>
                ))}
              </div>

              {/* Interactive Video Player Stage */}
              <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-[#29365a] bg-gradient-to-br from-[#0b347e] via-[#1554b9] to-[#0a2356] text-white shadow-xl">
                <div className="p-5 sm:p-7 min-h-[250px] flex flex-col justify-between gap-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-3 py-1 rounded-full bg-white/15 text-xs font-bold inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span>
                        الخطوة {stepIdx + 1} من {activeLesson.steps.length}
                      </span>
                    </span>
                    <span className="text-xs text-white/80 font-semibold">{activeLesson.title}</span>
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={`${activeLesson.id}-${stepIdx}`}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.22 }}
                      className="space-y-3"
                    >
                      <h3 className="text-lg sm:text-2xl font-extrabold leading-snug">
                        {activeStep.stepTitle}
                      </h3>
                      <p className="text-xs sm:text-sm text-white/90 leading-relaxed max-w-2xl">
                        {activeStep.caption}
                      </p>
                      <div className="rounded-xl bg-white/12 border border-white/20 px-4 py-3 text-xs sm:text-sm font-bold text-amber-200 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
                        <span>{activeStep.highlightBox}</span>
                      </div>
                      <p className="text-[11px] sm:text-xs text-white/75">
                        💡 نصيحة سريعة: {activeStep.tip}
                      </p>
                    </motion.div>
                  </AnimatePresence>

                  {/* Player Controls Bar */}
                  <div className="pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsPlaying((p) => !p)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white text-[#0b347e] text-xs font-extrabold cursor-pointer hover:bg-slate-100"
                      >
                        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        <span>{isPlaying ? 'إيقاف مؤقت' : 'تشغيل الشرح'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setStepIdx((prev) =>
                            prev === 0 ? activeLesson.steps.length - 1 : prev - 1
                          )
                        }
                        aria-label="الخطوة السابقة"
                        className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setStepIdx((prev) => (prev + 1) % activeLesson.steps.length)
                        }
                        aria-label="الخطوة التالية"
                        className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {activeLesson.steps.map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setStepIdx(idx)}
                          aria-label={`الانتقال للخطوة ${idx + 1}`}
                          className={`h-2 rounded-full transition-all cursor-pointer ${
                            idx === stepIdx ? 'w-6 bg-amber-300' : 'w-2 bg-white/35'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Action shortcuts after learning */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                  {activeLesson.summary}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartShopping();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1554b9] text-white text-xs font-bold cursor-pointer"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>ابدأ التسوق الآن</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenTracking();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#29365a] text-xs font-bold cursor-pointer"
                  >
                    <PackageSearch className="w-3.5 h-3.5 text-[#1554b9]" />
                    <span>متابعة طلب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMissingProduct();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 text-[#d9273e] text-xs font-bold cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>مش لاقي المنتج؟</span>
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
