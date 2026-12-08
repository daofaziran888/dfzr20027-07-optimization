/*
 * 应急通讯查询与值班回执（移动端弱网可用）
 *
 * 本模块不依赖 DOM，浏览器里由 main.js 使用，也可以在 Node/Vitest 里直接导入。
 * 数据先写 localStorage，弱网/掉线重开后仍能查询通讯录、查看 413 的去向，
 * 并继续独立办理 414。
 *
 * 关键约束：
 * 1. 本河段查询只认「河段 + 单位 + 姓名」，同名副班不能跨河段顶替；
 * 2. 已接班且可回拨的号码排在最前；
 * 3. 413 已由主班 19:59 接听（说明迟传）且副班同刻领取，只能二选一处置，
 *    两种处置都不再当第一次通知；
 * 4. 实际接听说明永远保留 19:59 的原接听人和原通报号；
 * 5. 同一次回拨动作重复保存是幂等的，不会把通报重新入队。
 */

const STORAGE_KEY = 'emergency-duty-receipt:v1'
const STORAGE_ALIASES = [STORAGE_KEY, 'field-notebook:duty-receipts']

const clone = (value) => JSON.parse(JSON.stringify(value))

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const key of Object.keys(value)) deepFreeze(value[key])
  return Object.freeze(value)
}

export const RIVER_SECTIONS = deepFreeze([
  { id: 'BJ', 河段: '北江干流城区段', 简称: '北江城区段', 当前: true },
  { id: 'DH', 河段: '东湖支流', 简称: '东湖支流', 当前: false },
  { id: 'XC', 河段: '新城区排洪渠', 简称: '新城排洪渠', 当前: false },
])

export const CONTACTS = deepFreeze([
  {
    id: 'C-BJ-LXD',
    姓名: '林晓东',
    单位: '北江干流城区段巡查队',
    职务: '副班长',
    联系电话: '13800138031',
    河段: '北江干流城区段',
    负责区域: '北江干流城区段',
    班次: '夜班',
    是否值班: '是',
    已接班: true,
    可回拨: true,
    值班角色: '副班',
    授权回拨: true,
    值班日期: '2026-08-22',
    备注: '晚班已授权接回拨，413 通知领取人',
  },
  {
    id: 'C-BJ-HT',
    姓名: '何涛',
    单位: '市应急管理局防汛科',
    职务: '科长',
    联系电话: '13800138011',
    河段: '北江干流城区段',
    负责区域: '北江干流城区段',
    班次: '夜班',
    是否值班: '是',
    已接班: true,
    可回拨: true,
    值班角色: '主班',
    授权回拨: false,
    值班日期: '2026-08-22',
    备注: '19:59 接听 413，接听说明 20:03 补传',
  },
  {
    id: 'C-BJ-ZK',
    姓名: '周凯',
    单位: '北江干流城区段巡查队',
    职务: '巡查员',
    联系电话: '13800138033',
    河段: '北江干流城区段',
    负责区域: '北江干流城区段',
    班次: '夜班',
    是否值班: '是',
    已接班: true,
    可回拨: false,
    值班角色: '副班',
    授权回拨: false,
    值班日期: '2026-08-22',
    备注: '值班手机欠费，当前不可回拨',
  },
  {
    id: 'C-BJ-ZM',
    姓名: '赵明',
    单位: '市防汛物资储备中心',
    职务: '调度员',
    联系电话: '13800138041',
    河段: '北江干流城区段',
    负责区域: '北江干流城区段',
    班次: '夜班',
    是否值班: '是',
    已接班: false,
    可回拨: true,
    值班角色: '副班',
    授权回拨: false,
    值班日期: '2026-08-22',
    备注: '20:00 才接班，19:59 尚未接班',
  },
  {
    id: 'C-DH-LXD',
    姓名: '林晓东',
    单位: '东湖排涝站',
    职务: '副班长',
    联系电话: '13800138032',
    河段: '东湖支流',
    负责区域: '东湖支流',
    班次: '夜班',
    是否值班: '是',
    已接班: true,
    可回拨: true,
    值班角色: '副班',
    授权回拨: true,
    值班日期: '2026-08-22',
    备注: '与北江副班同名，只可领取东湖支流通知',
  },
  {
    id: 'C-DH-CSG',
    姓名: '陈水根',
    单位: '东湖排涝站',
    职务: '值班员',
    联系电话: '13800138034',
    河段: '东湖支流',
    负责区域: '东湖支流',
    班次: '夜班',
    是否值班: '是',
    已接班: true,
    可回拨: true,
    值班角色: '副班',
    授权回拨: false,
    值班日期: '2026-08-22',
    备注: '东湖支流备班',
  },
  {
    id: 'C-SC-LJG',
    姓名: '刘建国',
    单位: '市防汛物资储备中心',
    职务: '主任',
    联系电话: '13800138001',
    河段: '全市',
    负责区域: '全市',
    班次: '白班',
    是否值班: '否',
    已接班: false,
    可回拨: true,
    值班角色: '',
    授权回拨: false,
    值班日期: '',
    备注: '总负责人，非本河段当班',
  },
])

