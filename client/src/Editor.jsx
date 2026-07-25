import { useEffect, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { LoroExtensions } from 'loro-codemirror'
import { basicSetup } from 'codemirror'
import { EditorView } from '@codemirror/view'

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

  useEffect(() => {
    if (!documentId) return

    let doc = null
    let view = null
    let socket = null
    let unsubscribe = null
    let importingRemote = false
    let active = true

    async function init() {
      const { LoroDoc } = await import('loro-crdt')
      if (!active) return

      doc = new LoroDoc()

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
        if (!data || !doc) {
          return
        }

        const bytes = typeof data === 'string' ? base64ToUint8Array(data) : new Uint8Array(data)
        importingRemote = true
        try {
          doc.import(bytes)
        } finally {
          importingRemote = false
        }
      })

      unsubscribe = doc.subscribe(() => {
        if (importingRemote || !socket || socket.readyState !== WebSocket.OPEN) {
          return
        }

        const updateBytes = doc.export({ mode: 'update' })
        const payload = {
          type: 'update',
          room: documentId,
          data: uint8ArrayToBase64(updateBytes),
        }
        socket.send(JSON.stringify(payload))
      })
    }

    init()

    return () => {
      active = false
      unsubscribe?.()
      socket?.close()
      view?.destroy()
    }
  }, [documentId])

  return <div ref={editorRef} style={{ minHeight: '240px' }} />
}
