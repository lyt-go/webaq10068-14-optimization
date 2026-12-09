import { formatDateTime, type StorageAuditRecord } from '../storage-audit/model'
import { getRecord } from '../storage-audit/storage-store'
import { createViolationFromSampling, VIOLATION_TYPE_OPTIONS } from '../violation/violation-store'
import { el } from './dom'
import { HASH, goHash } from './nav'

export function mountRegisterView(root: HTMLElement, samplingId: number): () => void {
  const source = getRecord(samplingId)
  const bound: StorageAuditRecord | null = source ? (JSON.parse(JSON.stringify(source)) as StorageAuditRecord) : null

  const form = {
    violationType: 'storage-oversize',
    resource: bound ? `${bound.sample.storageType}/${bound['键名列表']}` : '',
    occurredAt: bound ? bound.sampledAt : '',
    editor: '值班编辑·周岚',
    note: bound
      ? `由存储审计 ${bound.recordCode} 发起；本事件采用该笔采样的实际体积 ${bound.sample.byteLength} 字节与采样时刻，原发现与后续重采均属同一未确认稿件。`
      : '',
  }
  let submitting = false
  let errorEl: HTMLElement | null = null
  let submitBtn: HTMLButtonElement | null = null

  function renderMissing() {
    root.replaceChildren(
      el('section', { class: 'page' },
        el('header', { class: 'page-head' },
          el('div', {}, el('h2', {}, '登记违规事件'), el('p', { class: 'page-desc' }, '登记页已锁定发起本次办理的那一笔采样。')),
        ),
        el('div', { class: 'error-card', testid: 'register-missing' },
          el('p', {}, '没有找到关联的采样（缺少 sampling 参数或审计记录已不存在）。'),
          el('a', { class: 'btn primary', href: HASH.storage }, '回到存储审计重新选择采样'),
        ),
      ),
    )
  }

  function renderForm() {
    if (!bound) return
    errorEl = el('p', { class: 'error-text', testid: 'register-error', style: 'display:none' })
    submitBtn = el('button', { class: 'btn primary', type: 'submit', testid: 'submit-violation' }, '提交记录违规')

    const typeSelect = el('select', {
      testid: 'register-type',
      value: form.violationType,
      onChange: (e) => { form.violationType = (e.target as HTMLSelectElement).value },
    }, ...VIOLATION_TYPE_OPTIONS.map((opt) => el('option', { attrs: { value: opt.value } }, opt.label)))

    root.replaceChildren(
      el('section', { class: 'page violation-register-page', attrs: { 'data-module': 'violation-register' } },
        el('header', { class: 'page-head' },
          el('div', {},
            el('h2', {}, '登记违规事件'),
            el('p', { class: 'page-desc' }, '登记页已锁定发起本次办理的那一笔采样；保持本页打开直接提交即可，事件只记录这一笔采样的实际体积与时刻，同稿件的其它重采不会替换正式证据。'),
          ),
          el('div', { class: 'page-actions' },
            el('a', { class: 'btn ghost', testid: 'register-back-storage', href: HASH.storage }, '返回存储审计'),
          ),
        ),
        el('form', {
          class: 'register-layout',
          onSubmit: (e) => {
            e.preventDefault()
            void submit()
          },
        },
          el('section', { class: 'evidence-card', testid: 'register-bound-sampling', attrs: { 'aria-label': '已锁定的关联采样' } },
            el('div', { class: 'evidence-head' },
              el('h3', {}, '正式采样证据（本页已锁定）'),
              el('span', { class: 'lock-badge', testid: 'register-lock' }, `🔒 按采样编号 ${bound.recordCode} 锁定`),
            ),
            el('dl', { class: 'evidence-grid' },
              el('div', {}, el('dt', {}, '稿件标识'), el('dd', { testid: 'bound-manuscript' }, String(bound['稿件标识']))),
              el('div', {}, el('dt', {}, '审计记录'), el('dd', { testid: 'bound-record' }, `${bound.recordCode}（#${bound.id}）· 第 ${bound.auditRound} 次采样`)),
              el('div', {}, el('dt', {}, '存储类型 / 键名'), el('dd', { testid: 'bound-key' }, `${bound.sample.storageType} / ${bound['键名列表']}`)),
              el('div', {}, el('dt', {}, '实际采样体积'), el('dd', {}, el('strong', { class: 'bound-bytes', testid: 'bound-bytes' }, `${bound.sample.byteLength} 字节`))),
              el('div', {}, el('dt', {}, '采样时刻'), el('dd', { testid: 'bound-time' }, formatDateTime(bound.sampledAt))),
              el('div', {}, el('dt', {}, '字符 / 编码'), el('dd', {}, `${bound.sample.charLength} 字符 · ${bound.sample.asciiOnly ? '纯 ASCII' : 'UTF-8'}`)),
            ),
            el('div', { class: 'content-block' },
              el('span', { class: 'block-label' }, '该笔采样实际读取的内容'),
              el('pre', { class: 'content-pre', testid: 'bound-content' }, bound.sample.content || '（空内容 / 键不存在）'),
            ),
            el('p', { class: 'audit-result', testid: 'bound-audit-result' }, bound.auditResult),
            el('p', { class: 'bound-hint' }, '交叠重采提示：同一稿件同一键的后续采样会各自保留在存储审计中供查阅，但不会改变本事件采用的这一笔。'),
          ),
          el('section', { class: 'form-card' },
            el('h3', {}, '违规事件信息'),
            el('label', { class: 'field' },
              el('span', {}, '违规类型'),
              typeSelect,
            ),
            el('label', { class: 'field' },
              el('span', {}, '受侵资源'),
              el('input', { testid: 'register-resource', value: form.resource, placeholder: '存储类型 / 键名', onInput: (e) => { form.resource = (e.target as HTMLInputElement).value } }),
            ),
            el('label', { class: 'field' },
              el('span', {}, '发生时刻（默认取采样时刻）'),
              el('input', { testid: 'register-occurred', value: form.occurredAt, onInput: (e) => { form.occurredAt = (e.target as HTMLInputElement).value } }),
            ),
            el('label', { class: 'field' },
              el('span', {}, '经手编辑'),
              el('input', { testid: 'register-editor', value: form.editor, onInput: (e) => { form.editor = (e.target as HTMLInputElement).value } }),
            ),
            el('label', { class: 'field' },
              el('span', {}, '备注'),
              el('textarea', { rows: 4, testid: 'register-note', onInput: (e) => { form.note = (e.target as HTMLTextAreaElement).value } }, form.note),
            ),
            errorEl,
            el('div', { class: 'form-actions' },
              el('a', { class: 'btn', href: HASH.storage }, '取消'),
              submitBtn,
            ),
            el('p', { class: 'submit-hint' }, '提交后事件进入「待确认」，由下一班按本采样的体积阈值复查并办理确认。'),
          ),
        ),
      ),
    )
  }

  function showError(message: string) {
    if (!errorEl) return
    errorEl.textContent = message
    errorEl.style.display = ''
  }

  function submit() {
    if (!bound || submitting) return
    submitting = true
    if (submitBtn) {
      submitBtn.disabled = true
      submitBtn.textContent = '提交中…'
    }
    if (errorEl) errorEl.style.display = 'none'
    try {
      const result = createViolationFromSampling({
        storageRecordId: Number(bound.id),
        violationType: form.violationType,
        resource: form.resource,
        editor: form.editor,
        note: form.note,
        occurredAt: form.occurredAt,
      })
      if (!result.ok || !result.case) {
        submitting = false
        if (submitBtn) {
          submitBtn.disabled = false
          submitBtn.textContent = '提交记录违规'
        }
        showError(result.message)
        return
      }
      goHash(HASH.case(Number(result.case.id)))
    } catch (error) {
      submitting = false
      if (submitBtn) {
        submitBtn.disabled = false
        submitBtn.textContent = '提交记录违规'
      }
      showError(error instanceof Error ? error.message : '登记失败')
    }
  }

  if (!bound) renderMissing()
  else renderForm()

  return () => {
    root.replaceChildren()
  }
}
