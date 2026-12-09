<template>
  <section class="page storage-audit-page" data-module="storage">
    <header class="page-head">
      <div>
        <h2>存储审计</h2>
        <p class="page-desc">
          按键名包含检索，并按稿件与审计记录定位到一次真实采样；每笔采样保留实际读取体积、原文与采样时间，可直接发起违规事件登记。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" data-testid="goto-violation-list" to="/violation">违规事件列表</RouterLink>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <!-- 本机存储采样台：内容写入后由审计动作从存储中实读 -->
    <section class="console-card" data-testid="sampling-console" aria-label="本机存储采样台">
      <div class="console-head">
        <h3>本机存储采样台</h3>
        <span class="console-hint">体积由实际读取的内容按 UTF-8 计算（ASCII 即字符数）</span>
      </div>
      <div class="console-grid">
        <label class="field">
          <span>存储类型</span>
          <select v-model="consoleForm.storageType" data-testid="console-storage-type">
            <option v-for="t in STORAGE_TYPES" :key="t" :value="t">{{ t }}</option>
          </select>
        </label>
        <label class="field field-grow">
          <span>稿件标识</span>
          <input
            v-model="consoleForm.manuscript"
            data-testid="console-manuscript"
            list="manuscript-options"
            placeholder="例如：北岭步道图文稿"
          />
        </label>
        <label class="field field-grow">
          <span>存储键名</span>
          <input v-model="consoleForm.key" data-testid="console-key" placeholder="例如：manuscript.body.draft" />
        </label>
        <label class="field field-content">
          <span>待写入内容（采样以存储实际值为准）</span>
          <textarea
            v-model="consoleForm.content"
            data-testid="console-content"
            rows="3"
            placeholder="输入要写入该存储键的内容；可使用下方精确字节样例"
          ></textarea>
          <span class="byte-meter" data-testid="console-bytes">当前文本 {{ consoleBytes }} 字节</span>
        </label>
      </div>
      <div class="console-toolbar">
        <div class="fill-group">
          <button class="btn small" type="button" data-testid="fill-120" @click="fillDemo(120)">填入 120 字节 ASCII</button>
          <button class="btn small" type="button" data-testid="fill-40" @click="fillDemo(40)">填入 40 字节 ASCII</button>
          <button class="btn small" type="button" data-testid="fill-small" @click="fillDemo(48)">填入 48 字节（小清单）</button>
        </div>
        <div class="action-group">
          <button class="btn" type="button" data-testid="write-content" :disabled="busy" @click="doWrite">写入存储</button>
          <button class="btn" type="button" data-testid="run-audit" :disabled="busy" @click="doAudit()">采样并审计</button>
          <button class="btn primary" type="button" data-testid="write-and-audit" :disabled="busy" @click="doWriteAndAudit">
            写入并采样审计
          </button>
        </div>
      </div>
      <p v-if="consoleMessage" class="console-message" :class="{ error: consoleError }" data-testid="console-message">
        {{ consoleMessage }}
      </p>
    </section>

    <!-- 检索定位：保留键名包含查询，新增稿件与审计记录定位 -->
    <form class="filter-bar locate-bar" data-testid="locate-form" @submit.prevent="applyQuery">
      <label class="filter-item">
        <span>键名包含</span>
        <input v-model="draft.key" data-testid="filter-键名列表" placeholder="按键名包含检索" />
      </label>
      <label class="filter-item">
        <span>稿件</span>
        <input v-model="draft.manuscript" data-testid="filter-稿件标识" list="manuscript-options" placeholder="按稿件标识定位" />
        <datalist id="manuscript-options">
          <option v-for="name in manuscriptOptions" :key="name" :value="name"></option>
        </datalist>
      </label>
      <label class="filter-item">
        <span>审计记录</span>
        <input
          v-model="draft.record"
          data-testid="filter-审计记录"
          list="record-options"
          placeholder="记录号 SA-xxxx 或编号"
        />
        <datalist id="record-options">
          <option v-for="r in records" :key="r.id" :value="r.recordCode">
            {{ r.recordCode }} #{{ r.id }}｜{{ r['稿件标识'] }}｜{{ r['键名列表'] }}｜{{ r['数据体积'] }}B
          </option>
        </datalist>
      </label>
      <button class="btn primary" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <p class="locate-summary" data-testid="locate-summary">
      命中 <strong>{{ filtered.length }}</strong> 笔采样
      <template v-if="applied.key">；键名包含「{{ applied.key }}」</template>
      <template v-if="applied.manuscript">；稿件「{{ applied.manuscript }}」</template>
      <template v-if="applied.record">；审计记录「{{ applied.record }}」</template>
    </p>

    <div class="table-scroll">
      <table class="data-table sampling-table">
        <thead>
          <tr>
            <th>审计记录</th>
            <th>稿件标识</th>
            <th>存储类型</th>
            <th>键名</th>
            <th>实际体积</th>
            <th>采样时间</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in pageRows"
            :key="String(row.id)"
            :data-testid="`row-${row.id}`"
            :data-record-id="String(row.id)"
            :data-status="String(row.status)"
          >
            <td class="nowrap">
              <span class="record-code">{{ row.recordCode }}</span>
              <span class="row-id">#{{ row.id }}</span>
              <em v-if="row.auditRound > 1" class="round-tag">第{{ row.auditRound }}采</em>
            </td>
            <td>{{ row['稿件标识'] ?? '—' }}</td>
            <td>{{ row['存储类型'] ?? '—' }}</td>
            <td class="key-cell" :title="row['键名列表']">{{ row['键名列表'] ?? '—' }}</td>
            <td class="nowrap">
              <span class="size-value" :class="{ over: Number(row['数据体积']) >= 100 }">{{ row['数据体积'] }} B</span>
            </td>
            <td class="nowrap time-cell" :title="row.sampledAt">{{ formatDateTime(row.sampledAt) }}</td>
            <td><span class="status-pill" :data-status="row.status">{{ row.status }}</span></td>
            <td class="row-actions">
              <button class="link" type="button" :data-testid="`view-sampling-${row.id}`" @click="openDetail(row.id)">查看采样</button>
              <button class="link primary-link" type="button" :data-testid="`register-violation-${row.id}`" @click="registerFrom(row.id)">
                登记违规
              </button>
            </td>
          </tr>
          <tr v-if="!pageRows.length">
            <td colspan="8" class="empty-state">没有符合定位条件的采样；可在上方采样台写入内容并执行采样审计。</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="pagination" data-testid="pagination">
      <span class="page-info" data-testid="page-info">第 {{ page }} / {{ totalPages }} 页 · 共 {{ filtered.length }} 条</span>
      <div class="page-actions">
        <button class="btn small" type="button" data-testid="page-prev" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
        <button class="btn small" type="button" data-testid="page-next" :disabled="page >= totalPages" @click="goPage(page + 1)">下一页</button>
      </div>
    </div>

    <!-- 采样详情：实际原文 + 同稿件同键的各次采样与结果 -->
    <div v-if="detail" class="modal-backdrop" data-testid="sampling-detail-modal" @click.self="closeDetail">
      <div class="modal sampling-modal" role="dialog" aria-modal="true" :aria-label="`采样详情 ${detail.recordCode}`">
        <div class="modal-head">
          <h3>采样详情 · {{ detail.recordCode }} <span class="muted">#{{ detail.id }}</span></h3>
          <button class="btn ghost small" type="button" data-testid="close-sampling-detail" @click="closeDetail">关闭</button>
        </div>

        <dl class="detail-grid">
          <div><dt>稿件标识</dt><dd data-testid="detail-manuscript">{{ detail['稿件标识'] }}</dd></div>
          <div><dt>存储键名</dt><dd data-testid="detail-key">{{ detail['键名列表'] }}</dd></div>
          <div><dt>存储类型</dt><dd>{{ detail['存储类型'] }}</dd></div>
          <div><dt>实际体积</dt><dd><strong data-testid="detail-bytes">{{ detail.sample.byteLength }} 字节</strong>（{{ detail.sample.charLength }} 字符{{ detail.sample.asciiOnly ? '，纯 ASCII' : '' }}）</dd></div>
          <div><dt>采样时间</dt><dd data-testid="detail-time">{{ formatDateTime(detail.sampledAt) }}（{{ detail.sampledAt }}）</dd></div>
          <div><dt>经手编辑</dt><dd>{{ detail['经手编辑'] }}</dd></div>
        </dl>

        <div class="content-block">
          <span class="block-label">实际读取内容（逐字留档）</span>
          <pre class="content-pre" data-testid="sampling-content">{{ detail.sample.content || '（空内容 / 键不存在）' }}</pre>
          <p class="fingerprint">指纹 {{ detail.sample.contentSha256 || '—' }}（本地摘要 {{ fnv1aHex(detail.sample.content) }}）</p>
        </div>

        <div class="result-block">
          <span class="block-label">本次审计结果</span>
          <p data-testid="sampling-audit-result">{{ detail.auditResult }}</p>
        </div>

        <div class="group-block">
          <h4>同一稿件、同一键的全部采样（{{ groupSiblings.length }} 笔，各自保留时间与结果）</h4>
          <div v-for="sib in groupSiblings" :key="String(sib.id)" class="sibling-card" :data-testid="`group-sampling-${sib.id}`">
            <div class="sibling-head">
              <strong>{{ sib.recordCode }}</strong>
              <span class="round-tag">第 {{ sib.auditRound }} 次采样</span>
              <span class="size-value" :class="{ over: sib.sample.byteLength >= 100 }">{{ sib.sample.byteLength }} 字节</span>
              <span class="time-cell">{{ formatDateTime(sib.sampledAt) }}</span>
              <span v-if="sib.id === detail.id" class="current-tag">当前查看</span>
              <RouterLink
                v-if="sib.linkedViolationId"
                class="link"
                :data-testid="`open-linked-violation-${sib.id}`"
                :to="`/violation?case=${sib.linkedViolationId}`"
              >
                关联事件 VF-{{ String(sib.linkedViolationId).padStart(4, '0') }}
              </RouterLink>
            </div>
            <pre class="content-pre compact" :data-testid="`trace-content-${sib.id}`">{{ sib.sample.content || '（空内容 / 键不存在）' }}</pre>
            <p class="sibling-result">{{ sib.auditResult }}</p>
          </div>
        </div>

        <p v-if="otherSameKey.length" class="isolation-note" data-testid="other-manuscript-note">
          同名键在其它稿件下另有 {{ otherSameKey.length }} 条独立审计记录（{{ otherSameKey.map((r) => r['稿件标识']).join('、') }}），不属于本稿件采样组，不会混入事件回查。
        </p>

        <div class="modal-actions">
          <button class="btn" type="button" @click="closeDetail">关闭</button>
          <button class="btn primary" type="button" data-testid="register-violation-detail" @click="registerFrom(detail.id)">
            从这笔采样登记违规
          </button>
        </div>
      </div>
    </div>

    <footer class="page-foot">
      <span>数据保存在本机浏览器 localStorage（{{ storageKeyLabel }}），跨标签采样实时可见</span>
      <span v-if="errorMessage" class="error-text" data-testid="storage-error">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import { bindCrossTabSync, deskStorageKey, subscribeDesk } from './desk-db'
