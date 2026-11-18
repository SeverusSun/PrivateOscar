#!/usr/bin/env node
// Headless smoke test for the sticker engine POC page.
// Usage: node scripts/poc-headless.mjs [url] [timeoutSeconds]
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const url = process.argv[2] ?? 'http://localhost:3000/sticker-poc?auto=1'
const timeoutSeconds = Number(process.argv[3] ?? 300)
const port = 9333
const edge = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const profile = await mkdtemp(join(tmpdir(), 'dsh-sticker-poc-'))

const child = spawn(
  edge,
  [
    ...(process.env.EDGE_FLAGS ? process.env.EDGE_FLAGS.split(' ').filter(Boolean) : []),
    '--headless',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    url,
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
)

let stderr = ''
child.stderr.on('data', (chunk) => {
  stderr = (stderr + String(chunk)).slice(-4000)
})

async function waitForDevtools() {
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      if (response.ok) return response.json()
    } catch {
      // browser not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`devtools not reachable\n${stderr}`)
}

let socket
try {
  const targets = await waitForDevtools()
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
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = (message.params.args || []).map((arg) => arg.value ?? arg.description ?? arg.type).join(' ')
      console.log('[console]', text.slice(0, 500))
    } else if (message.method === 'Runtime.exceptionThrown') {
      console.log('[exception]', String(message.params.exceptionDetails?.text), message.params.exceptionDetails?.exception?.description?.slice(0, 600))
    }
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = nextId++
      pending.set(id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })

  await send('Runtime.enable')
  await send('Log.enable')

  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    return response.result?.result?.value
  }

  const deadline = Date.now() + timeoutSeconds * 1000
  let result = ''
  let title = ''
  while (Date.now() < deadline) {
    result = (await evaluate(`document.getElementById('poc-result')?.textContent || ''`)) ?? ''
    title = (await evaluate('document.title')) ?? ''
    if (result || title.startsWith('POC_ERROR')) break
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  console.log('TITLE:', title)
  console.log('RESULT:', result || '(none)')
  if (!result) process.exitCode = 2
} finally {
  socket?.close()
  child.kill()
  await new Promise((resolve) => setTimeout(resolve, 1500))
  await rm(profile, { recursive: true, force: true }).catch(() => undefined)
}
