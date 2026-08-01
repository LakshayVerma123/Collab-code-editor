let wss = null

function setWebSocketServer(server) {
  wss = server
}

function broadcastToRoom(room, payload) {
  if (!wss) {
    return
  }

  const message = JSON.stringify({ type: 'notify', room, payload })

  for (const client of wss.clients) {
    if (client.readyState === client.OPEN && client.room === room) {
      client.send(message)
    }
  }
}

module.exports = {
  setWebSocketServer,
  broadcastToRoom,
}
