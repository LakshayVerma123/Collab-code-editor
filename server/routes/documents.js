const express = require('express');
const db = require('../db');
const ws = require('../websocket');
const { requireAuth } = require('../middleware/auth');
const commitsRouter = require('./commits');
const branchesRouter = require('./branches');

const router = express.Router();
const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 6;
const INVITE_CODE_MAX_RETRIES = 10;
const INVITE_CODE_TTL = '5 minutes';

// Apply requireAuth middleware to all routes
router.use(requireAuth);

async function verifyDocumentAccess(documentId, userId) {
  const result = await db.query(
    `SELECT d.id
     FROM documents d
     LEFT JOIN document_collaborators dc ON d.id = dc.document_id
     WHERE d.id = $1 AND (d.owner_id = $2 OR (dc.user_id = $2 AND dc.status = 'active'))`,
    [documentId, userId]
  );
  return result.rows.length > 0;
}

async function verifyDocumentOwner(documentId, userId) {
  const result = await db.query('SELECT owner_id FROM documents WHERE id = $1', [documentId])
  return result.rows.length > 0 && result.rows[0].owner_id === userId
}

function generateInviteCode(length = INVITE_CODE_LENGTH) {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    const randomIndex = Math.floor(Math.random() * INVITE_CODE_ALPHABET.length);
    code += INVITE_CODE_ALPHABET[randomIndex];
  }
  return code;
}

// Mount commit routes nested under a document
router.use('/:docId/commits', commitsRouter);
router.use('/:docId/branches', branchesRouter);

