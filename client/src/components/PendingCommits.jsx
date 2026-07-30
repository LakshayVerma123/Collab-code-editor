import { useEffect, useState } from 'react'
import PushModal from './PushModal'

export default function PendingCommits({ documentId, token, currentBranch, refreshSignal, onPush, PushModalComponent }) {
  const [pendingCommits, setPendingCommits] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [isPushOpen, setIsPushOpen] = useState(false)
  const ModalComponent = PushModalComponent || PushModal

  const fetchPendingCommits = async () => {
    if (!documentId || !token) return

    setLoading(true)
    setError('')

    try {
      const response = await fetch(`http://localhost:1234/api/documents/${documentId}/commits/pending`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Failed to load pending commits')
      }
      setPendingCommits(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchPendingCommits()
  }, [documentId, token, refreshSignal])

  const handlePushOpen = () => setIsPushOpen(true)
  const handlePushClose = () => setIsPushOpen(false)

  const handlePushed = () => {
    setPendingCommits([])
    fetchPendingCommits()
    onPush?.()
  }

  return (
    <div className="card mb-3">
      <div className="card-body">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h5 className="card-title mb-0">Pending Commits</h5>
          <button type="button" className="btn btn-sm btn-primary" onClick={handlePushOpen} disabled={pendingCommits.length === 0}>
            Push
          </button>
        </div>

        {loading && <div className="text-muted">Loading pending commits...</div>}
        {error && <div className="alert alert-danger py-2">{error}</div>}
        {!loading && !error && pendingCommits.length === 0 && (
          <div className="text-muted">No pending commits.</div>
        )}

        {!loading && !error && pendingCommits.length > 0 && (
          <ol className="list-group list-group-numbered">
            {pendingCommits.map((commit) => (
              <li key={commit.id} className="list-group-item d-flex justify-content-between align-items-start">
                <div>
                  <div className="fw-bold">{commit.message}</div>
                  <div className="text-muted small">{new Date(commit.created_at).toLocaleString()}</div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
      <ModalComponent
        isOpen={isPushOpen}
        onClose={handlePushClose}
        onPushed={handlePushed}
        documentId={documentId}
        token={token}
        currentBranch={currentBranch}
      />
    </div>
  )
}
