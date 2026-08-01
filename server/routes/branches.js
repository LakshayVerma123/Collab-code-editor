const express = require('express')
const db = require('../db')
const { requireAuth } = require('../middleware/auth')
const ws = require('../websocket')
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
  const { name, forkFromBranchId } = req.body || {}
  const branchName = typeof name === 'string' ? name.trim() : ''

  if (!branchName) {
    return res.status(400).json({ error: 'name is required' })
  }

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const duplicateResult = await db.query(
      `SELECT id FROM branches WHERE document_id = $1 AND name = $2`,
      [docId, branchName]
    )

    if (duplicateResult.rows.length > 0) {
      return res.status(409).json({ error: 'Branch name already exists for this document' })
    }

    let sourceHeadCommitId = null
    if (forkFromBranchId && String(forkFromBranchId).trim()) {
      const sourceBranchResult = await db.query(
        `SELECT head_commit_id FROM branches WHERE id = $1 AND document_id = $2`,
        [forkFromBranchId, docId]
      )

      if (sourceBranchResult.rows.length === 0) {
        return res.status(404).json({ error: 'Branch to fork from not found' })
      }

      sourceHeadCommitId = sourceBranchResult.rows[0].head_commit_id
    }

    const result = await db.query(
      `INSERT INTO branches (document_id, name, head_commit_id, forked_from_commit_id, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, document_id, name, head_commit_id, forked_from_commit_id, created_at, created_by`,
      [docId, branchName, sourceHeadCommitId, sourceHeadCommitId, userId]
    )

    const branch = result.rows[0]
    try {
      ws.broadcastToRoom(docId, { event: 'branches-changed', branchId: branch.id })
    } catch (broadcastError) {
      console.error('Broadcast branch created notification error', broadcastError)
    }

    return res.status(201).json(branch)
  } catch (err) {
    if (err && err.code === '23505') {
      return res.status(409).json({ error: 'Branch name already exists for this document' })
    }
    console.error('Create branch error', err)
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
      `SELECT b.id, b.document_id, b.name, b.head_commit_id, b.forked_from_commit_id, b.created_at, b.created_by,
              c.message AS head_message, c.commit_type AS head_commit_type, c.created_at AS head_created_at
       FROM branches b
       LEFT JOIN commits c ON b.head_commit_id = c.id
       WHERE b.document_id = $1
       ORDER BY b.created_at DESC`,
      [docId]
    )

    return res.json(result.rows)
  } catch (err) {
    console.error('Get branches error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.patch('/:branchId/fork', async (req, res) => {
  const { docId, branchId } = req.params
  const userId = req.user
  const body = req.body || {}
  const { sourceBranchId } = body
  const hasSourceBranchId = Object.prototype.hasOwnProperty.call(body, 'sourceBranchId')

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const targetBranchResult = await db.query(
      `SELECT id, document_id, name, head_commit_id, forked_from_commit_id, created_at, created_by
       FROM branches
       WHERE id = $1 AND document_id = $2`,
      [branchId, docId]
    )

    if (targetBranchResult.rows.length === 0) {
      return res.status(404).json({ error: 'Target branch not found' })
    }

    if (!hasSourceBranchId) {
      return res.json(targetBranchResult.rows[0])
    }

    if (sourceBranchId === null) {
      const detachedBranchResult = await db.query(
        `UPDATE branches
         SET forked_from_commit_id = NULL
         WHERE id = $1 AND document_id = $2
         RETURNING id, document_id, name, head_commit_id, forked_from_commit_id, created_at, created_by`,
        [branchId, docId]
      )

      const updatedBranch = detachedBranchResult.rows[0]
      try {
        ws.broadcastToRoom(docId, { event: 'branches-changed', branchId: updatedBranch.id })
      } catch (broadcastError) {
        console.error('Broadcast branch fork detached notification error', broadcastError)
      }

      return res.json(updatedBranch)
    }

    const normalizedSourceBranchId = typeof sourceBranchId === 'string' ? sourceBranchId.trim() : sourceBranchId
    if (!normalizedSourceBranchId) {
      return res.status(400).json({ error: 'sourceBranchId must be a valid branch id or null' })
    }

    const sourceBranchResult = await db.query(
      `SELECT head_commit_id FROM branches WHERE id = $1 AND document_id = $2`,
      [normalizedSourceBranchId, docId]
    )

    if (sourceBranchResult.rows.length === 0) {
      return res.status(404).json({ error: 'Source branch not found' })
    }

    const sourceHeadCommitId = sourceBranchResult.rows[0].head_commit_id

    const updatedBranchResult = await db.query(
      `UPDATE branches
       SET forked_from_commit_id = $1
       WHERE id = $2 AND document_id = $3
       RETURNING id, document_id, name, head_commit_id, forked_from_commit_id, created_at, created_by`,
      [sourceHeadCommitId, branchId, docId]
    )

    const updatedBranch = updatedBranchResult.rows[0]
    try {
      ws.broadcastToRoom(docId, { event: 'branches-changed', branchId: updatedBranch.id })
    } catch (broadcastError) {
      console.error('Broadcast branch fork attached notification error', broadcastError)
    }

    return res.json(updatedBranch)
  } catch (err) {
    console.error('Update branch fork error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.delete('/:branchId', async (req, res) => {
  const { docId, branchId } = req.params
  const userId = req.user

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const branchResult = await db.query(
      `SELECT id, document_id, name FROM branches WHERE id = $1 AND document_id = $2`,
      [branchId, docId]
    )

    if (branchResult.rows.length === 0) {
      return res.status(404).json({ error: 'Branch not found' })
    }

    const branch = branchResult.rows[0]
    if (branch.name === 'main') {
      return res.status(400).json({ error: 'Cannot delete the main branch.' })
    }

    const affectedBranchesResult = await db.query(
      `SELECT b.name
       FROM branches b
       WHERE b.document_id = $1
         AND b.id != $2
         AND b.forked_from_commit_id IN (
           SELECT c.id
           FROM commits c
           WHERE c.document_id = $1
             AND c.branch_id = $3
         )
       ORDER BY b.name ASC`,
      [docId, branch.id, branch.id]
    )

    const affectedBranchNames = affectedBranchesResult.rows.map((row) => row.name)
    const warning = affectedBranchNames.length > 0
      ? `The following branches still reference commits from this branch and may lose their fork display: ${affectedBranchNames.join(', ')}`
      : null

    const client = await db.pool.connect()
    try {
      await client.query('BEGIN')

      await client.query(
        `DELETE FROM commits WHERE document_id = $1 AND branch_id = $2`,
        [docId, branch.id]
      )

      await client.query(
        `DELETE FROM branches WHERE id = $1 AND document_id = $2`,
        [branch.id, docId]
      )

      await client.query('COMMIT')

      try {
        ws.broadcastToRoom(docId, { event: 'branches-changed', branchId: branch.id })
      } catch (broadcastError) {
        console.error('Broadcast branch deleted notification error', broadcastError)
      }

      return res.json({
        success: true,
        warning,
      })
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  } catch (err) {
    console.error('Delete branch error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/:branchName/commits', async (req, res) => {
  const { docId, branchName } = req.params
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

  try {
    const branchResult = await db.query(
      `SELECT id, head_commit_id FROM branches WHERE document_id = $1 AND name = $2`,
      [docId, branchName]
    )

    if (branchResult.rows.length === 0) {
      return res.status(404).json({ error: 'Branch not found' })
    }

    const branch = branchResult.rows[0]
    const parentCommitId = branch.head_commit_id || null
    const snapshotBytes = Buffer.from(snapshot, 'base64')

    const insertResult = await db.query(
      `INSERT INTO commits (document_id, parent_commit_id, author_id, message, commit_type, loro_snapshot, branch_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, document_id, parent_commit_id, author_id, message, commit_type, created_at, branch_id`,
      [docId, parentCommitId, userId, message, type, snapshotBytes, branch.id]
    )

    const newCommit = insertResult.rows[0]

    await db.query(
      `UPDATE branches SET head_commit_id = $1 WHERE id = $2`,
      [newCommit.id, branch.id]
    )

    return res.status(201).json(newCommit)
  } catch (err) {
    console.error('Create branch commit error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/:branchName/merge', async (req, res) => {
  const { docId, branchName } = req.params
  const userId = req.user
  const { target_branch } = req.body || {}

  if (!target_branch) {
    return res.status(400).json({ error: 'target_branch is required' })
  }

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  try {
    const sourceResult = await db.query(
      `SELECT id, head_commit_id FROM branches WHERE document_id = $1 AND name = $2`,
      [docId, branchName]
    )

    if (sourceResult.rows.length === 0) {
      return res.status(404).json({ error: 'Source branch not found' })
    }

    const targetResult = await db.query(
      `SELECT id, head_commit_id FROM branches WHERE document_id = $1 AND name = $2`,
      [docId, target_branch]
    )

    if (targetResult.rows.length === 0) {
      return res.status(404).json({ error: 'Target branch not found' })
    }

    const sourceBranch = sourceResult.rows[0]
    const targetBranch = targetResult.rows[0]

    const commitResult = await db.query(
      `SELECT id, loro_snapshot FROM commits WHERE id = ANY($1::uuid[])`,
      [ [sourceBranch.head_commit_id, targetBranch.head_commit_id] ]
    )

    const commitMap = commitResult.rows.reduce((map, row) => {
      map[row.id] = row.loro_snapshot
      return map
    }, {})

    const sourceSnapshot = sourceBranch.head_commit_id ? commitMap[sourceBranch.head_commit_id] : null
    const targetSnapshot = targetBranch.head_commit_id ? commitMap[targetBranch.head_commit_id] : null

    if (!sourceSnapshot || !targetSnapshot) {
      return res.status(404).json({ error: 'One or both branch head commits not found' })
    }

    const sourceDoc = new LoroDoc()
    sourceDoc.import(sourceSnapshot)

    const mergedDoc = new LoroDoc()
    mergedDoc.import(targetSnapshot)
    mergedDoc.import(sourceSnapshot)

    const mergedSnapshot = mergedDoc.export({ mode: 'snapshot' })
    const snapshotBase64 = mergedSnapshot.toString('base64')

    const mergedCommitResult = await db.query(
      `INSERT INTO commits (document_id, parent_commit_id, parent_commit_id_2, author_id, message, commit_type, loro_snapshot, branch_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, document_id, parent_commit_id, parent_commit_id_2, author_id, message, commit_type, created_at, branch_id`,
      [
        docId,
        targetBranch.head_commit_id,
        sourceBranch.head_commit_id,
        userId,
        `Merge branch ${branchName} into ${target_branch}`,
        'manual',
        Buffer.from(snapshotBase64, 'base64'),
        targetBranch.id,
      ]
    )

    const mergedCommit = mergedCommitResult.rows[0]

    await db.query(
      `UPDATE branches SET head_commit_id = $1 WHERE id = $2`,
      [mergedCommit.id, targetBranch.id]
    )

    return res.status(201).json(mergedCommit)
  } catch (err) {
    console.error('Merge branch error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
})
async function getGraph(req, res) {
  const { docId } = req.params
  const userId = req.user

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' })
  }

  const requestedLimit = parseInt(req.query.limit, 10)
  const requestedOffset = parseInt(req.query.offset, 10)
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 40
  const offset = Number.isFinite(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0

  try {
    const branchesResult = await db.query(
      `SELECT id, name, head_commit_id, forked_from_commit_id
       FROM branches
       WHERE document_id = $1
       ORDER BY created_at ASC`,
      [docId]
    )

    const countResult = await db.query(
      `SELECT COUNT(*)::int AS total
       FROM commits
       WHERE document_id = $1
         AND branch_id IS NOT NULL`,
      [docId]
    )

    const commitsResult = await db.query(
      `SELECT c.id, c.message, u.display_name AS author_display_name, c.created_at, c.branch_id, c.parent_commit_id
       FROM commits c
       JOIN users u ON c.author_id = u.id
       WHERE c.document_id = $1
         AND c.branch_id IS NOT NULL
       ORDER BY c.created_at ASC, c.id ASC
       LIMIT $2 OFFSET $3`,
      [docId, limit, offset]
    )

    const totalCommits = countResult.rows[0]?.total || 0
    const hasMore = offset + commitsResult.rows.length < totalCommits

    return res.json({
      branches: branchesResult.rows,
      commits: commitsResult.rows,
      has_more: hasMore,
      next_offset: offset + commitsResult.rows.length,
      limit,
      total_commits: totalCommits,
    })
  } catch (err) {
    console.error('Get graph error', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
}
router.get('/graph', getGraph)

module.exports = router
