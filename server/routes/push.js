const express = require('express')
const db = require('../db')
const { requireAuth } = require('../middleware/auth')
const ws = require('../websocket')

const router = express.Router({ mergeParams: true })
router.use(requireAuth)

async function verifyDocumentAccess(documentId, userId) {
  const result = await db.query(
    `SELECT d.id
     FROM documents d
     LEFT JOIN document_collaborators dc ON d.id = dc.document_id
     WHERE d.id = $1 AND (d.owner_id = $2 OR (dc.user_id = $2 AND dc.status = 'active'))`,
    [documentId, userId]
  )
  return result.rows.length > 0
}

router.post('/', async (req, res) => {
  const { docId } = req.params
  const userId = req.user
  const { destination, branchName, branchId, sourceBranchId } = req.body || {}

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  if (!['main', 'current', 'existing', 'new'].includes(destination)) {
    return res.status(400).json({ error: 'Invalid destination' })
  }

  if (destination === 'new' && !branchName) {
    return res.status(400).json({ error: 'branchName is required for new destination' })
  }

  if ((destination === 'current' || destination === 'existing') && !branchId) {
    return res.status(400).json({ error: 'branchId is required for current/existing destination' })
  }

  if (destination === 'new' && !sourceBranchId) {
    return res.status(400).json({ error: 'sourceBranchId is required for new destination' })
  }

  const client = await db.pool.connect()
  try {
    await client.query('BEGIN')

    const pendingResult = await client.query(
      `SELECT id FROM commits
       WHERE document_id = $1 AND branch_id IS NULL AND author_id = $2
       ORDER BY created_at ASC`,
      [docId, userId]
    )

    if (pendingResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: 'No pending commits to push' })
    }

    let branch
    if (destination === 'main') {
      const branchResult = await client.query(
        `SELECT * FROM branches WHERE document_id = $1 AND name = 'main' LIMIT 1`,
        [docId]
      )
      if (branchResult.rows.length === 0) {
        await client.query('ROLLBACK')
        return res.status(404).json({ error: 'Main branch not found' })
      }
      branch = branchResult.rows[0]
    } else if (destination === 'current' || destination === 'existing') {
      const branchResult = await client.query(
        `SELECT * FROM branches WHERE id = $1 AND document_id = $2 LIMIT 1`,
        [branchId, docId]
      )
      if (branchResult.rows.length === 0) {
        await client.query('ROLLBACK')
        return res.status(404).json({ error: 'Branch not found' })
      }
      branch = branchResult.rows[0]
    } else {
      const sourceBranchResult = await client.query(
        `SELECT head_commit_id FROM branches WHERE id = $1 AND document_id = $2 LIMIT 1`,
        [sourceBranchId, docId]
      )
      if (sourceBranchResult.rows.length === 0) {
        await client.query('ROLLBACK')
        return res.status(404).json({ error: 'Source branch not found' })
      }

      const forkedFromCommitId = sourceBranchResult.rows[0].head_commit_id || null
      const insertResult = await client.query(
        `INSERT INTO branches (document_id, name, head_commit_id, forked_from_commit_id, created_by)
         VALUES ($1, $2, $3, $3, $4)
         RETURNING *`,
        [docId, branchName, forkedFromCommitId, userId]
      )
      branch = insertResult.rows[0]
    }

    const targetHeadCommitId = branch.head_commit_id || null
    const pendingCommitIds = pendingResult.rows.map((row) => row.id)
    const firstPendingId = pendingCommitIds[0]
    const lastPendingId = pendingCommitIds[pendingCommitIds.length - 1]

    await client.query(
      `UPDATE commits SET parent_commit_id = $1 WHERE id = $2`,
      [targetHeadCommitId, firstPendingId]
    )

    await client.query(
      `UPDATE commits SET branch_id = $1 WHERE id = ANY($2::uuid[])`,
      [branch.id, pendingCommitIds]
    )

    await client.query(
      `UPDATE branches SET head_commit_id = $1 WHERE id = $2`,
      [lastPendingId, branch.id]
    )

    const updatedBranchResult = await client.query(
      `SELECT * FROM branches WHERE id = $1`,
      [branch.id]
    )
    const updatedBranch = updatedBranchResult.rows[0]

    const pushedCommitsResult = await client.query(
      `SELECT id, document_id, parent_commit_id, author_id, message, commit_type, created_at
       FROM commits
       WHERE id = ANY($1::uuid[])
       ORDER BY created_at ASC`,
      [pendingCommitIds]
    )

    await client.query('COMMIT')

    try {
      ws.broadcastToRoom(docId, { event: 'commits-pushed', branchId: updatedBranch.id })
    } catch (broadcastError) {
      console.error('Broadcast push notification error', broadcastError)
    }

    return res.json({ branch: updatedBranch, commits: pushedCommitsResult.rows })
  } catch (err) {
    await client.query('ROLLBACK')
    console.error('Push commits error', err)
    return res.status(500).json({ error: 'Internal server error' })
  } finally {
    client.release()
  }
})

module.exports = router
