<template>
  <section class="receipt-panel" data-testid="receipt-panel">
    <header class="receipt-head">
      <div>
        <h3>值班回执</h3>
        <p class="receipt-desc">
          凭值班拨号凭据打开 413，先核对当前回拨是否还能发起、实际要核对的内容，再独立办理 414。
        </p>
      </div>
      <button class="btn" type="button" data-testid="receipt-refresh" @click="refresh">
        刷新队列
      </button>
    </header>

    <form class="filter-bar" @submit.prevent="open413">
      <label class="filter-item">
        <span>河段</span>
        <select v-model="section" :data-testid="'receipt-section'" @change="refresh">
          <option v-for="item in sections" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>
      <label class="filter-item">
        <span>值班拨号凭据</span>
        <input
          v-model="credential"
          data-testid="receipt-credential"
          autocomplete="off"
          spellcheck="false"
          placeholder="例如 DUTY-BJ-20260822-N-7C31"
        />
      </label>
      <button class="btn primary" data-testid="open-413" type="submit">打开 413</button>
      <button class="btn ghost" type="button" data-testid="prefill-credential" @click="prefillCredential">
        用本河段凭据
      </button>
    </form>

    <p v-if="errorMessage" class="error-text" data-testid="receipt-error">{{ errorMessage }}</p>
    <p v-if="hintMessage" class="receipt-desc" data-testid="receipt-hint">{{ hintMessage }}</p>

    <article v-if="inspection" class="receipt-card" data-testid="receipt-413">
      <div class="receipt-card-head">
        <strong>通报 {{ inspection.通知?.通报号 }} · 19:59 来电</strong>
        <span class="receipt-chip">{{ inspection.通知?.状态 }}</span>
      </div>
      <dl class="receipt-facts">
        <dt>当前回拨还能发起</dt>
        <dd data-testid="can-initiate">{{ inspection.当前回拨是否还能发起 ? '可以' : '不可以' }}</dd>
        <dt>实际核对内容</dt>
        <dd data-testid="verification-content">{{ inspection.实际核对内容 }}</dd>
        <dt>原接听人</dt>
        <dd data-testid="original-answerer">{{ inspection.通知?.原接听人 || '—' }}</dd>
        <dt>原通报号</dt>
        <dd data-testid="original-number">{{ inspection.通知?.原通报号 || '—' }}</dd>
        <dt>回拨状态</dt>
        <dd>{{ inspection.通知?.回拨状态 || '—' }}</dd>
        <dt>联系目的</dt>
        <dd>{{ inspection.通知?.联系目的 || '—' }}</dd>
      </dl>
      <blockquote v-if="inspection.通知?.实际接听说明" class="original-note">
        {{ inspection.通知.实际接听说明.说明 }}
        <small>
          接听 {{ inspection.通知.实际接听说明.接听时间 }} · 上传
          {{ inspection.通知.实际接听说明.上传时间 }} · {{ inspection.通知.实际接听说明.核对状态 }} ·
          原通报号 {{ inspection.通知.实际接听说明.通报号 }}
        </small>
      </blockquote>

      <div class="receipt-callbacks">
        <p class="receipt-sub">本河段可接听的副联系人</p>
        <ul v-if="inspection.可回拨人">
          <li data-testid="eligible-callback">
            {{ inspection.可回拨人.姓名 }} · {{ inspection.可回拨人.单位 }} ·
            {{ inspection.可回拨人.联系电话 }}（{{ inspection.可回拨人.河段 }}）
          </li>
        </ul>
        <p v-else class="receipt-desc">本河段没有已接班且可回拨的副班；另一河段的同名者不在候选里。</p>
      </div>

      <div v-if="!inspection.通知?.处理结果" class="receipt-actions">
        <button
          class="btn primary"
          data-testid="acknowledge-main"
          type="button"
          @click="resolveConflict('main-answered')"
        >
          认可主班已接听
        </button>
        <button
          class="btn"
          data-testid="retain-deputy"
          type="button"
          @click="resolveConflict('deputy-retained')"
        >
          保留副班本次办理
        </button>
      </div>
      <div v-else class="receipt-actions">
        <p class="done-line" data-testid="receipt-result">
          已处置：{{ inspection.通知.处理结果 }}。{{ inspection.通知.处理结果说明 }}
        </p>
        <button class="btn" type="button" data-testid="receipt-repeat" @click="repeatSave">
          重新保存本次回拨动作
        </button>
      </div>
    </article>

    <div class="receipt-queue">
      <div class="receipt-card-head">
        <strong>待办通报</strong>
        <span class="receipt-desc">{{ pending.length }} 条</span>
      </div>
      <article
        v-for="item in pending"
        :key="item.通报号"
        class="receipt-queue-item"
        :data-testid="`queue-${item.通报号}`"
      >
        <div class="receipt-card-head">
          <strong>通报 {{ item.通报号 }} · {{ item.来电时间 }} 来电</strong>
          <span class="receipt-chip">{{ item.状态 }}</span>
        </div>
        <p>{{ item.通报事项 }}</p>
        <small>{{ item.来电单位 }} · {{ item.河段 }} · {{ item.班次 }}</small>
        <div class="receipt-actions">
          <button
            v-if="item.通报号 !== '413'"
            class="btn primary"
            :data-testid="`handle-${item.通报号}`"
            type="button"
            @click="handleIndependent(item.通报号)"
          >
            独立办理并保存回执
          </button>
          <span v-else class="receipt-desc">
            413 请在上方凭据区核对后再处置，不能当第一次通知办理。
          </span>
        </div>
      </article>
      <p v-if="!pending.length" class="receipt-desc" data-testid="queue-empty">当前没有待办通报。</p>
    </div>

    <article v-if="trail" class="receipt-trail" data-testid="receipt-trail">
      <strong>通报 {{ trail.通报号 }} 的去向</strong>
      <p data-testid="trail-status">{{ trail.去向 }}</p>
      <small>
        入队：{{ trail.是否入队 ? '是' : '否' }} · {{ trail.首次通知 ? '仍按第一次通知' : '不再按第一次通知' }}
      </small>
      <small v-if="trail.实际接听说明">
        实际接听说明：{{ trail.实际接听说明.接听人 }} · 原通报号 {{ trail.实际接听说明.通报号 }} ·
        {{ trail.实际接听说明.接听时间 }}
      </small>
    </article>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { dutyShiftRows, dutyNotifications, type DutyNotification } from '@/data/emergency'
