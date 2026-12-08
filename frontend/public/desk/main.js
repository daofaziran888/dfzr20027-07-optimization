import { $, list, action, notify } from "./client.js";
import * as desk from "./emergency.js";

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open("field-notebook-v1", 1);
  request.onupgradeneeded = () =>
    request.result.createObjectStore("observations", { keyPath: "id" });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
async function records() {
  const db = await database;
  return new Promise((resolve, reject) => {
    const request = db
      .transaction("observations")
      .objectStore("observations")
      .getAll();
    request.onsuccess = () =>
      resolve(
        request.result.sort((a, b) => b.created.localeCompare(a.created)),
      );
    request.onerror = () => reject(request.error);
  });
}
async function store(row) {
  const db = await database;
  await new Promise((resolve, reject) => {
    const tx = db.transaction("observations", "readwrite");
    tx.objectStore("observations").put(row);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("本机存储不可用"));
  });
}
const draftKey = "field-notebook-draft";
let draft = { id: crypto.randomUUID(), point: null };
try {
  Object.assign(draft, JSON.parse(localStorage.getItem(draftKey) || "{}"));
} catch {
  notify("未能恢复上次草稿", true);
}
$("site").value = draft.site || "";
$("note").value = draft.note || "";
function coordinates(point) {
  return point
    ? `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}（±${Math.round(point.accuracy)} 米）`
    : "尚未定位";
}
$("location").textContent = coordinates(draft.point);
function saveDraft() {
  draft.site = $("site").value;
  draft.note = $("note").value;
  try {
    localStorage.setItem(draftKey, JSON.stringify(draft));
  } catch {
    notify("草稿写入失败，请检查本机可用空间", true);
  }
}
$("form").addEventListener("input", saveDraft);
window.addEventListener("pagehide", saveDraft);
action($("locate"), "click", async () => {
  if (!navigator.geolocation)
    throw new Error("此设备无法定位，可以手工填写点位");
  const activeDraft = draft;
  const pos = await new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      timeout: 10000,
      enableHighAccuracy: true,
    }),
  );
  if (activeDraft !== draft) return;
  draft.point = {
    lat: pos.coords.latitude,
    lon: pos.coords.longitude,
    accuracy: pos.coords.accuracy,
  };
  $("location").textContent = coordinates(draft.point);
  saveDraft();
  notify("定位已加入草稿");
});
async function refresh() {
  list(
    await records(),
    (el, row) => {
      const title = document.createElement("strong"),
        text = document.createElement("p"),
        meta = document.createElement("small");
      title.textContent = row.site;
      text.textContent = row.note;
      meta.textContent = `${new Date(row.created).toLocaleString()} · ${coordinates(row.point)}`;
      el.append(title, text, meta);
    },
    "本机尚无观察记录。",
  );
}
action($("form"), "submit", async () => {
  saveDraft();
  if (!draft.site.trim() || !draft.note.trim())
    throw new Error("请填写点位和笔记");
  await store({ ...draft, created: new Date().toISOString() });
  draft = { id: crypto.randomUUID(), point: null };
  $("form").reset();
  $("location").textContent = coordinates(null);
  saveDraft();
  await refresh();
  notify("已保存在这台设备");
});
action($("export"), "click", async () => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(await records(), null, 2)], {
      type: "application/json",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "field-notebook.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});

/* ------------------------------------------------------------------ */
/* 应急通讯与值班回执                                                 */
/* ------------------------------------------------------------------ */

const lastCredentialKey = "emergency-duty-receipt:last-credential";

function readState() {
  return desk.loadEmergencyState();
}

function writeState(state) {
  desk.saveEmergencyState(state);
}

function readLastCredential() {
  try {
    return localStorage.getItem(lastCredentialKey) || "";
  } catch {
    return "";
  }
}

function rememberCredential(code) {
  try {
    localStorage.setItem(lastCredentialKey, code);
  } catch {
    // 存不下也不影响本次使用
  }
}

function renderInto(containerId, items, render, empty) {
  const container = $(containerId);
  if (!container) return;
  const nodes = items.map((item) => {
    const article = document.createElement("article");
    render(article, item);
    return article;
  });
  if (!nodes.length) {
    const placeholder = document.createElement("p");
    placeholder.className = "empty";
    placeholder.textContent = empty;
    nodes.push(placeholder);
  }
  container.replaceChildren(...nodes);
}

function setOnlineHint() {
  const online = navigator.onLine !== false;
  $("connectivity").textContent = online
    ? "网络在线。若信号转弱，本页仍可用本机数据继续办理。"
    : "当前离线，使用本机保存的通讯录与回执，恢复网络后无需重新办理。";
}

/** 断网后恢复时重新渲染，确认 413 / 414 的去向没有丢失。 */
function onReconnect() {
  setOnlineHint();
  if (navigator.onLine !== false) {
    renderContacts();
    renderReceipt();
    notify("网络已恢复，本机回执仍在");
  }
}

function initRiverOptions() {
  const section =
    desk.RIVER_SECTIONS.find((item) => item.当前)?.河段 ||
    desk.RIVER_SECTIONS[0].河段;
  $("river").replaceChildren(
    ...desk.RIVER_SECTIONS.map((item) => {
      const option = document.createElement("option");
      option.value = item.河段;
      option.textContent = item.河段;
      if (item.河段 === section) option.selected = true;
      return option;
    }),
  );
}

function contactBadges(contact, currentSection) {
  const badges = [];
  if (String(contact.河段) !== String(currentSection))
    badges.push({ text: "另一河段", tone: "warn" });
  if (desk.hasTakenOver(contact)) badges.push({ text: "已接班", tone: "good" });
  if (desk.isCallable(contact)) badges.push({ text: "可回拨", tone: "good" });
  else badges.push({ text: "暂不可回拨", tone: "warn" });
  if (contact.值班角色) badges.push({ text: contact.值班角色, tone: "" });
  if (desk.isDeputy(contact) && contact.授权回拨)
    badges.push({ text: "已授权接回拨", tone: "good" });
  return badges;
}

function renderContactCard(el, contact, currentSection) {
  const head = document.createElement("div");
  head.className = "card-head";
  const name = document.createElement("strong");
  name.textContent = contact.姓名;
  const rank = desk.contactRank(contact);
  const mark = document.createElement("span");
  mark.className = rank === 0 ? "rank first" : "rank";
  mark.textContent = rank === 0 ? "优先可接听" : "备选";
  head.append(name, mark);

  const where = document.createElement("p");
  where.className = "contact-where";
  where.textContent = desk.contactLocation(contact);

  const role = document.createElement("p");
  role.textContent = `${contact.职务 || "未填职务"} · ${
    contact.班次 || "未排班"
  }班 · ${contact.负责区域 || contact.河段}`;

  const phoneRow = document.createElement("div");
  phoneRow.className = "phone-row";
  const phone = document.createElement("a");
  phone.className = "phone";
  phone.href = `tel:${contact.联系电话}`;
  phone.textContent = contact.联系电话;
  if (!desk.isCallable(contact)) phone.setAttribute("aria-disabled", "true");
  phoneRow.append(phone);

  if (desk.isCallable(contact)) {
    const callback = document.createElement("button");
    callback.className = "secondary small";
    callback.type = "button";
    callback.textContent = "回拨此号码";
    callback.dataset.callback = contact.id;
    phoneRow.append(callback);
  }

  const badges = document.createElement("p");
  badges.className = "badges";
  for (const badge of contactBadges(contact, currentSection)) {
    const chip = document.createElement("span");
    chip.className = `chip ${badge.tone}`.trim();
    chip.textContent = badge.text;
    badges.append(chip);
  }

  el.append(head, where, role, phoneRow, badges);
  if (contact.备注) {
    const note = document.createElement("small");
    note.textContent = contact.备注;
    el.append(note);
  }
}

function renderContacts() {
  const state = readState();
  const section = $("river").value;
  const contacts = desk.queryContacts(state.通讯录, {
    河段: section,
    单位: $("unit").value,
    关键字: $("contact-search").value,
  });
  const fixed = desk.sortContacts(
    desk.filterContactsForRiver(state.通讯录, section),
  );
  const preferred = fixed.find((contact) => desk.contactRank(contact) === 0);
  const located = fixed.filter(
    (contact) =>
      desk.isDeputy(contact) && desk.hasTakenOver(contact) && desk.isCallable(contact),
  );
  $("contact-summary").textContent = preferred
    ? `本河段优先联系：${preferred.姓名}（${preferred.单位}，${preferred.联系电话}）。` +
      `查到 ${contacts.length} 人，其中可接听副联系人 ${located.length} 名。`
    : `查到 ${contacts.length} 人，本河段暂时没有已接班且可回拨的人。`;
  $("contact-empty").hidden = contacts.length > 0;
  renderInto(
    "contacts",
    contacts,
    (el, contact) => renderContactCard(el, contact, section),
    "本河段没有匹配的联系人。",
  );
}

/* 413 的办理按钮：打开时先按凭据核对，再渲染两种处置。 */
let currentInspection = null;

function button(text, className, onClick, testId) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = className;
  el.textContent = text;
  if (testId) el.dataset.testid = testId;
  if (onClick) action(el, "click", onClick);
  return el;
}