import {
  DEMO_CONTENT_120,
  DEMO_CONTENT_40,
  DEMO_CONTENT_SMALL,
  DEMO_KEY_SAME_NAME,
  DEMO_MANUSCRIPT_A,
  STORAGE_TYPES,
  byteLengthOf,
  fnv1aHex,
  formatDateTime,
  type StorageAuditRecord,
} from './model'
import {
  distinctManuscripts,
  groupRecords,
  listRecords,
  sampleAndAudit,
  sameKeyOtherManuscriptRecords,
  writeStorageValue,
} from './storage-store'

const router = useRouter()

const PAGE_SIZE = 50
const storageKeyLabel = deskStorageKey()

const tick = ref(0)
let unsubscribe: (() => void) | null = null
let unbindCrossTab: (() => void) | null = null

const errorMessage = ref('')
const busy = ref(false)
const consoleMessage = ref('')
const consoleError = ref(false)

const consoleForm = reactive({
  storageType: STORAGE_TYPES[0] as string,
  manuscript: DEMO_MANUSCRIPT_A,
  key: DEMO_KEY_SAME_NAME,
  content: '',
  editor: '值班编辑·周岚',
})

const draft = reactive({ key: '', manuscript: '', record: '' })
const applied = reactive({ key: '', manuscript: '', record: '' })
const page = ref(1)