export const DUTY_SHIFTS = deepFreeze([
  {
    id: 'DUTY-BJ-20260822-N',
    值班日期: '2026-08-22',
    班次: '夜班',
    时间段: '20:00-8:00',
    河段: '北江干流城区段',
    值班人员: '何涛,林晓东',
    主班: '何涛',
    主班单位: '市应急管理局防汛科',
    副班: '林晓东',
    副班单位: '北江干流城区段巡查队',
    上级联络: '刘建国',
    授权副班接回拨: true,
    拨号凭据: 'DUTY-BJ-20260822-N-7C31',
    状态: '已接班',
    备注: '晚班已授权副班接回拨',
  },
  {
    id: 'DUTY-DH-20260822-N',
    值班日期: '2026-08-22',
    班次: '夜班',
    时间段: '20:00-8:00',
    河段: '东湖支流',
    值班人员: '陈水根,林晓东',
    主班: '陈水根',
    主班单位: '东湖排涝站',
    副班: '林晓东',
    副班单位: '东湖排涝站',
    上级联络: '刘建国',
    授权副班接回拨: true,
    拨号凭据: 'DUTY-DH-20260822-N-9A42',
    状态: '已接班',
    备注: '东湖支流同名副班，凭据不能用于北江 413',
  },
])

export const CREDENTIALS = deepFreeze([
  {
    凭据: 'DUTY-BJ-20260822-N-7C31',
    河段: '北江干流城区段',
    班次: '夜班',
    值班日期: '2026-08-22',
    授权回拨人: '林晓东',
    授权单位: '北江干流城区段巡查队',
    有效至: '2026-08-23 08:00',
    状态: '有效',
  },
  {
    凭据: 'DUTY-DH-20260822-N-9A42',
    河段: '东湖支流',
    班次: '夜班',
    值班日期: '2026-08-22',
    授权回拨人: '林晓东',
    授权单位: '东湖排涝站',
    有效至: '2026-08-23 08:00',
    状态: '有效',
  },
])

/** 19:59 的实际接听说明：原接听人、原通报号不可在后续处置中被改写。 */
const ORIGINAL_413_NOTE = deepFreeze({
  接听人: '何涛',
  通报号: '413',
  接听时间: '19:59',
  上传时间: '20:03',
  核对状态: '已核对',
  说明:
    '19:59 已接听市应急指挥中心 413 通报：北江干流城区段水位持续上涨，要求晚班加密巡查并核对接续说明。',
})

const NOTIFICATION_SEED = deepFreeze([
  {
    id: 'N-413',
    通报号: '413',
    来电日期: '2026-08-22',
    来电时间: '19:59',
    河段: '北江干流城区段',
    班次: '夜班',
    来电单位: '市应急指挥中心',
    来电人: '值班调度',
    通报事项: '北江水位超警，要求晚班加密巡查并回复接续说明',
    状态: '冲突待处理',
    冲突: true,
    首次通知: true,
    入队: true,
    队列状态: '已入队',
    接听状态: '已接听（说明迟上传）',
    原接听人: '何涛',
    原通报号: '413',
    接听时间: '19:59',
    接听说明: ORIGINAL_413_NOTE.说明,
    接听说明上传时间: '20:03',
    实际接听说明: ORIGINAL_413_NOTE,
    回拨状态: '已领取未拨号',
    领取状态: '已领取未拨号',
    领取人: '林晓东',
    领取单位: '北江干流城区段巡查队',
    领取时间: '19:59:30',
    领取资格: true,
    拨号状态: '未发起',
    联系目的: '首次通知回拨',
    处理结果: '',
    处理结果说明: '',
    处理时间: '',
    处理记录: [],
  },
  {
    id: 'N-414',
    通报号: '414',
    来电日期: '2026-08-22',
    来电时间: '20:04',
    河段: '北江干流城区段',
    班次: '夜班',
    来电单位: '市应急指挥中心',
    来电人: '值班调度',
    通报事项: '东湖排涝站泵组跳闸，要求回复处置情况',
    状态: '待办理',
    冲突: false,
    首次通知: true,
    入队: true,
    队列状态: '已入队',
    接听状态: '未接听',
    原接听人: '',
    原通报号: '414',
    接听时间: '',
    接听说明: '',
    接听说明上传时间: '',
    实际接听说明: null,
    回拨状态: '待领取',
    领取状态: '待领取',
    领取人: '',
    领取单位: '',
    领取时间: '',
    领取资格: true,
    拨号状态: '未发起',
    联系目的: '首次通报回拨',
    处理结果: '',
    处理结果说明: '',
    处理时间: '',
    处理记录: [],
  },
])

export const NOTIFICATIONS = NOTIFICATION_SEED

export function createSeedState() {
  const state = {
    版本: 2,
    更新时间: '2026-08-22T20:04:00+08:00',
    河段: clone(RIVER_SECTIONS),
    通讯录: clone(CONTACTS),
    值班安排: clone(DUTY_SHIFTS),
    值班拨号凭据: clone(CREDENTIALS),
    通知: clone(NOTIFICATION_SEED),
    回拨动作记录: [],
  }
  return state
}

