import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function CommitHistory({ onCheckout, onSelectForDiff, selectedForDiff = [], refreshSignal = 0, onDataChanged }) {
  const { id: documentId } = useParams()
  const { token } = useAuth()
  const [commits, setCommits] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deletingCommitId, setDeletingCommitId] = useState('')
  const [deleteError, setDeleteError] = useState({ commitId: '', message: '' })

  useEffect(() => {
    if (!documentId) return

    async function fetchCommits() {
      setLoading(true)
      setError('')

      try {
        const response = await fetch(`http://localhost:1234/api/documents/${documentId}/commits`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        })

        if (!response.ok) {
          const data = await response.json()
          throw new Error(data.error || 'Failed to load commit history')
        }

        const data = await response.json()
        setCommits(data)
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchCommits()
  }, [documentId, token, refreshSignal])

  const handleDeleteCommit = async (commit) => {
    const confirmed = window.confirm('Delete this commit? This cannot be undone.')
    if (!confirmed) return

    setDeletingCommitId(commit.id)
    setDeleteError({ commitId: '', message: '' })

    try {
      const response = await fetch(
        `http://localhost:1234/api/documents/${documentId}/commits/${commit.id}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      )

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        const message = data.error || 'Failed to delete commit'
        throw new Error(message)
      }

      onDataChanged?.()
    } catch (err) {
      setDeleteError({ commitId: commit.id, message: err.message })
    } finally {
      setDeletingCommitId('')
    }
  }

  return (
    <div className="card h-100">
      <div className="card-body">
        <h5 className="card-title">Commit History</h5>
        {loading && <div className="text-muted">Loading commits...</div>}
        {error && <div className="alert alert-danger py-2">{error}</div>}
        {!loading && !error && commits.length === 0 && (
          <div className="text-muted">No commits yet.</div>
        )}
        <div className="list-group list-group-flush">
          {commits.map((commit) => {
            const selected = selectedForDiff.includes(commit.id)
            const isDeleting = deletingCommitId === commit.id
            const commitDeleteError = deleteError.commitId === commit.id ? deleteError.message : ''
            return (
              <div key={commit.id} className="list-group-item">
                <div className="d-flex flex-column flex-sm-row justify-content-between align-items-start gap-2">
                  <div>
                    <div className="fw-bold">{commit.message}</div>
                    <div className="text-muted small">
                      {commit.author_display_name || 'Unknown author'} ·{' '}
                      {new Date(commit.created_at).toLocaleString()}
                    </div>
                  </div>
                  <div className="d-flex flex-wrap gap-2 justify-content-end">
                    {onSelectForDiff && (
                      <button
                        type="button"
                        className={`btn btn-sm ${selected ? 'btn-success' : 'btn-outline-secondary'}`}
                        onClick={() => onSelectForDiff(commit.id)}
                      >
                        {selected ? 'Selected' : 'Compare'}
                      </button>
                    )}
                    {onCheckout && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary"
                        onClick={() => onCheckout(commit.id)}
                      >
                        View
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      disabled={isDeleting}
                      onClick={() => handleDeleteCommit(commit)}
                    >
                      {isDeleting ? 'Deleting...' : 'Delete'}
                    </button>
                  </div>
                </div>
                {commitDeleteError ? <div className="text-danger small mt-2">{commitDeleteError}</div> : null}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
