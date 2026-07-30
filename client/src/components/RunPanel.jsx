import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../AuthContext'

function normalizeRuntimes(payload) {
  if (Array.isArray(payload)) {
    return payload
      .filter((item) => item && typeof item.language === 'string')
      .map((item) => ({
        language: item.language,
        versions: Array.isArray(item.versions) ? item.versions : [],
      }))
  }

  if (payload && typeof payload === 'object') {
    return Object.entries(payload).map(([language, versions]) => ({
      language,
      versions: Array.isArray(versions) ? versions : [],
    }))
  }

  return []
}

function getSupportedRuntimeMeta(language) {
  if (typeof language !== 'string') return null

  const normalized = language.trim().toLowerCase()

  if (['java'].includes(normalized)) {
    return { key: 'java', label: 'Java' }
  }

  if (['python', 'python3', 'py'].includes(normalized)) {
    return { key: 'python', label: 'Python' }
  }

  if (['javascript', 'js', 'node', 'nodejs'].includes(normalized)) {
    return { key: 'javascript', label: 'JavaScript' }
  }

  if (['cpp', 'c++', 'cxx', 'cc'].includes(normalized)) {
    return { key: 'cpp', label: 'C++' }
  }

  if (['c', 'clang', 'gcc'].includes(normalized)) {
    return { key: 'c', label: 'C' }
  }

  if (['sql', 'mysql', 'postgres', 'postgresql', 'sqlite3'].includes(normalized)) {
    return { key: 'sql', label: 'SQL' }
  }

  return null
}

function filterSupportedRuntimes(runtimes) {
  return runtimes
    .map((runtime) => {
      const meta = getSupportedRuntimeMeta(runtime.language)
      if (!meta) return null

      return {
        ...runtime,
        displayLanguage: meta.label,
      }
    })
    .filter(Boolean)
}

export default function RunPanel({ getCode, documentId: propDocumentId }) {
  const { id: routeDocumentId } = useParams()
  const { token } = useAuth()
  const documentId = propDocumentId || routeDocumentId
  const [runtimes, setRuntimes] = useState([])
  const [selectedLanguage, setSelectedLanguage] = useState('')
  const [selectedVersion, setSelectedVersion] = useState('')
  const [loadingRuntimes, setLoadingRuntimes] = useState(true)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [stdout, setStdout] = useState('')
  const [stderr, setStderr] = useState('')
  const [exitCode, setExitCode] = useState(null)

  useEffect(() => {
    let ignore = false

    async function loadRuntimes() {
      setLoadingRuntimes(true)
      setError('')

      try {
        const response = await fetch(`http://localhost:1234/api/execute/runtimes`, {
          headers: { Authorization: `Bearer ${token}` },
        })

        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load runtimes')
        }

        const normalized = normalizeRuntimes(data)
        const supported = filterSupportedRuntimes(normalized)
        if (!ignore) {
          setRuntimes(supported)
          if (supported.length > 0) {
            const first = supported[0]
            const latestVersion = first.versions[first.versions.length - 1] || ''
            setSelectedLanguage(first.language)
            setSelectedVersion(latestVersion)
          }
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message)
        }
      } finally {
        if (!ignore) {
          setLoadingRuntimes(false)
        }
      }
    }

    loadRuntimes()

    return () => {
      ignore = true
    }
  }, [token, documentId])

  const selectedRuntime = useMemo(() => {
    return runtimes.find((runtime) => runtime.language === selectedLanguage) || null
  }, [runtimes, selectedLanguage])

  useEffect(() => {
    if (!selectedRuntime) return
    const latestVersion = selectedRuntime.versions[selectedRuntime.versions.length - 1] || ''
    if (!selectedVersion || !selectedRuntime.versions.includes(selectedVersion)) {
      setSelectedVersion(latestVersion)
    }
  }, [selectedRuntime, selectedVersion])

  const handleRun = async () => {
    const code = typeof getCode === 'function' ? getCode() : ''
    if (!code.trim()) {
      setError('The editor is empty. Paste some code first.')
      setStdout('')
      setStderr('')
      setExitCode(null)
      return
    }

    setRunning(true)
    setError('')
    setStdout('')
    setStderr('')
    setExitCode(null)

    try {
      const response = await fetch('http://localhost:1234/api/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          language: selectedLanguage,
          version: selectedVersion,
          code,
        }),
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || 'Execution failed')
      }

      setStdout(data.stdout || '')
      setStderr(data.stderr || '')
      setExitCode(data.code ?? 0)
    } catch (err) {
      setError(err.message)
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="card mt-3">
      <div className="card-body">
        <div className="d-flex align-items-center gap-2 flex-wrap mb-3">
          <label className="form-label mb-0">Language</label>
          <select
            className="form-select form-select-sm"
            style={{ maxWidth: '240px' }}
            value={selectedLanguage}
            onChange={(e) => setSelectedLanguage(e.target.value)}
            disabled={loadingRuntimes || runtimes.length === 0}
          >
            {runtimes.map((runtime) => (
              <option key={runtime.language} value={runtime.language}>
                {runtime.displayLanguage || runtime.language}
              </option>
            ))}
          </select>
          <select
            className="form-select form-select-sm"
            style={{ maxWidth: '180px' }}
            value={selectedVersion}
            onChange={(e) => setSelectedVersion(e.target.value)}
            disabled={loadingRuntimes || !selectedRuntime || selectedRuntime.versions.length === 0}
          >
            {selectedRuntime?.versions.map((version) => (
              <option key={version} value={version}>
                {version}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleRun} disabled={running || loadingRuntimes || !selectedLanguage}>
            {running ? 'Running...' : 'Run'}
          </button>
        </div>

        {loadingRuntimes && <div className="text-muted small">Loading runtimes...</div>}
        {error && <div className="alert alert-danger py-2">{error}</div>}

        <div className="mb-2">
          <div className="text-muted small mb-1">Output</div>
          <pre className="bg-dark text-light p-3 rounded" style={{ whiteSpace: 'pre-wrap', minHeight: '140px' }}>
            {stdout || '(no output)'}
          </pre>
        </div>

        {stderr ? <div className="text-danger small mb-2">{stderr}</div> : null}
        {exitCode !== null ? <div className="text-muted small">Exit code: {exitCode}</div> : null}
      </div>
    </div>
  )
}
