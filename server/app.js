const express = require('express')
const cors = require('cors')
const authRouter = require('./routes/auth')
const joinRequestsRouter = require('./routes/joinRequests')
const documentsRouter = require('./routes/documents')
const executeRouter = require('./routes/execute')

const app = express()

app.use(express.json())

// Enable CORS for Vite dev server
app.use(
  cors({
    origin: 'http://localhost:5173',
    credentials: true,
  })
)

// Mount authentication routes
app.use('/api/auth', authRouter)

// Mount join request routes
app.use('/api', joinRequestsRouter)

// Mount documents routes
app.use('/api/documents', documentsRouter)

// Mount execute routes
app.use('/api/execute', executeRouter)

// Health check route that verifies DB connectivity
app.get('/api/health', async (req, res) => {
	try {
		const db = require('./db')
		const result = await db.query('SELECT NOW()')
		return res.json({ ok: true, now: result.rows[0].now })
	} catch (err) {
		console.error('DB health check failed', err)
		return res.status(500).json({ ok: false, error: 'DB connection failed' })
	}
})

module.exports = app
