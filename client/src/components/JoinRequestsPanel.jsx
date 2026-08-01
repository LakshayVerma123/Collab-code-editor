import { useEffect, useState } from 'react'
import { useAuth } from '../AuthContext'

export default function JoinRequestsPanel({ documentId, refreshSignal }) {
  const { token } = useAuth()
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionLoading, setActionLoading] = useState('')

  const fetchRequests = async () => {
    setLoading(true)
    setError('')

    try {
      const response = await fetch(`http://localhost:1234/api/documents/${documentId}/join-requests`, {
        headers: { Authorization: `Bearer ${token}` },
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || 'Failed to load join requests')
      }

      const data = await response.json()
      setRequests(data || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!documentId) return
    fetchRequests()
  }, [documentId, token, refreshSignal])

  const handleAction = async (requestId, action) => {
    setError('')
    setActionLoading(requestId)

    try {
      const response = await fetch(
        `http://localhost:1234/api/documents/${documentId}/join-requests/${requestId}/${action}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      )

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || `Failed to ${action} request`)
      }

      await fetchRequests()
    } catch (err) {
      setError(err.message)
    } finally {
      setActionLoading('')
    }
  }

  return (
    <div className="card mb-4">
      <div className="card-body">
        <h5 className="card-title">Manage Access</h5>
        {loading && <div className="text-muted">Loading join requests...</div>}
        {error && <div className="alert alert-danger">{error}</div>}
        {!loading && requests.length === 0 && (
          <div className="text-muted">No pending join requests.</div>
        )}
        <div className="list-group list-group-flush">
          {requests.map((request) => (
            <div key={request.id} className="list-group-item">
              <div className="d-flex flex-column flex-md-row justify-content-between align-items-start gap-2">
                <div>
                  <div className="fw-bold">{request.display_name || 'Unknown User'}</div>
                  <div className="text-muted small">{request.email}</div>
                  <div className="text-muted small">Requested: {new Date(request.created_at).toLocaleString()}</div>
                </div>
                <div className="btn-group">
                  <button
                    type="button"
                    className="btn btn-sm btn-success"
                    disabled={actionLoading === request.id}
                    onClick={() => handleAction(request.id, 'approve')}
                  >
                    {actionLoading === request.id ? 'Working...' : 'Approve'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={actionLoading === request.id}
                    onClick={() => handleAction(request.id, 'reject')}
                  >
                    {actionLoading === request.id ? 'Working...' : 'Reject'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
