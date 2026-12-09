<template>
  <section class="page violation-register-page" data-module="violation-register">
    <header class="page-head">
      <div>
        <h2>登记违规事件</h2>
        <p class="page-desc">
          登记页已锁定发起本次办理的那一笔采样；保持本页打开直接提交即可，事件只记录这一笔采样的实际体积与时刻，同稿件的其它重采不会替换正式证据。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn ghost" data-testid="register-back-storage" to="/storage">返回存储审计</RouterLink>
      </div>
    </header>

    <div v-if="!bound" class="modal-card error-card" data-testid="register-missing">
      <p>没有找到关联的采样（缺少 sampling 参数或审计记录已不存在）。</p>
      <RouterLink class="btn primary" to="/storage">回到存储审计重新选择采样</RouterLink>
    </div>

    <form v-else class="register-layout" @submit.prevent="submit">
      <section class="evidence-card" data-testid="register-bound-sampling" aria-label="已锁定的关联采样">
        <div class="evidence-head">
          <h3>正式采样证据（本页已锁定）</h3>
          <span class="lock-badge" data-testid="register-lock">🔒 按采样编号 {{ bound.recordCode }} 锁定</span>
        </div>
        <dl class="evidence-grid">
          <div><dt>稿件标识</dt><dd data-testid="bound-manuscript">{{ bound['稿件标识'] }}</dd></div>
          <div><dt>审计记录</dt><dd data-testid="bound-record">{{ bound.recordCode }}（#{{ bound.id }}）· 第 {{ bound.auditRound }} 次采样</dd></div>
          <div><dt>存储类型 / 键名</dt><dd data-testid="bound-key">{{ bound.sample.storageType }} / {{ bound['键名列表'] }}</dd></div>
          <div><dt>实际采样体积</dt><dd><strong class="bound-bytes" data-testid="bound-bytes">{{ bound.sample.byteLength }} 字节</strong></dd></div>
          <div><dt>采样时刻</dt><dd data-testid="bound-time">{{ formatDateTime(bound.sampledAt) }}</dd></div>
          <div><dt>字符 / 编码</dt><dd>{{ bound.sample.charLength }} 字符 · {{ bound.sample.asciiOnly ? '纯 ASCII' : 'UTF-8' }}</dd></div>
        </dl>
        <div class="content-block">
          <span class="block-label">该笔采样实际读取的内容</span>
          <pre class="content-pre" data-testid="bound-content">{{ bound.sample.content || '（空内容 / 键不存在）' }}</pre>
        </div>
        <p class="audit-result" data-testid="bound-audit-result">{{ bound.auditResult }}</p>
        <p class="bound-hint">
          交叠重采提示：同一稿件同一键的后续采样会各自保留在存储审计中供查阅，但不会改变本事件采用的这一笔。
        </p>
      </section>

      <section class="form-card">
        <h3>违规事件信息</h3>
        <label class="field">
          <span>违规类型</span>
          <select v-model="form.violationType" data-testid="register-type">
            <option v-for="opt in VIOLATION_TYPE_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
        </label>
        <label class="field">
          <span>受侵资源</span>
          <input v-model="form.resource" data-testid="register-resource" placeholder="存储类型 / 键名" />
        </label>
        <label class="field">
          <span>发生时刻（默认取采样时刻）</span>
          <input v-model="form.occurredAt" data-testid="register-occurred" />
        </label>
        <label class="field">
          <span>经手编辑</span>
          <input v-model="form.editor" data-testid="register-editor" />
        </label>
        <label class="field">
          <span>备注</span>
          <textarea v-model="form.note" rows="4" data-testid="register-note"></textarea>
        </label>

        <p v-if="errorMessage" class="error-text" data-testid="register-error">{{ errorMessage }}</p>
        <div class="form-actions">
          <RouterLink class="btn" to="/storage">取消</RouterLink>
          <button class="btn primary" type="submit" data-testid="submit-violation" :disabled="submitting">
            {{ submitting ? '提交中…' : '提交记录违规' }}
          </button>
        </div>
        <p class="submit-hint">提交后事件进入「待确认」，由下一班按本采样的体积阈值复查并办理确认。</p>
      </section>
    </form>
  </section>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { getRecord } from '../storage-audit/storage-store'
