const WebSocket = require('ws')
const http = require('http')
const app = require('./app')
const websocket = require('./websocket')

const port = process.env.PORT || 1234

const server = http.createServer(app)
const wss = new WebSocket.Server({ server })
websocket.setWebSocketServer(wss)

wss.on('connection', (ws) => {
  ws.room = null

  ws.on('message', (message) => {
    let payload

    try {
      const text = typeof message === 'string' ? message : message.toString()
      payload = JSON.parse(text)
    } catch (error) {
      return
    }

    if (!payload || typeof payload !== 'object') {
      return
    }

    const { type, room } = payload

    if (typeof room !== 'string') {
      return
    }

    if (type === 'join') {
      ws.room = room
      return // join messages are never relayed
    }

    if (type === 'update' || type === 'notify') {
      if (ws.room !== room) {
        return // ignore messages for a room this client hasn't joined
      }

      for (const client of wss.clients) {
        if (client !== ws && client.readyState === WebSocket.OPEN && client.room === room) {
          client.send(message)
        }
      }
    }
  })

  ws.on('close', () => {
    ws.room = null
  })
})

server.listen(port, () => {
  console.log(`Server listening on port ${port}`)
})