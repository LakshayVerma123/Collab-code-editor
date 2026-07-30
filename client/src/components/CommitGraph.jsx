import { useEffect, useMemo, useState, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import ReactFlow, { Background, Controls, Position, ReactFlowProvider, useReactFlow } from 'reactflow'
import 'reactflow/dist/style.css'
import { useAuth } from '../AuthContext'

const laneWidth = 130
const lanePadding = 10
const nodeWidth = 90
const nodeHeight = 90
const timeStep = 100
const defaultGraphLimit = 30

export default function CommitGraph({ onNodeClick, refreshSignal = 0 }) {
  const { id: documentId } = useParams()
  const { token } = useAuth()
  const [branches, setBranches] = useState([])
  const [commits, setCommits] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [collapsed, setCollapsed] = useState(false)


  useEffect(() => {
    if (!documentId) return

    async function fetchGraph() {
      setLoading(true)
      setError('')
      try {
        const response = await fetch(
          `http://localhost:1234/api/documents/${documentId}/graph?limit=${defaultGraphLimit}&offset=0`,
          { headers: { Authorization: `Bearer ${token}` } }
        )
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Failed to fetch commit graph')
        setBranches(data.branches || [])
        setCommits(data.commits || [])
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchGraph()
  }, [documentId, token, refreshSignal])

  const { nodes, edges } = useMemo(() => {
    if (branches.length === 0 || commits.length === 0) {
      return { nodes: [], edges: [] }
    }

    // main is always lane 0 (center column), other branches get lanes 1, 2, 3...
    // laid out alternating right/left of main so they visually fan outward
    const orderedBranches = [
      ...branches.filter((b) => b.name === 'main'),
      ...branches.filter((b) => b.name !== 'main'),
    ]

    const laneOffsetById = {}
    let sideCounter = 0
    orderedBranches.forEach((branch) => {
      if (branch.name === 'main') {
        laneOffsetById[branch.id] = 0
      } else {
        sideCounter += 1
        const direction = sideCounter % 2 === 1 ? 1 : -1
        const magnitude = Math.ceil(sideCounter / 2)
        laneOffsetById[branch.id] = direction * magnitude
      }
    })

    // Global chronological index across ALL commits, used for y-position (time flows down)
    const globallySorted = [...commits].sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id.localeCompare(b.id)
    )
    const globalIndexById = {}
    globallySorted.forEach((c, i) => { globalIndexById[c.id] = i })

    const commitsByBranch = {}
    commits.forEach((c) => {
      if (!c.branch_id) return
      if (!commitsByBranch[c.branch_id]) commitsByBranch[c.branch_id] = []
      commitsByBranch[c.branch_id].push(c)
    })
    Object.values(commitsByBranch).forEach((arr) =>
      arr.sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id.localeCompare(b.id))
    )

    const nodes = []
    const edges = []

    orderedBranches.forEach((branch) => {
      const sortedBranchCommits = commitsByBranch[branch.id] || []
      const lane = laneOffsetById[branch.id]
      const x = lane * laneWidth + 400 // center offset so negative lanes stay on-screen

      sortedBranchCommits.forEach((commit) => {
        const y = globalIndexById[commit.id] * timeStep + lanePadding

        nodes.push({
          id: commit.id,
          position: { x, y },
          sourcePosition: Position.Bottom,
          targetPosition: Position.Top,
          data: {
            label: (
              <div style={{
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                height: '100%',
                textAlign: 'center',
              }}>
                <div style={{
                  fontSize: 12,
                  fontWeight: 700,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                }}>
                  {commit.message || commit.id.slice(0, 8)}
                </div>
                <div style={{ fontSize: 9, color: '#868e96', marginTop: 6 }}>
                  {new Date(commit.created_at).toLocaleDateString()}
                </div>
              </div>
            ),
          },
          style: {
            width: nodeWidth,
            height: nodeHeight,
            borderRadius: 14,
            border: branch.name === 'main' ? '2px solid #0d6efd' : '1px solid #adb5bd',
            background: '#ffffff',
            boxShadow: '0 1px 8px rgba(0,0,0,0.08)',
            padding: 0,
          },
        })

        if (commit.parent_commit_id) {
          const parent = sortedBranchCommits.find((c) => c.id === commit.parent_commit_id)
          if (parent) {
            edges.push({
              id: `edge-parent-${commit.id}`,
              source: parent.id,
              target: commit.id,
              sourceHandle: null,
              type: 'straight',
              style: { stroke: '#6c757d', strokeWidth: 2 },
              markerEnd: { type: 'arrowclosed', color: '#6c757d' },
            })
          }
        }
      })

      if (branch.name !== 'main' && branch.forked_from_commit_id && sortedBranchCommits.length > 0) {
        edges.push({
          id: `edge-fork-${branch.id}`,
          source: branch.forked_from_commit_id,
          target: sortedBranchCommits[0].id,
          type: 'smoothstep',
          style: { stroke: '#0d6efd', strokeWidth: 2, strokeDasharray: '5 5' },
          markerEnd: { type: 'arrowclosed', color: '#0d6efd' },
          label: `from ${orderedBranches.find((b) => b.id === branch.id)?.name ? 'main' : ''}`,
          zIndex: 1000,
        })
      }
    })

    return { nodes, edges }
  }, [branches, commits])

  if (loading) return <div className="text-muted">Loading commit graph...</div>
  if (error) return <div className="text-danger">{error}</div>
  if (nodes.length === 0) return <div className="text-muted">No commits to display.</div>

  const branchLabels = [...branches].sort((a, b) => {
    if (a.name === 'main') return -1
    if (b.name === 'main') return 1
    return a.name.localeCompare(b.name)
  })

  return (
    <div style={{ width: '100%', border: '1px solid #dee2e6', borderRadius: 10, overflow: 'hidden' }}>
      <div style={{
        padding: '12px 16px',
        background: '#f8f9fa',
        borderBottom: '1px solid #e9ecef',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
      }}>
        <div>
          {branchLabels.map((b) => (
            <span
              key={b.id}
              style={{
                marginRight: 12,
                color: b.name === 'main' ? '#0d6efd' : '#495057',
                fontWeight: b.name === 'main' ? 700 : 500,
              }}
            >
              {b.name}
            </span>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => setCollapsed((c) => !c)}
        >
          {collapsed ? 'Expand' : 'Minimize'}
        </button>
      </div>
      {!collapsed && (
        <div style={{ width: '100%', aspectRatio: '1 / 1', maxHeight: '800px' }}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            fitView
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={true}
            onNodeClick={(_, node) => onNodeClick?.(node.id)}
            style={{ width: '100%', height: '100%' }}
          >
            <Background gap={20} />
            <Controls showInteractive={false} showZoom={true} showFitView={true} />
          </ReactFlow>
        </div>
      )}
    </div>
  )
}