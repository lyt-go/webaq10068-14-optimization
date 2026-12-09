import { readDeskDb, writeDeskDb } from '../storage-audit/desk-db'
import {
  OVERSIZE_THRESHOLD_BYTES,
  pad4,
  todayText,
  type ReviewRecord,
  type StorageAuditRecord,
  type ViolationCase,
  type ViolationEvidence,
} from '../storage-audit/model'
import { getRecord, stampLinkedViolation } from '../storage-audit/storage-store'

export interface CreateCaseInput {
  storageRecordId: number
  violationType: string
  resource?: string
  editor?: string
  note?: string
  occurredAt?: string
}

export interface CaseActionResult {
  ok: boolean
  message: string
  case?: ViolationCase
}

function listCasesRaw(): ViolationCase[] {
  const db = readDeskDb()
  return Array.isArray(db.violation) ? (db.violation as ViolationCase[]) : []
}

export function listCases(): ViolationCase[] {
  return listCasesRaw().slice().sort((a, b) => Number(b.id) - Number(a.id))
}

export function getCase(id: number): ViolationCase | undefined {
  return listCasesRaw().find((item) => Number(item.id) === id)
}

function nextCaseId(rows: ViolationCase[]): number {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
}

/**
 * 从一笔已定位的采样登记违规事件。
 * 事件只复制这一笔采样的体积与时刻作为正式证据快照——
 * 之后同一稿件的其它重采不会替换它，确认后的审计也不能改写它。
 */
export function createViolationFromSampling(input: CreateCaseInput): CaseActionResult {
  const source: StorageAuditRecord | undefined = getRecord(Number(input.storageRecordId))
  if (!source) {
    return { ok: false, message: '关联的采样审计记录不存在，无法登记违规事件' }
  }
  if (source.linkedViolationId) {
    const existing = getCase(Number(source.linkedViolationId))
    if (existing) {
      return { ok: false, message: `该采样已登记事件 ${existing.caseCode}，一笔采样只登记一次正式事件`, case: existing }
    }
  }

  const db = readDeskDb()
  const rows = Array.isArray(db.violation) ? [...(db.violation as ViolationCase[])] : []
  const id = nextCaseId(rows)
  const now = new Date().toISOString()
  const s = source.sample

  const evidence: ViolationEvidence = {
    samplingId: s.sampleId,
    storageRecordId: Number(source.id),
    recordCode: source.recordCode,
    groupKey: source.groupKey,
    manuscript: String(source['稿件标识'] ?? ''),
    key: String(source['键名列表'] ?? s.key),
    storageType: s.storageType,
    byteLength: s.byteLength,
    charLength: s.charLength,
    content: s.content,
    sampledAt: s.sampledAt,
    auditResult: s.readResult,
    threshold: OVERSIZE_THRESHOLD_BYTES,
    locked: true,
  }

  const resource = input.resource?.trim() || `${evidence.storageType}/${evidence.key}`
  const occurred = input.occurredAt?.trim() || source.sampledAt
  const editor = input.editor?.trim() || String(source['经手编辑'] ?? '值班编辑') || '值班编辑'
  const note = input.note?.trim() || `由 ${source.recordCode}（${evidence.manuscript} / ${evidence.key}）发起，正式证据以该笔采样的实际体积与时刻为准。`

  const record: ViolationCase = {
    id,
    status: '待确认',
    pending: true,
    abnormal: s.byteLength >= OVERSIZE_THRESHOLD_BYTES,
    '受侵资源': resource,
    '违规类型': input.violationType.trim() || 'storage-oversize',
    '发生时刻': occurred.replace('T', ' ').replace('Z', '').slice(0, 19),
    '稿件标识': evidence.manuscript,
    '经手编辑': editor,
    '登记日期': todayText(),
    '备注': note,
    caseCode: `VF-${pad4(id)}`,
    source: 'storage-sampling',
    evidence,
    reviews: [],
    createdAt: now,
  }

  rows.push(record)
  db.violation = rows
  writeDeskDb(db)
  // 回写采样的关联事件（仅关联指针，不动采样证据）。
  stampLinkedViolation(Number(source.id), id)

  return { ok: true, message: `违规事件 ${record.caseCode} 已登记，正式证据锁定为 ${evidence.byteLength} 字节采样（${source.recordCode}）`, case: record }
}

