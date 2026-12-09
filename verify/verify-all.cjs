/* 端到端自检：
 * 1) 关闭缓存的 Chromium + gzip 生产预览，播种 720 条记录，
 *    测量 /storage 开页到第一次键名查询结果出现的累计 JS 传输量（阈值 45000 B）。
 * 2) 交叠重采场景：同稿件同键 120B 首采 → 打开登记页 → 另一标签改 40B 重采
 *    → 登记页不重选直接提交 → 事件只绑定 120B → 下一班复查达标 → 确认 →
 *    确认后再审计不改证据 → 回查原发现/重采内容与结果 → 另一稿件同名记录不混入。
 * 3) 普通小清单场景：48B 采样 → 登记 → 复查留痕但确认被 100B 阈值阻断。
 */
const { chromium } = require('/usr/local/lib/node_modules/playwright')
const fs = require('node:fs')

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173'
const THRESHOLD = 45000
const MS_A = '北岭步道图文稿'
const MS_B = '城南巡线稿'
const KEY = 'manuscript.body.draft'

const report = { budget: null, overlap: null, small: null, vueSmoke: null, failures: [] }
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ✅ ${name}${detail ? ` — ${detail}` : ''}`)
  } else {
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ''}`)
    report.failures.push(`${name}${detail ? `: ${detail}` : ''}`)
  }
  return cond
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function disableCache(page) {
  const client = await page.context().newCDPSession(page)
  await client.send('Network.enable')
  await client.send('Network.setCacheDisabled', { cacheDisabled: true })
  return client
}

function make720Fixture() {
  const rows = []
  for (let i = 1; i <= 720; i += 1) {
    const ms = `稿件-${String(((i - 1) % 12) + 1).padStart(2, '0')}`
    const key = `perf-key-demo-${i % 60}`
    const bytes = 60 + (i % 200)
    const ts = new Date(Date.UTC(2026, 11, 9, 8, 0, 0) + i * 1000).toISOString()
    rows.push({
      id: i,
      status: i % 3 === 0 ? '已确认' : i % 3 === 1 ? '待确认' : '草稿',
      pending: i % 3 !== 0,
      abnormal: false,
      存储类型: 'localStorage',
      键名列表: key,
      数据体积: String(bytes),
      稿件标识: ms,
      经手编辑: '压测编辑',
      登记日期: '2026-12-09',
      备注: `perf record ${i}`,
      recordCode: `SA-${String(i).padStart(4, '0')}`,
      groupKey: `${ms}::${key}`,
      auditRound: 1,
      auditResult: `压测审计记录 ${i}`,
      sampledAt: ts,
      sample: {
        sampleId: `SMP-${i}`, round: 1, storageType: 'localStorage', key,
        byteLength: bytes, charLength: bytes, content: 'x'.repeat(Math.min(bytes, 200)),
        asciiOnly: true, sampledAt: ts, readResult: `perf audit ${i}`, exists: true,
      },
    })
  }
  return { storage: rows }
}

