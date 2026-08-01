const express = require('express')
const db = require('../db')
const { requireAuth } = require('../middleware/auth')
const ws = require('../websocket')

const router = express.Router()
router.use(requireAuth)

async function isDocumentOwner(documentId, userId) {
  const result = await db.query('SELECT owner_id FROM documents WHERE id = $1', [documentId])
  return result.rows.length > 0 && result.rows[0].owner_id === userId
}

async function userHasAccess(documentId, userId) {
  const result = await db.query(
    `SELECT 1
     FROM documents d
     LEFT JOIN document_collaborators dc ON d.id = dc.document_id
     WHERE d.id = $1 AND (d.owner_id = $2 OR (dc.user_id = $2 AND dc.status = 'active'))`,
    [documentId, userId]
  )
  return result.rows.length > 0
}

router.post('/join', async (req, res) => {
  const userId = req.user
  const { code } = req.body || {}

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ error: 'code is required' })
  }

  try {
    const documentResult = await db.query(
      'SELECT id, code_expires_at FROM documents WHERE invite_code = $1 LIMIT 1',
      [code]
    )

    if (documentResult.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found' })
    }

    const { id: documentId, code_expires_at: codeExpiresAt } = documentResult.rows[0]
    if (codeExpiresAt && new Date(codeExpiresAt) <= new Date()) {
      return res.status(410).json({ error: 'This code has expired.' })
    }

    if (await userHasAccess(documentId, userId)) {
      return res.status(400).json({ error: 'You already have access.' })
    }

    const existingRequest = await db.query(
      'SELECT status FROM join_requests WHERE document_id = $1 AND requester_id = $2',
      [documentId, userId]
    )

    if (existingRequest.rows.length > 0) {
      const { status } = existingRequest.rows[0]
      if (status === 'pending') {
        return res.status(409).json({ error: 'A pending join request already exists.' })
      }

      await db.query(
        `UPDATE join_requests
         SET status = 'pending', created_at = now()
         WHERE document_id = $1 AND requester_id = $2`,
        [documentId, userId]
      )

      try {
        ws.broadcastToRoom(documentId, { event: 'join-request-created', requesterId: userId })
      } catch (broadcastError) {
        console.error('Broadcast join request updated notification error', broadcastError)
      }

      return res.json({ message: 'Request sent, waiting for approval' })
    }

    await db.query(
      'INSERT INTO join_requests (document_id, requester_id) VALUES ($1, $2)',
      [documentId, userId]
    )

    try {
      ws.broadcastToRoom(documentId, { event: 'join-request-created', requesterId: userId })
    } catch (broadcastError) {
      console.error('Broadcast join request created notification error', broadcastError)
    }

    return res.json({ message: 'Request sent, waiting for approval' })
  } catch (err) {
    if (err && err.code === '23505') {
      return res.status(409).json({ error: 'A pending join request already exists.' })
    }
    console.error('Join document error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/documents/:docId/join-requests', async (req, res) => {
  const userId = req.user
  const { docId } = req.params

  try {
    if (!(await isDocumentOwner(docId, userId))) {
      return res.status(403).json({ error: 'Access denied' })
    }

    const result = await db.query(
      `SELECT jr.id, jr.requester_id, u.display_name, u.email, jr.status, jr.created_at
       FROM join_requests jr
       JOIN users u ON jr.requester_id = u.id
       WHERE jr.document_id = $1 AND jr.status = 'pending'
       ORDER BY jr.created_at ASC`,
      [docId]
    )

    return res.json(result.rows)
  } catch (err) {
    console.error('Fetch join requests error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/documents/:docId/join-requests/:requestId/approve', async (req, res) => {
  const userId = req.user
  const { docId, requestId } = req.params
  const client = await db.pool.connect()

  try {
    if (!(await isDocumentOwner(docId, userId))) {
      return res.status(403).json({ error: 'Access denied' })
    }

    await client.query('BEGIN')

    const requestResult = await client.query(
      `SELECT requester_id, status
       FROM join_requests
       WHERE id = $1 AND document_id = $2
       FOR UPDATE`,
      [requestId, docId]
    )

    if (requestResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Join request not found' })
    }

    const { requester_id: requesterId, status } = requestResult.rows[0]
    if (status !== 'pending') {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: 'Only pending requests can be approved' })
    }

    await client.query(
      'UPDATE join_requests SET status = $1 WHERE id = $2',
      ['approved', requestId]
    )

    await client.query(
      `INSERT INTO document_collaborators (document_id, user_id, role)
       VALUES ($1, $2, 'editor')
       ON CONFLICT (document_id, user_id) DO NOTHING`,
      [docId, requesterId]
    )

    await client.query('COMMIT')
    return res.json({ message: 'Join request approved' })
  } catch (err) {
    await client.query('ROLLBACK')
    console.error('Approve join request error', err)
    return res.status(500).json({ error: 'Internal server error' })
  } finally {
    client.release()
  }
})

router.post('/documents/:docId/join-requests/:requestId/reject', async (req, res) => {
  const userId = req.user
  const { docId, requestId } = req.params

  try {
    if (!(await isDocumentOwner(docId, userId))) {
      return res.status(403).json({ error: 'Access denied' })
    }

    const result = await db.query(
      `UPDATE join_requests
       SET status = 'rejected'
       WHERE id = $1 AND document_id = $2 AND status = 'pending'
       RETURNING id`,
      [requestId, docId]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Pending join request not found' })
    }

    return res.json({ message: 'Join request rejected' })
  } catch (err) {
    console.error('Reject join request error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

module.exports = router
