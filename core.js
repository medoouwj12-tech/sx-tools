// منطق إصدار أكواد التفعيل للموبايل — نفس صيغة tools/license-admin.mjs بالظبط.
// يشتغل في المتصفح وفي Node (للاختبار). المفتاح الخاص لا يغادر الجهاز أبداً.

export const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA4k2tR78+PSv+fAfYXHfcCiqggFijQYd9S3ScUnIA3Hw=
-----END PUBLIC KEY-----`

const subtle = globalThis.crypto.subtle
const enc = new TextEncoder()

export function pemToDer(pem) {
  const body = String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  if (!body) throw new Error('ملف المفتاح فاضي أو مش صحيح.')
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
}

function b64url(bytes) {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function normalizeMachineCode(code) {
  return String(code).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
}

export function formatMachineCode(code) {
  return normalizeMachineCode(code).match(/.{1,4}/g)?.join('-') ?? ''
}

export function today(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function buildPayload({ machine, customer, days = null, type = 'full' }) {
  const m = normalizeMachineCode(machine)
  if (m.length !== 16) throw new Error('كود الجهاز لازم يكون 16 حرف/رقم (زي ABCD-EFGH-JKMN-PQRS).')
  if (!customer || !String(customer).trim()) throw new Error('اكتب اسم العميل.')
  if (!['full', 'subscription', 'trial'].includes(type)) throw new Error('نوع الترخيص غير معروف.')
  const expires = days === null || days === undefined || days === '' || Number(days) === 0 ? null : today(Number(days))
  if (expires === null && type !== 'full') throw new Error('الاشتراك والتجربة محتاجين عدد أيام.')
  const rnd = globalThis.crypto.getRandomValues(new Uint8Array(3))
  const hex = [...rnd].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  return { v: 1, id: `L${today().replace(/-/g, '')}-${hex}`, c: String(customer).trim(), m, i: today(), e: expires, t: type }
}

export async function importPrivateKey(der) {
  return subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign'])
}

export async function signPayload(privateKey, payload) {
  const bytes = enc.encode(JSON.stringify(payload))
  const sig = new Uint8Array(await subtle.sign({ name: 'Ed25519' }, privateKey, bytes))
  return `POS1.${b64url(bytes)}.${b64url(sig)}`
}

// يتأكد إن المفتاح الخاص هو بتاع البرنامج (يطابق المفتاح العام المبني في البرنامج)
export async function matchesProgram(privateKey) {
  const pub = await subtle.importKey('spki', pemToDer(PUBLIC_KEY_PEM), { name: 'Ed25519' }, false, ['verify'])
  const probe = enc.encode('sufra-key-check')
  const sig = await subtle.sign({ name: 'Ed25519' }, privateKey, probe)
  return subtle.verify({ name: 'Ed25519' }, pub, sig, probe)
}

// تشفير المفتاح بالرقم السري قبل حفظه على الموبايل
async function pinKey(pin, salt) {
  const base = await subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveKey'])
  return subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310_000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function sealKey(der, pin) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16))
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const data = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, await pinKey(pin, salt), der))
  return { salt: b64url(salt), iv: b64url(iv), data: b64url(data) }
}

function fromB64url(s) {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}

export async function openKey(sealed, pin) {
  try {
    const der = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(sealed.iv) }, await pinKey(pin, fromB64url(sealed.salt)), fromB64url(sealed.data))
    return importPrivateKey(new Uint8Array(der))
  } catch {
    throw new Error('الرقم السري غلط.')
  }
}
