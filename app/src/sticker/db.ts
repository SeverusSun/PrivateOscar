/**
 * 贴纸工作台的本地持久化：截图原图与工作状态放 IndexedDB，localStorage 只存轻量状态。
 * 一张 4K 截图约 2-6MB，localStorage 的 5MB 配额装不下批量导入的截图。
 */
import type { StickerPoint } from './types'
import type { SegmentResult } from './engine/protocol'
import type { StickerOutline, StickerPng } from '@/lib/sticker/export'

export type StoredShotState = {
  width: number
  height: number
  status: 'queued' | 'encoding' | 'ready' | 'error'
  encodeMs?: number
  error?: string
  points: StickerPoint[]
  mask?: SegmentResult
  segmentMs?: number
  sticker?: StickerPng & { outline: StickerOutline }
  pictureId?: string
  uploaded?: boolean
}

const DB_NAME = 'po-sticker-db'
const DB_VERSION = 1
const SHOT_STORE = 'shots'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(SHOT_STORE)) db.createObjectStore(SHOT_STORE, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开本地贴纸数据库'))
  })
  return dbPromise
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(SHOT_STORE, mode)
    const request = run(tx.objectStore(SHOT_STORE))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('本地贴纸数据库操作失败'))
  })
}

export type StoredShot = {
  id: string
  name: string
  blob: Blob
  addedAt: number
  state?: StoredShotState
}

export function putShot(shot: StoredShot): Promise<IDBValidKey> {
  return withStore('readwrite', (store) => store.put(shot))
}

export function getShot(id: string): Promise<StoredShot | undefined> {
  return withStore<StoredShot | undefined>('readonly', (store) => store.get(id) as IDBRequest<StoredShot | undefined>)
}

export function deleteShot(id: string): Promise<undefined> {
  return withStore<undefined>('readwrite', (store) => store.delete(id) as IDBRequest<undefined>)
}

export function listShots(): Promise<StoredShot[]> {
  return withStore<StoredShot[]>('readonly', (store) => store.getAll() as IDBRequest<StoredShot[]>)
}
