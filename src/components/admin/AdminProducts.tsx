import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Edit3, ImagePlus, Palette, Plus, Ruler, Search, Trash2, X } from 'lucide-react';
import { useTaba } from '../../context/TabaContext';
import {
  AvailabilityStatus,
  MissingProductRequest,
  Product,
  ProductColorOption,
  ProductSizeOption,
  ProductVisualKind,
} from '../../types/taba';
import { formatBytes, uploadImageWithFallback } from '../../utils/imageProcessor';
import { buildPrefillProductFormState } from '../../utils/missingProduct';
import {
  countProductsInCategory,
  isValidCategoryId,
  resolveSafeCategoryId,
} from '../../utils/productCategory';
import { ProductVisual } from '../ProductVisual';

interface AdminProductsProps {
  focusedProductId?: string | null;
  prefillMissingRequest?: MissingProductRequest | null;
  onClearPrefillMissing?: () => void;
}

const QUICK_PRODUCT_COLORS: ProductColorOption[] = [
  { name: 'أبيض', hex: '#ffffff' },
  { name: 'أسود', hex: '#000000' },
  { name: 'رمادي', hex: '#6b7280' },
  { name: 'أزرق', hex: '#0b347e' },
  { name: 'أحمر', hex: '#dc2626' },
  { name: 'أخضر', hex: '#15803d' },
  { name: 'بيج', hex: '#d6c6b2' },
];

