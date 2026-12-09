/** 独立页内部的轻量 hash 路由。 */

export type Route =
  | { name: 'storage' }
  | { name: 'register'; id: number }
  | { name: 'cases' }
  | { name: 'case'; id: number }

export function parseHash(hash: string = window.location.hash): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  if (parts[0] === 'register' && parts[1]) {
    const id = Number(parts[1])
    if (Number.isFinite(id)) return { name: 'register', id }
  }
  if (parts[0] === 'cases') return { name: 'cases' }
  if (parts[0] === 'case' && parts[1]) {
    const id = Number(parts[1])
    if (Number.isFinite(id)) return { name: 'case', id }
  }
  return { name: 'storage' }
}

export function goHash(hash: string): void {
  if (window.location.hash === hash) {
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    window.location.hash = hash
  }
}

export const HASH = {
  storage: '#/',
  cases: '#/cases',
  register: (id: number) => `#/register/${id}`,
  case: (id: number) => `#/case/${id}`,
}
