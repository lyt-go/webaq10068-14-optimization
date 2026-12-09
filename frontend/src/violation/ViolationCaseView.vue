<template>
  <section class="page violation-case-page" data-module="violation">
    <header class="page-head">
      <div>
        <h2>违规事件</h2>
        <p class="page-desc">
          事件与存储采样一一绑定：下一班按正式记录关联的采样复查，证据达到 100 字节方可继续确认；不足 100 字节只保留复查记录，不能按超限事件确认。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" data-testid="goto-storage" to="/storage">存储审计</RouterLink>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <form class="filter-bar" @submit.prevent="applyQuery">
      <label class="filter-item">
        <span>受侵资源</span>
        <input v-model="draft.resource" data-testid="filter-受侵资源" placeholder="按受侵资源检索" />
      </label>
      <label class="filter-item">
        <span>违规类型</span>
        <select v-model="draft.type" data-testid="filter-违规类型">
          <option value="">全部类型</option>
          <option v-for="opt in VIOLATION_TYPE_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.value }}</option>
        </select>
      </label>
      <label class="filter-item">
        <span>发生时刻</span>
        <input v-model="draft.time" data-testid="filter-发生时刻" placeholder="如 2026-12-09" />
      </label>
      <button class="btn primary" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll">
      <table class="data-table case-table">
        <thead>
          <tr>
            <th>事件编号</th>
            <th>受侵资源</th>
            <th>违规类型</th>
            <th>稿件标识</th>
            <th>正式证据</th>
            <th>采样时刻</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in pageRows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
            <td class="nowrap">
              <span class="case-code">{{ row.caseCode }}</span>
              <span class="row-id">#{{ row.id }}</span>
            </td>
            <td class="resource-cell" :title="row['受侵资源']">{{ row['受侵资源'] }}</td>
            <td><code class="type-code">{{ row['违规类型'] }}</code></td>
            <td>{{ row['稿件标识'] ?? '—' }}</td>
            <td class="nowrap">
              <template v-if="row.evidence">
                <span class="size-value" :class="row.evidence.byteLength >= 100 ? 'ok' : 'bad'" data-testid="row-evidence-bytes">
                  {{ row.evidence.byteLength }} B
                </span>
                <span class="threshold-tag">{{ row.evidence.byteLength >= 100 ? '≥100' : '<100' }}</span>
              </template>
              <span v-else class="muted">无采样证据</span>
            </td>
            <td class="nowrap time-cell">{{ row.evidence ? formatDateTime(row.evidence.sampledAt) : row['发生时刻'] }}</td>
            <td><span class="status-pill" :data-status="row.status">{{ row.status }}</span></td>
            <td class="row-actions">
              <button class="link" type="button" :data-testid="`review-${row.id}`" @click="openCase(row.id)">复查 / 详情</button>
            </td>
          </tr>
          <tr v-if="!pageRows.length">
            <td colspan="8" class="empty-state">暂无违规事件；可在存储审计页从一笔采样「登记违规」。</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="pagination" data-testid="case-pagination">
      <span class="page-info" data-testid="case-page-info">第 {{ page }} / {{ totalPages }} 页 · 共 {{ filtered.length }} 条事件</span>
      <div class="page-actions">
        <button class="btn small" type="button" data-testid="case-page-prev" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
        <button class="btn small" type="button" data-testid="case-page-next" :disabled="page >= totalPages" @click="goPage(page + 1)">下一页</button>
      </div>
    </div>

    <!-- 事件复查抽屉/弹窗 -->
    <div v-if="current" class="modal-backdrop" data-testid="case-detail-modal" @click.self="closeCase">
      <div class="modal case-modal" role="dialog" aria-modal="true" :aria-label="`违规事件 ${current.caseCode}`">
        <div class="modal-head">
          <h3>{{ current.caseCode }} <span class="muted">#{{ current.id }} · {{ current.status }}</span></h3>
          <button class="btn ghost small" type="button" data-testid="close-case-detail" @click="closeCase">关闭</button>
        </div>

        <dl class="detail-grid">
          <div><dt>受侵资源</dt><dd data-testid="case-resource">{{ current['受侵资源'] }}</dd></div>
          <div><dt>违规类型</dt><dd><code>{{ current['违规类型'] }}</code></dd></div>
          <div><dt>稿件标识</dt><dd data-testid="case-manuscript">{{ current['稿件标识'] }}</dd></div>
          <div><dt>登记编辑 / 日期</dt><dd>{{ current['经手编辑'] }} · {{ current['登记日期'] }}</dd></div>
          <div><dt>发生时刻</dt><dd>{{ current['发生时刻'] }}</dd></div>
          <div><dt>备注</dt><dd>{{ current['备注'] }}</dd></div>
        </dl>

        <!-- 正式事件关联的那一笔采样（事件自带快照） -->
        <section v-if="current.evidence" class="evidence-section" data-testid="case-evidence">
          <div class="section-title-row">
            <h4>正式记录关联采样（证据快照）</h4>
            <span class="lock-badge" data-testid="evidence-lock">🔒 {{ current.evidence.locked ? '已锁定' : '快照' }} · 阈值 {{ current.evidence.threshold }} B</span>
          </div>
          <div class="evidence-meta">
            <span>审计记录 <strong data-testid="evidence-record-code">{{ current.evidence.recordCode }}</strong></span>
            <span>稿件 <strong data-testid="evidence-manuscript">{{ current.evidence.manuscript }}</strong></span>
            <span>键 <code>{{ current.evidence.key }}</code></span>
            <span>体积 <strong :class="current.evidence.byteLength >= 100 ? 'ok-text' : 'bad-text'" data-testid="evidence-bytes">{{ current.evidence.byteLength }} 字节</strong></span>
            <span>时刻 <strong data-testid="evidence-time">{{ formatDateTime(current.evidence.sampledAt) }}</strong></span>
          </div>
          <pre class="content-pre" data-testid="event-evidence-content">{{ current.evidence.content || '（空内容 / 键不存在）' }}</pre>
          <p class="audit-result" data-testid="evidence-audit-result">{{ current.evidence.auditResult }}</p>
        </section>

        <!-- 下一班复查记录 -->
        <section class="review-section">
          <h4>下一班复查记录</h4>
          <div class="review-list" data-testid="review-list">
            <div v-if="!current.reviews.length" class="review-empty">尚未登记复查记录。</div>
            <article v-for="review in current.reviews" :key="review.id" class="review-item" :data-testid="`review-item-${review.id}`">
              <div class="review-head">
                <strong>{{ review.editor }}</strong>
                <span>{{ formatDateTime(review.at) }}</span>
                <span class="review-verdict" :class="review.passed ? 'pass' : 'fail'" data-testid="review-verdict">
                  证据 {{ review.evidenceBytes }}B / 阈值 {{ review.threshold }}B · {{ review.passed ? '达到，可继续办理' : '未达到，不予超限确认' }}
                </span>
              </div>
              <p class="review-note">{{ review.note }}</p>
            </article>
          </div>

          <div v-if="current.status !== '已确认' && current.status !== '已撤回'" class="review-form">
            <label class="field">
              <span>复查值班编辑</span>
              <input v-model="reviewEditor" data-testid="review-editor" />
            </label>
            <label class="field field-grow">
              <span>复查意见</span>
              <input v-model="reviewNote" data-testid="review-note" placeholder="核对正式证据体积、原文与采样时间后填写" />
            </label>
            <button class="btn" type="button" data-testid="add-review" :disabled="actionBusy" @click="submitReview">登记复查记录</button>
          </div>
        </section>

        <p v-if="actionMessage" class="action-message" :class="actionOk ? 'ok' : 'error'" data-testid="case-action-message">
          {{ actionMessage }}
        </p>

        <!-- 从关联采样回查同稿件同键的原发现与历次重采 -->
        <section v-if="current.evidence" class="trace-section" data-testid="traceback">
          <h4>采样回查：{{ current.evidence.manuscript }} / {{ current.evidence.key }} 的全部采样</h4>
          <p class="trace-hint">按采样时间排列；事件正式采用的一笔带「正式关联」标记，其余采样仍保留给原值班人查阅。</p>
          <div v-for="sib in traceGroup" :key="String(sib.id)" class="trace-card" :data-testid="`trace-row-${sib.id}`">
            <div class="trace-head">
              <strong>{{ sib.recordCode }}</strong>
              <span class="round-tag">第 {{ sib.auditRound }} 次采样</span>
              <span class="size-value" :class="sib.sample.byteLength >= 100 ? 'ok' : 'bad'">{{ sib.sample.byteLength }} B</span>
              <span class="time-cell">{{ formatDateTime(sib.sampledAt) }}</span>
              <span v-if="sib.id === current.evidence.storageRecordId" class="formal-tag" data-testid="formal-linked-tag">★ 正式记录关联</span>
            </div>
            <pre class="content-pre compact" :data-testid="`trace-content-${sib.id}`">{{ sib.sample.content || '（空内容 / 键不存在）' }}</pre>
            <p class="trace-result" :data-testid="`trace-result-${sib.id}`">{{ sib.auditResult }}</p>
          </div>
          <div v-if="otherSameKey.length" class="other-group" data-testid="other-manuscript-records">
            <h5>同名键在其它稿件下的独立记录（不混入本事件）</h5>
            <ul>
              <li v-for="other in otherSameKey" :key="String(other.id)" :data-testid="`other-record-${other.id}`">
                {{ other.recordCode }} · 稿件「{{ other['稿件标识'] }}」· {{ other['数据体积'] }}B · {{ formatDateTime(other.sampledAt) }}
              </li>
            </ul>
          </div>
        </section>

        <div class="modal-actions">
          <button class="btn" type="button" data-testid="withdraw-event" :disabled="actionBusy || current.status === '已确认' || current.status === '已撤回'" @click="submitWithdraw">
            撤回事件
          </button>
          <button
            v-if="current.status !== '已确认' && current.status !== '已撤回'"
            class="btn primary"
            type="button"
            data-testid="confirm-event"
            :disabled="actionBusy || !evidenceMeetsThreshold"
            :title="evidenceMeetsThreshold ? '正式证据达到 100 字节，确认事件' : `正式证据 ${current.evidence?.byteLength ?? 0} 字节，低于 100 字节阈值，不能按超限事件确认`"
            @click="submitConfirm"
          >
            确认违规事件
          </button>
          <span v-if="current.status === '已确认'" class="confirmed-banner" data-testid="confirmed-banner">✓ 事件已确认，证据已锁定；后续审计不会改写</span>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { bindCrossTabSync, subscribeDesk } from '../storage-audit/desk-db'
