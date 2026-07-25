const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// Apply requireAuth middleware to all routes
router.use(requireAuth);

// POST /api/documents - Create a new document owned by the logged-in user
router.post('/', async (req, res) => {
  const userId = req.user;
  const { title } = req.body || {};

  if (!title) {
    return res.status(400).json({ error: 'title is required' });
  }

  try {
    const result = await db.query(
      'INSERT INTO documents (owner_id, title) VALUES ($1, $2) RETURNING id, owner_id, title, created_at, updated_at',
      [userId, title]
    );

    const document = result.rows[0];

    // Add the owner as a collaborator with 'owner' role
    await db.query(
      'INSERT INTO document_collaborators (document_id, user_id, role) VALUES ($1, $2, $3)',
      [document.id, userId, 'owner']
    );

    return res.status(201).json(document);
  } catch (err) {
    console.error('Create document error', err);
    return res.status(500).json({ error: 'Internal server error' });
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