function chip(text, tone) {
  const el = document.createElement("span");
  el.className = `chip ${tone || ""}`.trim();
  el.textContent = text;
  return el;
}

function renderReceipt() {
  const state = readState();
  const credentialCode = $("credential").value.trim() || readLastCredential();
  const inspection = credentialCode
    ? desk.inspectNotification(state, 413, credentialCode)
    : { ok: false, message: "先从值班安排复制值班拨号凭据，再打开 413" };

  if (!inspection.ok) {
    currentInspection = null;
    $("credential-hint").textContent = inspection.message;
    const box = document.createElement("article");
    box.className = "receipt-card";
    const hint = document.createElement("p");
    hint.textContent =
      "可用凭据：" +
      state.值班拨号凭据
        .map((item) => `${item.河段}（${item.凭据}）`)
        .join("；");
    box.append(hint);
    $("receipt-detail").replaceChildren(box);
    renderQueue(state);
    return;
  }

  currentInspection = inspection;
  $("credential-hint").textContent =
    `凭据 ${inspection.凭据?.凭据 || credentialCode} 对应${inspection.凭据?.河段} · ` +
    `${inspection.凭据?.班次}（${inspection.凭据?.授权回拨人} 已获授权接回拨）。`;

  const card = document.createElement("article");
  card.className = "receipt-card";
  card.dataset.testid = "receipt-413";

  const head = document.createElement("div");
  head.className = "card-head";
  const title = document.createElement("strong");
  title.textContent = `通报 ${inspection.通报号} · 19:59 来电`;
  head.append(title, chip(inspection.状态说明, "warn"));

  const fact = document.createElement("dl");
  fact.className = "facts";
  const rows = [
    ["当前回拨还能发起", inspection.当前回拨是否还能发起 ? "可以" : "不可以"],
    ["实际要核对的内容", inspection.实际核对内容],
    ["原接听人", inspection.通知?.原接听人 || "—"],
    ["原通报号", inspection.通知?.原通报号 || "—"],
    ["回拨状态", inspection.通知?.回拨状态 || "—"],
  ];
  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    fact.append(dt, dd);
  }

  const note = document.createElement("blockquote");
  note.className = "original-note";
  note.textContent = inspection.通知?.实际接听说明?.说明 || "尚无接听说明";
  const noteMeta = document.createElement("small");
  noteMeta.textContent = `接听 ${inspection.通知?.实际接听说明?.接听时间 || "—"} · 上传 ${
    inspection.通知?.实际接听说明?.上传时间 || "—"
  } · ${inspection.通知?.实际接听说明?.核对状态 || "未核对"} · 原通报号 ${
    inspection.通知?.实际接听说明?.通报号 || "—"
  }`;

  const callbackBlock = document.createElement("div");
  callbackBlock.className = "callback-block";
  const callbackTitle = document.createElement("p");
  callbackTitle.textContent = "本河段可接听的副联系人";
  callbackBlock.append(callbackTitle);
  const eligible = inspection.可回拨联系人 || [];
  if (eligible.length) {
    for (const contact of eligible) {
      const line = document.createElement("p");
      line.className = "eligible-line";
      line.textContent = `${contact.姓名} · ${contact.单位} · ${contact.联系电话}`;
      callbackBlock.append(line);
    }
  } else {
    const line = document.createElement("p");
    line.className = "empty";
    line.textContent = "本河段没有已接班且可回拨的副班，另一个河段的同名者不在候选里。";
    callbackBlock.append(line);
  }

  const actions = document.createElement("div");
  actions.className = "receipt-actions";
  const handled = Boolean(inspection.通知?.处理结果);
  if (!handled) {
    actions.append(
      button(
        "认可主班已接听",
        "primary",
        () =>
          resolveConflict("main-answered", "已认可主班 19:59 接听，回拨取消为接听核对"),
        "acknowledge-main",
      ),
      button(
        "保留副班本次办理",
        "secondary",
        () =>
          resolveConflict(
            "deputy-retained",
            "已保留副班本次办理，联系目的改为确认接续说明是否传给新班",
          ),
        "retain-deputy",
      ),
    );
  } else {
    const done = document.createElement("p");
    done.className = "done-line";
    done.dataset.testid = "receipt-result";
    done.textContent = `已处置：${inspection.通知.处理结果}。${inspection.通知.处理结果说明 || ""}`;
    actions.append(done);
    if (inspection.canInitiateFollowup) {
      actions.append(
        button(
          "按接续核对发起并保存回执",
          "primary",
          () => saveFollowupCallback(),
          "save-followup-callback",
        ),
      );
    }
    actions.append(
      button(
        "重新保存本次回拨动作",
        "secondary",
        () => repeatSaveCallback(),
        "receipt-repeat",
      ),
    );
    actions.append(
      button(
        "查看 413 去向",
        "secondary",
        () => showTrail(413),
        "trail-413",
      ),
    );
  }

  const result = document.createElement("p");
  result.id = "receipt-result";
  result.className = "result-line";

  card.append(head, fact, note, noteMeta, callbackBlock, actions, result);
  $("receipt-detail").replaceChildren(card);
  renderQueue(state);
}