import { formatDateTime, type StorageAuditRecord, type ViolationCase } from '../storage-audit/model'
import { groupRecords, sameKeyOtherManuscriptRecords } from '../storage-audit/storage-store'
import {
  addReview,
  confirmCase,
  listCases,
  VIOLATION_TYPE_OPTIONS,
  withdrawCase,
} from './violation-store'

const route = useRoute()
const router = useRouter()

const PAGE_SIZE = 20
const tick = ref(0)
let unsubscribe: (() => void) | null = null
let unbindCrossTab: (() => void) | null = null

const draft = ref({ resource: '', type: '', time: '' })
const applied = ref({ resource: '', type: '', time: '' })
const page = ref(1)

const detailId = ref<number | null>(null)
const reviewEditor = ref('下一班值班编辑·陈屹')
const reviewNote = ref('')
const actionMessage = ref('')
const actionOk = ref(true)
const actionBusy = ref(false)

const cases = computed<ViolationCase[]>(() => {
  void tick.value
  return listCases()
})

const filtered = computed<ViolationCase[]>(() => {
  const resourceQ = applied.value.resource.trim().toLowerCase()
  const typeQ = applied.value.type.trim().toLowerCase()
  const timeQ = applied.value.time.trim()
  return cases.value.filter((item) => {
    if (resourceQ && !String(item['受侵资源'] ?? '').toLowerCase().includes(resourceQ)) return false
    if (typeQ && String(item['违规类型'] ?? '').toLowerCase() !== typeQ) return false
    if (timeQ && !String(item['发生时刻'] ?? '').includes(timeQ)) return false
    return true
  })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)))
