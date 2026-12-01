import { buildPayload, formatMachineCode, importPrivateKey, matchesProgram, openKey, pemToDer, sealKey, signPayload } from './core.js'

const SEALED = 'sufra-license-key'
const HISTORY = 'sufra-license-history'
const $ = (id) => document.getElementById(id)
const typeNames = { full: 'دائم', subscription: 'اشتراك', trial: 'تجربة' }
let privateKey = null
let current = null

function show(screen) {
  for (const id of ['setup', 'lock', 'main']) $(id).classList.toggle('hidden', id !== screen)
}

function start() {
  privateKey = null
  show(localStorage.getItem(SEALED) ? 'lock' : 'setup')
  if (localStorage.getItem(SEALED)) setTimeout(() => $('pin').focus(), 50)
}

// ---------- أول مرة ----------
$('pemFile').onchange = async (e) => {
  const file = e.target.files?.[0]
  if (file) $('pemText').value = await file.text()
}

$('saveKey').onclick = async () => {
  $('setupErr').textContent = ''
  try {
    const pin = $('newPin').value.trim()
    if (!/^\d{4,}$/.test(pin)) throw new Error('الرقم السري لازم يكون 4 أرقام أو أكتر.')
    if (pin !== $('newPin2').value.trim()) throw new Error('الرقمين السريين مش زي بعض.')
    if (!globalThis.crypto?.subtle) throw new Error('المتصفح ده قديم. حدّث Chrome أو Safari.')
    const der = pemToDer($('pemText').value)
    let key
    try { key = await importPrivateKey(der) } catch { throw new Error('ده مش ملف المفتاح الخاص، أو المتصفح قديم ومحتاج تحديث.') }
    if (!(await matchesProgram(key))) throw new Error('المفتاح ده مش بتاع البرنامج. اختار private-key.pem الصح.')
    localStorage.setItem(SEALED, JSON.stringify(await sealKey(der, pin)))
    $('pemText').value = ''; $('pemFile').value = ''; $('newPin').value = ''; $('newPin2').value = ''
    privateKey = key
    openMain()
  } catch (error) {
    $('setupErr').textContent = error.message
  }
}

// ---------- القفل ----------
async function unlock() {
  $('lockErr').textContent = ''
  try {
    privateKey = await openKey(JSON.parse(localStorage.getItem(SEALED)), $('pin').value.trim())
    $('pin').value = ''
    openMain()
  } catch (error) {
    $('lockErr').textContent = error.message
  }
}
$('unlock').onclick = unlock
$('pin').onkeydown = (e) => { if (e.key === 'Enter') unlock() }
$('lockBtn').onclick = start

// يقفل لوحده لو سبت البرنامج في الخلفية أكتر من 5 دقايق
let hiddenAt = 0
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now()
  else if (privateKey && Date.now() - hiddenAt > 5 * 60_000) start()
})

// ---------- الإصدار ----------
function openMain() {
  show('main')
  renderHistory()
}

$('type').onchange = () => {
  const t = $('type').value
  $('daysBox').classList.toggle('hidden', t === 'full')
  $('days').value = t === 'trial' ? 14 : 365
}

// لو لزقت رسالة العميل كلها، طلّع منها كود الجهاز بس
$('machine').addEventListener('paste', (e) => {
  const text = e.clipboardData?.getData('text') ?? ''
  const found = text.match(/[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}/)
  if (found) { e.preventDefault(); $('machine').value = formatMachineCode(found[0]) }
})
$('machine').addEventListener('blur', () => { if ($('machine').value) $('machine').value = formatMachineCode($('machine').value) })

function history() {
  try { return JSON.parse(localStorage.getItem(HISTORY)) ?? [] } catch { return [] }
}

$('issue').onclick = async () => {
  $('err').textContent = ''
  try {
    if (!privateKey) return start()
    const type = $('type').value
    const payload = buildPayload({ machine: $('machine').value, customer: $('customer').value, type, days: type === 'full' ? null : $('days').value })
    const key = await signPayload(privateKey, payload)
    current = { issued: payload.i, id: payload.id, customer: payload.c, machine: formatMachineCode(payload.m), type, expires: payload.e ?? 'مدى الحياة', key }
    localStorage.setItem(HISTORY, JSON.stringify([current, ...history()]))
    $('key').textContent = key
    $('meta').innerHTML = ''
    $('meta').append(`العميل: ${current.customer}`, document.createElement('br'), `ينتهي: ${current.expires}   |   رقم الترخيص: ${current.id}`)
    $('result').classList.remove('hidden')
    $('result').scrollIntoView({ behavior: 'smooth' })
    await copy(key)
    renderHistory()
  } catch (error) {
    $('err').textContent = error.message
  }
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); flash('اتنسخ ✓') } catch { flash('اضغط على الكود مطوّل وانسخه') }
}
function flash(msg) { $('toast').textContent = msg; $('toast').classList.remove('hidden'); setTimeout(() => $('toast').classList.add('hidden'), 2500) }

// الكود لوحده من غير أي كلام، عشان العميل يلزقه زي ما هو
function shareText(entry) { return entry.key }
async function share(entry) {
  if (navigator.share) { try { await navigator.share({ text: shareText(entry) }); return } catch (e) { if (e.name === 'AbortError') return } }
  window.open('https://wa.me/?text=' + encodeURIComponent(shareText(entry)), '_blank')
}
$('copy').onclick = () => copy(current.key)
$('share').onclick = () => share(current)

// ---------- السجل ----------
function renderHistory() {
  const q = $('search').value.trim().toUpperCase()
  const list = history().filter((r) => !q || r.customer.toUpperCase().includes(q) || r.machine.includes(q))
  $('hist').innerHTML = ''
  if (!list.length) { const p = document.createElement('div'); p.className = 'meta'; p.textContent = 'مفيش أكواد لسه.'; $('hist').append(p); return }
  for (const r of list) {
    const item = document.createElement('div'); item.className = 'item'
    const grow = document.createElement('div'); grow.className = 'grow'
    const name = document.createElement('div'); name.className = 'name'; name.textContent = r.customer
    const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = typeNames[r.type] ?? r.type; name.append(tag)
    const info = document.createElement('div'); info.className = 'info'; info.textContent = `${r.machine}  •  ${r.issued}  •  ينتهي ${r.expires}`
    grow.append(name, info)
    const btn = document.createElement('button'); btn.className = 'ghost small'; btn.textContent = 'إرسال'; btn.onclick = () => share(r)
    item.append(grow, btn)
    $('hist').append(item)
  }
}
$('search').oninput = renderHistory

$('export').onclick = () => {
  const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const lines = ['issued_at,license_id,customer,machine_code,type,expires_at,key', ...history().map((r) => [r.issued, r.id, r.customer, r.machine, r.type, r.expires, r.key].map(csv).join(','))]
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: `licenses-${new Date().toISOString().slice(0, 10)}.csv` })
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}

$('forget').onclick = () => {
  if (!confirm('هيتمسح المفتاح من الجهاز ده (السجل هيفضل). متأكد؟')) return
  localStorage.removeItem(SEALED)
  start()
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js')
start()