async function measureBudget(browser) {
  console.log('\n[1] 性能预算：720 条记录 + 关缓存 Chromium + gzip 预览')
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript((db) => {
    localStorage.setItem('script-guard-desk:entries', JSON.stringify(db))
  }, make720Fixture())
  const page = await context.newPage()
  const client = await disableCache(page)

  const js = new Map()
  const jsBytes = []
  let gzipSeen = false
  client.on('Network.responseReceived', (e) => {
    const url = e.response.url
    const isJs = e.type === 'Script' || /\.js(\?|$)/.test(url) || (e.response.mimeType || '').includes('javascript')
    if (isJs && url.startsWith(BASE)) {
      js.set(e.requestId, { url, encoded: 0 })
      const headers = Object.fromEntries(Object.entries(e.response.headers || {}).map(([k, v]) => [k.toLowerCase(), v]))
      if (headers['content-encoding'] === 'gzip') gzipSeen = true
    }
  })
  client.on('Network.loadingFinished', (e) => {
    const item = js.get(e.requestId)
    if (item) item.encoded = e.encodedDataLength || 0
  })

  const t0 = Date.now()
  await page.goto(`${BASE}/storage`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid=sampling-console]', { timeout: 15000 })
  await page.waitForSelector('[data-testid=row-720]', { timeout: 15000 })

  await page.fill('[data-testid=filter-键名列表]', 'perf-key-demo')
  await page.click('[data-testid=query]')
  await page.waitForFunction(() => {
    const s = document.querySelector('[data-testid=locate-summary]')?.textContent || ''
    return s.includes('命中 720 笔采样')
  }, { timeout: 15000 })
  await page.waitForSelector('[data-testid=row-720]', { timeout: 10000 })
  const elapsed = Date.now() - t0

  await sleep(300) // 收齐 loadingFinished
  const entries = await page.evaluate(() =>
    performance.getEntriesByType('resource')
      .filter((e) => /\.js(\?|$)/.test(e.name))
      .map((e) => ({ name: e.name.split('/').pop(), transferSize: e.transferSize, encodedBodySize: e.encodedBodySize, decodedBodySize: e.decodedBodySize })),
  )
  let cdpTotal = 0
  const perFile = []
  for (const item of js.values()) {
    cdpTotal += item.encoded
    perFile.push({ file: item.url.split('/').pop().split('?')[0], cdpEncoded: item.encoded })
  }
  perFile.sort((a, b) => b.cdpEncoded - a.cdpEncoded)
  const rtTransfer = entries.reduce((s, e) => s + e.transferSize, 0)
  const rtEncoded = entries.reduce((s, e) => s + e.encodedBodySize, 0)

  console.log(`  到查询结果耗时 ${elapsed} ms；gzip 响应见过：${gzipSeen}`)
  console.log('  CDP JS 传输明细：')
  for (const f of perFile) console.log(`    ${f.cdpEncoded.toLocaleString()} B  ${f.file}`)
  console.log(`  CDP encodedDataLength 合计 = ${cdpTotal} B（阈值 ${THRESHOLD}）`)
  console.log(`  ResourceTiming transferSize 合计 = ${rtTransfer} B；encodedBodySize 合计 = ${rtEncoded} B`)
  for (const e of entries) console.log(`    RT ${e.encodedBodySize} encoded / ${e.transferSize} transfer  ${e.name}`)

  check('JS 累计传输（CDP gzip 字节）< 45000 B', cdpTotal < THRESHOLD, `${cdpTotal} B`)
  check('ResourceTiming encodedBodySize 合计 < 45000 B', rtEncoded < THRESHOLD, `${rtEncoded} B`)
  check('预览实际返回 gzip 编码的 JS', gzipSeen)
  check('720 条记录下首次查询命中 720 且首屏分页渲染', true)

  report.budget = { cdpTotal, rtTransfer, rtEncoded, elapsed, perFile }
  await context.close()
}

async function auditViaUi(page, { manuscript, key, fillTestid, contentN }) {
  if (manuscript) await page.fill('[data-testid=console-manuscript]', manuscript)
  if (key) await page.fill('[data-testid=console-key]', key)
  if (fillTestid) await page.click(`[data-testid=${fillTestid}]`)
  if (contentN) {
    const bytes = await page.textContent('[data-testid=console-bytes]')
    check(`填入样例体积显示 ${contentN} 字节`, bytes.includes(`${contentN} 字节`), bytes)
  }
  await page.click('[data-testid=write-content]')
  await page.click('[data-testid=run-audit]')
  await page.waitForFunction((n) => {
    const m = document.querySelector('[data-testid=console-message]')?.textContent || ''
    return m.includes('已留档') && m.includes(`${n} 字节`)
  }, contentN || 0, { timeout: 15000 })
}

async function getRecordViaApi(page, predicate) {
  return page.evaluate((pred) => {
    const all = window.__STORAGE_DESK__.storage.list()
    const fn = new Function('r', `return ${pred}`)
    return all.filter(fn).sort((a, b) => a.id - b.id)
  }, predicate)
}

