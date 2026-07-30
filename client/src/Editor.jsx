import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from './AuthContext'
import { LoroExtensions } from 'loro-codemirror'
import { basicSetup } from 'codemirror'
import { EditorView } from '@codemirror/view'
import CommitHistory from './components/CommitHistory'
import DiffView from './components/DiffView'
import BranchSelector from './components/BranchSelector'
import CommitGraph from './components/CommitGraph'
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
  const { token } = useAuth()

  const AUTO_COMMIT_ENABLED = false
  const AUTO_COMMIT_DELAY = 2 * 60 * 1000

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

  useEffect(() => {
    if (!documentId) return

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

    init()

    return () => {
      active = false
      unsubscribe?.()
      socket?.close()
      view?.destroy()
      docRef.current = null
      clearAutoCommitTimer()
    }
  }, [documentId])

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
        <div className="mb-3">
          <BranchSelector
            currentCommitId={currentCommitId}
            onBranchChange={(b) => { setSelectedBranch(b); if (b?.head_commit_id) setCurrentCommitId(b.head_commit_id) }}
            refreshSignal={refreshSignal}
            onForkPointChanged={() => setRefreshSignal((current) => current + 1)}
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
              setRefreshSignal((current) => current + 1)
            }}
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
        <RunPanel
          documentId={documentId}
          getCode={() => {
            const fallbackText = editorRef.current?.textContent || ''
            return docRef.current?.getText?.('codemirror')?.toString?.() || fallbackText
          }}
        />
      </div>
      <div className="col-lg-4">
        <CommitHistory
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
      </div>
    </div>
  )
}
