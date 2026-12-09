import { readDeskDb, writeDeskDb } from './desk-db'
import { FALLBACK_STORAGE_ROWS } from './storage-fallback'
import {
  asciiOfLength,
  byteLengthOf,
  formatDateTime,
  fnv1aHex,
  groupKeyOf,
  isAscii,
  pad4,
  sha256Hex,
  storageArea,
  todayText,
  type SamplingEvidence,
  type StorageAuditRecord,
  type StorageType,
} from './model'

export interface AuditInput {
  manuscript: string
  key: string
  storageType: StorageType | string
  editor?: string
}

export interface AuditResult {
  ok: boolean
  message: string
  record?: StorageAuditRecord
}

function cloneFallback(): StorageAuditRecord[] {
  return JSON.parse(JSON.stringify(FALLBACK_STORAGE_ROWS)) as StorageAuditRecord[]
}

/**
 * 归一化一条记录：兼容旧版通用工作台形状（只有中文字段、没有 sample 扩展）
 * 以及外部播种的 720 条压测数据。归一化只用于读取展示，不回写 localStorage。
 */
export function normalizeRecord(raw: unknown): StorageAuditRecord {
  const row = (raw ?? {}) as Partial<StorageAuditRecord> & Record<string, unknown>
  const id = Number(row.id) || 0
  const manuscript = String(row['稿件标识'] ?? '未命名稿件')
  const key = String(row['键名列表'] ?? '')
  const dateText = String(row['登记日期'] ?? '')
  const sampledAt =
    String(row.sampledAt ?? '') || (dateText ? new Date(`${dateText}T09:00:00`).toISOString() : new Date(0).toISOString())
  const sampleRaw = (row.sample ?? {}) as Partial<SamplingEvidence>
  const byteLength = Number(sampleRaw.byteLength ?? (Number(row['数据体积']) || 0))
  const recordCode = String(row.recordCode ?? `SA-${pad4(id)}`)
  const groupKey = String(row.groupKey ?? groupKeyOf(manuscript, key))
  const auditResult = String(row.auditResult ?? row['备注'] ?? '导入的存储审计记录，未留存原始采样')
  return {
    ...(row as object),
    id,
    status: String(row.status ?? '待确认'),
    pending: Boolean(row.pending ?? true),
    abnormal: Boolean(row.abnormal ?? false),
    存储类型: String(row['存储类型'] ?? 'localStorage'),
    键名列表: key,
    数据体积: String(row['数据体积'] ?? byteLength),
    稿件标识: manuscript,
    经手编辑: String(row['经手编辑'] ?? '未登记编辑'),
    登记日期: dateText || todayText(),
    备注: String(row['备注'] ?? ''),
    recordCode,
    groupKey,
    auditRound: Number(row.auditRound ?? 1),
    auditResult,
    sampledAt,
    sample: {
      sampleId: String(sampleRaw.sampleId ?? `SMP-${id}`),
      round: Number(sampleRaw.round ?? row.auditRound ?? 1),
      storageType: String(sampleRaw.storageType ?? row['存储类型'] ?? 'localStorage'),
      key: String(sampleRaw.key ?? key),
      byteLength,
      charLength: Number(sampleRaw.charLength ?? byteLength),
      content: String(sampleRaw.content ?? ''),
      asciiOnly: Boolean(sampleRaw.asciiOnly ?? false),
      sampledAt: String(sampleRaw.sampledAt ?? sampledAt),
      readResult: String(sampleRaw.readResult ?? auditResult),
      exists: Boolean(sampleRaw.exists ?? Boolean(key)),
      contentSha256: sampleRaw.contentSha256,
    },
  } as StorageAuditRecord
}

/** 当前全部存储审计记录（按编号升序的原始顺序；视图自行排序/分页）。 */
export function listRecords(): StorageAuditRecord[] {
  const db = readDeskDb()
  const source = Array.isArray(db.storage) ? (db.storage as unknown[]) : cloneFallback()
  return source.map((row) => normalizeRecord(row))
}

export function getRecord(id: number): StorageAuditRecord | undefined {
  return listRecords().find((row) => Number(row.id) === id)
}

export function distinctManuscripts(): string[] {
  return Array.from(new Set(listRecords().map((row) => String(row['稿件标识'] ?? '').trim()).filter(Boolean)))
}

export function distinctKeys(): string[] {
  return Array.from(new Set(listRecords().map((row) => String(row['键名列表'] ?? '').trim()).filter(Boolean)))
}

/** 同一稿件 + 同一键名下的全部采样（按采样时刻、编号升序）。 */
export function groupRecords(manuscript: string, key: string): StorageAuditRecord[] {
  const gk = groupKeyOf(manuscript, key)
  return listRecords()
    .filter((row) => row.groupKey === gk)
    .sort((a, b) => {
      const ta = Date.parse(a.sampledAt || '') || 0
      const tb = Date.parse(b.sampledAt || '') || 0
      return ta - tb || Number(a.id) - Number(b.id)
    })
}

