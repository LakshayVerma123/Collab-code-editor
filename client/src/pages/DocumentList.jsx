import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function DocumentList() {
  const [documents, setDocuments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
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
                <h5 className="card-title">{doc.title}</h5>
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
