import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function BranchSelector({ currentCommitId, onBranchChange, refreshSignal, onDataChanged }) {
  const { id: documentId } = useParams()
  const { token } = useAuth()
  const [branches, setBranches] = useState([])
  const [commits, setCommits] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState('')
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
  const [deletingBranchId, setDeletingBranchId] = useState('')
  const [deleteError, setDeleteError] = useState({ branchId: '', message: '' })

  useEffect(() => {
    if (!documentId) return

    async function fetchBranches() {
      setLoading(true)
      setError('')

      try {
        const [branchesRes, commitsRes] = await Promise.all([
          fetch(`http://localhost:1234/api/documents/${documentId}/branches`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch(`http://localhost:1234/api/documents/${documentId}/commits`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ])

        if (!branchesRes.ok) {
          const data = await branchesRes.json()
          throw new Error(data.error || 'Failed to load branches')
        }

        if (!commitsRes.ok) {
          const data = await commitsRes.json()
          throw new Error(data.error || 'Failed to load commits')
        }

        const branchesData = await branchesRes.json()
        const commitsData = await commitsRes.json()

        setBranches(branchesData)
        setCommits(commitsData)

        if (branchesData.length > 0 && (!selected || !branchesData.some((branch) => branch.name === selected))) {
          setSelected(branchesData[0].name)
          onBranchChange?.(branchesData[0])
        }
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchBranches()
  }, [documentId, token, refreshSignal])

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
      onDataChanged?.()
    } catch (err) {
      setCreateError(err.message)
    } finally {
      setCreateSaving(false)
    }
  }

  const openForkInline = (branch) => {
    if (forkTargetBranch?.id === branch.id && showForkModal) {
      setShowForkModal(false)
      setForkTargetBranch(null)
      setForkSourceBranchId('')
      setForkError('')
      return
    }

    setForkTargetBranch(branch)
    setForkSourceBranchId('')
    setForkError('')
    setShowForkModal(true)
  }

  const handleSetForkPointSubmit = async () => {
    if (!forkTargetBranch) return

    if (!forkSourceBranchId) {
      setForkError('Please choose an action.')
      return
    }

    setForkSaving(true)
    setForkError('')

    try {
      const payload = forkSourceBranchId === '__detach'
        ? { sourceBranchId: null }
        : { sourceBranchId: forkSourceBranchId }

      const res = await fetch(`http://localhost:1234/api/documents/${documentId}/branches/${forkTargetBranch.id}/fork`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update fork point')
      }

      setBranches((cur) => cur.map((branch) => (branch.id === data.id ? data : branch)))
      setShowForkModal(false)
      onDataChanged?.()
    } catch (err) {
      setForkError(err.message)
    } finally {
      setForkSaving(false)
    }
  }

  const handleDeleteBranch = async (branch) => {
    const confirmed = window.confirm('Delete this branch and all its commits? This cannot be undone.')
    if (!confirmed) return

    setDeletingBranchId(branch.id)
    setDeleteError({ branchId: '', message: '' })

    try {
      const res = await fetch(`http://localhost:1234/api/documents/${documentId}/branches/${branch.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete branch')
      }

      if (data.warning) {
        window.alert(data.warning)
      }

      onDataChanged?.()
    } catch (err) {
      setDeleteError({ branchId: branch.id, message: err.message })
    } finally {
      setDeletingBranchId('')
    }
  }

  const resolveForkSourceName = (branch) => {
    if (branch.forked_from_commit_id === null) {
      return null
    }

    const sourceCommit = commits.find((commit) => commit.id === branch.forked_from_commit_id)
    const sourceBranch = sourceCommit ? branches.find((candidate) => candidate.id === sourceCommit.branch_id) : null
    console.log('[BranchSelector] Fork source lookup', {
      branchId: branch.id,
      forked_from_commit_id: branch.forked_from_commit_id,
      commitsLength: commits.length,
      foundCommit: Boolean(sourceCommit),
      sourceCommitBranchId: sourceCommit ? sourceCommit.branch_id : null,
      foundBranch: Boolean(sourceBranch),
    })
    if (!sourceCommit || !sourceCommit.branch_id) {
      return null
    }

    return sourceBranch ? sourceBranch.name : null
  }

  if (loading) {
    return (
      <div className="d-flex gap-2 align-items-center">
        <select className="form-select" disabled>
          <option>Loading branches...</option>
        </select>
        <button type="button" className="btn btn-outline-secondary" disabled>
          Create Branch
        </button>
      </div>
    )
  }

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
          const isForked = branch.forked_from_commit_id !== null
          const sourceBranchName = isForked ? resolveForkSourceName(branch) : null
          const isInlineOpen = showForkModal && forkTargetBranch?.id === branch.id
          const canDelete = branch.name !== 'main'
          const isDeleting = deletingBranchId === branch.id
          const branchDeleteError = deleteError.branchId === branch.id ? deleteError.message : ''

          return (
            <div
              key={branch.id}
              className={`border rounded p-2 mb-2 ${!isForked ? 'border-dashed bg-light-subtle' : ''}`}
            >
              <div className="d-flex justify-content-between align-items-center">
                <div className="d-flex align-items-center gap-2">
                  <span className={!isForked ? 'text-muted' : ''}>{branch.name}</span>
                  {branch.name !== 'main' ? (
                    isForked && sourceBranchName ? (
                      <button
                        type="button"
                        className="badge border-0 bg-success-subtle text-success-emphasis"
                        onClick={() => openForkInline(branch)}
                        title="Edit fork point"
                      >
                        Forked from {sourceBranchName}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="badge border-0 bg-warning-subtle text-warning-emphasis"
                        onClick={() => openForkInline(branch)}
                        title="Set fork point"
                      >
                        Unforked
                      </button>
                    )
                  ) : null}
                </div>
                {canDelete ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger"
                    disabled={isDeleting}
                    onClick={(e) => {
                      e.stopPropagation()
                      handleDeleteBranch(branch)
                    }}
                  >
                    {isDeleting ? 'Deleting...' : 'Delete'}
                  </button>
                ) : null}
              </div>

              {branchDeleteError ? <div className="text-danger small mt-2">{branchDeleteError}</div> : null}

              {isInlineOpen ? (
                <div className="mt-2">
                  <label className="form-label small mb-1">Update fork point:</label>
                  <select
                    className="form-select form-select-sm"
                    value={forkSourceBranchId}
                    onChange={(e) => setForkSourceBranchId(e.target.value)}
                  >
                    <option value="">Choose an action</option>
                    {isForked ? <option value="__detach">Detach (remove fork point)</option> : null}
                    {branches
                      .filter((candidate) => candidate.id !== branch.id)
                      .map((candidate) => (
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
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={forkSaving || !forkSourceBranchId}
                      onClick={handleSetForkPointSubmit}
                    >
                      {forkSaving ? 'Saving...' : 'Save'}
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