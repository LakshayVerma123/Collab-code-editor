const path = require('path')
require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const db = require('../db')

async function run() {
  try {
    console.log('Starting backfill of main branches...')

    const documentsResult = await db.query('SELECT id FROM documents')
    const documents = documentsResult.rows

    for (const document of documents) {
      const { id: documentId } = document

      const existingBranchResult = await db.query(
        'SELECT id FROM branches WHERE document_id = $1 LIMIT 1',
        [documentId]
      )
      if (existingBranchResult.rows.length > 0) {
        console.log(`Skipping document ${documentId}: branch already exists.`)
        continue
      }

      const latestCommitResult = await db.query(
        `SELECT id FROM commits WHERE document_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [documentId]
      )
      const latestCommitId = latestCommitResult.rows[0]?.id || null

      const insertResult = await db.query(
        `INSERT INTO branches (document_id, name, head_commit_id, created_by)
         VALUES ($1, 'main', $2, NULL)
         RETURNING id`,
        [documentId, latestCommitId]
      )
      const branchId = insertResult.rows[0]?.id
      console.log(`Created branch main for document ${documentId} -> branch ${branchId} head ${latestCommitId}`)

      if (latestCommitId) {
        await db.query(
          'UPDATE commits SET branch_id = $1 WHERE id = $2',
          [branchId, latestCommitId]
        )
      }
    }

    console.log('Backfill complete.')
  } catch (error) {
    console.error('Backfill failed:', error)
    process.exit(1)
  } finally {
    await db.pool.end()
  }
}

run()
