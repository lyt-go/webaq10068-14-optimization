import { byteLengthOf, fnv1aHex, groupKeyOf, type StorageAuditRecord } from './model'

/**
 * 首次打开且业务库中还没有 storage 数组时的轻量示例记录
 * （对应旧版 seed.ts 里的三条存储审计样例），不引入整包示例数据。
 */
function legacy(id: number, text: string, status: string, pending: boolean, abnormal: boolean, date: string): StorageAuditRecord {
  const manuscript = `存储审计样例${id}`
  const key = `storage-audit-demo-${id}`
  const content = `${text}：本地存储键 ${key} 的演示内容`
  const sampledAt = `${date}T09:0${id}:00.000Z`
  const bytes = byteLengthOf(content)
  return {
    id,
    status,
    pending,
    abnormal,
    存储类型: 'localStorage',
    键名列表: key,
    数据体积: String(bytes),
    稿件标识: manuscript,
    经手编辑: `编辑${id}`,
    登记日期: date,
    备注: text,
    recordCode: `SA-${String(id).padStart(4, '0')}`,
    groupKey: groupKeyOf(manuscript, key),
    auditRound: 1,
    auditResult: `示例记录：${text}（未执行实时读取，体积按留档原文计算 ${bytes} 字节，指纹 ${fnv1aHex(content)}）。`,
    sampledAt,
    sample: {
      sampleId: `SMP-${id}`,
      round: 1,
      storageType: 'localStorage',
      key,
      byteLength: bytes,
      charLength: content.length,
      content,
      asciiOnly: false,
      sampledAt,
      readResult: `示例记录：${text}`,
      exists: true,
    },
  }
}

export const FALLBACK_STORAGE_ROWS: StorageAuditRecord[] = [
  legacy(1, '存储审计样例1', '草稿', true, false, '2026-09-01'),
  legacy(2, '存储审计样例2', '待确认', true, true, '2026-09-02'),
  legacy(3, '存储审计样例3', '已确认', false, false, '2026-09-03'),
]