const detailId = ref<number | null>(null)

const records = computed<StorageAuditRecord[]>(() => {
  // 依赖 tick：本标签写入与跨标签 storage 事件都会触发重算。
  void tick.value
  return listRecords().slice().sort((a, b) => Number(b.id) - Number(a.id))
})

const manuscriptOptions = computed(() => {
  void tick.value
  return distinctManuscripts()
})

const consoleBytes = computed(() => byteLengthOf(consoleForm.content))

const filtered = computed<StorageAuditRecord[]>(() => {
  const keyQ = applied.key.trim().toLowerCase()
  const manuscriptQ = applied.manuscript.trim()
  const recordQ = applied.record.trim().toLowerCase()
  return records.value.filter((row) => {
    if (keyQ && !String(row['键名列表'] ?? '').toLowerCase().includes(keyQ)) return false
    if (manuscriptQ && !String(row['稿件标识'] ?? '').includes(manuscriptQ)) return false
    if (recordQ) {
      const hay = `${row.recordCode} ${row.id} SA-${String(row.id).padStart(4, '0')}`.toLowerCase()
      if (!hay.includes(recordQ)) return false
    }
    return true
  })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)))
const pageRows = computed(() => {
  const start = (page.value - 1) * PAGE_SIZE
  return filtered.value.slice(start, start + PAGE_SIZE)
})

