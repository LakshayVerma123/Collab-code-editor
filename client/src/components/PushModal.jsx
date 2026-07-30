import { useEffect, useState } from 'react'

export default function PushModal({ isOpen, onClose, onPushed, documentId, token, currentBranch }) {
  const [destination, setDestination] = useState('main')
  const [branchName, setBranchName] = useState('')
  const [branchId, setBranchId] = useState('')
  const [sourceBranchId, setSourceBranchId] = useState('')
  const [branches, setBranches] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [pushing, setPushing] = useState(false)

  useEffect(() => {
    if (!isOpen || !documentId) return

    async function fetchBranches() {
      setLoading(true)
      setError('')

      try {
        const response = await fetch(`http://localhost:1234/api/documents/${documentId}/branches`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!response.ok) {
          const data = await response.json().catch(() => ({}))
          throw new Error(data.error || 'Failed to load branches')
        }
        const data = await response.json()
        setBranches(data)
        const branchToSelect = data.find((branch) => branch.id !== currentBranch?.id && branch.name !== 'main') || data[0]
        if (branchToSelect) {
          setBranchId(branchToSelect.id)
          setSourceBranchId(branchToSelect.id)
        }
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchBranches()
  }, [isOpen, documentId, token, currentBranch])

  useEffect(() => {
    if (!isOpen) {
      setDestination('main')
      setBranchName('')
      setBranchId('')
      setSourceBranchId('')
      setError('')
      setPushing(false)
    }
  }, [isOpen])

  if (!isOpen) return null

  const handleSubmit = async () => {
    setPushing(true)
    setError('')

    const body = { destination }
    if (destination === 'new') {
      body.branchName = branchName.trim()
      body.sourceBranchId = sourceBranchId
    }
    if (destination === 'current') {
      body.branchId = currentBranch?.id
    }
    if (destination === 'existing') {
      body.branchId = branchId
    }

    try {
      const response = await fetch(`http://localhost:1234/api/documents/${documentId}/commits/push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Push failed')
      }
      onPushed?.(data)
      onClose?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setPushing(false)
    }
  }

  const filteredExistingBranches = branches.filter(
    (branch) => branch.name !== 'main' && branch.id !== currentBranch?.id
  )

  const currentBranchLabel = currentBranch?.name ? `${currentBranch.name}` : 'Current branch'
  const currentBranchId = currentBranch?.id || ''
  const canPushCurrent = destination !== 'current' || !!currentBranchId

  return (
    <div className="modal-backdrop d-flex justify-content-center align-items-center" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', zIndex: 1050 }}>
      <div className="card" style={{ width: '420px', maxWidth: '95%' }}>
        <div className="card-header d-flex justify-content-between align-items-center">
          <h5 className="mb-0">Push Pending Commits</h5>
          <button type="button" className="btn-close" aria-label="Close" onClick={onClose}></button>
        </div>
        <div className="card-body">
          {loading && <div className="text-muted">Loading branches...</div>}
          {error && <div className="alert alert-danger py-2">{error}</div>}

          <div className="mb-3">
            <div className="form-check">
              <input
                id="push-main"
                className="form-check-input"
                type="radio"
                name="pushDestination"
                value="main"
                checked={destination === 'main'}
                onChange={() => setDestination('main')}
              />
              <label className="form-check-label" htmlFor="push-main">
                Push to main
              </label>
            </div>
            <div className="form-check mt-2">
              <input
                id="push-current"
                className="form-check-input"
                type="radio"
                name="pushDestination"
                value="current"
                checked={destination === 'current'}
                onChange={() => setDestination('current')}
                disabled={!currentBranchId}
              />
              <label className="form-check-label" htmlFor="push-current">
                Push to current branch ({currentBranchLabel})
              </label>
            </div>
            <div className="form-check mt-2">
              <input
                id="push-new"
                className="form-check-input"
                type="radio"
                name="pushDestination"
                value="new"
                checked={destination === 'new'}
                onChange={() => setDestination('new')}
              />
              <label className="form-check-label" htmlFor="push-new">
                Create new branch
              </label>
            </div>
            <div className="form-check mt-2">
              <input
                id="push-existing"
                className="form-check-input"
                type="radio"
                name="pushDestination"
                value="existing"
                checked={destination === 'existing'}
                onChange={() => setDestination('existing')}
              />
              <label className="form-check-label" htmlFor="push-existing">
                Push to existing branch
              </label>
            </div>
          </div>

          {destination === 'new' && (
            <>
              <div className="mb-3">
                <label className="form-label">New branch name</label>
                <input
                  type="text"
                  className="form-control"
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="Enter branch name"
                />
              </div>
              <div className="mb-3">
                <label className="form-label">Fork from branch</label>
                <select className="form-select" value={sourceBranchId} onChange={(e) => setSourceBranchId(e.target.value)}>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {destination === 'existing' && (
            <div className="mb-3">
              <label className="form-label">Choose existing branch</label>
              <select className="form-select" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {filteredExistingBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
              {filteredExistingBranches.length === 0 && (
                <div className="text-muted small mt-2">No existing branches available besides main/current.</div>
              )}
            </div>
          )}
        </div>
        <div className="card-footer d-flex justify-content-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={pushing}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={
              pushing ||
              (destination === 'new' && !branchName.trim()) ||
              (destination === 'existing' && !branchId) ||
              (destination === 'current' && !currentBranchId)
            }
          >
            {pushing ? 'Pushing...' : 'Push'}
          </button>
        </div>
      </div>
    </div>
  )
}
