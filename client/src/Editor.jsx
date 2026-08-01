import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from './AuthContext'
import { LoroExtensions } from 'loro-codemirror'
import { basicSetup } from 'codemirror'
import { EditorView } from '@codemirror/view'
import CommitHistory from './components/CommitHistory'
import DiffView from './components/DiffView'
import BranchSelector from './components/BranchSelector'
import CommitGraph from './components/CommitGraph'
import JoinRequestsPanel from './components/JoinRequestsPanel'
import CollaboratorsPanel from './components/CollaboratorsPanel'
import PendingCommits from './components/PendingCommits'
import PushModal from './components/PushModal'
import RunPanel from './components/RunPanel'

function uint8ArrayToBase64(bytes) {
  let binary = ''
  const len = bytes.byteLength
  for (let i = 0; i < len; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return window.btoa(binary)
}

function base64ToUint8Array(base64) {
  const binary = window.atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export default function Editor() {
  const { id: documentId } = useParams()
  const editorRef = useRef(null)
  const docRef = useRef(null)
  const autoCommitTimerRef = useRef(null)
  const [commitMessage, setCommitMessage] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [committing, setCommitting] = useState(false)
  const [compareSelection, setCompareSelection] = useState([])
  const [currentCommitId, setCurrentCommitId] = useState('')
  const [selectedBranch, setSelectedBranch] = useState(null)
  const [refreshSignal, setRefreshSignal] = useState(0)
  const [joinRequestsRefreshSignal, setJoinRequestsRefreshSignal] = useState(0)
  const [currentUserId, setCurrentUserId] = useState(null)
  const [activeTab, setActiveTab] = useState('edit')
  const [documentInfo, setDocumentInfo] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [copiedInvite, setCopiedInvite] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const { token } = useAuth()
  const navigate = useNavigate()

  const AUTO_COMMIT_ENABLED = false
  const AUTO_COMMIT_DELAY = 2 * 60 * 1000
  const triggerRefresh = () => setRefreshSignal((current) => current + 1)

  const clearAutoCommitTimer = () => {
    if (autoCommitTimerRef.current) {
      clearTimeout(autoCommitTimerRef.current)
      autoCommitTimerRef.current = null
    }
  }

  const performCommit = async ({ type, message, skipStatus = false }) => {
    const doc = docRef.current
    if (!doc) {
      if (!skipStatus) setStatusMessage('Editor is not ready yet.')
      return false
    }

    if (!skipStatus) {
      setCommitting(true)
      setStatusMessage('')
    }

    try {
      const snapshotBytes = doc.export({ mode: 'snapshot' })
      const snapshotBase64 = uint8ArrayToBase64(snapshotBytes)

      const response = await fetch(`http://localhost:1234/api/documents/${documentId}/commits`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ snapshot: snapshotBase64, message, commit_type: type }),
      })

      const data = await response.json()
      if (!response.ok) {
        if (!skipStatus) setStatusMessage(data.error || 'Failed to create commit.')
        return false
      }

      if (!skipStatus) {
        setStatusMessage(type === 'auto' ? 'Auto-commit saved successfully.' : 'Commit saved successfully.')
        if (type === 'manual') {
          setCommitMessage('')
        }
      }

      return true
    } catch (err) {
      if (!skipStatus) setStatusMessage('Commit failed: ' + err.message)
      return false
    } finally {
      if (!skipStatus) setCommitting(false)
    }
  }

  const scheduleAutoCommit = () => {
    if (!AUTO_COMMIT_ENABLED) return

    clearAutoCommitTimer()
    autoCommitTimerRef.current = setTimeout(async () => {
      if (!docRef.current) {
        return
      }

      await performCommit({ type: 'auto', message: 'Auto-commit', skipStatus: true })
      scheduleAutoCommit()
    }, AUTO_COMMIT_DELAY)
  }

  // Fetch latest commit id for use by branch creation UI
  const fetchLatestCommit = async () => {
    if (!documentId || !token) return
    try {
      const res = await fetch(`http://localhost:1234/api/documents/${documentId}/commits`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) return
      const data = await res.json()
      if (Array.isArray(data) && data.length > 0) {
        setCurrentCommitId(data[0].id)
      }
    } catch (err) {
      // ignore
    }
  }

  const handleCopyInviteCode = async () => {
    if (!documentInfo?.invite_code || !navigator.clipboard) return

    try {
      await navigator.clipboard.writeText(documentInfo.invite_code)
      setCopiedInvite(true)
      window.setTimeout(() => setCopiedInvite(false), 2000)
    } catch (err) {
      console.error('Clipboard write failed', err)
    }
  }

  const handleRegenerateInviteCode = async () => {
    if (!documentId || !token) return
    setInviteError('')

    try {
      const response = await fetch(`http://localhost:1234/api/documents/${documentId}/regenerate-code`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setInviteError(data.error || 'Failed to regenerate invite code')
        return
      }

      setDocumentInfo((cur) => ({ ...cur, ...data }))
    } catch (err) {
      setInviteError('Error regenerating invite code: ' + err.message)
    }
  }

  const fetchDocumentInfo = async () => {
    if (!documentId || !token) return false
    try {
      const res = await fetch(`http://localhost:1234/api/documents/${documentId}`, {
        headers: { Authorization: `Bearer ${token}` },
      })

      if (res.status === 403) {
        navigate('/documents', {
          state: { message: 'You no longer have access to this document' },
        })
        return false
      }

      if (!res.ok) {
        return false
      }

      const data = await res.json()
      setDocumentInfo(data)
      return true
    } catch (err) {
      // ignore
      return false
    }
  }

  const handleLeaveDocument = async () => {
    if (!documentId || !token) return
    if (!window.confirm("Leave this document? You'll lose access unless re-invited.")) {
      return
    }

    try {
      const response = await fetch(`http://localhost:1234/api/documents/${documentId}/leave`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        window.alert(data.error || 'Failed to leave document')
        return
      }

      navigate('/documents')
    } catch (err) {
      window.alert('Unable to leave document: ' + err.message)
    }
  }

  useEffect(() => {
    if (!token) {
      setCurrentUserId(null)
      return
    }

    try {
      const tokenPayload = token.split('.')[1]
      if (!tokenPayload) {
        setCurrentUserId(null)
        return
      }

      const normalized = tokenPayload.replace(/-/g, '+').replace(/_/g, '/')
      const decoded = JSON.parse(window.atob(normalized))
      setCurrentUserId(decoded.userId || null)
    } catch (err) {
      setCurrentUserId(null)
    }
  }, [token])

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(intervalId)
  }, [])

  useEffect(() => {
    if (!documentId || !token) return

    let view = null
    let socket = null
    let unsubscribe = null
    let importingRemote = false
    let active = true

    async function init() {
      const { LoroDoc } = await import('loro-crdt')
      if (!active) return

      const doc = new LoroDoc()
      docRef.current = doc

      if (editorRef.current) {
        view = new EditorView({
          parent: editorRef.current,
          extensions: [basicSetup, LoroExtensions(doc)],
        })
      }

      socket = new WebSocket('ws://localhost:1234')

      socket.addEventListener('open', () => {
        socket.send(JSON.stringify({ type: 'join', room: documentId }))
      })

      socket.addEventListener('message', async (event) => {
        let text

        if (event.data instanceof Blob) {
          text = await event.data.text()
        } else if (typeof event.data === 'string') {
          text = event.data
        } else {
          text = new TextDecoder().decode(event.data)
        }

        let payload
        try {
          payload = JSON.parse(text)
        } catch (error) {
          return
        }

        if (payload?.type === 'notify' && payload?.room === documentId) {
          const notifyPayload = payload.payload || {}
          const eventName = notifyPayload.event

          if (eventName === 'commits-pushed' || eventName === 'branches-changed') {
            triggerRefresh()
            return
          }

          if (eventName === 'access-revoked') {
            const revokedUserId = notifyPayload.userId
            if (revokedUserId && currentUserId && revokedUserId === currentUserId) {
              window.alert('Your access to this document has been removed')
              navigate('/documents')
            }
            return
          }

          if (eventName === 'join-request-created' && documentInfo?.is_owner) {
            setJoinRequestsRefreshSignal((current) => current + 1)
          }

          return
        }

        if (payload?.type !== 'update' || payload?.room !== documentId) {
          return
        }

        const { data } = payload
        if (!data || !docRef.current) {
          return
        }

        const bytes = typeof data === 'string' ? base64ToUint8Array(data) : new Uint8Array(data)
        importingRemote = true
        try {
          docRef.current.import(bytes)
        } finally {
          importingRemote = false
        }
      })

      unsubscribe = doc.subscribe(() => {
        if (importingRemote || !socket || socket.readyState !== WebSocket.OPEN) {
          scheduleAutoCommit()
          return
        }

        const updateBytes = doc.export({ mode: 'update' })
        const payload = {
          type: 'update',
          room: documentId,
          data: uint8ArrayToBase64(updateBytes),
        }
        socket.send(JSON.stringify(payload))
        scheduleAutoCommit()
      })
    }

    async function loadDocument() {
      const documentLoaded = await fetchDocumentInfo()
      if (!documentLoaded || !active) {
        return
      }
      await fetchLatestCommit()
      init()
    }

    loadDocument()

    return () => {
      active = false
      unsubscribe?.()
      socket?.close()
      view?.destroy()
      docRef.current = null
      clearAutoCommitTimer()
    }
  }, [documentId, token])

  useEffect(() => {
    fetchLatestCommit()
  }, [documentId, token])

  const handleCommit = async () => {
    if (!commitMessage.trim()) {
      setStatusMessage('Please enter a commit message.')
      return
    }

    clearAutoCommitTimer()
    const success = await performCommit({ type: 'manual', message: commitMessage })
    if (success) {
      await fetchLatestCommit()
      setRefreshSignal((current) => current + 1)
      scheduleAutoCommit()
    }
  }

  const handleCheckoutCommit = async (commitId) => {
    const doc = docRef.current
    if (!doc) {
      setStatusMessage('Editor is not ready yet.')
      return
    }

    const confirmed = window.confirm(
      'Checkout this commit? This will reset the live document state for all connected users.'
    )
    if (!confirmed) {
      return
    }

    setStatusMessage('Checking out commit...')

    try {
      const response = await fetch(
        `http://localhost:1234/api/documents/${documentId}/commits/${commitId}/snapshot`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      )

      const data = await response.json()
      if (!response.ok) {
        setStatusMessage(data.error || 'Failed to load commit snapshot.')
        return
      }

      if (!data.snapshot) {
        setStatusMessage('Commit snapshot is empty.')
        return
      }

      const snapshotBytes = base64ToUint8Array(data.snapshot)
      doc.import(snapshotBytes)
      setStatusMessage('Checked out commit successfully.')
      setCurrentCommitId(commitId)
      clearAutoCommitTimer()
      scheduleAutoCommit()
    } catch (err) {
      setStatusMessage('Checkout failed: ' + err.message)
    }
  }

  const handleSelectForDiff = (commitId) => {
    setCompareSelection((current) => {
      if (current.includes(commitId)) {
        return current.filter((id) => id !== commitId)
      }
      if (current.length >= 2) {
        return [current[1], commitId]
      }
      return [...current, commitId]
    })
  }

  return (
    <div className="row gx-4">
      <div className="col-lg-8">
        <div className="d-flex justify-content-between align-items-start mb-3 gap-2">
          <ul className="nav nav-tabs mb-0">
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link ${activeTab === 'edit' ? 'active' : ''}`}
                onClick={() => setActiveTab('edit')}
              >
                Edit
              </button>
            </li>
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link ${activeTab === 'run' ? 'active' : ''}`}
                onClick={() => setActiveTab('run')}
              >
                Run
              </button>
            </li>
          </ul>
          {documentInfo && !documentInfo.is_owner && (
            <button
              type="button"
              className="btn btn-outline-danger"
              onClick={handleLeaveDocument}
            >
              Leave Document
            </button>
          )}
        </div>

        <div className="tab-content">
          <div className={`tab-pane fade ${activeTab === 'edit' ? 'show active' : ''}`}>
            <div className="mb-3">
              <BranchSelector
                currentCommitId={currentCommitId}
                refreshSignal={refreshSignal}
                onBranchChange={(b) => { setSelectedBranch(b); if (b?.head_commit_id) setCurrentCommitId(b.head_commit_id) }}
                onDataChanged={triggerRefresh}
              />
        </div>
        <div className="mb-3">
          <PendingCommits
            documentId={documentId}
            token={token}
            currentBranch={selectedBranch}
            refreshSignal={refreshSignal}
            onPush={async () => {
              await fetchLatestCommit()
              triggerRefresh()
            }}
            onDataChanged={triggerRefresh}
            PushModalComponent={PushModal}
          />
        </div>
        <div className="mb-3 d-flex gap-2 align-items-start">
          <input
            type="text"
            className="form-control"
            placeholder="Commit message"
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            disabled={committing}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleCommit}
            disabled={committing}
          >
            {committing ? 'Committing...' : 'Commit'}
          </button>
        </div>
        {statusMessage && (
          <div className="alert alert-info" role="status">
            {statusMessage}
          </div>
        )}
        <div ref={editorRef} style={{ minHeight: '240px' }} />
          </div>

          <div className={`tab-pane fade ${activeTab === 'run' ? 'show active' : ''}`}>
            <RunPanel
              documentId={documentId}
              getCode={() => docRef.current?.getText('codemirror').toString()}
            />
          </div>
        </div>
      </div>
      <div className="col-lg-4">
        <CommitHistory
          refreshSignal={refreshSignal}
          onCheckout={handleCheckoutCommit}
          onSelectForDiff={handleSelectForDiff}
          selectedForDiff={compareSelection}
        />
        <DiffView
          fromCommitId={compareSelection[0] || ''}
          toCommitId={compareSelection[1] || ''}
        />
        <div className="mt-3">
          <CommitGraph
            refreshSignal={refreshSignal}
            onNodeClick={(commitId) => {
              if (window.confirm('Load this commit into the editor? Any unpushed local changes will remain separate, but the live document will jump to this state.')) {
                handleCheckoutCommit(commitId)
              }
            }}
          />
        </div>
        {documentInfo?.is_owner && (
          <>
            <div className="card mt-4">
              <div className="card-body">
                <h5 className="card-title">Invite Code</h5>
                <p className="card-text mb-2">
                  Share this code with collaborators to let them request access.
                </p>
                <div className="d-flex flex-column gap-2">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <code className="badge bg-light text-dark border border-secondary rounded-pill text-monospace px-2 py-1">
                      {documentInfo.invite_code || 'No code generated'}
                    </code>
                    {documentInfo.code_expires_at && (
                      <span className="small text-secondary">
                        {new Date(documentInfo.code_expires_at).getTime() > now
                          ? `expires in ${Math.floor((new Date(documentInfo.code_expires_at).getTime() - now) / 60000)}:${String(
                              Math.floor(((new Date(documentInfo.code_expires_at).getTime() - now) / 1000) % 60)
                            ).padStart(2, '0')}`
                          : 'Code expired'}
                      </span>
                    )}
                  </div>
                  <div className="d-flex gap-2 flex-wrap">
                    <button
                      type="button"
                      className="btn btn-outline-secondary btn-sm"
                      onClick={handleCopyInviteCode}
                      disabled={!documentInfo.invite_code}
                    >
                      {copiedInvite ? 'Copied' : 'Copy code'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline-primary btn-sm"
                      onClick={handleRegenerateInviteCode}
                    >
                      Regenerate
                    </button>
                  </div>
                  {inviteError && <div className="alert alert-danger mb-0">{inviteError}</div>}
                </div>
              </div>
            </div>
            <div className="mt-4">
              <JoinRequestsPanel documentId={documentId} refreshSignal={joinRequestsRefreshSignal} />
            </div>
            <div className="mt-4">
              <CollaboratorsPanel documentId={documentId} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
