import type { EntryRow } from '@/data/types'

export const MODULE = 'contact'
export const ENTITY = '通讯录'
export const NAME = '应急通讯'
export const OPERATION_TERM = "提交确认"
export const FIELDS = ["姓名", "单位", "职务", "联系电话", "河段", "班次", "是否值班", "已接班", "可回拨", "值班角色", "负责区域", "备注"]
export const REQUIRED_FIELDS = ["姓名", "单位", "职务"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"提交确认": "待确认", "提交通讯录": "已确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

function flag(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value > 0
  return ['是', 'true', '1', '已接班', '可', '可回拨'].includes(String(value ?? '').trim())
}

export function hasTakenOver(contact: EntryRow): boolean {
  return flag(contact.已接班) || flag(contact.是否接班)
}

export function isCallable(contact: EntryRow): boolean {
  return flag(contact.可回拨) || flag(contact.号码可回拨)
}

export function isDeputy(contact: EntryRow): boolean {
  return String(contact.值班角色 ?? '') === '副班' || flag(contact.授权回拨)
}

/** 同名联系人必须同时用单位和河段定位。 */
export function contactKey(contact: EntryRow): string {
  return `${contact.姓名 ?? ''}|${contact.单位 ?? ''}|${contact.河段 ?? ''}`
}

/** 排序优先级：已接班且可回拨最高。 */
export function contactRank(contact: EntryRow): number {
  const handover = hasTakenOver(contact)
  const callable = isCallable(contact)
  if (handover && callable) return 0
  if (callable) return 1
  if (handover) return 2
  return 3
}

export function sortContacts(contacts: EntryRow[]): EntryRow[] {
  return [...contacts].sort((a, b) => {
    const rankDiff = contactRank(a) - contactRank(b)
    if (rankDiff !== 0) return rankDiff
    const authDiff = Number(!isDeputy(a)) - Number(!isDeputy(b))
    if (authDiff !== 0) return authDiff
    const unitDiff = String(a.单位 ?? '').localeCompare(String(b.单位 ?? ''), 'zh-CN')
    if (unitDiff !== 0) return unitDiff
    const sectionDiff = String(a.河段 ?? '').localeCompare(String(b.河段 ?? ''), 'zh-CN')
    if (sectionDiff !== 0) return sectionDiff
    return Number(a.id) - Number(b.id)
  })
}

/** 本河段查询：只返回所选河段，不混入另一河段的同名副班。 */
export function queryContacts(
  contacts: EntryRow[],
  filters: { 河段?: string; 单位?: string; 关键字?: string } = {},
): EntryRow[] {
  const section = String(filters.河段 ?? '').trim()
  const unit = String(filters.单位 ?? '').trim()
  const keyword = String(filters.关键字 ?? '').trim()
  let rows = section
    ? contacts.filter((contact) => String(contact.河段 ?? '') === section)
    : [...contacts]
  if (unit) rows = rows.filter((contact) => String(contact.单位 ?? '').includes(unit))
  if (keyword) {
    rows = rows.filter((contact) =>
      [contact.姓名, contact.联系电话, contact.职务, contact.备注]
        .map((value) => String(value ?? ''))
        .some((value) => value.includes(keyword)),
    )
  }
  return sortContacts(rows)
}

/** 列表默认排序：已接班且可回拨的号码靠前，同名按单位/河段定位。 */
export function sortRows(rows: EntryRow[]): EntryRow[] {
  return sortContacts(rows)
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
