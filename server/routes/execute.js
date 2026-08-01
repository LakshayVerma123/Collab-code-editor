const express = require('express')
const axios = require('axios')
const { requireAuth } = require('../middleware/auth')

const router = express.Router()

const PISTON_API_URL = 'http://127.0.0.1:2000/api/v2/execute'
const PISTON_RUNTIMES_URL = 'http://127.0.0.1:2000/api/v2/runtimes'

router.use(requireAuth)

router.get('/runtimes', async (req, res) => {
  try {
    const response = await axios.get(PISTON_RUNTIMES_URL, {
      timeout: 10000,
    })

    return res.json(response.data)
  } catch (err) {
    if (err.response) {
      console.error('Fetch runtimes upstream error', err.response.status, err.response.data)
      return res.status(502).json({ error: 'Failed to fetch runtimes' })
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

  if (version !== undefined && version !== null && typeof version !== 'string') {
    return res.status(400).json({ error: 'version must be a string when provided' })
  }

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ error: 'code is required' })
  }

  const payload = {
    language: language.trim(),
    files: [{ content: code }],
  }

  if (typeof version === 'string' && version.trim()) {
    payload.version = version.trim()
  }

  try {
    const response = await axios.post(PISTON_API_URL, payload, {
      timeout: 10000,
    })

    return res.json({
      stdout: response.data?.run?.stdout || '',
      stderr: response.data?.run?.stderr || '',
      exitCode: response.data?.run?.code ?? 0,
    })
  } catch (err) {
    if (err.response) {
      const status = err.response.status
      const upstreamMessage = err.response.data?.message || err.response.data?.error || 'Code execution failed'

      console.error('Execute code upstream error', status, err.response.data)

      if (status === 400) {
        return res.status(400).json({ error: upstreamMessage })
      }

      return res.status(502).json({ error: 'Code execution failed' })
    }

    console.error('Execute code error', err)
    return res.status(502).json({ error: 'Code execution failed' })
  }
})

module.exports = router