function resolveConflict(strategy, successText) {
  const state = readState();
  const credential = $("credential").value.trim() || readLastCredential();
  const inspection = desk.inspectNotification(state, 413, credential);
  if (!inspection.ok) throw new Error(inspection.message);
  if (inspection.通知?.处理结果) {
    throw new Error("413 已经处置过，不能再当第一次通知重新办理");
  }
  const result = desk.resolve413Conflict(strategy, {
    state,
    操作人: inspection.凭据?.授权回拨人 || "",
    联系目的:
      strategy === "main-answered"
        ? "接听核对"
        : "确认接续说明是否传给新班",
  });
  if (!result.ok) throw new Error(result.message);
  writeState(result.state);
  renderReceipt();
  renderContacts();
  notify(successText);
}

function saveFollowupCallback() {
  const state = readState();
  const inspection = desk.inspectNotification(state, 413, lastCredentialCode());
  if (!inspection.ok) throw new Error(inspection.message);
  const result = desk.saveCallbackAction(
    {
      通报号: 413,
      动作键: "CALLBACK-413-FOLLOWUP",
      动作: "保存接续核对回拨回执",
      操作人: inspection.凭据?.授权回拨人 || "",
      联系目的: "确认接续说明是否传给新班",
      结果: "接续核对已发起",
      回拨状态: "已发起（接续核对）",
      拨号状态: "已拨号",
      说明: "按接续核对发起，不再作为第一次通知",
    },
    { state },
  );
  if (!result.ok) throw new Error(result.message);
  writeState(result.state);
  renderReceipt();
  notify(
    result.duplicate
      ? "同一次回拨动作已保存，通报没有重新入队"
      : "已保存接续核对回拨回执，413 未重新入队",
  );
}