/* ------------------------------------------------------------------ */
/* 存储：localStorage 是唯一数据源；没有 localStorage 时退化为内存。      */
/* ------------------------------------------------------------------ */

let memoryState = null

function getStorage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage
    }
  } catch {
    // 某些浏览器隐私模式下访问 localStorage 会抛错
  }
  return null
}

function readStoredRaw() {
  const storage = getStorage()
  if (!storage) return null
  for (const key of STORAGE_ALIASES) {
    const raw = storage.getItem(key)
    if (raw) return raw
  }
  return null
}

function normalizeOriginalNote(savedNote, seedNote) {
  if (!seedNote) return savedNote || null
  if (!savedNote) return clone(seedNote)
  // 原接听人、原通报号是事实字段，任何处置都不能改写。
  return {
    ...clone(seedNote),
    ...clone(savedNote),
    接听人: seedNote.接听人,
    通报号: seedNote.通报号,
    接听时间: seedNote.接听时间,
  }
}

function mergeStoredState(base, stored) {
  if (!stored || typeof stored !== 'object') return base
  const merged = { ...base, ...stored }
  merged.河段 = clone(RIVER_SECTIONS)
  merged.通讯录 = Array.isArray(stored.通讯录) && stored.通讯录.length ? stored.通讯录 : clone(CONTACTS)
  merged.值班安排 =
    Array.isArray(stored.值班安排) && stored.值班安排.length ? stored.值班安排 : clone(DUTY_SHIFTS)
  merged.值班拨号凭据 =
    Array.isArray(stored.值班拨号凭据) && stored.值班拨号凭据.length
      ? stored.值班拨号凭据
      : clone(CREDENTIALS)
  const storedNotifications = Array.isArray(stored.通知) ? stored.通知 : []
  merged.通知 = clone(NOTIFICATION_SEED).map((seedNotification) => {
    const saved = storedNotifications.find(
      (item) => String(item.通报号) === String(seedNotification.通报号),
    )
    if (!saved) return seedNotification
    const next = { ...seedNotification, ...saved }
    next.实际接听说明 = normalizeOriginalNote(saved.实际接听说明, seedNotification.实际接听说明)
    next.原接听人 = seedNotification.原接听人 || saved.原接听人 || ''
    next.原通报号 = seedNotification.原通报号 || saved.原通报号 || ''
    return next
  })
  merged.回拨动作记录 = Array.isArray(stored.回拨动作记录) ? stored.回拨动作记录 : []
  return merged
}

export function loadEmergencyState() {
  const base = createSeedState()
  const raw = readStoredRaw()
  if (!raw) {
    if (!memoryState) memoryState = base
    return clone(memoryState)
  }
  try {
    return mergeStoredState(base, JSON.parse(raw))
  } catch {
    return base
  }
}

export function saveEmergencyState(state) {
  const next = clone(state)
  next.通知 = (next.通知 || []).map((notification) => {
    if (normalizeNotificationNo(notification.通报号) !== '413') return notification
    const note = normalizeOriginalNote(notification.实际接听说明, ORIGINAL_413_NOTE)
    return {
      ...notification,
      实际接听说明: note,
      原接听人: note.接听人,
      原通报号: note.通报号,
    }
  })
  next.更新时间 = new Date().toISOString()
  memoryState = next
  const storage = getStorage()
  if (storage) {
    try {
      const serialized = JSON.stringify(next)
      for (const key of STORAGE_ALIASES) storage.setItem(key, serialized)
    } catch {
      // 容量不足时仍保留内存副本，本页操作不中断
    }
  }
  return next
}

export function resetEmergencyState() {
  memoryState = createSeedState()
  const storage = getStorage()
  if (storage) {
    for (const key of STORAGE_ALIASES) {
      try {
        storage.removeItem(key)
      } catch {
        // ignore
      }
    }
  }
  return clone(memoryState)
}

/* ------------------------------------------------------------------ */
/* 通讯录查询：本河段定位、同名按单位+河段区分、可接听号码优先。          */
/* ------------------------------------------------------------------ */

export function isTruthyFlag(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value > 0
  return ['是', 'true', '1', '已接班', '可', '可回拨', '有效'].includes(String(value ?? '').trim())
}

export function hasTakenOver(contact) {
  return isTruthyFlag(contact.已接班) || isTruthyFlag(contact.是否接班)
}

export function isCallable(contact) {
  return isTruthyFlag(contact.可回拨) || isTruthyFlag(contact.号码可回拨)
}

export function isDeputy(contact) {
  return String(contact.值班角色 ?? '') === '副班' || isTruthyFlag(contact.授权回拨)
}

/** 同名联系人必须同时用单位和河段定位。 */
export function contactKey(contact) {
  return `${contact.姓名 ?? ''}|${contact.单位 ?? ''}|${contact.河段 ?? ''}`
}

export function contactLocation(contact) {
  return `${contact.河段 ?? '未标河段'} · ${contact.单位 ?? '未标单位'}`
}

/**
 * 0 = 已接班且可回拨（最优先）
 * 1 = 可回拨但还没接班
 * 2 = 已接班但号码不可回拨
 * 3 = 其他
 */
