const MAX_BODY_BYTES = 64 * 1024

export const BACKUP_API_PATH = '/__local_backup'

function sendJson(res, status, value) {
  if (!res || res.writableEnded || res.destroyed) return
  const body = JSON.stringify(value)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}

function requestError(status, code, message) {
  const error = new Error(message)
  error.status = status
  error.code = code
  return error
}

function sameOrigin(req) {
  const origin = req.headers?.origin
  if (!origin) return true
  try {
    return new URL(origin).host === String(req.headers.host || '')
  } catch {
    return false
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(requestError(413, 'payload-too-large', 'request body too large'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (size > MAX_BODY_BYTES) return
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(requestError(400, 'invalid-json', 'request body must be valid JSON'))
      }
    })
    req.on('error', (error) => reject(error))
  })
}

function createActionTable(operations) {
  return {
    status: () => operations.overview(),
    backup: () => operations.backup(),
    pre: () => operations.pre(),
    verify: (body) => operations.verify(body.query),
    extract: (body) => operations.extract(body.query, body.force === true),
    'archive.delete': (body) => operations.deleteArchive(body.name, body.confirm === true),
    'settings.save': (body) => operations.saveSettings(body.patch, { cleanupNow: body.cleanupNow === true }),
    'watcher.start': () => operations.watcher('start'),
    'watcher.stop': () => operations.watcher('stop'),
  }
}

export function createBackupApiHandler(operations) {
  const actions = createActionTable(operations)
  return async function handleBackupApi(req, res) {
    try {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST')
        sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: 'POST only' } })
        return
      }
      const contentType = String(req.headers?.['content-type'] || '').toLowerCase()
      if (!contentType.startsWith('application/json')) {
        sendJson(res, 415, { ok: false, error: { code: 'content-type-not-supported', message: 'application/json required' } })
        return
      }
      if (!sameOrigin(req)) {
        sendJson(res, 403, { ok: false, error: { code: 'origin-not-allowed', message: 'same-origin requests only' } })
        return
      }
      const body = await readJsonBody(req)
      const action = typeof body?.action === 'string' ? body.action : ''
      const handler = actions[action]
      if (!handler) {
        sendJson(res, 404, { ok: false, error: { code: 'unknown-action', message: `unknown action: ${action}` } })
        return
      }
      const value = await handler(body)
      sendJson(res, 200, { ok: true, value })
    } catch (error) {
      const status = Number(error?.status) || 400
      sendJson(res, status, { ok: false, error: { code: error?.code || 'failed', message: String(error?.message || error) } })
    }
  }
}
