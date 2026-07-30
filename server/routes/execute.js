const express = require('express')
const router = express.Router()
const { requireAuth } = require('../middleware/auth')

const PISTON_API_URL = 'https://emkc.org/api/v2/piston/execute'
const PISTON_RUNTIMES_URL = 'https://emkc.org/api/v2/piston/runtimes'

router.use(requireAuth)

router.get('/runtimes', async (req, res) => {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)

    const response = await fetch(PISTON_RUNTIMES_URL, {
      method: 'GET',
      signal: controller.signal,
    })

    clearTimeout(timeout)

    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return res.status(502).json({ error: data?.message || 'Failed to fetch runtimes' })
    }

    return res.json(data)
  } catch (err) {
    if (err?.name === 'AbortError') {
      return res.status(502).json({ error: 'Fetching runtimes timed out' })
    }

    console.error('Fetch runtimes error', err)
    return res.status(502).json({ error: 'Failed to fetch runtimes' })
  }
})

router.post('/', async (req, res) => {
  const { language, version, code } = req.body || {}

  if (!language || typeof language !== 'string' || !language.trim()) {
    return res.status(400).json({ error: 'language is required' })
  }

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ error: 'code is required' })
  }

  try {
    const resolvedVersion = typeof version === 'string' && version.trim()
      ? version.trim()
      : undefined

    const payload = {
      language: language.trim(),
      files: [{ content: code }],
    }

    if (resolvedVersion) {
      payload.version = resolvedVersion
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)

    const response = await fetch(PISTON_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })

    clearTimeout(timeout)

    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return res.status(502).json({
        error: data?.message || 'Code execution failed',
      })
    }

    return res.json({
      stdout: data?.run?.stdout || '',
      stderr: data?.run?.stderr || '',
      code: data?.run?.code ?? 0,
      language: data?.language || language.trim(),
      version: data?.version || resolvedVersion || null,
      raw: data,
    })
  } catch (err) {
    if (err?.name === 'AbortError') {
      return res.status(502).json({ error: 'Code execution timed out' })
    }

    console.error('Execute code error', err)
    return res.status(502).json({ error: 'Code execution failed' })
  }
})

module.exports = router