export function contactRank(contact) {
  const handover = hasTakenOver(contact)
  const callable = isCallable(contact)
  if (handover && callable) return 0
  if (callable) return 1
  if (handover) return 2
  return 3
}

export function sortContacts(contacts) {
  return [...contacts].sort((a, b) => {
    const rankDiff = contactRank(a) - contactRank(b)
    if (rankDiff !== 0) return rankDiff
    // 同一优先级里，已授权接回拨的副班靠前，方便值班员直接找到可接听的人。
    const authDiff = Number(!isDeputy(a)) - Number(!isDeputy(b))
    if (authDiff !== 0) return authDiff
    // 同名联系人按单位和河段定位，保证两个河段的同名者不会混淆。
    const unitDiff = String(a.单位 ?? '').localeCompare(String(b.单位 ?? ''), 'zh-CN')
    if (unitDiff !== 0) return unitDiff
    const sectionDiff = String(a.河段 ?? '').localeCompare(String(b.河段 ?? ''), 'zh-CN')
    if (sectionDiff !== 0) return sectionDiff
    return String(a.id ?? '').localeCompare(String(b.id ?? ''))
  })
}

export function filterContactsForRiver(contacts, riverSection) {
  if (!riverSection) return [...contacts]
  return contacts.filter((contact) => String(contact.河段 ?? '') === String(riverSection))
}

/**
 * 查询本河段通讯录。
 * @param {Array} contacts 通讯录
 * @param {string|{河段?:string,单位?:string,关键字?:string}} filters
 */
export function queryContacts(contacts, filters = {}) {
  const normalized = typeof filters === 'string' ? { 河段: filters } : filters || {}
  const section = String(normalized.河段 ?? '').trim()
  const unit = String(normalized.单位 ?? '').trim()
  const keyword = String(normalized.关键字 ?? normalized.姓名 ?? '').trim()
  let rows = filterContactsForRiver(contacts, section)
  if (unit) {
    rows = rows.filter((contact) => String(contact.单位 ?? '').includes(unit))
  }
  if (keyword) {
    rows = rows.filter((contact) =>
      [contact.姓名, contact.联系电话, contact.职务, contact.备注]
        .map((value) => String(value ?? ''))
        .some((value) => value.includes(keyword)),
    )
  }
  return sortContacts(rows)
}

// 兼容更直观的英文别名，方便其他调用方复用。
export const filterContacts = queryContacts
export const sortContactsForRiver = sortContacts
export const rankContacts = sortContacts

/* ------------------------------------------------------------------ */
/* 通知 / 值班凭据查询                                                 */
/* ------------------------------------------------------------------ */

