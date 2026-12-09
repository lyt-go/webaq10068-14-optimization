/**
 * 存储审计 —— 采样领域模型与纯函数。
 *
 * 一条「存储审计记录」对应一次对浏览器存储键的真实采样：
 * 体积永远按实际读取到的字符串用 TextEncoder 计算 UTF-8 字节数，
 * 原文、字符数、采样时刻与读取结果一并留档，供违规事件回查。
 */

export const ENTRIES_STORAGE_KEY = 'script-guard-desk:entries'

/** 违规事件继续确认的正式证据体积阈值（字节）。 */
export const OVERSIZE_THRESHOLD_BYTES = 100

export const STORAGE_TYPES = ['localStorage', 'sessionStorage'] as const
export type StorageType = (typeof STORAGE_TYPES)[number]

export const STORAGE_STATUS = ['草稿', '待确认', '已确认', '已撤回'] as const
export type StorageStatus = (typeof STORAGE_STATUS)[number]

export const VIOLATION_STATUS = ['草稿', '待确认', '已确认', '已撤回'] as const
export type ViolationStatus = (typeof VIOLATION_STATUS)[number]

/** 一次采样读到的实际证据（不可变快照的原材料）。 */
export interface SamplingEvidence {
  /** 采样稳定编号，如 SMP-12。 */
  sampleId: string
  /** 同一稿件 + 同一键下的第几轮采样（从 1 开始）。 */
  round: number
  storageType: StorageType | string
  key: string
  /** 实际读取内容的 UTF-8 字节数（ASCII 内容即字符数）。 */
  byteLength: number
  charLength: number
  /** 实际读取到的原文，回查时逐字展示。 */
  content: string
  asciiOnly: boolean
  /** ISO 时间戳（含毫秒），采样时刻。 */
  sampledAt: string
  /** 审计读取结果文案。 */
  readResult: string
  exists: boolean
  contentSha256?: string
}

/** 存储审计记录（localStorage 业务库中 storage 数组的一行）。 */
export interface StorageAuditRecord {
  id: number
  status: StorageStatus | string
  pending: boolean
  abnormal: boolean
  // 与通用工作台一致的中文字段
  存储类型: string
  键名列表: string
  数据体积: string
  稿件标识: string
  经手编辑: string
  登记日期: string
  备注: string
  // 采样扩展
  recordCode: string
  groupKey: string
  auditRound: number
  auditResult: string
  sampledAt: string
  sample: SamplingEvidence
  /** 若该采样已发起违规事件，回写事件编号。 */
  linkedViolationId?: number
  [extra: string]: unknown
}

/** 下一班复查记录。 */
export interface ReviewRecord {
  id: number
  at: string
  editor: string
  note: string
  evidenceBytes: number
  threshold: number
  passed: boolean
}

/** 违规事件上锁定的一笔正式采样证据（事件只登记一次采样）。 */
export interface ViolationEvidence {
  samplingId: string
  storageRecordId: number
  recordCode: string
  groupKey: string
  manuscript: string
  key: string
  storageType: string
  byteLength: number
  charLength: number
  content: string
  sampledAt: string
  auditResult: string
  threshold: number
  locked: boolean
}

/** 违规事件（localStorage 业务库中 violation 数组的一行）。 */
export interface ViolationCase {
  id: number
  status: ViolationStatus | string
  pending: boolean
  abnormal: boolean
  受侵资源: string
  违规类型: string
  发生时刻: string
  稿件标识: string
  经手编辑: string
  登记日期: string
  备注: string
  caseCode: string
  source: 'storage-sampling' | 'manual'
  evidence: ViolationEvidence | null
  reviews: ReviewRecord[]
  createdAt: string
  confirmedAt?: string
  [extra: string]: unknown
}

/** 与本地数据层共用的整库结构；其它模块的数组原样保留。 */
export interface DeskDb {
  storage?: StorageAuditRecord[]
  violation?: ViolationCase[]
  [module: string]: unknown
}

export function byteLengthOf(text: string): number {
  return new TextEncoder().encode(text).length
}

export function isAscii(text: string): boolean {
  // 普通 ASCII：每个码元都在 0..127（BMP 内 ASCII 字符即单码元）。
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 127) return false
  }
  return true
}

/** 生成恰好 n 字节的普通 ASCII 演示内容（可复现、可核对体积）。 */
export function asciiOfLength(n: number, prefix = 'BEILING-TRAIL-SAMPLE'): string {
  const base = `${prefix}-${n}B-`
  if (base.length >= n) {
    // 前缀本身超长时退化为固定字符填充，保证长度严格等于 n。
    return 'A'.repeat(n)
  }
  const padding = '0123456789ABCDEF'
  let out = base
  let i = 0
  while (out.length < n) {
    out += padding[i % padding.length]
    i += 1
  }
  return out.slice(0, n)
}

/** 交叠重采场景：同一稿件同一键的第一次采样内容（120 字节 ASCII）。 */
export const DEMO_CONTENT_120 = asciiOfLength(120, 'BEILING-FIRST-DISCOVERY')
/** 交叠重采场景：另一标签重采时改成的内容（40 字节 ASCII）。 */
export const DEMO_CONTENT_40 = asciiOfLength(40, 'BEILING-RE-SAMPLE')
/** 普通小清单场景使用的小体积内容（低于 100 字节阈值）。 */
export const DEMO_CONTENT_SMALL = asciiOfLength(48, 'ORDINARY-SMALL-LIST')

export const DEMO_MANUSCRIPT_A = '北岭步道图文稿'
export const DEMO_MANUSCRIPT_B = '城南巡线稿'
export const DEMO_KEY_SAME_NAME = 'manuscript.body.draft'

export function groupKeyOf(manuscript: string, key: string): string {
  return `${manuscript.trim()}::${key.trim()}`
}

export function pad4(n: number): string {
  return String(n).padStart(4, '0')
}

/** ISO 时间 → 本地可读 `YYYY-MM-DD HH:mm:ss`。 */
export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (v: number) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function todayText(d = new Date()): string {
  const p = (v: number) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** 轻量 FNV-1a 64 位摘要的 32 位十六进制（内容指纹，非安全用途）。 */
export function fnv1aHex(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export async function sha256Hex(text: string): Promise<string | undefined> {
  try {
    const bytes = new TextEncoder().encode(text)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return undefined
  }
}

export function storageArea(type: string): Storage | null {
  if (typeof window === 'undefined') return null
  return type === 'sessionStorage' ? window.sessionStorage : window.localStorage
}
