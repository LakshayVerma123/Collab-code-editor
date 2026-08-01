import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function DocumentList() {
  const [documents, setDocuments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [joinMessage, setJoinMessage] = useState('')
  const [joinError, setJoinError] = useState('')
  const [joining, setJoining] = useState(false)
  const [newDocTitle, setNewDocTitle] = useState('')
  const [creatingDoc, setCreatingDoc] = useState(false)
  const { token } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    fetchDocuments()
  }, [token])

  const fetchDocuments = async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch('http://localhost:1234/api/documents', {
        headers: { Authorization: `Bearer ${token}` },
      })

      if (!response.ok) {
        throw new Error('Failed to fetch documents')
      }

      const data = await response.json()
      setDocuments(data || [])
    } catch (err) {
      setError('Error fetching documents: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleCreateDocument = async (e) => {
    e.preventDefault()
    if (!newDocTitle.trim()) {
      setError('Document title is required')
      return
    }

    setCreatingDoc(true)
    try {
      const response = await fetch('http://localhost:1234/api/documents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ title: newDocTitle }),
      })

      if (!response.ok) {
        throw new Error('Failed to create document')
      }

      const newDoc = await response.json()
      setNewDocTitle('')
      navigate(`/documents/${newDoc.id}`)
    } catch (err) {
      setError('Error creating document: ' + err.message)
    } finally {
      setCreatingDoc(false)
    }
  }

  const handleRequestJoin = async (e) => {
    e.preventDefault()
    setJoinError('')
    setJoinMessage('')

    if (!joinCode.trim()) {
      setJoinError('Invite code is required')
      return
    }

    setJoining(true)
    try {
      const response = await fetch('http://localhost:1234/api/join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: joinCode.trim() }),
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setJoinError(data.error || 'Failed to submit join request')
        return
      }

      setJoinMessage(data.message || 'Request sent, waiting for approval')
      setJoinCode('')
    } catch (err) {
      setJoinError('Error requesting access: ' + err.message)
    } finally {
      setJoining(false)
    }
  }

  const handleDeleteDocument = async (e, document) => {
    e.stopPropagation()

    const confirmation = window.prompt(
      `This permanently deletes the document and all its history. Type the document name to confirm:`
    )

    if (confirmation !== document.title) {
      return
    }

    try {
      const response = await fetch(`http://localhost:1234/api/documents/${document.id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || 'Failed to delete document')
      }

      setDocuments((current) => current.filter((doc) => doc.id !== document.id))
    } catch (err) {
      setError('Error deleting document: ' + err.message)
    }
  }

  return (
    <div className="container mt-4">
      <div className="d-flex justify-content-between align-items-center mb-4">
        <h2>My Documents</h2>
        <button
          type="button"
          className="btn btn-success"
          data-bs-toggle="modal"
          data-bs-target="#newDocModal"
        >
          + New Document
        </button>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card mb-4">
        <div className="card-body">
          <h5 className="card-title">Join a Document</h5>
          <form onSubmit={handleRequestJoin}>
            <div className="mb-3">
              <input
                type="text"
                className="form-control"
                placeholder="Enter document invite code"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={joining}>
              {joining ? 'Requesting…' : 'Request to Join'}
            </button>
          </form>
          {joinMessage && <div className="alert alert-success mt-3">{joinMessage}</div>}
          {joinError && <div className="alert alert-danger mt-3">{joinError}</div>}
        </div>
      </div>

      {loading && <div className="alert alert-info">Loading documents...</div>}

      {!loading && documents.length === 0 && (
        <div className="alert alert-secondary">No documents yet. Create one to get started!</div>
      )}

      <div className="row">
        {documents.map((doc) => (
          <div key={doc.id} className="col-md-6 col-lg-4 mb-4">
            <div
              className="card h-100"
              style={{ cursor: 'pointer' }}
              onClick={() => navigate(`/documents/${doc.id}`)}
            >
              <div className="card-body">
                <div className="d-flex justify-content-between align-items-start">
                  <div>
                    <h5 className="card-title">{doc.title}</h5>
                  </div>
                  {doc.is_owner && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      onClick={(e) => handleDeleteDocument(e, doc)}
                    >
                      Delete
                    </button>
                  )}
                </div>
                <p className="card-text text-muted">
                  Updated: {new Date(doc.updated_at).toLocaleDateString()}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* New Document Modal */}
      <div
        className="modal fade"
        id="newDocModal"
        tabIndex="-1"
        aria-labelledby="newDocModalLabel"
        aria-hidden="true"
      >
        <div className="modal-dialog">
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title" id="newDocModalLabel">
                Create New Document
              </h5>
              <button
                type="button"
                className="btn-close"
                data-bs-dismiss="modal"
                aria-label="Close"
              ></button>
            </div>
            <form onSubmit={handleCreateDocument}>
              <div className="modal-body">
                <div className="mb-3">
                  <label htmlFor="docTitle" className="form-label">
                    Document Title
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    id="docTitle"
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder="Enter document title"
                    required
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" data-bs-dismiss="modal">
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creatingDoc}>
                  {creatingDoc ? 'Creating...' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