export function normalizeNotificationNo(value) {
  return String(value ?? '')
    .trim()
    .replace(/^N-/, '')
    .replace(/^通报/, '')
    .replace(/^#/, '')
}

export function findNotification(state, value) {
  const no = normalizeNotificationNo(value)
  return (state.通知 || []).find((item) => normalizeNotificationNo(item.通报号) === no) || null
}

export const getNotification = findNotification

export function findDutyShift(state, notificationOrSection) {
  let section = ''
  let notification = null
  if (notificationOrSection && typeof notificationOrSection === 'object') {
    notification = notificationOrSection
    section = String(notification.河段 ?? '')
  } else {
    const value = String(notificationOrSection ?? '')
    // 既接受通报号（如 413），也接受河段名称。
    notification = (state.通知 || []).find(
      (item) => normalizeNotificationNo(item.通报号) === normalizeNotificationNo(value),
    )
    if (notification) {
      section = String(notification.河段 ?? '')
    } else {
      section = value
    }
  }
  return (state.值班安排 || []).find((shift) => String(shift.河段 ?? '') === section) || null
}

export function findCredential(state, code) {
  const normalized = String(code ?? '').trim()
  return (state.值班拨号凭据 || []).find((item) => String(item.凭据 ?? '') === normalized) || null
}

/** 可接听副联系人：必须本河段、本班副班、同单位、已接班且可回拨。 */
export function eligibleCallbackContacts(state, value) {
  const notification = findNotification(state, value)
  if (!notification) return []
  const duty = findDutyShift(state, notification)
  const candidates = (state.通讯录 || []).filter((contact) => {
    if (String(contact.河段 ?? '') !== String(notification.河段 ?? '')) return false
    if (duty) {
      if (String(contact.姓名 ?? '') !== String(duty.副班 ?? '')) return false
      if (duty.副班单位 && String(contact.单位 ?? '') !== String(duty.副班单位)) return false
    }
    return hasTakenOver(contact) && isCallable(contact)
  })
  return sortContacts(candidates)
}

/** 领取资格：同名但来自另一个河段的人不通过。 */
export function canClaimNotification(state, value, contact) {
  const notification = findNotification(state, value)
  if (!notification || !contact) return false
  if (String(contact.河段 ?? '') !== String(notification.河段 ?? '')) return false
  const duty = findDutyShift(state, notification)
  if (duty) {
    if (String(contact.姓名 ?? '') !== String(duty.副班 ?? '')) return false
    if (duty.副班单位 && String(contact.单位 ?? '') !== String(duty.副班单位)) return false
  }
  if (!hasTakenOver(contact) || !isCallable(contact)) return false
  // 同一河段内也按「单位 + 河段 + 姓名」定位，不能只凭姓名。
  return contactKey(contact) === `${contact.姓名}|${duty?.副班单位 ?? contact.单位}|${contact.河段}`
}

export const isClaimEligible = canClaimNotification
export const canClaim = canClaimNotification

/* ------------------------------------------------------------------ */
/* 413：用值班拨号凭据打开，核对还能不能发起、实际核对什么              */
/* ------------------------------------------------------------------ */

function describeVerificationContent(notification, duty) {
  if (!notification) return ''
  if (normalizeNotificationNo(notification.通报号) === '413') {
    const answerer = notification.实际接听说明?.接听人 || notification.原接听人 || '主班'
    const no = notification.实际接听说明?.通报号 || notification.原通报号 || '413'
    return `核对 19:59 原接听人${answerer}的接听说明（原通报号 ${no}）是否已传给新班，确认接续说明已到位`
  }
  if (notification.实际接听说明?.说明) {
    return `核对原通报号 ${notification.实际接听说明.通报号}：${notification.实际接听说明.说明}`
  }
  return `首次通报：${notification.通报事项 || `通报 ${notification.通报号}`}`
}

function credentialMatches(credential, notification, duty) {
  if (!credential) return false
  if (String(credential.河段 ?? '') !== String(notification.河段 ?? '')) return false
  if (String(credential.班次 ?? '') !== String(notification.班次 ?? '')) return false
  if (duty && String(credential.凭据 ?? '') !== String(duty.拨号凭据 ?? '')) return false
  return String(credential.状态 ?? '有效') === '有效'
}

export function inspectNotificationWithState(state, value, credentialCode) {
  const notification = findNotification(state, value)
  if (!notification) {
    return { ok: false, message: `没有找到通报 ${normalizeNotificationNo(value) || value}` }
  }
  const duty = findDutyShift(state, notification)
  const credential = findCredential(state, credentialCode)
  if (credentialCode && !credential) {
    return { ok: false, message: '值班拨号凭据无效或已过期' }
  }
  if (credential && !credentialMatches(credential, notification, duty)) {
    return {
      ok: false,
      message: `凭据属于${credential.河段 || '其他河段'}，不能打开本河段通报 ${notification.通报号}`,
    }
  }

  const no = normalizeNotificationNo(notification.通报号)
  const is413 = no === '413'
  const resolved = !notification.冲突 && Boolean(notification.处理结果)
  const retained = notification.处理结果 === '副班保留本次办理'
  const callbackAsFirst = !is413 && notification.首次通知 !== false

  let canInitiateCallback = false
  let canInitiateFollowup = false
  if (is413) {
    // 413 已经有 19:59 的接听事实，任何时候都不能再作为第一次回拨发起。
    if (!notification.冲突) canInitiateFollowup = retained && notification.回拨状态 === '可发起（接续核对）'
  } else {
    canInitiateCallback = notification.状态 !== '已办理' && notification.状态 !== '已完成'
  }

  const eligible = eligibleCallbackContacts(state, notification.通报号)
  const statusText = is413
    ? notification.处理结果 === '主班已接听'
      ? '当前回拨已取消为接听核对'
      : retained
        ? '当前回拨可作接续核对发起，不能再当第一次通知'
        : '当前回拨暂不能作为首次回拨发起，需先处置 19:59 冲突'
    : callbackAsFirst
      ? '当前回拨可作为首次通报发起'
      : '当前回拨已办理'

  return {
    ok: true,
    通报号: no,
    通知: notification,
    值班安排: duty,
    凭据: credential || null,
    当前回拨是否还能发起: canInitiateCallback || canInitiateFollowup,
    可作为首次回拨发起: callbackAsFirst,
    canInitiateCallback,
    canInitiateFollowup,
    首次通知: notification.首次通知 !== false,
    isFirstNotification: notification.首次通知 !== false,
    实际核对内容: describeVerificationContent(notification, duty),
    verificationContent: describeVerificationContent(notification, duty),
    可回拨联系人: eligible,
    可回拨人: eligible[0] || null,
    状态说明: statusText,
    已处置: resolved,
  }
}

/**
 * 便捷入口：inspectNotification('413', 'DUTY-BJ-...')
 * 也支持 inspectNotification(state, '413', credential)
 */
function pickState(...args) {
  for (const item of args) {
    if (item && typeof item === 'object' && Array.isArray(item.通知)) return item
    if (item && typeof item === 'object' && Array.isArray(item.state?.通知)) return item.state
  }
  return loadEmergencyState()
}

export function inspectNotification(a, b, c) {
  if (a && typeof a === 'object' && Array.isArray(a.通知)) {
    return inspectNotificationWithState(a, b, c)
  }
  return inspectNotificationWithState(pickState(c, b), a, typeof b === 'string' ? b : undefined)
}

export const inspectNotificationByCredential = inspectNotification

/* ------------------------------------------------------------------ */
/* 回拨动作保存：幂等，重复保存不重新入队                               */
/* ------------------------------------------------------------------ */

export function callbackActionKey(action) {
  if (action.动作键) return String(action.动作键)
  return [action.通报号, action.动作, action.操作人].map((item) => String(item ?? '')).join('|')
}

function appendTrail(notification, record) {
  if (!Array.isArray(notification.处理记录)) notification.处理记录 = []
  notification.处理记录.push(record)
}

/**
 * 把一个回拨 / 接听核对动作写入记录。
 * 同一个动作键重复保存时直接返回 duplicate，不改变通知状态、不重新入队。
 */
function currentNotificationValue(state) {
  // 回拨动作默认落在有接听说明 / 冲突的通报（413）上，绝不默认挑走 414。
  const conflicting = (state.通知 || []).find((item) => item.冲突 && !item.处理结果)
  if (conflicting) return conflicting.通报号
  const answered = (state.通知 || []).find((item) => item.实际接听说明)
  if (answered) return answered.通报号
  const pending = (state.通知 || []).find((item) => item.入队 !== false && !item.处理结果)
  return pending ? pending.通报号 : 413
}

export function saveCallbackActionWithState(state, action = {}) {
  const value = action.通报号 ?? currentNotificationValue(state)
  const notification = findNotification(state, value)
  if (!notification) {
    return { ok: false, message: `没有找到通报 ${value || ''}`, requeued: false }
  }
  const key = callbackActionKey({ ...action, 通报号: notification.通报号 })
  const existing = (state.回拨动作记录 || []).find((item) => callbackActionKey(item) === key)
  if (existing) {
    return {
      ok: true,
      duplicate: true,
      message: '该回拨动作已保存，通报保持出队，没有重新入队',
      requeued: false,
      通知号: notification.通报号,
      动作键: key,
      state,
    }
  }

  const record = {
    动作键: key,
    通报号: notification.通报号,
    原通报号: notification.通报号,
    动作: action.动作 || '保存回拨动作',
    操作人: action.操作人 || '',
    时间: action.时间 || new Date().toISOString(),
    联系目的: action.联系目的 || notification.联系目的 || '',
    结果: action.结果 || action.回拨状态 || '已保存',
    说明: action.说明 || '',
  }
  const next = clone(state)
  const nextNotification = findNotification(next, notification.通报号)
  next.回拨动作记录 = [...(next.回拨动作记录 || []), record]
  nextNotification.入队 = false
  nextNotification.队列状态 = '已出队'
  if (action.回拨状态) nextNotification.回拨状态 = action.回拨状态
  if (action.领取人 !== undefined) nextNotification.领取人 = action.领取人
  if (action.拨号状态) nextNotification.拨号状态 = action.拨号状态
  appendTrail(nextNotification, {
    动作: record.动作,
    操作人: record.操作人,
    时间: record.时间,
    说明: record.说明,
  })
  return {
    ok: true,
    duplicate: false,
    message: `已保存${record.动作}，通报未重新入队`,
    requeued: false,
    通知号: nextNotification.通报号,
    动作键: key,
    state: next,
  }
}

export function saveCallbackAction(action, options = {}) {
  const state = options.state && Array.isArray(options.state.通知) ? options.state : loadEmergencyState()
  const result = saveCallbackActionWithState(state, action)
  if (result.state && !options.state) saveEmergencyState(result.state)
  return result
}

export const saveCallbackReceipt = saveCallbackAction
export const saveReceipt = saveCallbackAction

/* ------------------------------------------------------------------ */
/* 413 冲突的两种处置                                                 */
/* ------------------------------------------------------------------ */

export function normalizeStrategy(strategy) {
  const text = String(strategy ?? '').trim()
  if (
    ['main-answered', 'acknowledge-main', 'main', '认可主班', '主班已接听', '接听核对'].includes(
      text,
    )
  ) {
    return 'main-answered'
  }
  if (
    ['deputy-retained', 'retain-deputy', 'deputy', '保留副班', '副班保留', '接续说明'].includes(text)
  ) {
    return 'deputy-retained'
  }
  return ''
}

/**
 * 处置 413 的冲突。返回值始终带 state，便于继续办理 414。
 * strategy: 'main-answered' | 'deputy-retained'
 */
export function resolve413ConflictWithState(state, strategy, options = {}) {
  const mode = normalizeStrategy(strategy)
  if (!mode) {
    return { ok: false, message: '请选择「认可主班已接听」或「保留副班本次办理」', state }
  }
  const notification = findNotification(state, 413)
  if (!notification) return { ok: false, message: '没有找到通报 413', state }

  const originalNote = normalizeOriginalNote(notification.实际接听说明, ORIGINAL_413_NOTE)
  const alreadyHandled = Boolean(notification.处理结果)
  const sameStrategy =
    (mode === 'main-answered' && notification.处理结果 === '主班已接听') ||
    (mode === 'deputy-retained' && notification.处理结果 === '副班保留本次办理')

  if (alreadyHandled) {
    if (sameStrategy) {
      return {
        ok: true,
        duplicate: true,
        message: '413 已按同一方案办理过，本次重复保存没有重新入队',
        requeued: false,
        strategy: mode,
        state,
        notification,
      }
    }
    return {
      ok: false,
      message: `413 已按「${notification.处理结果}」办理，不能再当第一次通知重新处理`,
      requeued: false,
      state,
      notification,
    }
  }

  const operator = options.操作人 || options.operator || ''
  const at = options.时间 || options.time || new Date().toISOString()
  const next = clone(state)
  const target = findNotification(next, 413)

  const actionCommon = {
    通报号: '413',
    操作人: operator,
    时间: at,
    说明: '',
  }

  if (mode === 'main-answered') {
    target.状态 = '已接听（回拨取消为接听核对）'
    target.回拨状态 = '已取消（接听核对）'
    target.领取状态 = '已结束（主班先接听）'
    target.原领取人 = target.领取人
    target.领取人 = ''
    target.领取单位 = ''
    target.领取资格 = false
    target.拨号状态 = '未发起（已取消）'
    target.联系目的 = '接听核对'
    target.首次通知 = false
    target.冲突 = false
    target.冲突已处置 = true
    target.处理结果 = '主班已接听'
    target.处理结果说明 =
      '认可主班何涛 19:59 已接听，副班未发起的回拨取消为接听核对，413 不再作为第一次通知办理'
    target.处理时间 = at
    target.入队 = false
    target.队列状态 = '已出队'

    actionCommon.动作 = '认可主班已接听并取消回拨'
    actionCommon.联系目的 = '接听核对'
    actionCommon.结果 = '回拨已取消为接听核对'
    actionCommon.回拨状态 = '已取消（接听核对）'
    actionCommon.说明 =
      '主班何涛 19:59 已接听，原接听说明保留原接听人和原通报号；回拨不再发起，改按接听核对待'
  } else {
    target.状态 = '待拨号（接续核对）'
    target.回拨状态 = '可发起（接续核对）'
    target.领取状态 = '已保留（接续核对）'
    target.领取人 = options.领取人 || notification.领取人 || '林晓东'
    target.领取单位 = options.领取单位 || notification.领取单位 || '北江干流城区段巡查队'
    target.领取资格 = true
    target.拨号状态 = '未发起'
    target.联系目的 = '确认接续说明是否传给新班'
    target.首次通知 = false
    target.冲突 = false
    target.冲突已处置 = true
    target.处理结果 = '副班保留本次办理'
    target.处理结果说明 =
      '保留副班林晓东本次办理，联系目的改为确认接续说明是否传给新班，不再当第一次通知办理'
    target.处理时间 = at
    target.入队 = false
    target.队列状态 = '已出队'

    actionCommon.动作 = '保留副班本次办理并改为接续说明核对'
    actionCommon.联系目的 = '确认接续说明是否传给新班'
    actionCommon.结果 = '待拨号（接续核对）'
    actionCommon.回拨状态 = '可发起（接续核对）'
    actionCommon.说明 =
      '保留副班林晓东本次办理，联系目的改为确认接续说明是否传给新班，不再作为第一次通知'
  }

  // 实际接听说明始终保留 19:59 的原接听人、原通报号。
  target.实际接听说明 = originalNote
  target.原接听人 = originalNote.接听人
  target.原通报号 = originalNote.通报号
  target.接听说明 = target.接听说明 || originalNote.说明
  target.接听时间 = originalNote.接听时间

  const action = { ...actionCommon }
  const saved = saveCallbackActionWithState(next, action)
  // saveCallbackActionWithState 已把入队设为 false；这里再确认一次，防止后续合并回种时被覆盖。
  const finalNotification = findNotification(saved.state, 413)
  finalNotification.实际接听说明 = originalNote
  finalNotification.原接听人 = originalNote.接听人
  finalNotification.原通报号 = originalNote.通报号

  return {
    ...saved,
    ok: true,
    duplicate: false,
    strategy: mode,
    message:
      mode === 'main-answered'
        ? '已认可主班 19:59 接听，413 回拨取消为接听核对，通报未重新入队'
        : '已保留副班本次办理，联系目的改为确认接续说明是否传给新班，413 不再作第一次通知',
    notification: finalNotification,
  }
}

export function resolve413Conflict(a, b, c) {
  if (a && typeof a === 'object' && Array.isArray(a.通知)) {
    return resolve413ConflictWithState(a, b, c || {})
  }
  const strategy = a
  const options = b || {}
  const state = options.state && Array.isArray(options.state.通知) ? options.state : loadEmergencyState()
  const result = resolve413ConflictWithState(state, strategy, options)
  if (result.state && !options.state) saveEmergencyState(result.state)
  return result
}

export const resolveCallbackConflict = resolve413Conflict
export const resolveConflict = resolve413Conflict
export const acknowledgeMainAnswered = (options = {}) => resolve413Conflict('main-answered', options)
export const retainDeputyHandling = (options = {}) => resolve413Conflict('deputy-retained', options)

/* ------------------------------------------------------------------ */
/* 414 独立办理：与 413 的处置互不影响                                  */
/* ------------------------------------------------------------------ */

export function handleNotificationWithState(state, value, options = {}) {
  const notification = findNotification(state, value)
  if (!notification) {
    return { ok: false, message: `没有找到通报 ${normalizeNotificationNo(value) || value}`, state }
  }
  const no = normalizeNotificationNo(notification.通报号)
  if (notification.状态 === '已办理' || notification.状态 === '已完成') {
    return {
      ok: true,
      duplicate: true,
      message: `通报 ${no} 已办理，重复保存不会重新入队`,
      requeued: false,
      state,
      notification,
    }
  }

  const operator = options.操作人 || options.operator || ''
  const at = options.时间 || options.time || new Date().toISOString()
  const next = clone(state)
  const target = findNotification(next, no)
  const action = {
    通报号: no,
    动作: options.动作 || `办理通报 ${no}`,
    操作人: operator,
    时间: at,
    联系目的: options.联系目的 || '首次通报回拨',
    结果: options.结果 || '已接听',
    回拨状态: options.回拨状态 || '已接听',
    领取人: options.领取人 !== undefined ? options.领取人 : target.领取人,
    拨号状态: options.拨号状态 || '已拨号',
    说明: options.说明 || `通报 ${no} 已独立办理并保存值班回执`,
    动作键: options.动作键,
  }

  target.状态 = options.状态 || '已办理'
  target.回拨状态 = action.回拨状态
  target.拨号状态 = action.拨号状态
  target.领取状态 = '已办理'
  target.领取人 = action.领取人 || ''
  target.领取单位 = options.领取单位 || target.领取单位 || ''
  target.联系目的 = action.联系目的
  target.处理结果 = options.处理结果 || '已办理'
  target.处理结果说明 = action.说明
  target.处理时间 = at
  target.入队 = false
  target.队列状态 = '已出队'

  const saved = saveCallbackActionWithState(next, action)
  return {
    ...saved,
    ok: true,
    duplicate: false,
    message: `通报 ${no} 已独立办理，未影响其他通报`,
    notification: findNotification(saved.state, no),
  }
}

export function handleNotification(a, b, c) {
  if (a && typeof a === 'object' && Array.isArray(a.通知)) {
    return handleNotificationWithState(a, b, c || {})
  }
  const value = a
  const options = b || {}
  const state = options.state && Array.isArray(options.state.通知) ? options.state : loadEmergencyState()
  const result = handleNotificationWithState(state, value, options)
  if (result.state && !options.state) saveEmergencyState(result.state)
  return result
}

export const handle414 = (options = {}) => handleNotification(414, options)
export const completeNotification = handleNotification
export const handleNotificationReceipt = handleNotification

/* ------------------------------------------------------------------ */
/* 查询 & 队列                                                        */
/* ------------------------------------------------------------------ */

export function pendingNotifications(state = loadEmergencyState()) {
  return (state.通知 || []).filter(
    (notification) => notification.入队 === true && !notification.处理结果,
  )
}

export const callbackQueue = pendingNotifications

export function notificationTrail(state, value) {
  const notification = findNotification(state, value)
  if (!notification) return null
  const no = normalizeNotificationNo(notification.通报号)
  return {
    通报号: no,
    状态: notification.状态,
    去向: notification.处理结果
      ? `${notification.处理结果}：${notification.处理结果说明 || notification.状态}`
      : notification.状态,
    回拨状态: notification.回拨状态,
    是否入队: notification.入队 === true,
    首次通知: notification.首次通知 !== false,
    实际接听说明: notification.实际接听说明 || null,
    原接听人: notification.原接听人 || '',
    原通报号: notification.原通报号 || '',
    处理记录: clone(notification.处理记录 || []),
    动作记录: (state.回拨动作记录 || []).filter(
      (record) => normalizeNotificationNo(record.通报号) === no,
    ),
  }
}

export function whereIsNotification(state, value) {
  return notificationTrail(state, value)
}

export const getNotificationTrail = notificationTrail

/** 只读快照，供 UI 一次取齐。 */
export function emergencySnapshot(state = loadEmergencyState()) {
  const section = RIVER_SECTIONS.find((item) => item.当前)?.河段 || RIVER_SECTIONS[0].河段
  return {
    河段: section,
    当前值班: findDutyShift(state, section),
    本河段联系人: queryContacts(state.通讯录, { 河段: section }),
    通知413: notificationTrail(state, 413),
    通知414: notificationTrail(state, 414),
    待办: pendingNotifications(state),
    回拨动作记录: clone(state.回拨动作记录 || []),
  }
}

const emergencyApi = {
  RIVER_SECTIONS,
  CONTACTS,
  DUTY_SHIFTS,
  CREDENTIALS,
  NOTIFICATIONS,
  createSeedState,
  loadEmergencyState,
  saveEmergencyState,
  resetEmergencyState,
  queryContacts,
  filterContactsForRiver,
  sortContacts,
  contactRank,
  contactKey,
  contactLocation,
  eligibleCallbackContacts,
  canClaimNotification,
  inspectNotification,
  resolve413Conflict,
  saveCallbackAction,
  handleNotification,
  handle414,
  pendingNotifications,
  notificationTrail,
  whereIsNotification,
  emergencySnapshot,
}

export default emergencyApi