// POST /api/documents - Create a new document owned by the logged-in user
router.post('/', async (req, res) => {
  const userId = req.user;
  const { title } = req.body || {};

  if (!title) {
    return res.status(400).json({ error: 'title is required' });
  }

  const client = await db.pool.connect();

  try {
    for (let attempt = 0; attempt < INVITE_CODE_MAX_RETRIES; attempt += 1) {
      const inviteCode = generateInviteCode();

      try {
        await client.query('BEGIN');

        const documentResult = await client.query(
          `INSERT INTO documents (owner_id, title, invite_code, code_expires_at)
           VALUES ($1, $2, $3, now() + interval '${INVITE_CODE_TTL}')
           RETURNING id, owner_id, title, invite_code, code_expires_at, created_at, updated_at`,
          [userId, title, inviteCode]
        );

        const document = documentResult.rows[0];

        // Add the owner as a collaborator with 'owner' role
        await client.query(
          'INSERT INTO document_collaborators (document_id, user_id, role) VALUES ($1, $2, $3)',
          [document.id, userId, 'owner']
        );

        // Create the initial default branch for the document
        await client.query(
          'INSERT INTO branches (document_id, name, head_commit_id, forked_from_commit_id) VALUES ($1, $2, $3, $4)',
          [document.id, 'main', null, null]
        );

        await client.query('COMMIT');
        return res.status(201).json(document);
      } catch (err) {
        await client.query('ROLLBACK');

        const isInviteCodeCollision =
          err &&
          err.code === '23505' &&
          (err.constraint === 'documents_invite_code_key' ||
            (typeof err.detail === 'string' && err.detail.includes('(invite_code)')));

        if (isInviteCodeCollision) {
          continue;
        }

        throw err;
      }
    }

    return res.status(500).json({ error: 'Failed to generate a unique invite code' });
  } catch (err) {
    console.error('Create document error', err);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// GET /api/documents - Return all documents where user is owner or collaborator
router.get('/', async (req, res) => {
  const userId = req.user;

  try {
    const result = await db.query(
      `SELECT DISTINCT d.id, d.owner_id, d.title, d.created_at, d.updated_at,
       CASE WHEN d.owner_id = $1 THEN d.invite_code ELSE NULL END AS invite_code,
       CASE WHEN d.owner_id = $1 THEN d.code_expires_at ELSE NULL END AS code_expires_at,
       CASE WHEN d.owner_id = $1 THEN TRUE ELSE FALSE END AS is_owner
       FROM documents d
       LEFT JOIN document_collaborators dc ON d.id = dc.document_id
       WHERE d.owner_id = $1 OR (dc.user_id = $1 AND dc.status = 'active')
       ORDER BY d.updated_at DESC`,
      [userId]
    );

    return res.json(result.rows);
  } catch (err) {
    console.error('Get documents error', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/:docId', async (req, res) => {
  const userId = req.user;
  const { docId } = req.params;
  const client = await db.pool.connect();

  try {
    if (!(await verifyDocumentOwner(docId, userId))) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await client.query('BEGIN');

    await client.query(
      'DELETE FROM join_requests WHERE document_id = $1',
      [docId]
    );

    await client.query(
      'DELETE FROM documents WHERE id = $1',
      [docId]
    );

    await client.query('COMMIT');
    return res.json({ message: 'Document deleted successfully' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Delete document error', err);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

async function fetchCollaborators(documentId) {
  const result = await db.query(
    `SELECT dc.user_id, u.display_name, u.email, dc.role, dc.status, dc.created_at AS joined_at
     FROM document_collaborators dc
     JOIN users u ON dc.user_id = u.id
     JOIN documents d ON dc.document_id = d.id
     WHERE dc.document_id = $1
       AND dc.user_id != d.owner_id
     ORDER BY dc.created_at ASC, u.display_name ASC`,
    [documentId]
  );

  return result.rows.reduce(
    (acc, collaborator) => {
      const bucket = collaborator.status === 'removed' ? 'removed' : 'active';
      acc[bucket].push(collaborator);
      return acc;
    },
    { active: [], removed: [] }
  );
}

router.get('/:docId/collaborators', async (req, res) => {
  const userId = req.user;
  const { docId } = req.params;

  try {
    if (!(await verifyDocumentOwner(docId, userId))) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const collaborators = await fetchCollaborators(docId);
    return res.json(collaborators);
  } catch (err) {
    console.error('Get collaborators error', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/:docId/collaborators/:userId', async (req, res) => {
  const userId = req.user;
  const { docId, userId: targetUserId } = req.params;

  try {
    if (!(await verifyDocumentOwner(docId, userId))) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const ownerResult = await db.query('SELECT owner_id FROM documents WHERE id = $1', [docId]);
    if (ownerResult.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }

    if (ownerResult.rows[0].owner_id === targetUserId) {
      return res.status(400).json({ error: 'Cannot remove document owner' });
    }

    const updateResult = await db.query(
      `UPDATE document_collaborators
       SET status = 'removed'
       WHERE document_id = $1 AND user_id = $2
       RETURNING user_id`,
      [docId, targetUserId]
    );

    if (updateResult.rows.length === 0) {
      return res.status(404).json({ error: 'Collaborator not found' });
    }

    try {
      ws.broadcastToRoom(docId, { event: 'access-revoked', userId: targetUserId })
    } catch (broadcastError) {
      console.error('Broadcast access revoked notification error', broadcastError)
    }

    const collaborators = await fetchCollaborators(docId);
    return res.json(collaborators);
  } catch (err) {
    console.error('Remove collaborator error', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/:docId/leave', async (req, res) => {
  const userId = req.user;
  const { docId } = req.params;

  try {
    const ownerResult = await db.query('SELECT owner_id FROM documents WHERE id = $1', [docId]);
    if (ownerResult.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }

    if (ownerResult.rows[0].owner_id === userId) {
      return res.status(400).json({ error: 'Owners cannot leave their own document — delete it instead' });
    }

    const updateResult = await db.query(
      `UPDATE document_collaborators
       SET status = 'removed'
       WHERE document_id = $1 AND user_id = $2
       RETURNING user_id`,
      [docId, userId]
    );

    if (updateResult.rows.length === 0) {
      return res.status(404).json({ error: 'Collaborator not found' });
    }

    return res.json({ message: 'Left document successfully' });
  } catch (err) {
    console.error('Leave document error', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.patch('/:docId/regenerate-code', async (req, res) => {
  const userId = req.user;
  const { docId } = req.params;

  if (!(await verifyDocumentOwner(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const client = await db.pool.connect();
  try {
    for (let attempt = 0; attempt < INVITE_CODE_MAX_RETRIES; attempt += 1) {
      const inviteCode = generateInviteCode();
      try {
        const result = await client.query(
          `UPDATE documents
           SET invite_code = $1,
               code_expires_at = now() + interval '${INVITE_CODE_TTL}',
               updated_at = now()
           WHERE id = $2
           RETURNING id, owner_id, title, invite_code, code_expires_at, created_at, updated_at`,
          [inviteCode, docId]
        );

        if (result.rows.length === 0) {
          return res.status(404).json({ error: 'Document not found' });
        }

        return res.json(result.rows[0]);
      } catch (err) {
        const isInviteCodeCollision =
          err &&
          err.code === '23505' &&
          (err.constraint === 'documents_invite_code_key' ||
            (typeof err.detail === 'string' && err.detail.includes('(invite_code)')));

        if (isInviteCodeCollision) {
          continue;
        }

        throw err;
      }
    }

    return res.status(500).json({ error: 'Failed to generate a unique invite code' });
  } catch (err) {
    console.error('Regenerate invite code error', err);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// GET /api/documents/:docId/graph - Return branch and shared commit graph for a document
router.get('/:docId/graph', async (req, res) => {
  const userId = req.user;
  const { docId } = req.params;

  if (!(await verifyDocumentAccess(docId, userId))) {
    return res.status(403).json({ error: 'Access denied' });
  }

  try {
    const branchesResult = await db.query(
      `SELECT id, name, head_commit_id, forked_from_commit_id
       FROM branches
       WHERE document_id = $1
       ORDER BY created_at ASC`,
      [docId]
    );

    const commitsResult = await db.query(
      `SELECT c.id, c.message, u.display_name AS author_display_name, c.created_at, c.branch_id, c.parent_commit_id
       FROM commits c
       JOIN users u ON c.author_id = u.id
       WHERE c.document_id = $1
         AND c.branch_id IS NOT NULL
       ORDER BY c.created_at ASC`,
      [docId]
    );

    console.log('[GET /api/documents/:docId/graph] Branches payload',
      branchesResult.rows.map((branch) => ({
        id: branch.id,
        name: branch.name,
        forked_from_commit_id: branch.forked_from_commit_id,
      }))
    );

    return res.json({ branches: branchesResult.rows, commits: commitsResult.rows });
  } catch (err) {
    console.error('Get graph error', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/documents/:id - Return a single document if user has access
router.get('/:id', async (req, res) => {
  const userId = req.user;
  const { id } = req.params;

  try {
    const result = await db.query(
      `SELECT d.id, d.owner_id, d.title, d.created_at, d.updated_at,
       CASE WHEN d.owner_id = $2 THEN d.invite_code ELSE NULL END AS invite_code,
       CASE WHEN d.owner_id = $2 THEN d.code_expires_at ELSE NULL END AS code_expires_at,
       CASE WHEN d.owner_id = $2 THEN TRUE ELSE FALSE END AS is_owner
       FROM documents d
       LEFT JOIN document_collaborators dc ON d.id = dc.document_id
       WHERE d.id = $1 AND (d.owner_id = $2 OR dc.user_id = $2)`,
      [id, userId]
    );

    if (result.rows.length === 0) {
      return res.status(403).json({ error: 'Access denied' });
    }

    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Get document error', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
