package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// 1. WebSocket configuration
var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")

		log.Println("Connection origin:", origin)

		return origin == "http://localhost:5173" ||
			origin == "" ||
			origin == os.Getenv("FRONTEND_ORIGIN")
	},
}

// Temporary local-development compatibility for roleless clients only.
var clients = make(map[*websocket.Conn]bool) // store every WebSocket connection
var clientsMu sync.Mutex                     // mutex that prevents multiple handlers from accessing or modifying the clients map concurrently
var activeController *websocket.Conn

func broadcast(sender *websocket.Conn, messageType int, message []byte) {
	var event struct {
		Type    string
		Buttons []string
	}
	isInput := messageType == websocket.TextMessage &&
		json.Unmarshal(message, &event) == nil && event.Type == "input" && event.Buttons != nil

	clientsMu.Lock()
	defer clientsMu.Unlock()

	// The first Wii Remote uses the latest full button snapshot.
	if isInput {
		activeController = sender
	}
	broadcastLocked(sender, messageType, message)
}

func broadcastLocked(sender *websocket.Conn, messageType int, message []byte) {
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

	defer conn.Close()
	conn.SetReadLimit(1 << 20)
	done := make(chan struct{})
	defer close(done)
	go heartbeat(conn, done)
	conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	conn.SetPongHandler(func(string) error {
		return conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	})

	query := r.URL.Query()
	if query.Has("role") || query.Has("code") {
		switch query.Get("role") {
		case "console":
			sessions.console(conn)
		case "controller":
			sessions.controller(conn, query.Get("code"))
		default:
			reject(conn, "invalid-role")
		}
		return
	}
	handleLegacy(conn)
}

func handleLegacy(conn *websocket.Conn) {
	clientsMu.Lock()
	clients[conn] = true
	clientsMu.Unlock()

	log.Println("Client connected")

	// Remove client when disconnected
	defer func() {
		clientsMu.Lock()
		delete(clients, conn)
		if activeController == conn {
			activeController = nil
			broadcastLocked(conn, websocket.TextMessage, []byte(`{"type":"controller-disconnected"}`))
		}
		clientsMu.Unlock()

		log.Println("Client disconnected")
	}()

	for {
		messageType, message, err := conn.ReadMessage()

		if err != nil {
			break
		}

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