const pageRows = computed(() => {
  const start = (page.value - 1) * PAGE_SIZE
  return filtered.value.slice(start, start + PAGE_SIZE)
})

const stats = computed(() => {
  const all = cases.value
  return [
    { label: '违规事件总数', value: all.length },
    { label: '待确认', value: all.filter((c) => c.status === '待确认').length },
    { label: '已确认', value: all.filter((c) => c.status === '已确认').length },
    { label: '证据不足 100B', value: all.filter((c) => c.evidence && c.evidence.byteLength < 100 && c.status !== '已撤回').length },
  ]
})

const current = computed<ViolationCase | null>(() => {
  if (detailId.value === null) return null
  return cases.value.find((item) => Number(item.id) === detailId.value) ?? null
})

const evidenceMeetsThreshold = computed(() => !!current.value?.evidence && current.value.evidence.byteLength >= (current.value.evidence.threshold || 100))

const traceGroup = computed<StorageAuditRecord[]>(() => {
  const c = current.value
  if (!c?.evidence) return []
  return groupRecords(c.evidence.manuscript, c.evidence.key)
})

const otherSameKey = computed<StorageAuditRecord[]>(() => {
  const c = current.value
  if (!c?.evidence) return []
  return sameKeyOtherManuscriptRecords(c.evidence.manuscript, c.evidence.key)
})