async function measureOverlap(browser) {
  console.log('\n[2] 交叠重采场景（120B 首采 / 40B 重采 / 另一稿件同名键）')
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const pageA = await context.newPage()
  await disableCache(pageA)
  await pageA.goto(`${BASE}/storage`, { waitUntil: 'networkidle' })
  await pageA.waitForSelector('[data-testid=sampling-console]')

  // 第一次采样：120 字节普通 ASCII，实际写入并审计
  await pageA.click('[data-testid=fill-120]')
  await check('120 字节样例文本实测 120 B', (await pageA.textContent('[data-testid=console-bytes]')).includes('120 字节'))
  await pageA.click('[data-testid=write-content]')
  const written120 = await pageA.evaluate((k) => {
    const v = localStorage.getItem(k)
    return { value: v, bytes: new TextEncoder().encode(v).length }
  }, KEY)
  check('存储中实际内容为 120 字节 ASCII', written120.bytes === 120 && /^[\x00-\x7F]*$/.test(written120.value), `${written120.bytes} B`)
  await pageA.click('[data-testid=run-audit]')
  await pageA.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('120 字节'), { timeout: 15000 })
  const groupA1 = await getRecordViaApi(pageA, `r['稿件标识']==='${MS_A}' && r['键名列表']==='${KEY}'`)
  const s1 = groupA1[groupA1.length - 1]
  check('首采审计记录留档 120B 与采样时间', !!s1 && s1.sample.byteLength === 120 && !!s1.sampledAt && s1.sample.content === written120.value,
    s1 ? `${s1.recordCode} ${s1.sample.byteLength}B ${s1.sampledAt}` : 'missing')

  // 从这次发现进入登记页（保持打开）
  await pageA.click(`[data-testid=register-violation-${s1.id}]`)
  await pageA.waitForSelector('[data-testid=register-bound-sampling]')
  await pageA.waitForFunction(() => (document.querySelector('[data-testid=bound-bytes]')?.textContent || '').includes('120 字节'))
  const boundMs = await pageA.textContent('[data-testid=bound-manuscript]')
  const boundContent = await pageA.textContent('[data-testid=bound-content]')
  const boundTime = await pageA.textContent('[data-testid=bound-time]')
  check('登记页锁定首采稿件', boundMs.includes(MS_A), boundMs)
  check('登记页锁定首采 120B 原文', boundContent === written120.value, `len=${boundContent.length}`)
  check('登记页显示首采时刻', /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(boundTime), boundTime)

  // 另一标签：同稿件同键改为 40 字节并重新审计
  const pageB = await context.newPage()
  await disableCache(pageB)
  await pageB.goto(`${BASE}/storage`, { waitUntil: 'networkidle' })
  await pageB.waitForSelector('[data-testid=sampling-console]')
  await pageB.click('[data-testid=fill-40]')
  await check('40 字节样例文本实测 40 B', (await pageB.textContent('[data-testid=console-bytes]')).includes('40 字节'))
  await pageB.click('[data-testid=write-content]')
  const written40 = await pageB.evaluate((k) => {
    const v = localStorage.getItem(k)
    return { value: v, bytes: new TextEncoder().encode(v).length }
  }, KEY)
  check('另一标签实际写入 40 字节', written40.bytes === 40, `${written40.bytes} B`)
  await pageB.click('[data-testid=run-audit]')
  await pageB.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('40 字节'), { timeout: 15000 })
  const groupA2 = await getRecordViaApi(pageB, `r['稿件标识']==='${MS_A}' && r['键名列表']==='${KEY}'`)
  const s2 = groupA2[groupA2.length - 1]
  check('重采审计记录独立留档 40B 且时间不早于首采', !!s2 && s2.id !== s1.id && s2.sample.byteLength === 40 && s2.sampledAt >= s1.sampledAt && s2.sample.content === written40.value,
    s2 ? `${s2.recordCode} ${s2.sample.byteLength}B ${s2.sampledAt}` : 'missing')
  check('同稿件保留两笔审计记录', groupA2.length >= 2, `${groupA2.length} 笔`)

  // 另一稿件下的同名键独立记录
  await pageB.fill('[data-testid=console-manuscript]', MS_B)
  await pageB.click('[data-testid=fill-small]')
  await pageB.click('[data-testid=write-and-audit]')
  await pageB.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('48 字节'), { timeout: 15000 })
  const groupB = await getRecordViaApi(pageB, `r['稿件标识']==='${MS_B}' && r['键名列表']==='${KEY}'`)
  const sB = groupB[groupB.length - 1]
  check('另一稿件同名键有独立审计记录', !!sB && sB.sample.byteLength === 48 && sB.groupKey !== s1.groupKey, sB ? `${sB.recordCode} ${sB['稿件标识']} ${sB.sample.byteLength}B` : 'missing')

  // 回到保持打开的登记页：不另行选择采样，证据仍是首采 120B
  await pageA.bringToFront()
  await sleep(500)
  const stillBytes = await pageA.textContent('[data-testid=bound-bytes]')
  const stillContent = await pageA.textContent('[data-testid=bound-content]')
  check('登记页未被重采改写（仍为 120B）', stillBytes.includes('120 字节') && stillContent === written120.value, stillBytes)

  // 直接提交记录违规
  await pageA.click('[data-testid=submit-violation]')
  await pageA.waitForURL(/#\/case\/\d+$/, { timeout: 15000 })
  await pageA.waitForSelector('[data-testid=case-detail-modal]', { timeout: 10000 })
  const caseId = Number(pageA.url().match(/#\/case\/(\d+)/)[1])
  const vc1 = await pageA.evaluate((id) => window.__STORAGE_DESK__.violation.get(id), caseId)
  check('事件已登记且为待确认', vc1 && vc1.status === '待确认', `${vc1?.caseCode} ${vc1?.status}`)
  check('事件只绑定首采一笔：120B 与首采时刻/原文',
    vc1?.evidence?.storageRecordId === s1.id && vc1.evidence.byteLength === 120 &&
    vc1.evidence.sampledAt === s1.sampledAt && vc1.evidence.content === written120.value,
    `bound=${vc1?.evidence?.recordCode} ${vc1?.evidence?.byteLength}B`)
  check('事件未绑定 40B 重采', vc1?.evidence?.storageRecordId !== s2.id)

  // 下一班复查：120 >= 100 → 留复查记录并可继续
  await pageA.fill('[data-testid=review-note]', '下一班复查：正式证据 120 字节达到 100 阈值，原文与审计记录一致，同意继续办理')
  await pageA.click('[data-testid=add-review]')
  await pageA.waitForSelector('[data-testid=review-verdict]', { timeout: 10000 })
  const verdict = await pageA.textContent('[data-testid=review-verdict]')
  const reviewMsg = await pageA.textContent('[data-testid=case-action-message]')
  check('复查记录结论为达到阈值', verdict.includes('达到，可继续办理'), verdict)
  check('复查回执提示可继续确认', reviewMsg.includes('可继续确认'), reviewMsg)
  const reviewsCount = await pageA.evaluate((id) => window.__STORAGE_DESK__.violation.get(id).reviews.length, caseId)
  check('复查记录已持久化（1 条）', reviewsCount === 1, `${reviewsCount} 条`)

  // 确认
  const confirmDisabledBefore = await pageA.locator('[data-testid=confirm-event]').isDisabled()
  check('120B 证据下确认按钮可用', confirmDisabledBefore === false)
  await pageA.click('[data-testid=confirm-event]')
  await pageA.waitForSelector('[data-testid=confirmed-banner]', { timeout: 10000 })
  const confirmMsg = await pageA.textContent('[data-testid=case-action-message]')
  const vc2 = await pageA.evaluate((id) => window.__STORAGE_DESK__.violation.get(id), caseId)
  check('事件确认成功', vc2.status === '已确认' && !!vc2.confirmedAt, vc2.status)
  check('确认回执说明证据锁定', confirmMsg.includes('已确认') && confirmMsg.includes('锁定'), confirmMsg)
  check('确认后证据快照仍是 120B 首采', vc2.evidence.byteLength === 120 && vc2.evidence.storageRecordId === s1.id && vc2.evidence.content === written120.value)

  // 确认后再做一次审计（S3），不能改写已确认证据
  await pageB.bringToFront()
  await pageB.fill('[data-testid=console-manuscript]', MS_A)
  await pageB.click('[data-testid=fill-40]')
  await pageB.click('[data-testid=write-and-audit]')
  await pageB.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('已留档'), { timeout: 15000 })
  const groupA3 = await getRecordViaApi(pageB, `r['稿件标识']==='${MS_A}' && r['键名列表']==='${KEY}'`)
  const s3 = groupA3[groupA3.length - 1]
  check('确认后新增第三次采样（40B）', s3 && s3.id !== s1.id && s3.sample.byteLength === 40, `${s3?.recordCode}`)
  const vc3 = await pageA.evaluate((id) => window.__STORAGE_DESK__.violation.get(id), caseId)
  check('再审计后已确认证据未被改写', vc3.status === '已确认' && vc3.evidence.byteLength === 120 && vc3.evidence.content === written120.value && vc3.evidence.sampledAt === s1.sampledAt)

  // 重新打开违规事件列表 → 从正式关联采样回查
  await pageA.goto(`${BASE}/storage#/cases`, { waitUntil: 'networkidle' })
  await pageA.waitForSelector(`[data-testid=row-${caseId}]`, { timeout: 15000 })
  await pageA.click(`[data-testid=review-${caseId}]`)
  await pageA.waitForSelector('[data-testid=case-detail-modal]')
  await pageA.waitForSelector(`[data-testid=trace-row-${s1.id}]`)
  await pageA.waitForSelector(`[data-testid=trace-row-${s2.id}]`)
  const evBytes = await pageA.textContent('[data-testid=evidence-bytes]')
  const evContent = await pageA.textContent('[data-testid=event-evidence-content]')
  check('重开事件后正式证据仍为 120B 首采原文', evBytes.includes('120 字节') && evContent === written120.value, evBytes)
  const traceS1Content = await pageA.textContent(`[data-testid=trace-content-${s1.id}]`)
  const traceS2Content = await pageA.textContent(`[data-testid=trace-content-${s2.id}]`)
  const traceS1Result = await pageA.textContent(`[data-testid=trace-result-${s1.id}]`)
  const traceS2Result = await pageA.textContent(`[data-testid=trace-result-${s2.id}]`)
  check('回查展示原发现 120B 实际内容', traceS1Content === written120.value && traceS1Result.includes('120'), `contentLen=${traceS1Content.length}`)
  check('回查展示后来重采 40B 实际内容与结果', traceS2Content === written40.value && traceS2Result.includes('40'), `contentLen=${traceS2Content.length}`)
  const formalTag = await pageA.locator(`[data-testid=trace-row-${s1.id}] [data-testid=formal-linked-tag]`).count()
  check('正式关联标记落在首采 S1', formalTag === 1)
  const otherVisible = await pageA.locator('[data-testid=other-manuscript-records]').isVisible()
  const otherRow = await pageA.locator(`[data-testid=other-record-${sB.id}]`).count()
  const bInTrace = await pageA.locator(`[data-testid=trace-row-${sB.id}]`).count()
  check('另一稿件同名记录单独列出且不进入回查组', otherVisible && otherRow === 1 && bInTrace === 0)

  report.overlap = { caseId, s1: s1.id, s2: s2.id, sB: sB.id, s3: s3?.id }
  await context.close()
}

async function measureSmallList(browser) {
  console.log('\n[3] 普通小清单场景（48B < 100 阈值，复查留痕、确认阻断）')
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  await disableCache(page)
  await page.goto(`${BASE}/storage`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid=sampling-console]')

  await page.fill('[data-testid=console-manuscript]', '普通小清单稿')
  await page.fill('[data-testid=console-key]', 'small.list.key')
  await page.click('[data-testid=fill-small]')
  await page.click('[data-testid=write-and-audit]')
  await page.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('48 字节'), { timeout: 15000 })
  const recs = await getRecordViaApi(page, `r['稿件标识']==='普通小清单稿' && r['键名列表']==='small.list.key'`)
  const s = recs[recs.length - 1]
  check('小清单采样实际 48B', s && s.sample.byteLength === 48, s ? s.recordCode : 'missing')

  await page.click(`[data-testid=register-violation-${s.id}]`)
  await page.waitForSelector('[data-testid=register-bound-sampling]')
  await page.waitForFunction(() => (document.querySelector('[data-testid=bound-bytes]')?.textContent || '').includes('48 字节'))
  await page.click('[data-testid=submit-violation]')
  await page.waitForURL(/#\/case\/\d+$/, { timeout: 15000 })
  await page.waitForSelector('[data-testid=case-detail-modal]')
  const caseId = Number(page.url().match(/#\/case\/(\d+)/)[1])
  const vc = await page.evaluate((id) => window.__STORAGE_DESK__.violation.get(id), caseId)
  check('小清单场景完成一次违规登记', vc && vc.status === '待确认' && vc.evidence.byteLength === 48, vc?.caseCode)

  await page.fill('[data-testid=review-note]', '小清单复查：正式证据仅 48 字节，低于 100 阈值，保留复查记录，不作超限确认')
  await page.click('[data-testid=add-review]')
  await page.waitForSelector('[data-testid=review-verdict]')
  const verdict = await page.textContent('[data-testid=review-verdict]')
  check('复查结论为未达阈值并留痕', verdict.includes('未达到，不予超限确认'), verdict)
  const confirmDisabled = await page.locator('[data-testid=confirm-event]').isDisabled()
  check('确认按钮在 <100B 时禁用', confirmDisabled === true)
  const gate = await page.evaluate((id) => window.__STORAGE_DESK__.violation.confirm(id), caseId)
  check('服务层硬门禁拒绝确认并给出原因', gate.ok === false && gate.message.includes('低于 100 字节'), gate.message)
  const after = await page.evaluate((id) => window.__STORAGE_DESK__.violation.get(id), caseId)
  check('事件仍为待确认且复查记录保留', after.status === '待确认' && after.reviews.length === 1)

  // 重开页面验证复查记录持久化 + 采样详情
  await page.goto(`${BASE}/storage#/case/${caseId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid=case-detail-modal]')
  await page.waitForSelector('[data-testid=review-item-1]')
  const evidence = await page.textContent('[data-testid=evidence-bytes]')
  const trace = await page.locator(`[data-testid=trace-row-${s.id}]`).count()
  check('重开后复查记录仍在', true)
  check('正式事件及采样详情可查（48B 回查卡片存在）', evidence.includes('48 字节') && trace === 1, evidence)

  report.small = { caseId, samplingId: s.id }
  await context.close()
}

async function vueSmoke(browser) {
  console.log('\n[4] Vue 工作台内 /storage 集成冒烟（经侧边栏进入）')
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.nav-item')
  await page.click('a.nav-item[href="/storage"]')
  await page.waitForSelector('[data-testid=sampling-console]', { timeout: 15000 })
  await page.click('[data-testid=fill-120]')
  await page.click('[data-testid=write-and-audit]')
  await page.waitForFunction(() => (document.querySelector('[data-testid=console-message]')?.textContent || '').includes('已留档'), { timeout: 15000 })
  const msg = await page.textContent('[data-testid=console-message]')
  check('Vue 版存储审计页可完成采样审计', msg.includes('120 字节'), msg.slice(0, 120))
  report.vueSmoke = { ok: true }
  await context.close()
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await measureBudget(browser)
    await measureOverlap(browser)
    await measureSmallList(browser)
    await vueSmoke(browser)
  } catch (error) {
    console.error('\n💥  harness 异常:', error)
    report.failures.push(`harness exception: ${error.stack || error.message}`)
  } finally {
    await browser.close()
  }
  fs.writeFileSync('/workspace/verify/results.json', JSON.stringify(report, null, 2))
  console.log('\n================ 汇总 ================')
  console.log(`预算 CDP 合计: ${report.budget?.cdpTotal ?? 'N/A'} / ${THRESHOLD} B`)
  console.log(`交叠场景:`, report.overlap)
  console.log(`小清单场景:`, report.small)
  console.log(`失败项: ${report.failures.length}`)
  if (report.failures.length) {
    for (const f of report.failures) console.log('  - ' + f)
    process.exit(1)
  }
  console.log('全部检查通过 ✅')
})()
