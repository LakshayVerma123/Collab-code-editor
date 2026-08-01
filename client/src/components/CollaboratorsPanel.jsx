import { useEffect, useState } from 'react'
import { useAuth } from '../AuthContext'

export default function CollaboratorsPanel({ documentId }) {
  const { token } = useAuth()
  const [collaborators, setCollaborators] = useState({ active: [], removed: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchCollaborators = async () => {
    if (!documentId || !token) return
    setLoading(true)
    setError('')

    try {
      const response = await fetch(`http://localhost:1234/api/documents/${documentId}/collaborators`, {
        headers: { Authorization: `Bearer ${token}` },
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || 'Failed to load collaborators')
      }

      const data = await response.json()
      setCollaborators({
        active: Array.isArray(data.active) ? data.active : [],
        removed: Array.isArray(data.removed) ? data.removed : [],
      })
    } catch (err) {
      setError(err.message || 'Unable to load collaborators')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchCollaborators()
  }, [documentId, token])

  const handleRemove = async (userId) => {
    if (!window.confirm('Remove this collaborator? They will still be visible in the removed section.')) {
      return
    }

    setError('')
    try {
      const response = await fetch(
        `http://localhost:1234/api/documents/${documentId}/collaborators/${userId}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      )

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || 'Failed to remove collaborator')
      }

      await fetchCollaborators()
    } catch (err) {
      setError(err.message || 'Unable to remove collaborator')
    }
  }

  return (
    <div className="card mt-4">
      <div className="card-body">
        <style>{`
          .active-indicator {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: #38d9a9;
            margin-right: 0.5rem;
            animation: pulse-dot 2s ease-in-out infinite;
          }

          @keyframes pulse-dot {
            0% {
              transform: scale(1);
              opacity: 1;
              box-shadow: 0 0 0 0 rgba(56, 217, 169, 0.7);
            }
            50% {
              transform: scale(1.3);
              opacity: 0.75;
              box-shadow: 0 0 0 6px rgba(56, 217, 169, 0);
            }
            100% {
              transform: scale(1);
              opacity: 1;
              box-shadow: 0 0 0 0 rgba(56, 217, 169, 0.7);
            }
          }
        `}</style>
        <h5 className="card-title">Collaborators</h5>
        {error && <div className="alert alert-danger">{error}</div>}
        {loading ? (
          <div className="text-muted">Loading collaborators...</div>
        ) : (
          <>
            <div className="mb-4">
              <h6 className="mb-3">Active</h6>
              {collaborators.active.length === 0 ? (
                <div className="text-muted">No active collaborators.</div>
              ) : (
                <div className="list-group">
                  {collaborators.active.map((collaborator) => (
                    <div
                      key={collaborator.user_id}
                      className="list-group-item d-flex justify-content-between align-items-center"
                    >
                      <div className="d-flex align-items-center">
                        <span className="active-indicator" />
                        <div>
                          <div>{collaborator.display_name || collaborator.email}</div>
                          <div className="text-muted small">{collaborator.email}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        onClick={() => handleRemove(collaborator.user_id)}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h6 className="mb-3">Removed</h6>
              {collaborators.removed.length === 0 ? (
                <div className="text-muted">No removed collaborators.</div>
              ) : (
                <div className="list-group">
                  {collaborators.removed.map((collaborator) => (
                    <div
                      key={collaborator.user_id}
                      className="list-group-item bg-light text-muted"
                    >
                      <div>{collaborator.display_name || collaborator.email}</div>
                      <div className="small">{collaborator.email}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