function applyQuery() {
  applied.value = { ...draft.value }
  page.value = 1
}

function resetFilters() {
  draft.value = { resource: '', type: '', time: '' }
  applied.value = { resource: '', type: '', time: '' }
  page.value = 1
}

function goPage(target: number) {
  page.value = Math.min(Math.max(1, target), totalPages.value)
}

function openCase(id: number) {
  detailId.value = id
  actionMessage.value = ''
  reviewNote.value = ''
  void router.replace({ path: '/violation', query: { case: String(id) } })
}

function closeCase() {
  detailId.value = null
  actionMessage.value = ''
  void router.replace({ path: '/violation' })
}

function showAction(message: string, ok: boolean) {
  actionMessage.value = message
  actionOk.value = ok
}

function submitReview() {
  const id = detailId.value
  if (id === null) return
  actionBusy.value = true
  const result = addReview(id, reviewEditor.value, reviewNote.value)
  actionBusy.value = false
  showAction(result.message, result.ok)
  if (result.ok) reviewNote.value = ''
}

function submitConfirm() {
  const id = detailId.value
  if (id === null) return
  actionBusy.value = true
  const result = confirmCase(id)
  actionBusy.value = false
  showAction(result.message, result.ok)
}

function submitWithdraw() {
  const id = detailId.value
  if (id === null) return
  actionBusy.value = true
  const result = withdrawCase(id)
  actionBusy.value = false
  showAction(result.message, result.ok)
}

function syncFromRoute() {
  const raw = route.query.case
  const id = Number(Array.isArray(raw) ? raw[0] : raw)
  if (Number.isFinite(id) && id > 0) detailId.value = id
}

function installAutomationApi() {
  const api = {
    list: () => listCases(),
    get: (id: number) => listCases().find((c) => Number(c.id) === id),
    addReview: (id: number, note = '自动化复查', editor = '下一班值班编辑·陈屹') => addReview(id, editor, note),
    confirm: (id: number) => confirmCase(id),
    withdraw: (id: number) => withdrawCase(id),
  }
  ;(window as unknown as { __VIOLATION_DESK__?: typeof api }).__VIOLATION_DESK__ = api
}

watch(
  () => route.query.case,
  () => syncFromRoute(),
)

onMounted(() => {
  unsubscribe = subscribeDesk(() => {
    tick.value += 1
  })
  unbindCrossTab = bindCrossTabSync()
  syncFromRoute()
  installAutomationApi()
})

onUnmounted(() => {
  unsubscribe?.()
  unbindCrossTab?.()
  delete (window as unknown as { __VIOLATION_DESK__?: unknown }).__VIOLATION_DESK__
})
</script>