/** 同一次回拨动作重复保存：只确认已保存，不重新入队。 */
function repeatSaveCallback() {
  const state = readState();
  const inspection = desk.inspectNotification(state, 413, lastCredentialCode());
  if (!inspection.ok) throw new Error(inspection.message);
  const result = desk.saveCallbackAction(
    {
      通报号: 413,
      动作键: `RECEIPT-413-${inspection.通知?.处理时间 || "HANDLED"}`,
      动作: "重新保存 413 回拨动作",
      操作人: inspection.凭据?.授权回拨人 || "",
      结果: inspection.通知?.处理结果 || "已保存",
      回拨状态: inspection.通知?.回拨状态 || "",
      说明: "同一次回拨动作重复保存，通报保持出队",
    },
    { state },
  );
  if (!result.ok) throw new Error(result.message);
  writeState(result.state);
  renderReceipt();
  showTrail(413);
  notify(
    result.duplicate
      ? "同一次回拨动作已保存过，413 没有重新入队"
      : "已保存本次回拨动作，413 没有重新入队",
  );
}

function lastCredentialCode() {
  return $("credential").value.trim() || readLastCredential();
}

function renderQueue(state) {
  const pending = desk.pendingNotifications(state);
  $("queue-empty").hidden = pending.length > 0;
  renderInto(
    "queue",
    pending,
    (el, notification) => {
      const head = document.createElement("div");
      head.className = "card-head";
      const title = document.createElement("strong");
      title.textContent = `通报 ${notification.通报号} · ${notification.来电时间} 来电`;
      head.append(title, chip(notification.状态, notification.冲突 ? "warn" : "good"));

      const matter = document.createElement("p");
      matter.textContent = notification.通报事项;

      const meta = document.createElement("small");
      meta.textContent = `${notification.来电单位} · ${notification.河段} · ${notification.班次}`;

      const row = document.createElement("div");
      row.className = "receipt-actions";
      if (String(notification.通报号) === "413") {
        const hint = document.createElement("p");
        hint.className = "hint";
        hint.textContent = notification.冲突
          ? "413 有 19:59 接听记录与同刻领取的冲突，请在上方凭据区先核对再处置。"
          : "413 已处置，不再作为第一次通知。";
        row.append(hint);
      } else {
        row.append(
          button(
            "独立办理并保存回执",
            "primary",
            () => handleIndependent(notification.通报号),
            `handle-${notification.通报号}`,
          ),
        );
        row.append(
          button(
            "查看当前状态",
            "secondary",
            () => showTrail(notification.通报号),
            `trail-${notification.通报号}`,
          ),
        );
      }
      el.append(head, matter, meta, row);
    },
    "当前没有待办通报。",
  );
}