export const AdminProducts: React.FC<AdminProductsProps> = ({
  focusedProductId,
  prefillMissingRequest,
  onClearPrefillMissing,
}) => {
  const {
    products,
    categories,
    saveProduct,
    deleteProduct,
    addCategory,
    updateCategoryDetails,
    moveCategory,
    deleteCategory,
    updateMissingProductStatus,
  } = useTaba();

  const lastFocusedRef = React.useRef<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [unitOrSize, setUnitOrSize] = useState('');
  const [details, setDetails] = useState('');
  const [categoryId, setCategoryId] = useState(() =>
    resolveSafeCategoryId(
      [...categories].sort((a, b) => a.sortOrder - b.sortOrder)[0]?.id ?? '',
      categories
    )
  );
  const [availability, setAvailability] = useState<AvailabilityStatus>('متوفر');
  const [stockQty, setStockQty] = useState(20);
  const [lowStockThreshold, setLowStockThreshold] = useState(8);
  const [internalPrice, setInternalPrice] = useState(100);
  const [isNew, setIsNew] = useState(true);
  const [isOffer, setIsOffer] = useState(false);
  const [isFeaturedPick, setIsFeaturedPick] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [visualKind, setVisualKind] = useState<ProductVisualKind>('tissue');
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [originalImageUrl, setOriginalImageUrl] = useState<string | undefined>(undefined);
  const [keepOriginalImage, setKeepOriginalImage] = useState(false);
  const [compressionInfo, setCompressionInfo] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [linkedMissingId, setLinkedMissingId] = useState<string | null>(null);

  const [colorOptions, setColorOptions] = useState<ProductColorOption[]>([]);
  const [newColorName, setNewColorName] = useState('');
  const [newColorHex, setNewColorHex] = useState('#0b347e');
  const [sizeOptions, setSizeOptions] = useState<ProductSizeOption[]>([]);
  const [newSizeLabel, setNewSizeLabel] = useState('');
  const [newSizeDelta, setNewSizeDelta] = useState('');
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [uploadingGallery, setUploadingGallery] = useState(false);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryIcon, setNewCategoryIcon] = useState<ProductVisualKind>('personalcare');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [editingCatIcon, setEditingCatIcon] = useState<ProductVisualKind>('tissue');
  const [tableQuery, setTableQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [catFeedback, setCatFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const filteredProducts = useMemo(() => {
    const q = tableQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => {
      const cat = categories.find((c) => c.id === p.categoryId)?.name ?? '';
      return `${p.name} ${cat} ${p.availability}`.toLowerCase().includes(q);
    });
  }, [products, categories, tableQuery]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setShortDescription('');
    setUnitOrSize('');
    setDetails('');
    setCategoryId(sortedCategories[0]?.id ?? '');
    setAvailability('متوفر');
    setStockQty(20);
    setLowStockThreshold(8);
    setInternalPrice(100);
    setIsNew(true);
    setIsOffer(false);
    setIsFeaturedPick(false);
    setIsVisible(true);
    setVisualKind('tissue');
    setImageUrl(undefined);
    setOriginalImageUrl(undefined);
    setKeepOriginalImage(false);
    setCompressionInfo(null);
    setLinkedMissingId(null);
    setColorOptions([]);
    setNewColorName('');
    setNewColorHex('#0b347e');
    setSizeOptions([]);
    setNewSizeLabel('');
    setNewSizeDelta('');
    setGalleryImages([]);
    onClearPrefillMissing?.();
  };

  const loadForEdit = (prod: Product) => {
    setEditingId(prod.id);
    setName(prod.name);
    setShortDescription(prod.shortDescription);
    setUnitOrSize(prod.unitOrSize ?? '');
    setDetails(prod.details ?? '');
    setCategoryId(prod.categoryId);
    setAvailability(prod.availability);
    setStockQty(prod.stockQty);
    setLowStockThreshold(prod.lowStockThreshold);
    setInternalPrice(prod.internalPrice);
    setIsNew(prod.isNew);
    setIsOffer(prod.isOffer);
    setIsFeaturedPick(prod.isFeaturedPick);
    setIsVisible(prod.isVisible);
    setVisualKind(prod.visualKind);
    setImageUrl(prod.imageUrl);
    setOriginalImageUrl(prod.originalImageUrl);
    setKeepOriginalImage(Boolean(prod.originalImageUrl));
    setColorOptions(prod.colorOptions ? [...prod.colorOptions] : []);
    setSizeOptions(prod.sizeOptions ? [...prod.sizeOptions] : []);
    setGalleryImages(prod.galleryImages ? [...prod.galleryImages] : []);
    setLinkedMissingId(null);
    setCompressionInfo(prod.originalImageUrl ? 'تم الاحتفاظ بنسخة أصلية مع النسخة المضغوطة' : null);
    setSaveFeedback(
      isValidCategoryId(prod.categoryId, categories)
        ? null
        : {
            ok: false,
            text: 'تنبيه: هذا المنتج مرتبط بقسم قديم أو محذوف. يرجى اختيار القسم الصحيح ثم الضغط على حفظ.',
          }
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Prevent stale/seed category IDs from persisting if Firestore categories sync or change
  useEffect(() => {
    if (!editingId && categoryId && !isValidCategoryId(categoryId, categories)) {
      setCategoryId('');
      setSaveFeedback({
        ok: false,
        text: 'تم تحديث قائمة الأقسام — يرجى إعادة اختيار القسم الصحيح للمنتج قبل الحفظ.',
      });
    }
  }, [categories, categoryId, editingId]);

  useEffect(() => {
    if (!prefillMissingRequest) return;
    const fresh = buildPrefillProductFormState(prefillMissingRequest, '');
    setEditingId(fresh.editingId);
    setName(fresh.name);
    setShortDescription(fresh.shortDescription);
    setUnitOrSize(fresh.unitOrSize);
    setDetails(fresh.details);
    setCategoryId(fresh.categoryId);
    setAvailability(fresh.availability);
    setStockQty(fresh.stockQty);
    setLowStockThreshold(fresh.lowStockThreshold);
    setInternalPrice(fresh.internalPrice);
    setIsNew(fresh.isNew);
    setIsOffer(fresh.isOffer);
    setIsFeaturedPick(fresh.isFeaturedPick);
    setIsVisible(fresh.isVisible);
    setVisualKind(fresh.visualKind);
    setImageUrl(fresh.imageUrl);
    setOriginalImageUrl(fresh.originalImageUrl);
    setKeepOriginalImage(fresh.keepOriginalImage);
    setCompressionInfo(fresh.compressionInfo);
    setLinkedMissingId(fresh.linkedMissingId);
    setColorOptions([]);
    setNewColorName('');
    setNewColorHex('#0b347e');
    setSizeOptions([]);
    setNewSizeLabel('');
    setNewSizeDelta('');
    setGalleryImages([]);
    setSaveFeedback({
      ok: true,
      text: `تم تفريغ النموذج وتعبئة اسم المنتج من طلب العميل («${prefillMissingRequest.productName}»). لم يتم نشر المنتج تلقائيًا — اختر القسم وأكمل السعر الداخلي وجميع البيانات ثم فعّل «ظاهر للعملاء» عند الجاهزية واضغط إضافة.`,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [prefillMissingRequest]);

  React.useEffect(() => {
    if (!focusedProductId || lastFocusedRef.current === focusedProductId) return;
    const found = products.find((p) => p.id === focusedProductId);
    if (found) {
      lastFocusedRef.current = focusedProductId;
      loadForEdit(found);
      setTableQuery(found.name);
    }
  }, [focusedProductId, products]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    setCompressionInfo('جاري معالجة ورفع الصورة...');
    try {
      const result = await uploadImageWithFallback(file, 'products');
      setImageUrl(result.url);
      setOriginalImageUrl(undefined);

      const targetLabel =
        result.storageMode === 'firebase-storage'
          ? 'مرفوعة على Firebase Storage (متزامنة لجميع الأجهزة)'
          : 'محفوظة بصيغة WebP مدمجة ومضغوطة (<280KB متزامنة لجميع الأجهزة)';

      setCompressionInfo(
        `تم الرفع (${result.format.toUpperCase()}) · ${formatBytes(
          result.compressedBytes
        )} (توفير ${result.savedPercent}%) · ${targetLabel}`
      );
    } catch {
      setCompressionInfo('تعذر معالجة الصورة، يرجى اختيار صورة صالحة');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || savingProduct) return;
    if (!isValidCategoryId(categoryId, categories)) {
      setSaveFeedback({
        ok: false,
        text: 'يرجى اختيار قسم صحيح وموجود للمنتج قبل الحفظ (لا يُسمح بحفظ قسم قديم أو غير مرتبط).',
      });
      return;
    }
    if (internalPrice < 0 || !Number.isFinite(internalPrice)) {
      setSaveFeedback({
        ok: false,
        text: 'يرجى إدخال سعر داخلي صحيح (0 أو أكثر).',
      });
      return;
    }
    const wasEditing = Boolean(editingId);
    const wasVisible = isVisible;
    const savedTitle = name.trim();
    const activeLinkedMissingId = linkedMissingId;

    setSavingProduct(true);
    setSaveFeedback(null);
    try {
      const res = await saveProduct({
        id: editingId ?? undefined,
        name: savedTitle,
        shortDescription: shortDescription.trim(),
        unitOrSize: unitOrSize.trim() || undefined,
        details: details.trim() || undefined,
        colorOptions: colorOptions.length > 0 ? colorOptions : undefined,
        sizeOptions: sizeOptions.length > 0 ? sizeOptions : undefined,
        galleryImages: galleryImages.length > 0 ? galleryImages : undefined,
        categoryId,
        availability,
        stockQty,
        lowStockThreshold,
        internalPrice,
        isNew,
        isOffer,
        isFeaturedPick,
        isVisible,
        visualKind,
        imageUrl,
        originalImageUrl: keepOriginalImage ? originalImageUrl : undefined,
      });

      if (!res.ok) {
        setSaveFeedback({ ok: false, text: res.error ?? 'تعذر حفظ بيانات المنتج.' });
        return;
      }

      if (activeLinkedMissingId) {
        await updateMissingProductStatus(
          activeLinkedMissingId,
          wasVisible ? 'تمت الإضافة للموقع' : 'قيد المراجعة',
          wasVisible
            ? `تمت إضافة المنتج «${savedTitle}» ونشره رسميًا على متجر طابا.`
            : `تم حفظ المنتج «${savedTitle}» كمسودة مخفية عن العملاء — بانتظار المراجعة والنشر اليدوي.`
        );
      }

      resetForm();
      setSaveFeedback({
        ok: true,
        text: wasEditing
          ? `تم تحديث المنتج «${savedTitle}» ومزامنة الصورة والبيانات بنجاح.`
          : wasVisible
          ? `تمت إضافة المنتج «${savedTitle}» ونشره للعملاء بنجاح.`
          : `تم حفظ المنتج «${savedTitle}» كمسودة مخفية عن العملاء (يمكنك إظهاره عند المراجعة).`,
      });
    } finally {
      setSavingProduct(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setCatFeedback(null);
    const res = await addCategory(newCategoryName, newCategoryIcon);
    if (!res.ok) {
      setCatFeedback({ ok: false, text: res.error ?? 'تعذر إضافة القسم.' });
      return;
    }
    setCatFeedback({ ok: true, text: `تمت إضافة القسم «${newCategoryName.trim()}» بنجاح.` });
    setNewCategoryName('');
    setNewCategoryIcon('personalcare');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">إدارة المنتجات والأقسام والمخزون</h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          الأسعار الداخلية تُحفظ للموظفين فقط ولا تظهر للعملاء. الصور تُضغط وتُحوّل تلقائيًا إلى WebP مع خيار الاحتفاظ بالأصل.
        </p>
      </div>

      {/* Categories Manager: Add, Rename, Icon, Reorder, Delete */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">الأقسام الحالية (الاسم والأيقونة والترتيب)</h3>
        <div className="space-y-2">
          {sortedCategories.map((cat, idx) => (
            <div
              key={cat.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
            >
              {editingCatId === cat.id ? (
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={editingCatName}
                    onChange={(e) => setEditingCatName(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <select
                    value={editingCatIcon}
                    onChange={(e) => setEditingCatIcon(e.target.value as ProductVisualKind)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="tissue">أيقونة ورقيات</option>
                    <option value="detergent">أيقونة منظفات</option>
                    <option value="plastic">أيقونة بلاستيك</option>
                    <option value="kitchenware">أيقونة أدوات منزلية</option>
                    <option value="personalcare">أيقونة عناية وإكسسوارات</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await updateCategoryDetails(cat.id, {
                        name: editingCatName,
                        iconKey: editingCatIcon,
                      });
                      if (!res.ok) {
                        setCatFeedback({ ok: false, text: res.error ?? 'تعذر تعديل القسم.' });
                        return;
                      }
                      setCatFeedback({ ok: true, text: 'تم تحديث بيانات القسم بنجاح.' });
                      setEditingCatId(null);
                    }}
                    className="p-1 text-emerald-700 cursor-pointer"
                    aria-label="حفظ تعديل القسم"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCatId(null)}
                    className="p-1 text-slate-500 cursor-pointer"
                    aria-label="إلغاء"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <span className="font-bold">
                  {idx + 1}. {cat.name}
                  <span className="mr-2 text-[11px] font-medium text-slate-500 tabular-nums">
                    ({countProductsInCategory(cat.id, products)} منتج)
                  </span>
                </span>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => moveCategory(cat.id, 'up')}
                  disabled={idx === 0}
                  aria-label="تحريك القسم لأعلى"
                  className="p-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveCategory(cat.id, 'down')}
                  disabled={idx === sortedCategories.length - 1}
                  aria-label="تحريك القسم لأسفل"
                  className="p-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCatId(cat.id);
                    setEditingCatName(cat.name);
                    setEditingCatIcon(cat.iconKey ?? 'personalcare');
                  }}
                  aria-label={`تعديل ${cat.name}`}
                  className="p-1 rounded border border-slate-200 bg-white text-[#1D4ED8] cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                {categories.length > 1 &&
                  (confirmDeleteCatId === cat.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await deleteCategory(cat.id);
                          if (!res.ok) {
                            setCatFeedback({ ok: false, text: res.error ?? 'تعذر حذف القسم.' });
                          } else {
                            setCatFeedback({ ok: true, text: `تم حذف قسم «${cat.name}».` });
                          }
                          setConfirmDeleteCatId(null);
                        }}
                        className="px-2 py-0.5 rounded bg-[#DC2626] text-white text-[11px] font-bold cursor-pointer"
                      >
                        تأكيد
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCatId(null)}
                        className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-slate-600 text-[11px] cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteCatId(cat.id)}
                      aria-label={`حذف قسم ${cat.name}`}
                      className="p-1 rounded border border-slate-200 bg-white text-slate-400 hover:text-[#DC2626] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
        {catFeedback && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
              catFeedback.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-[#DC2626]'
            }`}
          >
            {catFeedback.text}
          </div>
        )}
        <form onSubmit={handleAddCategory} className="flex flex-wrap items-center gap-2 max-w-xl pt-2">
          <input
            type="text"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            placeholder="إضافة قسم جديد..."
            className="flex-1 min-w-[180px] rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
          />
          <select
            value={newCategoryIcon}
            onChange={(e) => setNewCategoryIcon(e.target.value as ProductVisualKind)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
          >
            <option value="tissue">أيقونة ورقيات</option>
            <option value="detergent">أيقونة منظفات</option>
            <option value="plastic">أيقونة بلاستيك</option>
            <option value="kitchenware">أيقونة أدوات منزلية</option>
            <option value="personalcare">أيقونة عناية وإكسسوارات</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>إضافة قسم</span>
          </button>
        </form>
      </div>

      {/* Add / Edit Product Form */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">
            {editingId
              ? 'تعديل المنتج'
              : linkedMissingId
              ? 'إضافة منتج جديد (من اقتراح / طلب عميل)'
              : 'إضافة منتج جديد'}
          </h3>
          {(editingId || linkedMissingId) && (
            <button
              type="button"
              onClick={() => {
                resetForm();
                setSaveFeedback(null);
              }}
              className="text-xs font-semibold text-slate-600 hover:underline cursor-pointer"
            >
              {editingId ? 'إلغاء التعديل' : 'إلغاء وتفريغ النموذج'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1">اسم المنتج *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: مناديل مطبخ فائقة الامتصاص"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">القسم *</label>
            <select
              required
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="">-- اختر القسم المناسب --</option>
              {sortedCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">وصف مختصر</label>
            <input
              type="text"
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              placeholder="وصف واضح ومباشر يظهر تحت الاسم"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              الحجم / النوع / العبوة (اختياري)
            </label>
            <input
              type="text"
              value={unitOrSize}
              onChange={(e) => setUnitOrSize(e.target.value)}
              placeholder="مثال: 2 لتر / عبوة 550 منديل / قطعة واحدة"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            التفاصيل والمواصفات الكاملة للمنتج (تظهر في صفحة المنتج)
          </label>
          <textarea
            rows={2}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="تفاصيل الخامة، الاستخدامات، محتويات العبوة، أو أي ملاحظات تهم المشتري..."
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">حالة التوفر</label>
            <select
              value={availability}
              onChange={(e) => setAvailability(e.target.value as AvailabilityStatus)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="متوفر">متوفر</option>
              <option value="كمية محدودة">كمية محدودة</option>
              <option value="غير متوفر">غير متوفر</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الكمية بالمخزون</label>
            <input
              type="number"
              min={0}
              value={stockQty}
              onChange={(e) => setStockQty(Number(e.target.value) || 0)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">حد تنبيه المخزون</label>
            <input
              type="number"
              min={0}
              value={lowStockThreshold}
              onChange={(e) => setLowStockThreshold(Number(e.target.value) || 0)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              السعر الداخلي (ج.م)
            </label>
            <input
              type="number"
              min={0}
              value={internalPrice}
              onChange={(e) => setInternalPrice(Number(e.target.value) || 0)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums"
            />
          </div>
        </div>

        {/* Image Upload + Auto WebP Compression + Retain Original Option */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-800 hover:border-[#1D4ED8] cursor-pointer">
                <ImagePlus className="w-4 h-4 text-[#1D4ED8]" />
                <span>رفع صورة وضغطها تلقائيًا (WebP)</span>
                <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
              </label>
              {imageUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setImageUrl(undefined);
                    setOriginalImageUrl(undefined);
                    setCompressionInfo(null);
                  }}
                  className="text-xs text-[#DC2626] underline cursor-pointer"
                >
                  حذف الصورة
                </button>
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={keepOriginalImage}
                onChange={(e) => setKeepOriginalImage(e.target.checked)}
              />
              <span>الاحتفاظ بنسخة من الصورة الأصلية عند الحاجة</span>
            </label>

            {compressionInfo && (
              <p className="text-[11px] font-medium text-emerald-700">{compressionInfo}</p>
            )}
            {!imageUrl && (
              <div className="flex items-center gap-2 text-xs text-slate-600 pt-1">
                <span>أو رسم توضيحي مؤقت:</span>
                <select
                  value={visualKind}
                  onChange={(e) => setVisualKind(e.target.value as ProductVisualKind)}
                  className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                >
                  <option value="tissue">ورقيات</option>
                  <option value="detergent">منظفات</option>
                  <option value="plastic">بلاستيك</option>
                  <option value="kitchenware">أدوات منزلية</option>
                  <option value="personalcare">عناية شخصية</option>
                </select>
              </div>
            )}
          </div>

          <div className="w-36 h-28 rounded-lg border border-slate-200 bg-white overflow-hidden">
            <ProductVisual
              visualKind={visualKind}
              imageUrl={imageUrl}
              alt="معاينة الصورة"
              fit="contain"
            />
          </div>
        </div>

        {/* Optional Variants (Colors, Sizes/+price) & Extra Gallery Images */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
          <div className="text-xs font-bold text-slate-800">
            خيارات صفحة المنتج: الألوان والمقاسات والصور الإضافية (اختياري)
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Color Options */}
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Palette className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>الألوان / الأشكال المتاحة ({colorOptions.length})</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_PRODUCT_COLORS.map((preset) => {
                  const alreadyAdded = colorOptions.some(
                    (c) =>
                      c.hex.toLowerCase() === preset.hex.toLowerCase() ||
                      c.name.trim() === preset.name
                  );
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      disabled={alreadyAdded || colorOptions.length >= 12}
                      onClick={() => {
                        if (alreadyAdded || colorOptions.length >= 12) return;
                        setColorOptions((prev) => [...prev, { ...preset }]);
                      }}
                      title={alreadyAdded ? `تمت إضافة ${preset.name}` : `إضافة ${preset.name}`}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                        alreadyAdded
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 cursor-default'
                          : 'border-slate-200 bg-white hover:border-[#1D4ED8] text-slate-700 cursor-pointer'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span>{preset.name}</span>
                      {alreadyAdded && <Check className="w-3 h-3" />}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={newColorHex}
                  onChange={(e) => setNewColorHex(e.target.value)}
                  className="w-9 h-9 rounded border border-slate-200 cursor-pointer shrink-0 p-0.5"
                  aria-label="اختيار درجة اللون"
                />
                <input
                  type="text"
                  value={newColorName}
                  onChange={(e) => setNewColorName(e.target.value)}
                  placeholder="اسم اللون (مثال: أوف وايت، كحلي)"
                  className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newColorName.trim() || colorOptions.length >= 12) return;
                    setColorOptions((prev) => [
                      ...prev,
                      { name: newColorName.trim(), hex: newColorHex },
                    ]);
                    setNewColorName('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  إضافة
                </button>
              </div>
              {colorOptions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {colorOptions.map((col, idx) => (
                    <span
                      key={`${col.name}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full border border-slate-200 bg-slate-50 text-[11px] font-semibold"
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-slate-300"
                        style={{ backgroundColor: col.hex }}
                      />
                      <span>{col.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setColorOptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-slate-400 hover:text-[#DC2626] cursor-pointer"
                        aria-label={`حذف ${col.name}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Size / Volume Options */}
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Ruler className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>المقاسات / الأحجام وفرق السعر ({sizeOptions.length})</span>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  type="text"
                  value={newSizeLabel}
                  onChange={(e) => setNewSizeLabel(e.target.value)}
                  placeholder="مثال: S أو M أو L أو 2 لتر"
                  className="flex-1 min-w-[110px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
                />
                <input
                  type="number"
                  value={newSizeDelta}
                  onChange={(e) => setNewSizeDelta(e.target.value)}
                  placeholder="+ فرق سعر (0)"
                  className="w-24 rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newSizeLabel.trim() || sizeOptions.length >= 12) return;
                    const deltaNum = Number(newSizeDelta);
                    setSizeOptions((prev) => [
                      ...prev,
                      {
                        label: newSizeLabel.trim(),
                        ...(Number.isFinite(deltaNum) && deltaNum !== 0
                          ? { priceDelta: deltaNum }
                          : {}),
                      },
                    ]);
                    setNewSizeLabel('');
                    setNewSizeDelta('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  إضافة
                </button>
              </div>
              {sizeOptions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {sizeOptions.map((sz, idx) => (
                    <span
                      key={`${sz.label}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-bold"
                    >
                      <span>{sz.label}</span>
                      {sz.priceDelta ? (
                        <span className="text-[#1D4ED8] tabular-nums">
                          {sz.priceDelta > 0 ? `+${sz.priceDelta}` : sz.priceDelta}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() =>
                          setSizeOptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-slate-400 hover:text-[#DC2626] cursor-pointer"
                        aria-label={`حذف ${sz.label}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Extra Gallery Images */}
          <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                صور إضافية لمعرض المنتج ({galleryImages.length}/5)
              </span>
              {galleryImages.length < 5 && (
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:border-[#1D4ED8] text-xs font-semibold text-slate-700 cursor-pointer">
                  <ImagePlus className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  <span>{uploadingGallery ? 'جاري الرفع...' : 'إضافة صورة للمعرض'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingGallery}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setUploadingGallery(true);
                      try {
                        const result = await uploadImageWithFallback(file, 'products');
                        setGalleryImages((prev) => [...prev.slice(0, 4), result.url]);
                      } finally {
                        setUploadingGallery(false);
                        e.target.value = '';
                      }
                    }}
                    className="hidden"
                  />
                </label>
              )}
            </div>
            {galleryImages.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {galleryImages.map((img, idx) => (
                  <div
                    key={`gal-${idx}`}
                    className="relative w-16 h-16 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden p-1"
                  >
                    <img
                      src={img}
                      alt={`صورة إضافية ${idx + 1}`}
                      className="w-full h-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setGalleryImages((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="حذف الصورة الإضافية"
                      className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white/90 text-[#DC2626] flex items-center justify-center shadow-xs cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Toggles */}
        <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={isNew} onChange={(e) => setIsNew(e.target.checked)} />
            <span>وسم «جديد»</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={isOffer} onChange={(e) => setIsOffer(e.target.checked)} />
            <span>تفعيل عرض (3 أيام)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isFeaturedPick}
              onChange={(e) => setIsFeaturedPick(e.target.checked)}
            />
            <span>ضمن «ترشيحات طابا»</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isVisible}
              onChange={(e) => setIsVisible(e.target.checked)}
            />
            <span>ظاهر للعملاء</span>
          </label>
        </div>

        {saveFeedback && (
          <div
            className={`text-xs font-semibold rounded-lg p-3 border ${
              saveFeedback.ok
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-red-50 text-[#DC2626] border-red-200'
            }`}
          >
            {saveFeedback.text}
          </div>
        )}

        <button
          type="submit"
          disabled={savingProduct || uploadingImage}
          className="px-6 py-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-sm font-bold cursor-pointer disabled:cursor-not-allowed"
        >
          {savingProduct
            ? 'جاري حفظ ومزامنة المنتج...'
            : uploadingImage
            ? 'جاري معالجة الصورة...'
            : editingId
            ? 'حفظ تعديلات المنتج'
            : 'إضافة المنتج للمعرض'}
        </button>
      </form>

      {/* Products Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-bold text-slate-900">
            قائمة المنتجات ({filteredProducts.length})
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={tableQuery}
              onChange={(e) => setTableQuery(e.target.value)}
              placeholder="بحث في المنتجات..."
              className="w-full rounded-lg border border-slate-200 pr-9 pl-3 py-1.5 text-xs"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm text-right">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="p-3 font-semibold">المنتج</th>
                <th className="p-3 font-semibold">القسم</th>
                <th className="p-3 font-semibold">السعر الداخلي</th>
                <th className="p-3 font-semibold">المخزون</th>
                <th className="p-3 font-semibold">الحالة</th>
                <th className="p-3 font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.map((prod) => (
                <tr key={prod.id} className="hover:bg-slate-50">
                  <td className="p-3 font-semibold text-slate-900">
                    {prod.name}
                    {!prod.isVisible && (
                      <span className="mr-2 text-[11px] text-slate-400">(مخفي)</span>
                    )}
                  </td>
                  <td className="p-3 text-slate-600">
                    {categories.find((c) => c.id === prod.categoryId)?.name ?? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-red-50 border border-red-200 text-[#DC2626] text-[11px] font-bold">
                        قسم غير مرتبط — عدّل القسم
                      </span>
                    )}
                  </td>
                  <td className="p-3 tabular-nums font-semibold text-slate-900">
                    {prod.internalPrice} ج.م
                  </td>
                  <td
                    className={`p-3 tabular-nums font-bold ${
                      prod.stockQty <= prod.lowStockThreshold ? 'text-[#DC2626]' : 'text-slate-700'
                    }`}
                  >
                    {prod.stockQty}
                  </td>
                  <td className="p-3 text-slate-700">{prod.availability}</td>
                  <td className="p-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => loadForEdit(prod)}
                      className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      تعديل
                    </button>
                    {confirmDeleteId === prod.id ? (
                      <>
                        <button
                          type="button"
                          disabled={busyDeleteId === prod.id}
                          onClick={async () => {
                            setBusyDeleteId(prod.id);
                            try {
                              const res = await deleteProduct(prod.id);
                              if (!res.ok) {
                                setSaveFeedback({
                                  ok: false,
                                  text: res.error ?? 'تعذر حذف المنتج حاليًا.',
                                });
                              } else {
                                setSaveFeedback({
                                  ok: true,
                                  text: `تم حذف المنتج «${prod.name}».`,
                                });
                              }
                            } finally {
                              setBusyDeleteId(null);
                              setConfirmDeleteId(null);
                            }
                          }}
                          className="text-xs font-bold text-white bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 px-2 py-0.5 rounded cursor-pointer"
                        >
                          {busyDeleteId === prod.id ? 'جاري...' : 'تأكيد الحذف'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-xs font-semibold text-slate-600 hover:underline cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(prod.id)}
                        className="text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer"
                      >
                        حذف
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
