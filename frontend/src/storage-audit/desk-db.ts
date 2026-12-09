/**
 * 与主工作台共用 `script-guard-desk:entries` 这一份 localStorage 业务库，
 * 但存储审计 / 违规事件两个新视图只依赖这里的轻量读写，
 * 不引入整包示例数据与全部领域模块，保证存储页首开 JS 体积。
 *
 * 多标签约定：每次读取都直接解析 localStorage 最新值，
 * 每次写入都是「基于最新磁盘值改一片 → 整库写回」，
 * 避免交叠重采标签与登记标签各自持有的缓存互相覆盖。
 */
import { ENTRIES_STORAGE_KEY, type DeskDb } from './model'

type Listener = () => void

const listeners = new Set<Listener>()
let crossTabBound = false

function parse(raw: string | null): DeskDb {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as DeskDb
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/** 始终读取 localStorage 中的最新整库。 */
export function readDeskDb(): DeskDb {
  if (typeof localStorage === 'undefined') return {}
  return parse(localStorage.getItem(ENTRIES_STORAGE_KEY))
}

export function writeDeskDb(db: DeskDb): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(ENTRIES_STORAGE_KEY, JSON.stringify(db))
  }
  listeners.forEach((fn) => fn())
}

/** 订阅本标签内的写入；返回取消订阅函数。 */
export function subscribeDesk(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * 绑定跨标签同步：另一个标签（例如交叠重采的标签）写入业务库后，
 * 本标签的列表与详情会刷新；登记页持有的是提交时按采样 id 取出的深拷贝，
 * 不会被后续重采改写。
 */
export function bindCrossTabSync(): () => void {
  if (typeof window === 'undefined' || crossTabBound) {
    return () => undefined
  }
  crossTabBound = true
  const handler = (event: StorageEvent) => {
    if (event.key !== ENTRIES_STORAGE_KEY) return
    listeners.forEach((fn) => fn())
  }
  window.addEventListener('storage', handler)
  return () => {
    window.removeEventListener('storage', handler)
    crossTabBound = false
  }
}

/** 供自动化/自检使用：直接替换整库（仅测试或播种场景）。 */
export function replaceDeskDb(db: DeskDb): void {
  writeDeskDb(db)
}

export function deskStorageKey(): string {
  return ENTRIES_STORAGE_KEY
}
