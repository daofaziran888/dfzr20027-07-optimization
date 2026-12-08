/**
 * 移动端工作台（public/desk）DOM 级测试。
 * 用 jsdom 加载真实 index.html + main.js，验证查询排序、413 的两种处置、
 * 414 独立办理以及重开后的去向。
 */
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const DESK_DIR = resolve(__dirname, '../public/desk')
const html = readFileSync(resolve(DESK_DIR, 'index.html'), 'utf8')
const bodyHtml = html.match(/<body>([\s\S]*)<\/body>/i)?.[1] ?? html

/** 现场观察区使用 IndexedDB；这里用一个最小可用的对象存储桩。 */
/** 让测试里的按钮点击捕捉到应用设置的异常，避免「点了没反应」。 */
let clickError: Error | null = null
function installErrorCapture() {
  clickError = null
  window.addEventListener('error', (event) => {
    clickError = event.error instanceof Error ? event.error : new Error(String(event.message))
  })
  const originalNotify = document.getElementById('status')
  if (originalNotify) originalNotify.textContent = ''
}

function installIndexedDbStub() {
  const db = {
    createObjectStore() {},
    transaction() {
      const tx: {
        oncomplete?: () => void
        onabort?: () => void
        objectStore: () => Record<string, unknown>
      } = {
        objectStore: () => ({
          getAll() {
            const request: { result?: unknown; onsuccess?: () => void; onerror?: () => void } = {}
            setTimeout(() => {
              request.result = []
              request.onsuccess?.()
            }, 0)
            return request
          },
          put() {
            setTimeout(() => tx.oncomplete?.(), 0)
            return {}
          },
        }),
      }
      return tx
    },
  }
  vi.stubGlobal('indexedDB', {
    open() {
      const request: {
        result?: unknown
        onsuccess?: () => void
        onerror?: () => void
        onupgradeneeded?: () => void
      } = {}
      setTimeout(() => {
        request.result = db
        request.onupgradeneeded?.()
        request.onsuccess?.()
      }, 0)
      return request
    },
  })
}

async function bootDesk({ resetStorage = true } = {}) {
  document.body.innerHTML = bodyHtml
  if (resetStorage) window.localStorage.clear()
  window.history.replaceState(null, '', '/desk/index.html')
  installIndexedDbStub()
  installErrorCapture()
  vi.resetModules()
  // 每次重新执行模块，模拟重开页面（模块缓存已重置）
  await import('../public/desk/main.js')
  await waitFor(() => Boolean(document.querySelector('#contacts article')))
}

function waitFor(predicate: () => boolean, timeout = 2000) {
  const start = Date.now()
  return new Promise<void>((resolvePromise, reject) => {
    const tick = () => {
      if (predicate()) return resolvePromise()
      if (Date.now() - start > timeout) return reject(new Error('等待界面刷新超时'))
      setTimeout(tick, 10)
    }
    tick()
  })
}

