import { useEffect, useState } from 'react'
import { useAuth } from '../AuthContext'
import { useParams } from 'react-router-dom'

export default function DiffView({ fromCommitId, toCommitId }) {
  const { id: documentId } = useParams()
  const { token } = useAuth()
  const [diff, setDiff] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!fromCommitId || !toCommitId) {
      setDiff([])
      setError('')
      return
    }

    async function fetchDiff() {
      setLoading(true)
      setError('')
      setDiff([])

      try {
        const response = await fetch(
          `http://localhost:1234/api/documents/${documentId}/commits/diff?from=${encodeURIComponent(
            fromCommitId
          )}&to=${encodeURIComponent(toCommitId)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        )

        const data = await response.json()
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load diff')
        }

        setDiff(data.diff || [])
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchDiff()
  }, [documentId, fromCommitId, toCommitId, token])

  if (!fromCommitId || !toCommitId) {
    return <div className="mt-3 text-muted">Select two commits to compare.</div>
  }

  if (loading) {
    return <div className="mt-3 text-muted">Loading diff...</div>
  }

  if (error) {
    return <div className="mt-3 alert alert-danger py-2">{error}</div>
  }

  return (
    <div className="mt-3">
      <div className="mb-2 fw-bold">Diff Preview</div>
      <div className="border rounded bg-light p-2" style={{ fontFamily: 'monospace', whiteSpace: 'pre-wrap' }}>
        {diff.length === 0 && <div className="text-muted">No changes between selected commits.</div>}
        {diff.map((part, index) => {
          const lines = part.value.split('\n')
          return lines.map((line, lineIndex) => {
            if (line === '' && lineIndex === lines.length - 1) {
              return null
            }
            const key = `${index}-${lineIndex}`
            if (part.added) {
              return (
                <div key={key} className="bg-success text-white rounded px-1">
                  + {line}
                </div>
              )
            }
            if (part.removed) {
              return (
                <div key={key} className="bg-danger text-white rounded px-1" style={{ textDecoration: 'line-through' }}>
                  - {line}
                </div>
              )
            }
            return (
              <div key={key} className="px-1 text-muted">
                  {line}
              </div>
            )
          })
        })}
      </div>
    </div>
  )
}