const stats = computed(() => {
  const all = records.value
  const manuscripts = new Set(all.map((r) => String(r['稿件标识'] ?? '').trim()).filter(Boolean))
  const groups = new Set(all.map((r) => r.groupKey).filter(Boolean))
  return [
    { label: '审计记录总数', value: all.length },
    { label: '待办理采样', value: all.filter((r) => r.status === '待确认').length },
    { label: '涉及稿件', value: manuscripts.size },
    { label: '稿件-键名采样组', value: groups.size },
  ]
})

const detail = computed<StorageAuditRecord | null>(() => {
  if (detailId.value === null) return null
  return records.value.find((row) => Number(row.id) === detailId.value) ?? null
})

const groupSiblings = computed<StorageAuditRecord[]>(() => {
  const current = detail.value
  if (!current) return []
  return groupRecords(String(current['稿件标识'] ?? ''), String(current['键名列表'] ?? ''))
})

const otherSameKey = computed<StorageAuditRecord[]>(() => {
  const current = detail.value
  if (!current) return []
  return sameKeyOtherManuscriptRecords(String(current['稿件标识'] ?? ''), String(current['键名列表'] ?? ''))
})

function fillDemo(n: 120 | 40 | 48) {
  consoleForm.content = n === 120 ? DEMO_CONTENT_120 : n === 40 ? DEMO_CONTENT_40 : DEMO_CONTENT_SMALL
  consoleMessage.value = `已填入 ${n} 字节精确 ASCII 样例（当前文本实测 ${consoleBytes.value} 字节），请执行「写入存储」或「写入并采样审计」`
  consoleError.value = false
}

function setMessage(text: string, isError = false) {
  consoleMessage.value = text
  consoleError.value = isError
}

function doWrite() {
  errorMessage.value = ''
  const result = writeStorageValue(consoleForm.storageType, consoleForm.key.trim(), consoleForm.content)
  setMessage(result.message, !result.ok)
  return result
}

async function doAudit() {
  busy.value = true
  errorMessage.value = ''
  try {
    const result = await sampleAndAudit({
      manuscript: consoleForm.manuscript,
      key: consoleForm.key,
      storageType: consoleForm.storageType,
      editor: consoleForm.editor,
    })
    if (!result.ok) {
      setMessage(result.message, true)
      errorMessage.value = result.message
      return
    }
    setMessage(result.message)
    page.value = 1
  } catch (error) {
    const text = error instanceof Error ? error.message : '采样审计失败'
    setMessage(text, true)
    errorMessage.value = text
  } finally {
    busy.value = false
  }
}

async function doWriteAndAudit() {
  const write = doWrite()
  if (!write.ok) {
    // 写入回读不一致时仍按存储中的真实内容采样，确保体积对应实际读取。
    setMessage(`${write.message}；继续按存储实际内容采样…`, true)
  }
  await doAudit()
}

function applyQuery() {
  applied.key = draft.key
  applied.manuscript = draft.manuscript
  applied.record = draft.record
  page.value = 1
}

function resetFilters() {
  draft.key = ''
  draft.manuscript = ''
  draft.record = ''
  applied.key = ''
  applied.manuscript = ''
  applied.record = ''
  page.value = 1
}

function goPage(target: number) {
  page.value = Math.min(Math.max(1, target), totalPages.value)
}

function openDetail(id: number) {
  detailId.value = id
}

function closeDetail() {
  detailId.value = null
}

function registerFrom(id: number) {
  void router.push({ path: '/violation/new', query: { sampling: String(id) } })
}

function installAutomationApi() {
  const api = {
    version: 1,
    list: () => listRecords(),
    manuscripts: () => distinctManuscripts(),
    write: (storageType: string, key: string, content: string) => writeStorageValue(storageType, key, content),
    audit: (payload: { manuscript: string; key: string; storageType?: string; editor?: string }) =>
      sampleAndAudit({ storageType: 'localStorage', editor: '自动化值班编辑', ...payload }),
    fill: (n: number) => {
      fillDemo(n as 120 | 40 | 48)
      return consoleForm.content
    },
  }
  ;(window as unknown as { __STORAGE_AUDIT__?: typeof api }).__STORAGE_AUDIT__ = api
}

