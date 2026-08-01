import { useMemo, useState } from 'react'
import { useAuth } from '../AuthContext'

const RUNTIME_OPTIONS = [
  { label: 'Python', language: 'python', version: '3.12.0' },
  { label: 'Java', language: 'java', version: '15.0.2' },
  { label: 'JavaScript', language: 'javascript', version: '20.11.1' },
  { label: 'C', language: 'c', version: '10.2.0' },
  { label: 'C++', language: 'c++', version: '10.2.0' },
  { label: 'SQL', language: 'sqlite3', version: '3.36.0' },
]

export default function RunPanel({ documentId, getCode }) {
  const { token } = useAuth()
  const [selectedLanguage, setSelectedLanguage] = useState(RUNTIME_OPTIONS[0].language)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [stdout, setStdout] = useState('')
  const [stderr, setStderr] = useState('')
  const [exitCode, setExitCode] = useState(null)

  const selectedRuntime = useMemo(
    () => RUNTIME_OPTIONS.find((runtime) => runtime.language === selectedLanguage) || RUNTIME_OPTIONS[0],
    [selectedLanguage]
  )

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
          version: selectedRuntime.version,
          code,
        }),
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || 'Execution failed')
      }

      setStdout(data.stdout || '')
      setStderr(data.stderr || '')
      setExitCode(data.exitCode ?? 0)
    } catch (err) {
      setError(err.message || 'Execution failed')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="card mt-3" data-document-id={documentId || ''}>
      <div className="card-body">
        <div className="d-flex align-items-center gap-2 flex-wrap mb-3">
          <label className="form-label mb-0">Language</label>
          <select
            className="form-select form-select-sm"
            style={{ maxWidth: '240px' }}
            value={selectedLanguage}
            onChange={(e) => setSelectedLanguage(e.target.value)}
            disabled={running}
          >
            {RUNTIME_OPTIONS.map((runtime) => (
              <option key={runtime.language} value={runtime.language}>
                {runtime.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-primary btn-sm d-inline-flex align-items-center gap-2" onClick={handleRun} disabled={running || !selectedLanguage}>
            {running ? (
              <>
                <span className="spinner-border spinner-border-sm" aria-hidden="true" />
                Running...
              </>
            ) : (
              'Run'
            )}
          </button>
        </div>

        {error && <div className="alert alert-danger py-2 mb-3">{error}</div>}

        <div className="mb-2">
          <div className="text-muted small mb-1">Output</div>
          <pre
            className="bg-dark text-light p-3 rounded overflow-auto"
            style={{ whiteSpace: 'pre-wrap', minHeight: '140px', maxHeight: '320px' }}
          >
            {stdout || '(no output)'}
          </pre>
        </div>

        {stderr ? <div className="text-danger small mb-2">{stderr}</div> : null}
        {exitCode !== null ? (
          <div className="mt-2">
            <span className={`badge ${exitCode === 0 ? 'bg-success' : 'bg-danger'}`}>
              Exit code: {exitCode}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
