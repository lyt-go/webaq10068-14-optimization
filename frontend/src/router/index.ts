import { createRouter, createWebHistory } from 'vue-router'

// 路由级按需加载：存储审计 / 违规事件各自是独立轻量 chunk，
// 首开存储页不会拉入其它 15 个模块的领域逻辑与整包示例数据。
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: () => import('@/views/Overview.vue') },
    {
      path: '/storage',
      name: 'storage-audit',
      component: () => import('@/storage-audit/StorageAuditView.vue'),
    },
    {
      path: '/violation/new',
      name: 'violation-register',
      component: () => import('@/violation/ViolationRegisterView.vue'),
    },
    {
      path: '/violation',
      name: 'violation-cases',
      component: () => import('@/violation/ViolationCaseView.vue'),
    },
    { path: '/:moduleKey', name: 'module', component: () => import('@/views/WorkbenchView.vue'), props: true },
  ],
})

export default router
