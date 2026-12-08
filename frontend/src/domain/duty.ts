import type { EntryRow } from '@/data/types'
import {
  ORIGINAL_413_NOTE,
  dutyCredentials,
  dutyNotifications,
  type DutyCredential,
  type DutyNotification,
} from '@/data/emergency'

export const MODULE = 'duty'
export const ENTITY = '值班表'
export const NAME = '值班安排'
export const OPERATION_TERM = "提交确认"
export const FIELDS = ["值班日期", "班次", "值班人员", "负责区域", "交接事项", "上级联络", "拨号凭据", "备注"]
export const REQUIRED_FIELDS = ["值班日期", "班次", "值班人员"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"提交确认": "待确认", "提交值班表": "已确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function normalizeNotificationNo(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^N-/, '')
    .replace(/^通报/, '')
    .replace(/^#/, '')
}

export function findNotificationByNo(
  notifications: DutyNotification[],
  value: unknown,
): DutyNotification | null {
  const no = normalizeNotificationNo(value)
  return notifications.find((item) => normalizeNotificationNo(item.通报号) === no) || null
}

export function credentialForDuty(row: EntryRow, credentials = dutyCredentials()): DutyCredential | null {
  const code = String(row.拨号凭据 ?? '').trim()
  if (!code) return null
  return credentials.find((item) => item.凭据 === code) || null
}

export type ReceiptInspection = {
  ok: boolean
  message: string
  通知?: DutyNotification
  凭据?: DutyCredential
  当前回拨是否还能发起: boolean
  可作为首次回拨发起: boolean
  实际核对内容: string
  可回拨人?: EntryRow | null
}

/**
 * 从值班安排凭值班拨号凭据打开 413：核对当前回拨是否还能发起、实际要核对的内容。
 * 可回拨人由调用方传入本河段排序后的通讯录。
 */
export function inspectByCredential(
  row: EntryRow,
  credentialCode: string,
  notifications: DutyNotification[] = dutyNotifications(),
  contacts: EntryRow[] = [],
): ReceiptInspection {
  const credential = (dutyCredentials()).find(
    (item) => item.凭据 === String(credentialCode ?? '').trim(),
  )
  if (!credential) {
    return {
      ok: false,
      message: '值班拨号凭据无效或已过期',
      当前回拨是否还能发起: false,
      可作为首次回拨发起: false,
      实际核对内容: '',
      可回拨人: null,
    }
  }
  if (String(credential.河段) !== String(row.负责区域 ?? '') || credential.班次 !== '夜班') {
    return {
      ok: false,
      message: `凭据属于${credential.河段}，不能打开本值班表的通报`,
      当前回拨是否还能发起: false,
      可作为首次回拨发起: false,
      实际核对内容: '',
      可回拨人: null,
    }
  }
  const notification = findNotificationByNo(notifications, 413)
  if (!notification) {
    return {
      ok: false,
      message: '没有找到通报 413',
      当前回拨是否还能发起: false,
      可作为首次回拨发起: false,
      实际核对内容: '',
      可回拨人: null,
    }
  }
  const retained = notification.处理结果 === '副班保留本次办理'
  const isFirstNotification = notification.首次通知 !== false
  const canInitiate = retained && notification.回拨状态 === '可发起（接续核对）'
  const answerer = notification.实际接听说明?.接听人 || notification.原接听人 || '主班'
  const no = notification.实际接听说明?.通报号 || notification.原通报号 || '413'
  const content = `核对 19:59 原接听人${answerer}的接听说明（原通报号 ${no}）是否已传给新班，确认接续说明已到位`
  const candidate = contacts.find(
    (contact) =>
      String(contact.河段 ?? '') === String(row.负责区域 ?? '') &&
      String(contact.姓名 ?? '') === String(row.值班人员 ?? '').split(',')[1]?.trim() &&
      String(contact.已接班 ?? '') === '是' &&
      String(contact.可回拨 ?? '') === '是',
  )
  return {
    ok: true,
    message: '凭据有效，可核对 413 的回拨状态',
    通知: notification,
    凭据: credential,
    当前回拨是否还能发起: isFirstNotification ? false : canInitiate,
    可作为首次回拨发起: false,
    实际核对内容: content,
    可回拨人: candidate || null,
  }
}

/** 413 的两种处置：都不再当第一次通知，且都保留 19:59 原接听人/原通报号。 */
export function resolve413(
  notifications: DutyNotification[],
  strategy: 'main-answered' | 'deputy-retained',
  operator = '',
): { ok: boolean; message: string; notifications: DutyNotification[] } {
  const notification = findNotificationByNo(notifications, 413)
  if (!notification) return { ok: false, message: '没有找到通报 413', notifications }
  if (notification.处理结果) {
    const same =
      (strategy === 'main-answered' && notification.处理结果 === '主班已接听') ||
      (strategy === 'deputy-retained' && notification.处理结果 === '副班保留本次办理')
    return {
      ok: same,
      message: same
        ? '413 已按同一方案办理过，重复保存没有重新入队'
        : '413 已处置过，不能再当第一次通知重新办理',
      notifications,
    }
  }
  const next = notifications.map((item) => {
    if (item.通报号 !== '413') return { ...item }
    const base = {
      ...item,
      冲突: false,
      冲突已处置: true,
      首次通知: false,
      入队: false,
      队列状态: '已出队',
      处理时间: new Date().toISOString(),
      处理记录: [
        ...item.处理记录,
        { 动作: '处置 413 冲突', 操作人: operator, 时间: new Date().toISOString(), 说明: '' },
      ],
      实际接听说明: { ...ORIGINAL_413_NOTE },
      原接听人: ORIGINAL_413_NOTE.接听人,
      原通报号: ORIGINAL_413_NOTE.通报号,
    }
    if (strategy === 'main-answered') {
      return {
        ...base,
        状态: '已接听（回拨取消为接听核对）',
        回拨状态: '已取消（接听核对）',
        领取状态: '已结束（主班先接听）',
        领取资格: false,
        拨号状态: '未发起（已取消）',
        联系目的: '接听核对',
        处理结果: '主班已接听',
        处理结果说明:
          '认可主班何涛 19:59 已接听，副班未发起的回拨取消为接听核对，413 不再作为第一次通知办理',
      } as DutyNotification
    }
    return {
      ...base,
      状态: '待拨号（接续核对）',
      回拨状态: '可发起（接续核对）',
      领取状态: '已保留（接续核对）',
      领取资格: true,
      拨号状态: '未发起',
      联系目的: '确认接续说明是否传给新班',
      处理结果: '副班保留本次办理',
      处理结果说明:
        '保留副班林晓东本次办理，联系目的改为确认接续说明是否传给新班，不再当第一次通知办理',
    } as DutyNotification
  })
  return {
    ok: true,
    message:
      strategy === 'main-answered'
        ? '已认可主班 19:59 接听，413 回拨取消为接听核对，未重新入队'
        : '已保留副班本次办理，联系目的改为确认接续说明是否传给新班，未重新入队',
    notifications: next,
  }
}

/** 414（或其他未处理通报）独立办理，413 的处置不影响它。 */
export function handleByNo(
  notifications: DutyNotification[],
  value: unknown,
  operator = '',
): { ok: boolean; message: string; notifications: DutyNotification[] } {
  const no = normalizeNotificationNo(value)
  const notification = findNotificationByNo(notifications, no)
  if (!notification) return { ok: false, message: `没有找到通报 ${no}`, notifications }
  if (notification.状态 === '已办理') {
    return { ok: true, message: `通报 ${no} 已办理，重复保存不会重新入队`, notifications }
  }
  const next = notifications.map((item) =>
    item.通报号 === notification.通报号
      ? {
          ...item,
          状态: '已办理',
          回拨状态: '已接听',
          拨号状态: '已拨号',
          领取状态: '已办理',
          处理结果: '已办理',
          处理结果说明: `通报 ${no} 已独立办理并保存值班回执`,
          处理时间: new Date().toISOString(),
          入队: false,
          队列状态: '已出队',
          处理记录: [
            ...item.处理记录,
            { 动作: `办理通报 ${no}`, 操作人: operator, 时间: new Date().toISOString(), 说明: '' },
          ],
        }
      : { ...item },
  )
  return { ok: true, message: `通报 ${no} 已独立办理，未影响其他通报`, notifications: next }
}

export function pendingNotifications(notifications: DutyNotification[]): DutyNotification[] {
  return notifications.filter((item) => item.入队 && !item.处理结果)
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
