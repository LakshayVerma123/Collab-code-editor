const express = require('express')
const db = require('../db')
const { requireAuth } = require('../middleware/auth')
const { diffLines } = require('diff')
const { LoroDoc } = require('loro-crdt')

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
  const { snapshot, message, commit_type } = req.body || {}

  if (!snapshot || !message) {
    return res.status(400).json({ error: 'snapshot and message are required' })
  }

  const type = commit_type || 'manual'
  if (!['manual', 'auto'].includes(type)) {
    return res.status(400).json({ error: "commit_type must be 'manual' or 'auto'" })
  }

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  let parentCommitId = null
  try {
    const parentResult = await db.query(
      `SELECT id FROM commits
       WHERE document_id = $1 AND branch_id IS NULL AND author_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [docId, userId]
    )
    if (parentResult.rows.length > 0) {
      parentCommitId = parentResult.rows[0].id
    }

    const snapshotBytes = Buffer.from(snapshot, 'base64')
    const result = await db.query(
      `INSERT INTO commits (document_id, parent_commit_id, author_id, message, commit_type, loro_snapshot)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, document_id, parent_commit_id, author_id, message, commit_type, created_at`,
      [docId, parentCommitId, userId, message, type, snapshotBytes]
    )

    return res.status(201).json(result.rows[0])
  } catch (err) {
    console.error('Create commit error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/', async (req, res) => {
  const { docId } = req.params
  const userId = req.user

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const result = await db.query(
      `SELECT c.id, c.document_id, c.parent_commit_id, c.author_id, c.branch_id, c.message, c.commit_type,
              c.created_at, u.display_name AS author_display_name
       FROM commits c
       JOIN users u ON c.author_id = u.id
       WHERE c.document_id = $1
         AND (c.branch_id IS NOT NULL OR c.author_id = $2)
       ORDER BY c.created_at DESC`,
      [docId, userId]
    )

    return res.json(result.rows)
  } catch (err) {
    console.error('Get commits error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/pending', async (req, res) => {
  const { docId } = req.params
  const userId = req.user

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const result = await db.query(
      `SELECT c.id, c.document_id, c.parent_commit_id, c.author_id, c.message, c.commit_type,
              c.created_at, u.display_name AS author_display_name
       FROM commits c
       JOIN users u ON c.author_id = u.id
       WHERE c.document_id = $1
         AND c.branch_id IS NULL
         AND c.author_id = $2
       ORDER BY c.created_at ASC`,
      [docId, userId]
    )

    return res.json(result.rows)
  } catch (err) {
    console.error('Get pending commits error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/push', async (req, res) => {
  const { docId } = req.params
  const userId = req.user
  const { destination, branchName, branchId, sourceBranchId } = req.body || {}

  if (!['main', 'current', 'new', 'existing'].includes(destination)) {
    return res.status(400).json({ error: 'Invalid destination' })
  }

  if ((destination === 'current' || destination === 'existing') && !branchId) {
    return res.status(400).json({ error: 'branchId is required for current/existing destination' })
  }

  if (destination === 'new') {
    if (!branchName || !branchName.trim()) {
      return res.status(400).json({ error: 'branchName is required for new destination' })
    }
    if (!sourceBranchId) {
      return res.status(400).json({ error: 'sourceBranchId is required for new destination' })
    }
  }

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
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

    let targetBranch
    if (destination === 'main') {
      const branchResult = await client.query(
        `SELECT * FROM branches WHERE document_id = $1 AND name = 'main' LIMIT 1`,
        [docId]
      )
      if (branchResult.rows.length === 0) {
        await client.query('ROLLBACK')
        return res.status(404).json({ error: 'Main branch not found' })
      }
      targetBranch = branchResult.rows[0]
    } else if (destination === 'current' || destination === 'existing') {
      const branchResult = await client.query(
        `SELECT * FROM branches WHERE id = $1 AND document_id = $2 LIMIT 1`,
        [branchId, docId]
      )
      if (branchResult.rows.length === 0) {
        await client.query('ROLLBACK')
        return res.status(404).json({ error: 'Branch not found' })
      }
      targetBranch = branchResult.rows[0]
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
        [docId, branchName.trim(), forkedFromCommitId, userId]
      )
      targetBranch = insertResult.rows[0]
    }

    const pendingCommitIds = pendingResult.rows.map((row) => row.id)
    const firstPendingId = pendingCommitIds[0]
    const lastPendingId = pendingCommitIds[pendingCommitIds.length - 1]
    const currentHeadCommitId = targetBranch.head_commit_id || null

    await client.query(
      `UPDATE commits SET parent_commit_id = $1 WHERE id = $2`,
      [currentHeadCommitId, firstPendingId]
    )

    await client.query(
      `UPDATE commits SET branch_id = $1 WHERE id = ANY($2::uuid[])`,
      [targetBranch.id, pendingCommitIds]
    )

    await client.query(
      `UPDATE branches SET head_commit_id = $1 WHERE id = $2`,
      [lastPendingId, targetBranch.id]
    )

    const updatedBranchResult = await client.query(
      `SELECT * FROM branches WHERE id = $1`,
      [targetBranch.id]
    )

    const pushedCommitsResult = await client.query(
      `SELECT id, document_id, parent_commit_id, author_id, message, commit_type, created_at
       FROM commits
       WHERE id = ANY($1::uuid[])
       ORDER BY created_at ASC`,
      [pendingCommitIds]
    )

    await client.query('COMMIT')
    return res.json({ branch: updatedBranchResult.rows[0], commits: pushedCommitsResult.rows })
  } catch (err) {
    await client.query('ROLLBACK')
    console.error('Push commits error', err)
    return res.status(500).json({ error: 'Internal server error' })
  } finally {
    client.release()
  }
})

router.get('/diff', async (req, res) => {
  const { docId } = req.params
  const { from, to } = req.query
  const userId = req.user

  if (!from || !to) {
    return res.status(400).json({ error: 'from and to query parameters are required' })
  }

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const result = await db.query(
      `SELECT id, loro_snapshot FROM commits WHERE document_id = $1 AND id = ANY($2::uuid[])`,
      [docId, [from, to]]
    )

    if (result.rows.length !== 2) {
      return res.status(404).json({ error: 'One or both commits not found' })
    }

    const commitMap = result.rows.reduce((map, row) => {
      map[row.id] = row.loro_snapshot
      return map
    }, {})

    if (!commitMap[from] || !commitMap[to]) {
      return res.status(404).json({ error: 'One or both commits not found' })
    }

    const fromDoc = new LoroDoc()
    fromDoc.import(commitMap[from])
    const toDoc = new LoroDoc()
    toDoc.import(commitMap[to])

    const rawFromText = fromDoc.getText ? fromDoc.getText('codemirror') : undefined
    const rawToText = toDoc.getText ? toDoc.getText('codemirror') : undefined
    const fromText = rawFromText === undefined ? '' : String(rawFromText.toString())
    const toText = rawToText === undefined ? '' : String(rawToText.toString())

    console.log('Diff route fromText type:', typeof fromText)
    console.log('Diff route fromText value:', fromText.slice(0, 200))
    console.log('Diff route toText type:', typeof toText)
    console.log('Diff route toText value:', toText.slice(0, 200))

    const diff = diffLines(fromText, toText)
    return res.json({ diff })
  } catch (err) {
    console.error('Get commit diff error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/:commitId', async (req, res) => {
  const { docId, commitId } = req.params
  const userId = req.user

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const result = await db.query(
      `SELECT c.id, c.document_id, c.parent_commit_id, c.author_id, c.message, c.commit_type,
              c.loro_snapshot, c.created_at, u.display_name AS author_display_name
       FROM commits c
       JOIN users u ON c.author_id = u.id
       WHERE c.id = $1 AND c.document_id = $2`,
      [commitId, docId]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Commit not found' })
    }

    const commit = result.rows[0]
    return res.json({
      ...commit,
      loro_snapshot: commit.loro_snapshot ? commit.loro_snapshot.toString('base64') : null,
    })
  } catch (err) {
    console.error('Get commit error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/:commitId/snapshot', async (req, res) => {
  const { docId, commitId } = req.params
  const userId = req.user

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const result = await db.query(
      `SELECT loro_snapshot FROM commits WHERE id = $1 AND document_id = $2`,
      [commitId, docId]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Commit not found' })
    }

    const snapshot = result.rows[0].loro_snapshot
    return res.json({ snapshot: snapshot ? snapshot.toString('base64') : null })
  } catch (err) {
    console.error('Get commit snapshot error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.delete('/:commitId', async (req, res) => {
  const { docId, commitId } = req.params
  const userId = req.user

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const commitResult = await db.query(
      `SELECT id, document_id, parent_commit_id, author_id, branch_id
       FROM commits
       WHERE id = $1 AND document_id = $2`,
      [commitId, docId]
    )

    if (commitResult.rows.length === 0) {
      return res.status(404).json({ error: 'Commit not found' })
    }

    const commit = commitResult.rows[0]
    if (commit.branch_id === null && commit.author_id !== userId) {
      return res.status(403).json({ error: 'Access denied' })
    }

    const dependentCommitResult = await db.query(
      `SELECT id, parent_commit_id
       FROM commits
       WHERE document_id = $1
         AND parent_commit_id = $2
       LIMIT 1`,
      [docId, commitId]
    )

    if (dependentCommitResult.rows.length > 0) {
      return res.status(400).json({ error: 'Cannot delete: other commits depend on this one.' })
    }

    const branchRefResult = await db.query(
      `SELECT id, name, head_commit_id, forked_from_commit_id
       FROM branches
       WHERE document_id = $1
         AND (head_commit_id = $2 OR forked_from_commit_id = $2)
       ORDER BY name ASC
       LIMIT 1`,
      [docId, commitId]
    )

    if (branchRefResult.rows.length > 0) {
      return res.status(400).json({ error: `Cannot delete: branch '${branchRefResult.rows[0].name}' points to this commit.` })
    }

    await db.query(
      `DELETE FROM commits
       WHERE id = $1 AND document_id = $2`,
      [commitId, docId]
    )

    return res.json({ success: true })
  } catch (err) {
    console.error('Delete commit error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

module.exports = router