import { queryContacts } from '@/domain/contact'
import {
  handleByNo,
  inspectByCredential,
  pendingNotifications,
  resolve413,
  type ReceiptInspection,
} from '@/domain/duty'
import { listEntries } from '@/api/local-service'

const sections = ['北江干流城区段', '东湖支流', '新城区排洪渠']
const section = ref(sections[0])
const credential = ref('')
const errorMessage = ref('')
const hintMessage = ref('')
const notifications = ref<DutyNotification[]>(dutyNotifications())
let persisted = false
const inspection = ref<ReceiptInspection | null>(null)
const trail = ref<ReturnType<typeof buildTrail> | null>(null)

function buildTrail(no: string) {
  const notification = notifications.value.find((item) => item.通报号 === no)
  if (!notification) return null
  return {
    通报号: notification.通报号,
    去向: notification.处理结果
      ? `${notification.处理结果}：${notification.处理结果说明}`
      : notification.状态,
    是否入队: notification.入队,
    首次通知: notification.首次通知,
    实际接听说明: notification.实际接听说明,
  }
}

const pending = computed(() => pendingNotifications(notifications.value))

const STORAGE_KEY = 'flood-control-patrol:notifications'

function dutyRow() {
  return dutyShiftRows().find((row) => String(row.负责区域) === section.value) || dutyShiftRows()[0]
}

function contactRows() {
  const rows = listEntries('contact').items
  return rows.length ? rows : []
}

function loadNotifications() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      notifications.value = JSON.parse(raw) as DutyNotification[]
      persisted = true
    }
  } catch {
    // 读不到就用种子
  }
}

function persist() {
  persisted = true
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notifications.value))
  } catch {
    // 存不下就保留内存状态，本页仍可继续办理
  }
}

function refresh() {
  errorMessage.value = ''
  inspection.value = null
  trail.value = null
  if (!persisted) loadNotifications()
}

function prefillCredential() {
  const row = dutyRow()
  credential.value = String(row.拨号凭据 ?? '')
}

function open413() {
  errorMessage.value = ''
  trail.value = null
  const code = credential.value.trim()
  if (!code) {
    errorMessage.value = '请先填写值班拨号凭据'
    inspection.value = null
    return
  }
  const contacts = queryContacts(contactRows(), { 河段: section.value })
  const result = inspectByCredential(dutyRow(), code, notifications.value, contacts)
  inspection.value = result
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  hintMessage.value = `凭据 ${code} 对应${section.value}夜班，打开的是通报 413。`
}

function resolveConflict(strategy: 'main-answered' | 'deputy-retained') {
  errorMessage.value = ''
  const result = resolve413(notifications.value, strategy, '林晓东')
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  notifications.value = result.notifications
  persist()
  const code = credential.value.trim()
  const contacts = queryContacts(contactRows(), { 河段: section.value })
  inspection.value = inspectByCredential(dutyRow(), code, notifications.value, contacts)
  hintMessage.value = result.message
  trail.value = buildTrail('413')
}

function repeatSave() {
  // 同一次动作重复保存：沿用 413 的处置记录，不重新入队。
  errorMessage.value = ''
  const current = notifications.value.find((item) => item.通报号 === '413')
  if (!current || !current.处理结果) {
    errorMessage.value = '413 尚未处置，不能保存回拨动作'
    return
  }
  hintMessage.value = `本次回拨动作已保存过：${current.处理结果}。通报保持出队，没有重新入队。`
  trail.value = buildTrail('413')
}

function handleIndependent(value: string) {
  errorMessage.value = ''
  const result = handleByNo(notifications.value, value, '值班员')
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  notifications.value = result.notifications
  persist()
  hintMessage.value = result.message
  trail.value = buildTrail(value)
  if (String(inspection.value?.通知?.通报号 ?? '') === String(value)) {
    const code = credential.value.trim()
    inspection.value = inspectByCredential(dutyRow(), code, notifications.value, contactRows())
  }
}

onMounted(() => {
  loadNotifications()
})
</script>
