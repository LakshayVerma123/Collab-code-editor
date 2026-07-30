import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function CommitHistory({ onCheckout, onSelectForDiff, selectedForDiff = [] }) {
  const { id: documentId } = useParams()
  const { token } = useAuth()
  const [commits, setCommits] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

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
  }, [documentId, token])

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
            return (
              <div key={commit.id} className="list-group-item">
                <div className="d-flex justify-content-between align-items-start">
                  <div>
                    <div className="fw-bold">{commit.message}</div>
                    <div className="text-muted small">
                      {commit.author_display_name || 'Unknown author'} ·{' '}
                      {new Date(commit.created_at).toLocaleString()}
                    </div>
                  </div>
                  <div className="d-flex gap-2">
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
                        Checkout
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
