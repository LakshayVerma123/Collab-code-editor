const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const commitsRouter = require('./commits');
const branchesRouter = require('./branches');

const router = express.Router();

// Apply requireAuth middleware to all routes
router.use(requireAuth);

async function verifyDocumentAccess(documentId, userId) {
  const result = await db.query(
    `SELECT d.id
     FROM documents d
     LEFT JOIN document_collaborators dc ON d.id = dc.document_id
     WHERE d.id = $1 AND (d.owner_id = $2 OR dc.user_id = $2)`,
    [documentId, userId]
  );
  return result.rows.length > 0;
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
    await client.query('BEGIN');

    const documentResult = await client.query(
      'INSERT INTO documents (owner_id, title) VALUES ($1, $2) RETURNING id, owner_id, title, created_at, updated_at',
      [userId, title]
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
      `SELECT DISTINCT d.id, d.owner_id, d.title, d.created_at, d.updated_at
       FROM documents d
       LEFT JOIN document_collaborators dc ON d.id = dc.document_id
       WHERE d.owner_id = $1 OR dc.user_id = $1
       ORDER BY d.updated_at DESC`,
      [userId]
    );

    return res.json(result.rows);
  } catch (err) {
    console.error('Get documents error', err);
    return res.status(500).json({ error: 'Internal server error' });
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
      `SELECT d.id, d.owner_id, d.title, d.created_at, d.updated_at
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
