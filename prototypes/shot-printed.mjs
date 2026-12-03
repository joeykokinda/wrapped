import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const [file, outDir, ...slideNumbers] = process.argv.slice(2)
const width = Number(process.env.W ?? 450), height = Number(process.env.H ?? 800)
const browser = spawn('chromium', ['--headless=new', '--remote-debugging-port=9411', '--window-size=450,800', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' })
await new Promise((resolve) => setTimeout(resolve, 2000))
const targets = await (await fetch('http://127.0.0.1:9411/json')).json()
const socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
await new Promise((resolve) => (socket.onopen = resolve))
let nextId = 0
const pending = new Map()
const errors = []
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data)
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
  pending.get(message.id)?.(message.result)
}
const send = (method, params = {}) => new Promise((resolve) => { pending.set(++nextId, resolve); socket.send(JSON.stringify({ id: nextId, method, params })) })
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
for (const slideNumber of slideNumbers) {
  await send('Page.navigate', { url: 'about:blank' })
  await send('Page.navigate', { url: file.startsWith("http") ? (slideNumber === "0" ? file : `${file}#${slideNumber}`) : `file://${file}#${slideNumber}` })
  await new Promise((resolve) => setTimeout(resolve, 4200))
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${outDir}/c${slideNumber}.png`, Buffer.from(data, 'base64'))
}
console.log('errors:', errors)
browser.kill()
process.exit(0)