function handleIndependent(value) {
  const state = readState();
  const result = desk.handleNotification(value, {
    state,
    操作人: "值班员",
  });
  if (!result.ok) throw new Error(result.message);
  writeState(result.state);
  renderReceipt();
  notify(
    result.duplicate
      ? `通报 ${value} 已办理过，没有重新入队`
      : `通报 ${value} 已独立办理并保存回执`,
  );
}

function showTrail(value) {
  const state = readState();
  const trail = desk.notificationTrail(state, value);
  if (!trail) throw new Error(`没有找到通报 ${value}`);
  const box = document.createElement("article");
  box.className = "receipt-card";
  box.dataset.testid = "receipt-trail";
  const title = document.createElement("strong");
  title.textContent = `通报 ${trail.通报号} 的去向`;
  const status = document.createElement("p");
  status.dataset.testid = "trail-status";
  status.textContent = trail.去向;
  const queue = document.createElement("small");
  queue.textContent = `入队：${trail.是否入队 ? "是" : "否"} · ${
    firstNotificationLabel(trail)
  }`;
  box.append(title, status, queue);
  if (trail.实际接听说明) {
    const note = document.createElement("small");
    note.textContent = `实际接听说明：${trail.实际接听说明.接听人} · 原通报号 ${
      trail.实际接听说明.通报号
    } · ${trail.实际接听说明.接听时间}`;
    box.append(note);
  }
  const existing = document.querySelector('[data-testid="receipt-trail"]');
  if (existing) existing.remove();
  $("receipt-detail").append(box);
  notify(`${trail.通报号}：${trail.去向}`);
}

function firstNotificationLabel(trail) {
  return trail.首次通知 ? "仍按第一次通知" : "不再按第一次通知";
}

function initEmergency() {
  initRiverOptions();
  const savedCredential = readLastCredential();
  if (savedCredential) $("credential").value = savedCredential;
  setOnlineHint();
  renderContacts();
  renderReceipt();

  $("river").addEventListener("change", renderContacts);
  $("unit").addEventListener("input", renderContacts);
  $("contact-search").addEventListener("input", renderContacts);
  window.addEventListener("online", onReconnect);
  window.addEventListener("offline", setOnlineHint);

  action($("contact-form"), "submit", async () => {
    renderContacts();
    notify("已按本河段条件筛选联系人");
  });

  $("contacts").addEventListener("click", (event) => {
    const target = event.target.closest("[data-callback]");
    if (!target) return;
    const state = readState();
    const contact = state.通讯录.find((item) => item.id === target.dataset.callback);
    if (!contact) return;
    rememberCredential(lastCredentialCode());
    $("credential").value = lastCredentialCode();
    const notification = state.通知.find((item) => item.冲突);
    if (notification && desk.canClaimNotification(state, notification.通报号, contact)) {
      notify(`${contact.姓名} 有 ${notification.通报号} 的领取资格，可回拨；在值班回执区先核对再办理`);
    } else {
      notify(`${contact.姓名}（${contact.单位}）可回拨，已准备拨号`);
    }
  });

  action($("credential-form"), "submit", async () => {
    const code = $("credential").value.trim();
    if (!code) throw new Error("请先填写值班拨号凭据");
    rememberCredential(code);
    renderReceipt();
    notify("已用值班拨号凭据打开 413，请先核对回拨状态");
  });

  action($("refresh-queue"), "click", async () => {
    renderReceipt();
    notify("待办队列已刷新");
  });
}

try {
  initEmergency();
} catch (error) {
  notify(error.message || "应急通讯加载失败", true);
}

refresh().catch((e) => notify(e.message, true));
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .catch(() => notify("离线启动未就绪，请联网重开一次", true));

// 便于在测试或排查时主动重绘
globalThis.__deskUi = {
  renderContacts,
  renderReceipt,
  readState,
  desk,
  readLastCredential,
};
