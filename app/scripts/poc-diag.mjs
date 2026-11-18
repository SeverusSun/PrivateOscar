// One-off diagnostics: mount state, crossOriginIsolated, module errors.
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const url = process.argv[2] ?? 'http://localhost:3000/sticker-poc?auto=1'
const profile = await mkdtemp(join(tmpdir(), 'edge-diag-'))
const child = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  '--remote-debugging-port=9343', `--user-data-dir=${profile}`, url,
], { stdio: 'ignore' })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let wsUrl = null
for (let i = 0; i < 60 && !wsUrl; i++) {
  await sleep(500)
  try {
    const list = await (await fetch('http://127.0.0.1:9343/json/list')).json()
    const page = list.find((t) => t.type === 'page' && t.url.includes('sticker-poc'))
    wsUrl = page?.webSocketDebuggerUrl ?? null
  } catch {}
}
const socket = new WebSocket(wsUrl)
let nextId = 1
const pending = new Map()
socket.onmessage = (event) => {
  const msg = JSON.parse(event.data)
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  if (msg.method === 'Runtime.exceptionThrown') console.log('EXC:', JSON.stringify(msg.params.exceptionDetails?.exception?.description ?? msg.params).slice(0, 400))
  if (msg.method === 'Log.entryAdded') console.log('LOG:', msg.params.entry.level, msg.params.entry.text.slice(0, 300))
}
await new Promise((r) => { socket.onopen = r })
const send = (method, params = {}) => new Promise((resolve) => {
  const id = nextId++
  pending.set(id, resolve)
  socket.send(JSON.stringify({ id, method, params }))
})
await send('Runtime.enable')
await send('Log.enable')
await sleep(12000)
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  return r.result?.result?.value
}
console.log('DIAG:', JSON.stringify(await evaluate(`({
  title: document.title,
  coi: crossOriginIsolated,
  rootChildren: document.getElementById('root')?.childElementCount ?? -1,
  bodyText: document.body.innerText.slice(0, 120),
  poc: document.getElementById('poc-result')?.textContent ?? '',
})`)))
socket.close()
child.kill()
await sleep(1000)
await rm(profile, { recursive: true, force: true }).catch(() => undefined)