/** 同名键在其它稿件下的独立记录（回查时绝不混入）。 */
export function sameKeyOtherManuscriptRecords(manuscript: string, key: string): StorageAuditRecord[] {
  return listRecords().filter(
    (row) => String(row['键名列表'] ?? '').trim() === key.trim() && String(row['稿件标识'] ?? '').trim() !== manuscript.trim(),
  )
}

/** 把文本真正写入浏览器存储；返回实际写入字节数。 */
export function writeStorageValue(type: string, key: string, content: string): { ok: boolean; bytes: number; message: string } {
  const area = storageArea(type)
  if (!area) return { ok: false, bytes: 0, message: '当前环境没有可用的存储区' }
  const bytes = byteLengthOf(content)
  area.setItem(key, content)
  const verify = area.getItem(key)
  if (verify !== content) {
    return { ok: false, bytes, message: '写入后回读不一致，采样将以实际读取结果为准' }
  }
  return { ok: true, bytes, message: `已写入 ${type} 键「${key}」，实际 ${bytes} 字节` }
}

function nextId(rows: StorageAuditRecord[]): number {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
}

/**
 * 执行一次真实采样审计：从浏览器存储中读取键的当前值，
 * 按实际内容计算体积并留档一条审计记录（含采样时间与原文）。
 */
export async function sampleAndAudit(input: AuditInput): Promise<AuditResult> {
  const manuscript = input.manuscript.trim()
  const key = input.key.trim()
  const storageType = input.storageType || 'localStorage'
  const editor = input.editor?.trim() || '值班编辑'
  if (!manuscript) return { ok: false, message: '请填写稿件标识后再采样' }
  if (!key) return { ok: false, message: '请填写存储键名后再采样' }

  const area = storageArea(storageType)
  const exists = !!area && area.getItem(key) !== null
  const content = area ? area.getItem(key) ?? '' : ''
  const byteLength = byteLengthOf(content)
  const asciiOnly = isAscii(content)
  const sampledAt = new Date().toISOString()
  const sha = await sha256Hex(content)

  const sizeText = `${byteLength} 字节`
  const readResult = exists
    ? `实读成功：${storageType} 键「${key}」存在，实际读取 ${sizeText}（${asciiOnly ? `ASCII ${content.length} 字符` : `UTF-8 ${content.length} 字符`}），内容指纹 ${fnv1aHex(content)}。`
    : `实读结果：${storageType} 键「${key}」不存在，按空内容记录 0 字节。`

  const sample: SamplingEvidence = {
    sampleId: `SMP-${0}`,
    round: 0,
    storageType,
    key,
    byteLength,
    charLength: content.length,
    content,
    asciiOnly,
    sampledAt,
    readResult,
    exists,
    contentSha256: sha,
  }

  // 异步摘要完成后，再基于 localStorage 最新值做同步读改写，避免跨标签覆盖。
  const db = readDeskDb()
  const rows = Array.isArray(db.storage) ? [...(db.storage as StorageAuditRecord[])] : cloneFallback()
  const id = nextId(rows)
  const groupKey = groupKeyOf(manuscript, key)
  const round = rows.filter((row) => row.groupKey === groupKey).length + 1
  sample.sampleId = `SMP-${id}`
  sample.round = round

  const record: StorageAuditRecord = {
    id,
    status: '待确认',
    pending: true,
    abnormal: !exists,
    存储类型: storageType,
    键名列表: key,
    数据体积: String(byteLength),
    稿件标识: manuscript,
    经手编辑: editor,
    登记日期: todayText(),
    备注: `第 ${round} 次采样；${formatDateTime(sampledAt)}`,
    recordCode: `SA-${pad4(id)}`,
    groupKey,
    auditRound: round,
    auditResult: readResult,
    sampledAt,
    sample,
  }

  rows.push(record)
  db.storage = rows
  writeDeskDb(db)
  return {
    ok: true,
    message: `审计记录 ${record.recordCode} 已留档：${manuscript} / ${key} 第 ${round} 次采样，实际 ${byteLength} 字节`,
    record,
  }
}

/** 事件登记后回写采样记录的关联事件编号（不改写采样证据本身）。 */
export function stampLinkedViolation(storageRecordId: number, violationId: number): void {
  const db = readDeskDb()
  const rows = Array.isArray(db.storage) ? (db.storage as StorageAuditRecord[]) : []
  const index = rows.findIndex((row) => Number(row.id) === storageRecordId)
  if (index < 0) return
  rows[index] = { ...rows[index], linkedViolationId: violationId }
  db.storage = rows
  writeDeskDb(db)
}

/** 生成演示用精确 ASCII 内容（供页面快捷填入与自检共用）。 */
export function demoAscii(n: number, prefix?: string): string {
  return asciiOfLength(n, prefix)
}
