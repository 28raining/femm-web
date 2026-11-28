import type { FemmDocument, PhysicsType } from "./femm/types";

export interface SavedProject {
  id: string;
  name: string;
  physics: PhysicsType;
  updatedAt: number;
  doc: FemmDocument;
}

const DB_NAME = "femm-web-studio";
const DB_VERSION = 1;
const STORE_NAME = "projects";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listSavedProjects(): Promise<SavedProject[]> {
  if (typeof indexedDB === "undefined") return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const list = (req.result as SavedProject[]).sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveProjectToDb(project: SavedProject): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteProjectFromDb(id: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function downloadTextFile(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function detectPhysicsFromFilename(filename: string): {
  physics: PhysicsType;
  isSolution: boolean;
} | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".fem")) return { physics: 0, isSolution: false };
  if (lower.endsWith(".ans")) return { physics: 0, isSolution: true };
  if (lower.endsWith(".fee")) return { physics: 1, isSolution: false };
  if (lower.endsWith(".res")) return { physics: 1, isSolution: true };
  if (lower.endsWith(".feh")) return { physics: 2, isSolution: false };
  if (lower.endsWith(".anh")) return { physics: 2, isSolution: true };
  if (lower.endsWith(".fec")) return { physics: 3, isSolution: false };
  if (lower.endsWith(".anc")) return { physics: 3, isSolution: true };
  return null;
}
