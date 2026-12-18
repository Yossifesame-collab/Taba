import { AddressPlaceType } from '../types/taba';
import { normalizePhoneDigits } from './phone';
import { OutOfStockPreference } from './smartSearch';

export const CUSTOMER_PROFILE_STORAGE_KEY = 'taba_saved_customer_address_v1';

export interface SavedCustomerProfile {
  customerName?: string;
  customerPhone?: string;
  zoneId?: string;
  addressType?: AddressPlaceType;
  streetName?: string;
  buildingNumber?: string;
  floorNumber?: string;
  apartmentNumber?: string;
  landmark?: string;
  locationUrl?: string;
  notes?: string;
  outOfStockPref?: OutOfStockPreference;
  updatedAt?: string;
}

const VALID_ADDRESS_TYPES: ReadonlyArray<AddressPlaceType> = [
  'شقة',
  'منزل عائلة',
  'محل / شركة',
];

const VALID_OOS_PREFS: ReadonlyArray<OutOfStockPreference> = [
  'contact',
  'substitute',
  'cancel_item',
];

function cleanString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

export function sanitizeCustomerProfile(raw: unknown): SavedCustomerProfile {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const addressType = VALID_ADDRESS_TYPES.includes(obj.addressType as AddressPlaceType)
    ? (obj.addressType as AddressPlaceType)
    : undefined;
  const outOfStockPref = VALID_OOS_PREFS.includes(obj.outOfStockPref as OutOfStockPreference)
    ? (obj.outOfStockPref as OutOfStockPreference)
    : undefined;
  const rawPhone = typeof obj.customerPhone === 'string' ? normalizePhoneDigits(obj.customerPhone, true) : '';

  return {
    customerName: cleanString(obj.customerName, 120),
    customerPhone: rawPhone ? rawPhone.slice(0, 20) : undefined,
    zoneId: cleanString(obj.zoneId, 120),
    addressType,
    streetName: cleanString(obj.streetName, 200),
    buildingNumber: cleanString(obj.buildingNumber, 40),
    floorNumber: cleanString(obj.floorNumber, 40),
    apartmentNumber: cleanString(obj.apartmentNumber, 40),
    landmark: cleanString(obj.landmark, 200),
    locationUrl: cleanString(obj.locationUrl, 400),
    notes: cleanString(obj.notes, 600),
    outOfStockPref,
    updatedAt: cleanString(obj.updatedAt, 64),
  };
}

export function hasAnySavedCustomerData(profile: SavedCustomerProfile): boolean {
  return Boolean(
    profile.customerName?.trim() ||
      profile.customerPhone?.trim() ||
      profile.streetName?.trim() ||
      profile.buildingNumber?.trim() ||
      profile.floorNumber?.trim() ||
      profile.apartmentNumber?.trim() ||
      profile.landmark?.trim() ||
      profile.locationUrl?.trim() ||
      profile.notes?.trim()
  );
}

export function loadSavedCustomerProfile(): SavedCustomerProfile {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CUSTOMER_PROFILE_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeCustomerProfile(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveCustomerProfile(patch: Partial<SavedCustomerProfile>): SavedCustomerProfile {
  const existing = loadSavedCustomerProfile();
  const merged: SavedCustomerProfile = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };

  if ('customerPhone' in patch) {
    const normalized = typeof patch.customerPhone === 'string'
      ? normalizePhoneDigits(patch.customerPhone, true)
      : '';
    merged.customerPhone = normalized || undefined;
  }

  const sanitized = sanitizeCustomerProfile(merged);
  if (typeof window !== 'undefined') {
    try {
      if (hasAnySavedCustomerData(sanitized) || sanitized.zoneId || sanitized.outOfStockPref) {
        window.localStorage.setItem(CUSTOMER_PROFILE_STORAGE_KEY, JSON.stringify(sanitized));
      } else {
        window.localStorage.removeItem(CUSTOMER_PROFILE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota/privacy mode errors
    }
  }
  return sanitized;
}

export function clearSavedCustomerProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CUSTOMER_PROFILE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