<style scoped>
.case-table .resource-cell { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.case-code { font-weight: 700; color: #173c32; }
.row-id { color: var(--muted); font-size: 12px; margin-left: 4px; }
.type-code { font-size: 11px; background: #eef2f7; border-radius: 4px; padding: 2px 6px; }
.nowrap { white-space: nowrap; }
.size-value { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 700; }
.size-value.ok, .ok-text { color: #176b3a; }
.size-value.bad, .bad-text { color: #b42318; }
.threshold-tag { display: inline-block; margin-left: 6px; font-size: 11px; border-radius: 999px; padding: 1px 7px; background: #eef2f7; color: #475569; }
.time-cell { font-size: 12px; color: #475569; }
.status-pill { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 12px; background: #eef2f7; color: #475569; }
.status-pill[data-status='待确认'] { background: #fdf3e3; color: #9a6700; }
.status-pill[data-status='已确认'] { background: #e4f4e8; color: #176b3a; }
.status-pill[data-status='已撤回'] { background: #fdecec; color: #b42318; }
.pagination { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; font-size: 12px; color: var(--muted); }
.pagination .page-actions { display: flex; gap: 8px; }
.btn.small { min-height: 32px; padding: 4px 10px; font-size: 12px; }
.case-modal { width: min(920px, 100%); }
.modal-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.modal-head h3 { margin: 0; font-size: 18px; }
.muted { color: var(--muted); font-weight: 400; font-size: 13px; }
.detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 18px; margin: 14px 0; }
.detail-grid dt { font-size: 12px; color: var(--muted); }
.detail-grid dd { margin: 2px 0 0; font-size: 13px; word-break: break-all; }
.evidence-section, .review-section, .trace-section { border-top: 1px solid var(--border); padding-top: 14px; margin-top: 14px; }
.section-title-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.section-title-row h4, .review-section h4, .trace-section h4 { margin: 0 0 10px; font-size: 15px; }
.lock-badge { font-size: 12px; color: #176b3a; background: #e4f4e8; border-radius: 999px; padding: 3px 12px; font-weight: 600; }
.evidence-meta { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12px; color: #334155; margin-bottom: 8px; }
.content-pre { background: #101828; color: #d7f5e3; border-radius: 8px; padding: 10px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-all; margin: 0; max-height: 220px; overflow: auto; }
.content-pre.compact { max-height: 110px; padding: 8px 10px; }
.audit-result, .trace-result { font-size: 12px; line-height: 1.7; color: #334155; margin: 8px 0 0; }
.review-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; }
.review-empty { font-size: 13px; color: var(--muted); background: #f8faf8; border: 1px dashed var(--border); border-radius: 8px; padding: 10px 12px; }
.review-item { border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; background: #fafbfc; }
.review-head { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; font-size: 12px; }
.review-verdict { border-radius: 999px; padding: 2px 10px; font-weight: 600; }
.review-verdict.pass { background: #e4f4e8; color: #176b3a; }
.review-verdict.fail { background: #fdecec; color: #b42318; }
.review-note { margin: 6px 0 0; font-size: 13px; line-height: 1.6; }
.review-form { display: grid; grid-template-columns: 200px 1fr auto; gap: 10px; align-items: end; }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.field input { font: inherit; color: #1f2937; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; background: #fff; }
.action-message { font-size: 13px; border-radius: 8px; padding: 8px 12px; margin: 12px 0 0; }
.action-message.ok { background: #e4f4e8; color: #176b3a; }
.action-message.error { background: #fdecec; color: #b42318; }
.trace-hint { font-size: 12px; color: var(--muted); margin: 0 0 10px; }
.trace-card { border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; background: #fafbfc; }
.trace-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12px; margin-bottom: 6px; }
.round-tag { display: inline-block; font-size: 11px; background: #e6ede7; color: #344e40; border-radius: 999px; padding: 1px 8px; }
.formal-tag { display: inline-block; font-size: 11px; font-weight: 700; background: #175849; color: #fff; border-radius: 999px; padding: 1px 10px; }
.other-group { border: 1px dashed #cdb98a; background: #fdf9ef; border-radius: 8px; padding: 10px 12px; }
.other-group h5 { margin: 0 0 6px; font-size: 13px; color: #8a5a00; }
.other-group ul { margin: 0; padding-left: 18px; font-size: 12px; color: #6b5320; line-height: 1.8; }
.modal-actions { display: flex; justify-content: flex-end; align-items: center; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
.confirmed-banner { color: #176b3a; font-size: 13px; font-weight: 600; }
@media (max-width: 860px) {
  .detail-grid { grid-template-columns: 1fr; }
  .review-form { grid-template-columns: 1fr; }
}
</style>
