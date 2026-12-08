/**
 * 应急通讯查询 + 值班回执（413 / 414）
 * 直接测试 public/desk/emergency.js 的纯数据逻辑。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import * as desk from '../public/desk/emergency.js'

const MAIN_SECTION = '北江干流城区段'
const OTHER_SECTION = '东湖支流'
const BJ_CREDENTIAL = 'DUTY-BJ-20260822-N-7C31'
const DH_CREDENTIAL = 'DUTY-DH-20260822-N-9A42'

function freshState() {
  return desk.resetEmergencyState()
}

describe('应急通讯查询 - 本河段排序', () => {
  it('已接班且可以回拨的号码排在前面', () => {
    const state = freshState()
    const rows = desk.queryContacts(state.通讯录, { 河段: MAIN_SECTION })
    expect(rows.length).toBeGreaterThan(0)
    const first = rows[0]
    expect(desk.hasTakenOver(first)).toBe(true)
    expect(desk.isCallable(first)).toBe(true)
    expect(first.姓名).toBe('林晓东')
    expect(first.单位).toBe('北江干流城区段巡查队')

    // 「可回拨但还没接班」和「已接班但不可回拨」都排在已接班可回拨之后。
    const callableNotOnDuty = rows.findIndex((row) => row.姓名 === '赵明')
    const onDutyNotCallable = rows.findIndex((row) => row.姓名 === '周凯')
    expect(callableNotOnDuty).toBeGreaterThan(0)
    expect(onDutyNotCallable).toBeGreaterThan(0)
  })

  it('同名联系人按单位和河段定位，不互相顶替', () => {
    const state = freshState()
    const mainRows = desk.queryContacts(state.通讯录, { 河段: MAIN_SECTION })
    const otherRows = desk.queryContacts(state.通讯录, { 河段: OTHER_SECTION })
    const mainLin = mainRows.find((row) => row.姓名 === '林晓东')
    const otherLin = otherRows.find((row) => row.姓名 === '林晓东')
    expect(mainLin).toBeTruthy()
    expect(otherLin).toBeTruthy()
    expect(mainLin.单位).toBe('北江干流城区段巡查队')
    expect(otherLin.单位).toBe('东湖排涝站')
    expect(desk.contactKey(mainLin)).not.toBe(desk.contactKey(otherLin))
    expect(desk.contactLocation(mainLin)).toContain('北江')
    expect(desk.contactLocation(otherLin)).toContain('东湖')
  })

  it('查询本河段时不会混入另一河段的同名副班', () => {
    const state = freshState()
    const rows = desk.queryContacts(state.通讯录, { 河段: MAIN_SECTION })
    expect(rows.every((row) => row.河段 === MAIN_SECTION)).toBe(true)
    expect(rows.some((row) => row.单位 === '东湖排涝站')).toBe(false)
  })
})

describe('413 可回拨人 / 领取资格', () => {
  it('413 的可回拨人只来自本河段本班，另一个河段同名者不算', () => {
    const state = freshState()
    const eligible = desk.eligibleCallbackContacts(state, 413)
    expect(eligible.length).toBe(1)
    expect(eligible[0].姓名).toBe('林晓东')
    expect(eligible[0].河段).toBe(MAIN_SECTION)
    expect(eligible[0].单位).toBe('北江干流城区段巡查队')
    const other = state.通讯录.find(
      (row) => row.姓名 === '林晓东' && row.河段 === OTHER_SECTION,
    )
    expect(desk.canClaimNotification(state, 413, other)).toBe(false)
    expect(desk.canClaimNotification(state, 413, eligible[0])).toBe(true)
  })

  it('未接班或不可回拨的人没有领取资格', () => {
    const state = freshState()
    const zhao = state.通讯录.find((row) => row.姓名 === '赵明')
    const zhou = state.通讯录.find((row) => row.姓名 === '周凯')
    expect(desk.canClaimNotification(state, 413, zhao)).toBe(false)
    expect(desk.canClaimNotification(state, 413, zhou)).toBe(false)
  })
})

describe('凭值班拨号凭据打开 413', () => {
  it('能核对当前回拨是否还能发起以及实际核对内容', () => {
    const state = freshState()
    const inspection = desk.inspectNotification(state, 413, BJ_CREDENTIAL)
    expect(inspection.ok).toBe(true)
    expect(inspection.通报号).toBe('413')
    expect(inspection.当前回拨是否还能发起).toBe(false)
    expect(inspection.可作为首次回拨发起).toBe(false)
    expect(inspection.实际核对内容).toContain('19:59')
    expect(inspection.实际核对内容).toContain('何涛')
    expect(inspection.实际核对内容).toContain('接续说明')
    expect(inspection.实际核对内容).toContain('413')
  })

  it('其他河段的凭据不能打开北江 413', () => {
    const state = freshState()
    const inspection = desk.inspectNotification(state, 413, DH_CREDENTIAL)
    expect(inspection.ok).toBe(false)
    expect(inspection.message).toContain('东湖支流')
  })
})

describe('413 冲突的两种处置', () => {
  it('认可主班已接听：回拨取消为接听核对，不再当第一次通知', () => {
    const state = freshState()
    const result = desk.resolve413Conflict('main-answered', { state, 操作人: '林晓东' })
    expect(result.ok).toBe(true)
    const after = desk.inspectNotification(413, BJ_CREDENTIAL, { state: result.state })
    const notification = after.通知
    expect(notification.处理结果).toBe('主班已接听')
    expect(notification.回拨状态).toContain('取消')
    expect(notification.联系目的).toBe('接听核对')
    expect(notification.首次通知).toBe(false)
    expect(notification.入队).toBe(false)
    expect(after.可作为首次回拨发起).toBe(false)
  })

  it('保留副班本次办理：联系目的改为确认接续说明是否传给新班', () => {
    const state = freshState()
    const result = desk.resolve413Conflict('deputy-retained', { state, 操作人: '林晓东' })
    expect(result.ok).toBe(true)
    const after = desk.inspectNotification(413, BJ_CREDENTIAL, { state: result.state })
    const notification = after.通知
    expect(notification.处理结果).toBe('副班保留本次办理')
    expect(notification.联系目的).toBe('确认接续说明是否传给新班')
    expect(notification.首次通知).toBe(false)
    expect(notification.入队).toBe(false)
    expect(after.可作为首次回拨发起).toBe(false)
    // 保留办理后可以作为「接续核对」发起，而不是第一次通知。
    expect(after.当前回拨是否还能发起).toBe(true)
  })

  it('已处置后的 413 不能再当第一次通知重新处理', () => {
    const state = freshState()
    const first = desk.resolve413Conflict('main-answered', { state })
    const second = desk.resolve413Conflict('deputy-retained', { state: first.state })
    expect(second.ok).toBe(false)
    expect(second.message).toContain('不能再当第一次通知')
    const repeat = desk.resolve413Conflict('main-answered', { state: first.state })
    expect(repeat.ok).toBe(true)
    expect(repeat.duplicate).toBe(true)
    expect(repeat.requeued).toBe(false)
  })

  it('两种处置都保留 19:59 的原接听人和原通报号', () => {
    for (const strategy of ['main-answered', 'deputy-retained']) {
      const state = freshState()
      const result = desk.resolve413Conflict(strategy, { state })
      const notification = desk.findNotification(result.state, 413)
      expect(notification.实际接听说明.接听人).toBe('何涛')
      expect(notification.实际接听说明.通报号).toBe('413')
      expect(notification.实际接听说明.接听时间).toBe('19:59')
      expect(notification.原接听人).toBe('何涛')
      expect(notification.原通报号).toBe('413')
    }
  })
})

describe('回拨动作保存幂等', () => {
  it('同一次回拨动作重复保存不会让通报重新入队', () => {
    const state = freshState()
    const first = desk.saveCallbackAction(
      { 动作: '回拨 413', 操作人: '林晓东', 动作键: 'CALLBACK-413-20260822' },
      { state },
    )
    expect(first.ok).toBe(true)
    expect(first.duplicate).toBe(false)
    expect(first.requeued).toBe(false)
    const second = desk.saveCallbackAction(
      { 动作: '回拨 413', 操作人: '林晓东', 动作键: 'CALLBACK-413-20260822' },
      { state: first.state },
    )
    expect(second.ok).toBe(true)
    expect(second.duplicate).toBe(true)
    expect(second.requeued).toBe(false)
    const notification = desk.findNotification(second.state, 413)
    expect(notification.入队).toBe(false)
    expect(second.state.回拨动作记录.length).toBe(1)
    expect(desk.pendingNotifications(second.state).map((n) => n.通报号)).not.toContain('413')
  })
})

describe('414 独立办理 / 掉线重开', () => {
  it('处置 413 后 414 仍独立可办', () => {
    const state = freshState()
    const handled = desk.resolve413Conflict('main-answered', { state })
    const result = desk.handleNotification(414, { state: handled.state, 操作人: '林晓东' })
    expect(result.ok).toBe(true)
    const notification = desk.findNotification(result.state, 414)
    expect(notification.状态).toBe('已办理')
    expect(notification.入队).toBe(false)
    const trail = desk.notificationTrail(result.state, 414)
    expect(trail.去向).toContain('已办理')
  })

  it('掉线重开后能查到 413 的去向、414 未处理仍独立可办', () => {
    // 模拟写盘后再从存储里重新读一次（node 环境下为内存副本）。
    const state = freshState()
    const handled = desk.resolve413Conflict('deputy-retained', { state })
    desk.saveEmergencyState(handled.state)
    const reopened = desk.loadEmergencyState()
    const trail = desk.notificationTrail(reopened, 413)
    expect(trail.是否入队).toBe(false)
    expect(trail.首次通知).toBe(false)
    expect(trail.实际接听说明.接听人).toBe('何涛')
    expect(trail.实际接听说明.通报号).toBe('413')
    const pending = desk.pendingNotifications(reopened).map((n) => n.通报号)
    expect(pending).toContain('414')
    expect(pending).not.toContain('413')
    const handle414 = desk.handleNotification(414, { state: reopened })
    expect(handle414.ok).toBe(true)
    expect(desk.findNotification(handle414.state, 414).状态).toBe('已办理')
  })

  it('重新打开时实际接听说明不会被其他处置覆盖原接听人/原通报号', () => {
    const state = freshState()
    const tampered = JSON.parse(JSON.stringify(state))
    const notification = desk.findNotification(tampered, 413)
    notification.实际接听说明.接听人 = '林晓东'
    notification.实际接听说明.通报号 = '999'
    const merged = desk.loadEmergencyState()
    expect(merged).toBeTruthy()
    const saved = desk.saveEmergencyState(tampered)
    const reopened = desk.loadEmergencyState()
    const note = desk.findNotification(saved, 413).实际接听说明
    expect(note.接听人).toBe('何涛')
    expect(note.通报号).toBe('413')
    expect(desk.findNotification(reopened, 413).实际接听说明.接听人).toBe('何涛')
  })
})
