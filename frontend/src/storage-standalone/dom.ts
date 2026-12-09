/** 极简 DOM 构造辅助：所有用户文本走 textContent，避免注入。 */

export type Child = Node | string | number | boolean | null | undefined | false

export interface ElOptions {
  class?: string
  className?: string
  id?: string
  testid?: string
  text?: string
  html?: string
  href?: string
  list?: string
  attrs?: Record<string, string | number | boolean>
  dataset?: Record<string, string>
  style?: string
  value?: string
  checked?: boolean
  disabled?: boolean
  placeholder?: string
  rows?: number
  type?: string
  name?: string
  title?: string
  ariaLabel?: string
  role?: string
  onClick?: (event: MouseEvent) => void
  onInput?: (event: Event) => void
  onChange?: (event: Event) => void
  onSubmit?: (event: SubmitEvent) => void
  onKeydown?: (event: KeyboardEvent) => void
}

const SVG_NS = 'http://www.w3.org/2000/svg'

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, options: ElOptions = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (options.class) node.className = options.class
  if (options.className) node.className = options.className
  if (options.id) node.id = options.id
  if (options.testid) node.setAttribute('data-testid', options.testid)
  if (options.text !== undefined) node.textContent = String(options.text)
  if (options.html !== undefined) node.innerHTML = options.html
  if (options.href !== undefined) node.setAttribute('href', options.href)
  if (options.list !== undefined) node.setAttribute('list', options.list)
  if (options.style) node.setAttribute('style', options.style)
  if (options.placeholder !== undefined) node.setAttribute('placeholder', options.placeholder)
  if (options.title !== undefined) node.setAttribute('title', options.title)
  if (options.ariaLabel) node.setAttribute('aria-label', options.ariaLabel)
  if (options.role) node.setAttribute('role', options.role)
  if (options.rows !== undefined && 'rows' in node) (node as HTMLTextAreaElement).rows = options.rows
  if (options.type && 'type' in node) (node as HTMLInputElement).type = options.type
  if (options.name) node.setAttribute('name', options.name)
  if (options.checked) (node as HTMLInputElement).checked = true
  if (options.disabled) (node as HTMLButtonElement).disabled = true
  if (options.dataset) {
    for (const [key, value] of Object.entries(options.dataset)) node.dataset[key] = value
  }
  if (options.attrs) {
    for (const [key, value] of Object.entries(options.attrs)) {
      if (value !== undefined && value !== null && value !== false) node.setAttribute(key, String(value))
    }
  }
  if (options.onClick) node.addEventListener('click', (event) => options.onClick?.(event as MouseEvent))
  if (options.onInput) node.addEventListener('input', (event) => options.onInput?.(event))
  if (options.onChange) node.addEventListener('change', (event) => options.onChange?.(event))
  if (options.onSubmit) node.addEventListener('submit', (event) => options.onSubmit?.(event as SubmitEvent))
  if (options.onKeydown) node.addEventListener('keydown', (event) => options.onKeydown?.(event as KeyboardEvent))
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === '') continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  // value 在子节点（如 <option>）挂载后再赋值，保证 select 能选中对应项。
  if (options.value !== undefined && 'value' in node) {
    ;(node as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLOptionElement).value = options.value
  }
  return node
}

export function svgEl(tag: string, options: ElOptions = {}, ...children: Child[]): SVGElement {
  const node = document.createElementNS(SVG_NS, tag)
  if (options.class) node.setAttribute('class', options.class)
  if (options.testid) node.setAttribute('data-testid', options.testid)
  if (options.text !== undefined) node.textContent = String(options.text)
  for (const [key, value] of Object.entries(options.attrs ?? {})) node.setAttribute(key, String(value))
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === '') continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return node as SVGElement
}

export function qs<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T | null {
  return root.querySelector<T>(selector)
}

export function qsa<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] {
  return Array.from(root.querySelectorAll<T>(selector))
}

export function testid(id: string, root: ParentNode = document): HTMLElement | null {
  return qs<HTMLElement>(`[data-testid="${CSS.escape(id)}"]`, root)
}

export function testidAll(id: string, root: ParentNode = document): HTMLElement[] {
  return qsa<HTMLElement>(`[data-testid="${CSS.escape(id)}"]`, root)
}

export function textOf(id: string, root: ParentNode = document): string {
  return testid(id, root)?.textContent?.trim() ?? ''
}

export function clearNode(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild)
}

/** 转义为安全的 HTML 文本（仅在必须拼 HTML 时使用）。 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
