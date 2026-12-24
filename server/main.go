package main

import (
    "fmt"
    "log"
    "net/http"
    "sync"

    "github.com/gorilla/websocket"
    "time"
)

// 1. WebSocket configuration
var upgrader = websocket.Upgrader{
    CheckOrigin: func(r *http.Request) bool {
        origin := r.Header.Get("Origin")

        log.Println("Connection origin:", origin)

        return origin == "http://localhost:5173" ||
            origin == ""
    },
}

var clients = make(map[*websocket.Conn]bool) // store every WebSocket connection
var clientsMu sync.Mutex // mutex that prevents multiple handlers from accessing or modifying the clients map concurrently

func broadcast(sender *websocket.Conn, messageType int, message []byte) {
    clientsMu.Lock()
    defer clientsMu.Unlock()

    for client := range clients {
        if client == sender {
            continue
        }

        client.SetWriteDeadline(time.Now().Add(2 * time.Second))

        err := client.WriteMessage(messageType, message)

        if err != nil {
            client.Close()
            delete(clients, client)
        }
    }
}

// 2. WebSocket handler
func handleWebSocket(w http.ResponseWriter, r *http.Request) {
    conn, err := upgrader.Upgrade(w, r, nil)

    if err != nil {
        log.Println(err)
        return
    }

    // Register client
    clientsMu.Lock()
    clients[conn] = true
    clientsMu.Unlock()

    log.Println("Client connected")

    // Remove client when disconnected
    defer func() {
        clientsMu.Lock()
        delete(clients, conn)
        clientsMu.Unlock()

        conn.Close()
        log.Println("Client disconnected")
    }()

    for {
        messageType, message, err := conn.ReadMessage()

        if err != nil {
            break
        }

        log.Println("Received:", string(message))

        broadcast(conn, messageType, message)
    }
}


// 3. Register endpoints and start server
func main() {
    http.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
        fmt.Fprint(w, "Server is healthy")
    })

    http.HandleFunc("/ws", handleWebSocket)

    log.Println("Listening on :8081")
    log.Fatal(http.ListenAndServe(":8081", nil))
}