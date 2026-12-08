/**
 * 值班安排页内嵌值班回执面板：凭据打开 413、两种处置、414 独立办理、重复保存不入队。
 */
// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import ReceiptPanel from '../src/views/ReceiptPanel.vue'

async function freshMount({ reset = true } = {}) {
  if (reset) localStorage.clear()
  const wrapper = mount(ReceiptPanel)
  await flushPromises()
  return wrapper
}

function button(wrapper: ReturnType<typeof mount>, testId: string) {
  const target = wrapper.find(`[data-testid="${testId}"]`)
  expect(target.exists()).toBe(true)
  return target
}

describe('值班回执面板', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('凭值班拨号凭据打开 413，核对回拨是否还能发起及实际核对内容', async () => {
    const wrapper = await freshMount()
    await wrapper.find('[data-testid="receipt-credential"]').setValue('DUTY-BJ-20260822-N-7C31')
    await wrapper.find('[data-testid="open-413"]').trigger('submit')
    expect(wrapper.find('[data-testid="receipt-413"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="can-initiate"]').text()).toBe('不可以')
    expect(wrapper.find('[data-testid="verification-content"]').text()).toContain(
      '核对 19:59 原接听人何涛',
    )
    expect(wrapper.find('[data-testid="verification-content"]').text()).toContain('原通报号 413')
    expect(wrapper.find('[data-testid="original-answerer"]').text()).toBe('何涛')
    expect(wrapper.find('[data-testid="original-number"]').text()).toBe('413')
    expect(wrapper.find('[data-testid="eligible-callback"]').text()).toContain('林晓东')
    expect(wrapper.find('[data-testid="eligible-callback"]').text()).toContain(
      '北江干流城区段巡查队',
    )
    expect(wrapper.find('[data-testid="eligible-callback"]').text()).not.toContain('东湖排涝站')
  })

  it('认可主班已接听后回拨取消为接听核对，414 仍独立可办', async () => {
    const wrapper = await freshMount()
    await wrapper.find('[data-testid="receipt-credential"]').setValue('DUTY-BJ-20260822-N-7C31')
    await wrapper.find('[data-testid="open-413"]').trigger('submit')
    await button(wrapper, 'acknowledge-main').trigger('click')
    expect(wrapper.find('[data-testid="receipt-result"]').text()).toContain('已处置：主班已接听')
    expect(wrapper.find('[data-testid="receipt-result"]').text()).toContain('回拨取消为接听核对')
    expect(wrapper.find('[data-testid="queue-413"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="queue-414"]').exists()).toBe(true)

    await button(wrapper, 'handle-414').trigger('click')
    expect(wrapper.find('[data-testid="queue-414"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="trail-status"]').text()).toContain('已办理')
  })

  it('保留副班本次办理后联系目的改为确认接续说明，仍不能当第一次通知', async () => {
    const wrapper = await freshMount()
    await wrapper.find('[data-testid="receipt-credential"]').setValue('DUTY-BJ-20260822-N-7C31')
    await wrapper.find('[data-testid="open-413"]').trigger('submit')
    await button(wrapper, 'retain-deputy').trigger('click')
    expect(wrapper.find('[data-testid="receipt-result"]').text()).toContain('已处置：副班保留本次办理')
    expect(wrapper.find('[data-testid="receipt-413"]').text()).toContain('确认接续说明是否传给新班')
    expect(wrapper.find('[data-testid="can-initiate"]').text()).toBe('可以')
  })

  it('重复保存同一次回拨动作不会让 413 重新入队', async () => {
    const wrapper = await freshMount()
    await wrapper.find('[data-testid="receipt-credential"]').setValue('DUTY-BJ-20260822-N-7C31')
    await wrapper.find('[data-testid="open-413"]').trigger('submit')
    await button(wrapper, 'acknowledge-main').trigger('click')
    await button(wrapper, 'receipt-repeat').trigger('click')
    await button(wrapper, 'receipt-repeat').trigger('click')
    expect(wrapper.find('[data-testid="queue-413"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="trail-status"]').text()).toContain('主班已接听')
    expect(wrapper.find('[data-testid="receipt-trail"]').text()).toContain('入队：否')
    expect(wrapper.find('[data-testid="receipt-trail"]').text()).toContain('不再按第一次通知')
  })

  it('掉线重开后仍能查到 413 的去向，未处理的 414 独立可办', async () => {
    const first = await freshMount()
    await first.find('[data-testid="receipt-credential"]').setValue('DUTY-BJ-20260822-N-7C31')
    await first.find('[data-testid="open-413"]').trigger('submit')
    await button(first, 'acknowledge-main').trigger('click')
    first.unmount()

    // 重新打开页面：不清 localStorage，从其中还原通知状态
    const reopened = await freshMount({ reset: false })
    expect(reopened.find('[data-testid="queue-413"]').exists()).toBe(false)
    expect(reopened.find('[data-testid="queue-414"]').exists()).toBe(true)
    await reopened.find('[data-testid="receipt-credential"]').setValue('DUTY-BJ-20260822-N-7C31')
    await reopened.find('[data-testid="open-413"]').trigger('submit')
    expect(reopened.find('[data-testid="receipt-result"]').text()).toContain('主班已接听')
    await button(reopened, 'handle-414').trigger('click')
    expect(reopened.find('[data-testid="queue-414"]').exists()).toBe(false)
  })
})