onMounted(() => {
  unsubscribe = subscribeDesk(() => {
    tick.value += 1
  })
  unbindCrossTab = bindCrossTabSync()
  installAutomationApi()
})

onUnmounted(() => {
  unsubscribe?.()
  unbindCrossTab?.()
  delete (window as unknown as { __STORAGE_AUDIT__?: unknown }).__STORAGE_AUDIT__
})
</script>

<style scoped>
.storage-audit-page { --size-ok: #176b3a; --size-bad: #b42318; }
.console-card { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; margin: 14px 0 18px; }
.console-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.console-head h3 { margin: 0; font-size: 16px; }
.console-hint { color: var(--muted); font-size: 12px; }
.console-grid { display: grid; grid-template-columns: 150px 1fr 1fr; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.field input, .field select, .field textarea { font: inherit; color: #1f2937; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; background: #fff; }
.field-content { grid-column: 1 / -1; }
.field-content textarea { resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.byte-meter { font-size: 12px; color: #175849; font-weight: 600; }
.console-toolbar { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 12px; }
.fill-group, .action-group { display: flex; gap: 8px; flex-wrap: wrap; }
.btn.small { min-height: 32px; padding: 4px 10px; font-size: 12px; }
.console-message { margin: 10px 0 0; font-size: 13px; color: #175849; }
.console-message.error { color: var(--size-bad); }
.locate-bar { align-items: flex-end; }
.locate-bar .filter-item { flex: 1 1 180px; }
.locate-summary { font-size: 13px; color: var(--muted); margin: 0 2px 10px; }
.locate-summary strong { color: #173c32; }
.sampling-table .key-cell { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nowrap { white-space: nowrap; }
.record-code { font-weight: 700; color: #173c32; }
.row-id { color: var(--muted); font-size: 12px; margin-left: 4px; }
.round-tag { display: inline-block; margin-left: 6px; font-style: normal; font-size: 11px; background: #e6ede7; color: #344e40; border-radius: 999px; padding: 1px 8px; }
.size-value { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 700; color: #344e40; }
.size-value.over { color: var(--size-ok); }
.time-cell { font-size: 12px; color: #475569; }
.status-pill { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 12px; background: #eef2f7; color: #475569; }
.status-pill[data-status='待确认'] { background: #fdf3e3; color: #9a6700; }
.status-pill[data-status='已确认'] { background: #e4f4e8; color: #176b3a; }
.status-pill[data-status='草稿'] { background: #eef2f7; color: #64748b; }
.status-pill[data-status='已撤回'] { background: #fdecec; color: #b42318; }
.primary-link { color: #175849; font-weight: 700; }
.pagination { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; font-size: 12px; color: var(--muted); }
.pagination .page-actions { display: flex; gap: 8px; }
.sampling-modal { width: min(860px, 100%); }
.modal-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.modal-head h3 { margin: 0; font-size: 18px; }
.muted { color: var(--muted); font-weight: 400; font-size: 13px; }
.detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 18px; margin: 14px 0; }
.detail-grid dt { font-size: 12px; color: var(--muted); }
.detail-grid dd { margin: 2px 0 0; font-size: 13px; word-break: break-all; }
.content-block, .result-block, .group-block { margin-top: 12px; }
.block-label { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; }
.content-pre { background: #101828; color: #d7f5e3; border-radius: 8px; padding: 10px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-all; margin: 0; max-height: 220px; overflow: auto; }
.content-pre.compact { max-height: 120px; padding: 8px 10px; }
.fingerprint { font-size: 11px; color: var(--muted); margin: 6px 0 0; word-break: break-all; }
.result-block p, .sibling-result { font-size: 12px; line-height: 1.6; margin: 4px 0 0; color: #334155; }
.group-block h4 { font-size: 14px; margin: 0 0 8px; }
.sibling-card { border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; background: #fafbfc; }
.sibling-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12px; margin-bottom: 6px; }
.current-tag { background: #175849; color: #fff; border-radius: 999px; padding: 1px 8px; font-size: 11px; }
.isolation-note { font-size: 12px; color: #8a5a00; background: #fdf6e8; border: 1px solid #ecd9a8; border-radius: 8px; padding: 8px 10px; }
.modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; }
@media (max-width: 860px) {
  .console-grid { grid-template-columns: 1fr; }
  .detail-grid { grid-template-columns: 1fr; }
}
</style>
