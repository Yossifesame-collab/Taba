import React, { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';

export const MIN_ORDER_ITEM_QTY = 1;
export const MAX_ORDER_ITEM_QTY = 500;

export function normalizeQuantityInput(raw: string | number, fallback = 1): number {
  const arabicDigits = String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\D/g, '');
  if (!arabicDigits) return Math.max(MIN_ORDER_ITEM_QTY, Math.min(MAX_ORDER_ITEM_QTY, Math.floor(fallback) || 1));
  const parsed = Number.parseInt(arabicDigits, 10);
  if (!Number.isFinite(parsed) || parsed < MIN_ORDER_ITEM_QTY) {
    return MIN_ORDER_ITEM_QTY;
  }
  return Math.min(MAX_ORDER_ITEM_QTY, parsed);
}

export function sanitizeOrderQuantity(qty: number): number {
  if (!Number.isFinite(qty)) return MIN_ORDER_ITEM_QTY;
  const rounded = Math.floor(qty);
  if (rounded < MIN_ORDER_ITEM_QTY) return MIN_ORDER_ITEM_QTY;
  return Math.min(MAX_ORDER_ITEM_QTY, rounded);
}

interface QuantityControlProps {
  value: number;
  onChange: (nextQty: number) => void;
  min?: number;
  max?: number;
  allowZeroDecrease?: boolean;
  size?: 'sm' | 'md';
  ariaLabelPrefix?: string;
}

export const QuantityControl: React.FC<QuantityControlProps> = ({
  value,
  onChange,
  min = MIN_ORDER_ITEM_QTY,
  max = MAX_ORDER_ITEM_QTY,
  allowZeroDecrease = false,
  size = 'md',
  ariaLabelPrefix = '',
}) => {
  const [draft, setDraft] = useState<string>(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commitDraft = (raw: string) => {
    const digitsOnly = raw
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/\D/g, '');
    if (!digitsOnly) {
      const safe = Math.max(min, Math.min(max, sanitizeOrderQuantity(value)));
      setDraft(String(safe));
      onChange(safe);
      return;
    }
    const parsed = Number.parseInt(digitsOnly, 10);
    const clamped = !Number.isFinite(parsed) || parsed < min ? min : Math.min(max, parsed);
    setDraft(String(clamped));
    if (clamped !== value) {
      onChange(clamped);
    }
  };

  const handleDecrease = () => {
    if (allowZeroDecrease && value <= 1) {
      onChange(0);
      return;
    }
    const next = Math.max(min, value - 1);
    setDraft(String(next));
    onChange(next);
  };

  const handleIncrease = () => {
    const next = Math.min(max, value + 1);
    setDraft(String(next));
    onChange(next);
  };

  const btnSize = size === 'sm' ? 'w-8 h-8' : 'w-9 h-9';
  const iconSize = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  const inputWidth = size === 'sm' ? 'w-11 text-sm' : 'w-12 text-sm sm:text-base';

  return (
    <div
      className="inline-flex items-center rounded-full border border-slate-200 dark:border-[#29365a] bg-white dark:bg-[#0d1424] px-1 py-0.5 shrink-0 shadow-2xs"
      dir="ltr"
    >
      <button
        type="button"
        onClick={handleDecrease}
        disabled={!allowZeroDecrease && value <= min}
        aria-label={`${ariaLabelPrefix}تقليل الكمية`}
        className={`${btnSize} rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1c2847] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors`}
      >
        <Minus className={iconSize} />
      </button>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={`${ariaLabelPrefix}الكمية`}
        value={draft}
        onChange={(e) => {
          const val = e.target.value
            .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
            .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
            .replace(/[^0-9]/g, '')
            .slice(0, 3);
          setDraft(val);
          if (val) {
            const parsed = Number.parseInt(val, 10);
            if (Number.isFinite(parsed) && parsed >= min) {
              onChange(Math.min(max, parsed));
            }
          }
        }}
        onBlur={() => commitDraft(draft)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitDraft(draft);
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        onFocus={(e) => e.currentTarget.select()}
        className={`${inputWidth} h-8 text-center font-extrabold tabular-nums bg-transparent text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1554b9]/40 rounded-md`}
      />
      <button
        type="button"
        onClick={handleIncrease}
        disabled={value >= max}
        aria-label={`${ariaLabelPrefix}زيادة الكمية`}
        className={`${btnSize} rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1c2847] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors`}
      >
        <Plus className={iconSize} />
      </button>
    </div>
  );
};
