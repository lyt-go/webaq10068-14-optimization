const { chromium } = require('/usr/local/lib/node_modules/playwright')
const fs = require('node:fs')
const BASE = 'http://127.0.0.1:4173'

function fixture() {
  const rows = []
  for (let i = 1; i <= 720; i++) {
    const bytes = 60 + (i % 200)
    rows.push({ id: i, status: i % 3 === 0 ? '已确认' : '待确认', pending: true, abnormal: false,
      存储类型: 'localStorage', 键名列表: `perf-key-demo-${i % 60}`, 数据体积: String(bytes),
      稿件标识: `稿件-${String(((i - 1) % 12) + 1).padStart(2, '0')}`, 经手编辑: '压测编辑', 登记日期: '2026-12-09', 备注: '',
      recordCode: `SA-${String(i).padStart(4, '0')}`, groupKey: `g${i}`, auditRound: 1, auditResult: '压测审计',
      sampledAt: new Date(Date.UTC(2026, 11, 9, 8, 0, i)).toISOString(),
      sample: { sampleId: `SMP-${i}`, round: 1, storageType: 'localStorage', key: `perf-key-demo-${i % 60}`, byteLength: bytes, charLength: bytes, content: 'x'.repeat(Math.min(bytes, 120)), asciiOnly: true, sampledAt: new Date().toISOString(), readResult: 'ok', exists: true } })
  }
  return { storage: rows }
}

;(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
  // 1) perf list + query screenshot
  const ctx1 = await browser.newContext({ viewport: { width: 1500, height: 1100 } })
  await ctx1.addInitScript((db) => localStorage.setItem('script-guard-desk:entries', JSON.stringify(db)), fixture())
  const p1 = await ctx1.newPage()
  const enc = []
  p1.on('response', (r) => { if (/\.js(\?|$)/.test(r.url())) enc.push([r.url().split('/').pop(), r.headers()['content-encoding'] || 'identity']) })
  await p1.goto(`${BASE}/storage`, { waitUntil: 'networkidle' })
  await p1.fill('[data-testid=filter-键名列表]', 'perf-key-demo')
  await p1.click('[data-testid=query]')
  await p1.waitForFunction(() => document.querySelector('[data-testid=locate-summary]')?.textContent.includes('命中 720'))
  await p1.screenshot({ path: '/workspace/verify/shot-perf-query.png', fullPage: false })
  console.log('JS encodings:', JSON.stringify(enc))
  await ctx1.close()

  // 2) rich scenario via automation API then screenshot detail + case
  const ctx2 = await browser.newContext({ viewport: { width: 1500, height: 1200 } })
  const p2 = await ctx2.newPage()
  await p2.goto(`${BASE}/storage`, { waitUntil: 'networkidle' })
  await p2.evaluate(async () => {
    const D = window.__STORAGE_DESK__
    D.storage.write('localStorage', 'manuscript.body.draft', 'B'.repeat(120))
    await D.storage.audit({ manuscript: '北岭步道图文稿', key: 'manuscript.body.draft', storageType: 'localStorage' })
    D.storage.write('localStorage', 'manuscript.body.draft', 'R'.repeat(40))
    await D.storage.audit({ manuscript: '北岭步道图文稿', key: 'manuscript.body.draft', storageType: 'localStorage' })
    D.storage.write('localStorage', 'manuscript.body.draft', 'O'.repeat(48))
    await D.storage.audit({ manuscript: '城南巡线稿', key: 'manuscript.body.draft', storageType: 'localStorage' })
    const list = D.storage.list()
    const s1 = list.filter((r) => r['稿件标识'] === '北岭步道图文稿' && r.sample.byteLength === 120).sort((a, b) => a.id - b.id)[0]
    const created = D.violation.createFromSampling(s1.id, { editor: '值班编辑·周岚' })
    D.violation.addReview(created.case.id, '下一班复查：正式证据 120 字节达到 100 阈值，原文与 SA 记录一致，同意继续办理', '下一班值班编辑·陈屹')
    D.violation.confirm(created.case.id)
    window.__caseId = created.case.id
  })
  await p2.goto(`${BASE}/storage#/case/1`, { waitUntil: 'networkidle' })
  await p2.waitForSelector('[data-testid=case-detail-modal]')
  await p2.waitForTimeout(300)
  await p2.screenshot({ path: '/workspace/verify/shot-case-detail.png', fullPage: true })
  await p2.goto(`${BASE}/storage#/`, { waitUntil: 'networkidle' })
  await p2.waitForSelector('[data-testid=sampling-console]')
  // open first A-group detail
  const id = await p2.evaluate(() => window.__STORAGE_DESK__.storage.list().filter(r => r['稿件标识']==='北岭步道图文稿').sort((a,b)=>a.id-b.id)[0].id)
  await p2.click(`[data-testid=view-sampling-${id}]`)
  await p2.waitForSelector('[data-testid=sampling-detail-modal]')
  await p2.waitForTimeout(300)
  await p2.screenshot({ path: '/workspace/verify/shot-sampling-detail.png', fullPage: true })
  await ctx2.close()
  await browser.close()
  console.log('screenshots done')
})().catch((e) => { console.error(e); process.exit(1) })
