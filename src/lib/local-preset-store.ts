"use client";

import type { UploadedImageValue } from "@/components/ImageUploadField";

export type PresetOutputMode =
  | "subject_and_bg"
  | "subject_only"
  | "background_only";

export interface SavedStudioPresetRecord {
  id: string;
  ownerUserId: string;
  label: string;
  outputMode: PresetOutputMode;
  targetImage: UploadedImageValue | null;
  backgroundImage: UploadedImageValue | null;
  savedAt: string;
}

export interface LocalSavedImageRecord {
  id: string;
  ownerUserId: string;
  assetType: "subject" | "background";
  image: UploadedImageValue;
  savedAt: string;
}

const DB_NAME = "goldstream-private-presets";
const DB_VERSION = 1;
const STORE_ASSETS = "saved_assets";
const STORE_PRESETS = "saved_presets";
const MAX_ASSETS_PER_USER = 12;
const MAX_PRESETS_PER_USER = 8;

function openPresetDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_ASSETS)) {
          const store = db.createObjectStore(STORE_ASSETS, { keyPath: "id" });
          store.createIndex("by_owner", "ownerUserId", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_PRESETS)) {
          const store = db.createObjectStore(STORE_PRESETS, { keyPath: "id" });
          store.createIndex("by_owner", "ownerUserId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function clearLegacyPresetLocalStorage(userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem("goldstream:studio-presets:v1");
    if (userId) {
      window.localStorage.removeItem(`goldstream:studio-presets:${userId}`);
      window.localStorage.removeItem(`goldstream:saved-assets:${userId}`);
    }
  } catch {
    // Ignore storage access failures
  }
}

export async function listUserSavedAssets(
  ownerUserId: string
): Promise<LocalSavedImageRecord[]> {
  if (!ownerUserId) return [];
  const db = await openPresetDb();
  if (!db) return [];
  try {
    const tx = db.transaction(STORE_ASSETS, "readonly");
    const index = tx.objectStore(STORE_ASSETS).index("by_owner");
    const rows = (await requestToPromise(
      index.getAll(ownerUserId)
    )) as LocalSavedImageRecord[];
    return rows
      .filter((r) => r.ownerUserId === ownerUserId)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
      .slice(0, MAX_ASSETS_PER_USER);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function saveUserAsset(
  ownerUserId: string,
  assetType: "subject" | "background",
  image: UploadedImageValue
): Promise<LocalSavedImageRecord[]> {
  if (!ownerUserId) return [];
  const db = await openPresetDb();
  if (!db) return [];
  try {
    const existing = await listUserSavedAssets(ownerUserId);
    const duplicates = existing.filter(
      (item) =>
        item.assetType === assetType && item.image.dataUri === image.dataUri
    );
    const remaining = existing.filter(
      (item) =>
        !(item.assetType === assetType && item.image.dataUri === image.dataUri)
    );
    const overflow = remaining.slice(MAX_ASSETS_PER_USER - 1);

    const record: LocalSavedImageRecord = {
      id: `asset_${assetType}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ownerUserId,
      assetType,
      image,
      savedAt: new Date().toISOString(),
    };

    const tx = db.transaction(STORE_ASSETS, "readwrite");
    const store = tx.objectStore(STORE_ASSETS);
    for (const dup of duplicates) {
      store.delete(dup.id);
    }
    for (const old of overflow) {
      store.delete(old.id);
    }
    store.put(record);
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    return [record, ...remaining].slice(0, MAX_ASSETS_PER_USER);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function deleteUserAsset(
  ownerUserId: string,
  id: string
): Promise<void> {
  if (!ownerUserId || !id) return;
  const db = await openPresetDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_ASSETS, "readwrite");
    const store = tx.objectStore(STORE_ASSETS);
    const row = (await requestToPromise(store.get(id))) as
      | LocalSavedImageRecord
      | undefined;
    if (row && row.ownerUserId === ownerUserId) {
      store.delete(id);
    }
  } catch {
    // Ignore delete failures
  } finally {
    db.close();
  }
}

export async function listUserSavedPresets(
  ownerUserId: string
): Promise<SavedStudioPresetRecord[]> {
  if (!ownerUserId) return [];
  const db = await openPresetDb();
  if (!db) return [];
  try {
    const tx = db.transaction(STORE_PRESETS, "readonly");
    const index = tx.objectStore(STORE_PRESETS).index("by_owner");
    const rows = (await requestToPromise(
      index.getAll(ownerUserId)
    )) as SavedStudioPresetRecord[];
    return rows
      .filter((r) => r.ownerUserId === ownerUserId)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
      .slice(0, MAX_PRESETS_PER_USER);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function saveUserPreset(
  ownerUserId: string,
  preset: Omit<SavedStudioPresetRecord, "ownerUserId">
): Promise<SavedStudioPresetRecord[]> {
  if (!ownerUserId) return [];
  const db = await openPresetDb();
  if (!db) return [];
  try {
    const existing = await listUserSavedPresets(ownerUserId);
    const overflow = existing.slice(MAX_PRESETS_PER_USER - 1);
    const record: SavedStudioPresetRecord = {
      ...preset,
      ownerUserId,
    };

    const tx = db.transaction(STORE_PRESETS, "readwrite");
    const store = tx.objectStore(STORE_PRESETS);
    for (const old of overflow) {
      store.delete(old.id);
    }
    store.put(record);
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    return [record, ...existing].slice(0, MAX_PRESETS_PER_USER);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function deleteUserPreset(
  ownerUserId: string,
  id: string
): Promise<void> {
  if (!ownerUserId || !id) return;
  const db = await openPresetDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_PRESETS, "readwrite");
    const store = tx.objectStore(STORE_PRESETS);
    const row = (await requestToPromise(store.get(id))) as
      | SavedStudioPresetRecord
      | undefined;
    if (row && row.ownerUserId === ownerUserId) {
      store.delete(id);
    }
  } catch {
    // Ignore delete failures
  } finally {
    db.close();
  }
}
