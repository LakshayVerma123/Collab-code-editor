import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function BranchSelector({ currentCommitId, onBranchChange, refreshSignal, onForkPointChanged }) {
  const { id: documentId } = useParams()
  const { token } = useAuth()
  const [branches, setBranches] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState('')
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [createName, setCreateName] = useState('')
  const [createForkFromBranchId, setCreateForkFromBranchId] = useState('')
  const [createSaving, setCreateSaving] = useState(false)
  const [createError, setCreateError] = useState('')
  const [showForkModal, setShowForkModal] = useState(false)
  const [forkTargetBranch, setForkTargetBranch] = useState(null)
  const [forkSourceBranchId, setForkSourceBranchId] = useState('')
  const [forkSaving, setForkSaving] = useState(false)
  const [forkError, setForkError] = useState('')

  useEffect(() => {
    if (!documentId) return

    async function fetchBranches() {
      setLoading(true)
      setError('')
      try {
        const res = await fetch(`http://localhost:1234/api/documents/${documentId}/branches`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) {
          const data = await res.json()
          throw new Error(data.error || 'Failed to load branches')
        }
        const data = await res.json()
        setBranches(data)
        if (data.length > 0 && (!selected || !data.some((branch) => branch.name === selected))) {
          setSelected(data[0].name)
          onBranchChange?.(data[0])
        }
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchBranches()
  }, [documentId, token, refreshSignal, refreshNonce])

  const handleSelect = (e) => {
    const name = e.target.value
    setSelected(name)
    const branch = branches.find((b) => b.name === name)
    onBranchChange?.(branch)
  }

  const openCreateModal = () => {
    setCreateName('')
    setCreateForkFromBranchId('')
    setCreateError('')
    setShowCreateModal(true)
  }

  const handleCreateBranchSubmit = async (e) => {
    e.preventDefault()
    const trimmedName = createName.trim()
    if (!trimmedName) {
      setCreateError('Please enter a branch name.')
      return
    }

    setCreateSaving(true)
    setCreateError('')

    try {
      const payload = { name: trimmedName }
      if (createForkFromBranchId && createForkFromBranchId !== '__none') {
        payload.forkFromBranchId = createForkFromBranchId
      }

      const res = await fetch(`http://localhost:1234/api/documents/${documentId}/branches`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create branch')
      }

      setBranches((cur) => [data, ...cur])
      setSelected(data.name)
      onBranchChange?.(data)
      setShowCreateModal(false)
      setRefreshNonce((value) => value + 1)
    } catch (err) {
      setCreateError(err.message)
    } finally {
      setCreateSaving(false)
    }
  }

  const openForkInline = (branch) => {
    setForkTargetBranch(branch)
    setForkSourceBranchId('')
    setForkError('')
    setShowForkModal(true)
  }

  const handleBranchLabelClick = (branch) => {
    if (branch.head_commit_id !== null || branch.forked_from_commit_id !== null) {
      return
    }

    openForkInline(branch)
  }

  const handleSetForkPointSubmit = async (e) => {
    e.preventDefault()
    if (!forkTargetBranch) return

    if (!forkSourceBranchId) {
      setForkError('Please choose a source branch.')
      return
    }

    setForkSaving(true)
    setForkError('')

    try {
      const res = await fetch(`http://localhost:1234/api/documents/${documentId}/branches/${forkTargetBranch.id}/fork`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ sourceBranchId: forkSourceBranchId }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to set fork point')
      }

      setBranches((cur) => cur.map((branch) => (branch.id === data.id ? data : branch)))
      setShowForkModal(false)
      setRefreshNonce((value) => value + 1)
      onForkPointChanged?.()
    } catch (err) {
      setForkError(err.message)
    } finally {
      setForkSaving(false)
    }
  }

  if (loading) return <div className="d-flex gap-2 align-items-center"><select className="form-select" disabled><option>Loading branches...</option></select><button type="button" className="btn btn-outline-secondary" disabled>Create Branch</button></div>
  if (error) return <div className="text-danger">{error}</div>

  return (
    <div>
      <div className="d-flex gap-2 align-items-center flex-wrap">
        <select className="form-select" value={selected} onChange={handleSelect}>
          {branches.map((b) => (
            <option key={b.id} value={b.name}>
              {b.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-outline-secondary" onClick={openCreateModal}>
          Create Branch
        </button>
      </div>

      <div className="mt-2">
        {branches.map((branch) => {
          const isForkEligible = branch.head_commit_id === null && branch.forked_from_commit_id === null
          const isInlineOpen = showForkModal && forkTargetBranch?.id === branch.id

          return (
            <div
              key={branch.id}
              className={`border rounded p-2 mb-2 ${isForkEligible ? 'border-dashed bg-light-subtle' : ''}`}
              style={{ cursor: isForkEligible ? 'pointer' : 'default' }}
              onClick={() => {
                if (isForkEligible) {
                  handleBranchLabelClick(branch)
                }
              }}
            >
              <div className="d-flex justify-content-between align-items-center">
                <div className="d-flex align-items-center gap-2">
                  <span className={isForkEligible ? 'text-muted' : ''}>{branch.name}</span>
                  {isForkEligible ? (
                    <span className="badge bg-warning-subtle text-warning-emphasis">Unforked</span>
                  ) : null}
                </div>
              </div>
              {isInlineOpen ? (
                <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                  <label className="form-label small mb-1">Fork this branch from:</label>
                  <select
                    className="form-select form-select-sm"
                    value={forkSourceBranchId}
                    onChange={(e) => setForkSourceBranchId(e.target.value)}
                  >
                    <option value="">Choose a branch</option>
                    {branches.filter((candidate) => candidate.id !== branch.id).map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name}
                      </option>
                    ))}
                  </select>
                  {forkError && <div className="text-danger small mt-2">{forkError}</div>}
                  <div className="d-flex gap-2 mt-2">
                    <button type="button" className="btn btn-sm btn-secondary" onClick={() => setShowForkModal(false)}>
                      Cancel
                    </button>
                    <button type="button" className="btn btn-sm btn-primary" disabled={forkSaving || !forkSourceBranchId} onClick={handleSetForkPointSubmit}>
                      {forkSaving ? 'Saving...' : 'Set fork point'}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {showCreateModal && (
        <div className="modal d-block" tabIndex="-1" role="dialog" style={{ background: 'rgba(0,0,0,0.25)' }}>
          <div className="modal-dialog modal-dialog-centered" role="document">
            <div className="modal-content">
              <form onSubmit={handleCreateBranchSubmit}>
                <div className="modal-header">
                  <h5 className="modal-title">Create branch</h5>
                  <button type="button" className="btn-close" aria-label="Close" onClick={() => setShowCreateModal(false)} />
                </div>
                <div className="modal-body">
                  <label className="form-label">Branch name</label>
                  <input
                    className="form-control"
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="e.g. feature-login"
                  />
                  <label className="form-label mt-3">Fork from</label>
                  <select className="form-select" value={createForkFromBranchId} onChange={(e) => setCreateForkFromBranchId(e.target.value)}>
                    <option value="__none">None — start empty</option>
                    {branches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                      </option>
                    ))}
                  </select>
                  {createError && <div className="text-danger mt-2">{createError}</div>}
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={createSaving}>
                    {createSaving ? 'Creating...' : 'Create branch'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