/** 下一班复查：无论是否达到阈值都保留一条复查记录。 */
export function addReview(caseId: number, editor: string, note: string): CaseActionResult {
  const db = readDeskDb()
  const rows = Array.isArray(db.violation) ? [...(db.violation as ViolationCase[])] : []
  const index = rows.findIndex((item) => Number(item.id) === caseId)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${caseId} 的违规事件` }
  const target = rows[index]
  if (target.status === '已确认') {
    return { ok: false, message: '事件已确认，正式证据已锁定，不能再追加复查' }
  }
  if (!target.evidence) {
    return { ok: false, message: '该事件没有关联采样证据，无法按体积阈值复查' }
  }
  const review: ReviewRecord = {
    id: (target.reviews ?? []).reduce((max, r) => Math.max(max, Number(r.id) || 0), 0) + 1,
    at: new Date().toISOString(),
    editor: editor.trim() || '下一班值班编辑',
    note: note.trim() || '按正式采样证据复查',
    evidenceBytes: target.evidence.byteLength,
    threshold: target.evidence.threshold || OVERSIZE_THRESHOLD_BYTES,
    passed: target.evidence.byteLength >= (target.evidence.threshold || OVERSIZE_THRESHOLD_BYTES),
  }
  const updated: ViolationCase = { ...target, reviews: [...(target.reviews ?? []), review] }
  rows[index] = updated
  db.violation = rows
  writeDeskDb(db)
  return {
    ok: true,
    case: updated,
    message: review.passed
      ? `复查记录已留存：正式证据 ${review.evidenceBytes} 字节，达到 ${review.threshold} 字节阈值，可继续确认`
      : `复查记录已留存：正式证据 ${review.evidenceBytes} 字节，低于 ${review.threshold} 字节阈值，不能按超限事件继续确认`,
  }
}

/** 确认事件：硬门禁——正式证据体积必须达到 100 字节；确认后证据不可改写。 */
export function confirmCase(caseId: number): CaseActionResult {
  const db = readDeskDb()
  const rows = Array.isArray(db.violation) ? [...(db.violation as ViolationCase[])] : []
  const index = rows.findIndex((item) => Number(item.id) === caseId)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${caseId} 的违规事件` }
  const target = rows[index]
  if (target.status === '已确认') return { ok: false, message: `事件 ${target.caseCode} 已经确认` }
  if (target.status === '已撤回') return { ok: false, message: '事件已撤回，不能确认' }
  if (!target.evidence) return { ok: false, message: '事件缺少关联采样证据，不能确认' }
  const threshold = target.evidence.threshold || OVERSIZE_THRESHOLD_BYTES
  if (target.evidence.byteLength < threshold) {
    return {
      ok: false,
      message: `正式证据为 ${target.evidence.byteLength} 字节，低于 ${threshold} 字节阈值：已保留复查记录，不能当作超限事件确认`,
    }
  }
  const evidence: ViolationEvidence = { ...target.evidence, locked: true }
  const updated: ViolationCase = {
    ...target,
    status: '已确认',
    pending: false,
    abnormal: true,
    confirmedAt: new Date().toISOString(),
    evidence,
  }
  rows[index] = updated
  db.violation = rows
  writeDeskDb(db)
  return { ok: true, case: updated, message: `事件 ${updated.caseCode} 已确认，正式证据（${evidence.byteLength} 字节）已锁定` }
}

export function withdrawCase(caseId: number): CaseActionResult {
  const db = readDeskDb()
  const rows = Array.isArray(db.violation) ? [...(db.violation as ViolationCase[])] : []
  const index = rows.findIndex((item) => Number(item.id) === caseId)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${caseId} 的违规事件` }
  const target = rows[index]
  if (target.status === '已确认') return { ok: false, message: '已确认事件不能撤回；证据已锁定' }
  const updated: ViolationCase = { ...target, status: '已撤回', pending: false, abnormal: true }
  rows[index] = updated
  db.violation = rows
  writeDeskDb(db)
  return { ok: true, case: updated, message: `事件 ${target.caseCode} 已撤回` }
}

export const VIOLATION_TYPE_OPTIONS = [
  { value: 'storage-oversize', label: 'storage-oversize（存储体积超限）' },
  { value: 'xss', label: 'xss（跨站脚本）' },
  { value: 'inline-script', label: 'inline-script（内联脚本）' },
  { value: 'eval', label: 'eval（动态执行）' },
  { value: 'csp', label: 'csp（CSP 违规）' },
  { value: 'mixed-content', label: 'mixed-content（混合内容）' },
  { value: 'other', label: 'other（其它）' },
] as const
