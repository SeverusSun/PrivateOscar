#!/usr/bin/env node
// Generic headless smoke check: loads a page, waits, evaluates an expression, prints console errors.
// Usage: node scripts/smoke.mjs <url> ["expression"] [waitMs]
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const url = process.argv[2] ?? 'http://localhost:3000/'
const rawExpression = process.argv[3] ?? 'document.body.innerText'
const expression = rawExpression.startsWith('@')
  ? await readFile(rawExpression.slice(1), 'utf8')
  : rawExpression
const waitMs = Number(process.argv[4] ?? 3000)
const shotPath = process.argv[5]
const port = 9334
const edge = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const profile = await mkdtemp(join(tmpdir(), 'dsh-smoke-'))
const child = spawn(edge, [
  ...(process.env.EDGE_FLAGS ? process.env.EDGE_FLAGS.split(' ').filter(Boolean) : []),
  '--headless',
  '--disable-gpu',
  '--no-sandbox',
  '--no-first-run',
  '--no-default-browser-check',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  url,
], { stdio: ['ignore', 'ignore', 'pipe'] })
let stderr = ''
child.stderr.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-3000) })

const errors = []
let socket
try {
  const deadline = Date.now() + 20000
  let targets
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      if (response.ok) { targets = await response.json(); break }
    } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  if (!targets) throw new Error(`devtools not reachable\n${stderr}`)
  const page = targets.find((target) => target.type === 'page')
  if (!page) throw new Error(`no page target: ${JSON.stringify(targets)}`)

  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = (event) => reject(new Error(`ws error: ${event.message ?? 'unknown'}`))
  })

  let nextId = 1
  const pending = new Map()
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data))
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push((message.params.args || []).map((arg) => arg.value ?? arg.description ?? '').join(' ').slice(0, 400))
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(`exception: ${message.params.exceptionDetails?.text ?? ''} ${message.params.exceptionDetails?.exception?.description ?? ''}`.slice(0, 600))
    }
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
  }
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = nextId++
    pending.set(id, resolve)
    socket.send(JSON.stringify({ id, method, params }))
  })

  await send('Runtime.enable')
  await send('Log.enable')
  if (process.env.VIEWPORT) {
    const [width, height] = process.env.VIEWPORT.split('x').map(Number)
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true })
  }
  await new Promise((resolve) => setTimeout(resolve, waitMs))
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  const value = result.result?.result?.value
  console.log('RESULT:', typeof value === 'string' ? value.slice(0, 2000) : JSON.stringify(value)?.slice(0, 2000))
  if (shotPath) {
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    const data = shot.result?.data
    if (data) {
      const { writeFile } = await import('node:fs/promises')
      await writeFile(shotPath, Buffer.from(data, 'base64'))
      console.log('SCREENSHOT:', shotPath)
    }
  }
  if (errors.length > 0) {
    console.log('CONSOLE_ERRORS:')
    for (const error of [...new Set(errors)]) console.log('-', error)
    process.exitCode = 1
  } else {
    console.log('CONSOLE_ERRORS: none')
  }
} catch (cause) {
  console.error('SMOKE_FAILED:', cause instanceof Error ? cause.message : cause)
  process.exitCode = 1
} finally {
  try { socket?.close() } catch { /* ignore */ }
  child.kill()
  await new Promise((resolve) => setTimeout(resolve, 500))
  await rm(profile, { recursive: true, force: true }).catch(() => undefined)
}