function buttonByTestId(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

async function click(testId: string) {
  const target = buttonByTestId(testId)
  if (!target) throw new Error(`找不到按钮 ${testId}`)
  ;(target as HTMLButtonElement).click()
  await new Promise((resolve) => setTimeout(resolve, 20))
  if (clickError) throw clickError
  const status = document.getElementById('status')
  if (status?.textContent && status.classList.contains('error')) {
    throw new Error(status.textContent)
  }
}

function selectRiver(value: string) {
  const select = document.querySelector<HTMLSelectElement>('#river')!
  select.value = value
  select.dispatchEvent(new Event('change'))
}

function setCredential(value: string) {
  const input = document.querySelector<HTMLInputElement>('#credential')!
  input.value = value
}

function contactNames() {
  return Array.from(document.querySelectorAll('#contacts article .card-head strong')).map(
    (el) => (el.textContent || '').trim(),
  )
}

function contactCard(name: string) {
  return Array.from(document.querySelectorAll('#contacts article')).find((card) =>
    card.textContent?.includes(name),
  )
}

beforeEach(async () => {
  await bootDesk()
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('移动端应急通讯查询', () => {
  it('默认选本河段，已接班且可回拨的号码排在最前', () => {
    expect(contactNames()[0]).toBe('林晓东')
    const first = document.querySelector('#contacts article')!
    expect(first.textContent).toContain('北江干流城区段巡查队')
    expect(first.textContent).toContain('已接班')
    expect(first.textContent).toContain('可回拨')
    expect(first.textContent).toContain('优先可接听')
  })

  it('切换河段后同名副班按单位和河段区分', () => {
    selectRiver('东湖支流')
    const lin = contactCard('林晓东')!
    expect(lin.textContent).toContain('东湖排涝站')
    expect(lin.textContent).toContain('东湖支流')
    expect(lin.textContent).not.toContain('北江干流城区段巡查队')
    expect(document.querySelector('#contacts')!.textContent).not.toContain('另一河段')
  })

  it('弱网时可输入关键字稳定筛选，不出现另一河段的同名者', () => {
    const input = document.querySelector<HTMLInputElement>('#contact-search')!
    input.value = '林晓东'
    input.dispatchEvent(new Event('input'))
    expect(contactNames()[0]).toBe('林晓东')
    expect(contactCard('林晓东')!.textContent).toContain('北江干流城区段巡查队')
    expect(document.querySelector('#contacts')!.textContent).not.toContain('东湖排涝站')
  })
})

describe('移动端 413 凭据核对', () => {
  it('从值班安排凭值班拨号凭据打开 413，核对回拨与核对内容', async () => {
    setCredential('DUTY-BJ-20260822-N-7C31')
    await click('open-413')
    await waitFor(() => Boolean(buttonByTestId('receipt-413')))
    const card = buttonByTestId('receipt-413')!
    expect(card.textContent).toContain('当前回拨还能发起')
    expect(card.textContent).toContain('不可以')
    expect(card.textContent).toContain('核对 19:59 原接听人何涛')
    expect(card.textContent).toContain('原通报号 413')
    expect(card.textContent).toContain('确认接续说明已到位')
    expect(card.textContent).toContain('林晓东')
    expect(card.textContent).not.toContain('东湖排涝站')
    expect(buttonByTestId('acknowledge-main')).toBeTruthy()
    expect(buttonByTestId('retain-deputy')).toBeTruthy()
  })
})

describe('移动端 413 冲突处置', () => {
  it('认可主班已接听：回拨取消，不再当第一次通知，414 仍可独立办理', async () => {
    setCredential('DUTY-BJ-20260822-N-7C31')
    await click('open-413')
    await waitFor(() => Boolean(buttonByTestId('acknowledge-main')))
    await click('acknowledge-main')
    await waitFor(() => Boolean(buttonByTestId('receipt-result')))
    const card = buttonByTestId('receipt-413')!
    expect(card.textContent).toContain('已处置：主班已接听')
    expect(card.textContent).toContain('回拨取消为接听核对')
    expect(card.textContent).toContain('何涛')
    expect(document.querySelector('#queue')!.textContent).not.toContain('通报 413')
    expect(document.querySelector('#queue')!.textContent).toContain('通报 414')

    await click('trail-414')
    await waitFor(() => Boolean(buttonByTestId('trail-status')))
    expect(buttonByTestId('trail-status')!.textContent).toContain('待办理')
    await click('handle-414')
    await waitFor(
      () => !document.querySelector('#queue')!.textContent?.includes('通报 414'),
    )
    expect(contactNames()[0]).toBe('林晓东')
  })

  it('保留副班本次办理：改确认接续说明，仍不能当第一次通知', async () => {
    setCredential('DUTY-BJ-20260822-N-7C31')
    await click('open-413')
    await waitFor(() => Boolean(buttonByTestId('retain-deputy')))
    await click('retain-deputy')
    await waitFor(() => Boolean(buttonByTestId('receipt-result')))
    const card = buttonByTestId('receipt-413')!
    expect(card.textContent).toContain('已处置：副班保留本次办理')
    expect(card.textContent).toContain('确认接续说明是否传给新班')
    expect(card.textContent).toContain('可以')
    expect(buttonByTestId('save-followup-callback')).toBeTruthy()
  })

  it('重复保存同一次回拨动作不会让 413 重新入队', async () => {
    setCredential('DUTY-BJ-20260822-N-7C31')
    await click('open-413')
    await waitFor(() => Boolean(buttonByTestId('acknowledge-main')))
    await click('acknowledge-main')
    await waitFor(() => Boolean(buttonByTestId('receipt-repeat')))
    await click('receipt-repeat')
    await click('receipt-repeat')
    expect(document.querySelector('#queue')!.textContent).not.toContain('通报 413')
    expect(buttonByTestId('receipt-trail')?.textContent).toContain('入队：否')
    expect(buttonByTestId('receipt-trail')?.textContent).toContain('不再按第一次通知')
    // 重开页面后（重新从 localStorage 装载），413 仍在出队状态，414 仍可独立办理。
    await bootDesk({ resetStorage: false })
    expect(document.querySelector('#queue')!.textContent).not.toContain('通报 413')
    await click('open-413')
    await waitFor(() => Boolean(buttonByTestId('receipt-result')))
    expect(buttonByTestId('receipt-result')!.textContent).toContain('已处置')
    await click('handle-414')
    await waitFor(() => !document.querySelector('#queue')!.textContent?.includes('通报 414'))
  })
})