import { formatDateTime, type StorageAuditRecord } from '../storage-audit/model'
import { createViolationFromSampling, VIOLATION_TYPE_OPTIONS } from './violation-store'

const route = useRoute()
const router = useRouter()

const bound = ref<StorageAuditRecord | null>(null)
const submitting = ref(false)
const errorMessage = ref('')

const form = reactive({
  violationType: 'storage-oversize',
  resource: '',
  occurredAt: '',
  editor: '值班编辑·周岚',
  note: '',
})

onMounted(() => {
  const rawId = String(route.query.sampling ?? '')
  const id = Number(rawId)
  const record = Number.isFinite(id) && rawId ? getRecord(id) : undefined
  if (!record) {
    bound.value = null
    return
  }
  // 深拷贝锁定：登记页打开期间其它标签的重采、写入事件都不能改变这张证据卡。
  bound.value = JSON.parse(JSON.stringify(record)) as StorageAuditRecord
  form.resource = `${record.sample.storageType}/${record['键名列表']}`
  form.occurredAt = record.sampledAt
  form.note = `由存储审计 ${record.recordCode} 发起；本事件采用该笔采样的实际体积 ${record.sample.byteLength} 字节与采样时刻，原发现与后续重采均属同一未确认稿件。`
})

async function submit() {
  if (!bound.value) {
    errorMessage.value = '关联采样缺失，无法提交'
    return
  }
  submitting.value = true
  errorMessage.value = ''
  try {
    const result = createViolationFromSampling({
      storageRecordId: Number(bound.value.id),
      violationType: form.violationType,
      resource: form.resource,
      editor: form.editor,
      note: form.note,
      occurredAt: form.occurredAt,
    })
    if (!result.ok || !result.case) {
      errorMessage.value = result.message
      return
    }
    await router.push({ path: '/violation', query: { case: String(result.case.id) } })
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.register-layout { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(320px, 0.8fr); gap: 18px; align-items: start; }
.evidence-card, .form-card, .error-card { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 18px 20px; }
.error-card { text-align: center; display: grid; gap: 12px; justify-items: center; padding: 40px 20px; }
.evidence-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.evidence-head h3, .form-card h3 { margin: 0 0 12px; font-size: 17px; }
.lock-badge { font-size: 12px; color: #176b3a; background: #e4f4e8; border-radius: 999px; padding: 3px 12px; font-weight: 600; }
.evidence-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 18px; margin: 0 0 12px; }
.evidence-grid dt { font-size: 12px; color: var(--muted); }
.evidence-grid dd { margin: 2px 0 0; font-size: 13px; word-break: break-all; }
.bound-bytes { font-size: 20px; color: #175849; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.content-block { margin-top: 8px; }
.block-label { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; }
.content-pre { background: #101828; color: #d7f5e3; border-radius: 8px; padding: 10px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-all; margin: 0; max-height: 260px; overflow: auto; }
.audit-result { font-size: 12px; line-height: 1.7; color: #334155; margin: 10px 0 0; }
.bound-hint { font-size: 12px; color: #8a5a00; background: #fdf6e8; border: 1px solid #ecd9a8; border-radius: 8px; padding: 8px 10px; margin: 10px 0 0; }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); margin-bottom: 12px; }
.field input, .field select, .field textarea { font: inherit; color: #1f2937; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; background: #fff; }
.field textarea { resize: vertical; }
.form-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }
.submit-hint { font-size: 12px; color: var(--muted); margin: 10px 0 0; text-align: right; }
@media (max-width: 960px) { .register-layout { grid-template-columns: 1fr; } .evidence-grid { grid-template-columns: 1fr; } }
</style>
