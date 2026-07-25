const jwt = require('jsonwebtoken');
require('dotenv').config();

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.warn('Warning: JWT_SECRET is not set. Protected routes will not be verifiable.');
}

function requireAuth(req, res, next) {
  const authHeader = req.get('authorization') || req.get('Authorization');
  if (!authHeader) {
    return res.status(401).json({ error: 'Missing Authorization header' });
  }

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'Invalid Authorization format' });
  }

  const token = match[1];
  if (!JWT_SECRET) {
    return res.status(500).json({ error: 'Server JWT secret not configured' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    // Attach user identifier to req.user for downstream handlers
    req.user = payload.userId || payload.id || payload;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = { requireAuth };
