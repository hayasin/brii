package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestControllerDisconnect(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(handleWebSocket))
	defer server.Close()
	connect := func() *websocket.Conn {
		conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http")+"/ws", nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.Close() })
		return conn
	}
	browser := connect()
	phone := connect()
	expect := func(want string) {
		t.Helper()
		browser.SetReadDeadline(time.Now().Add(2 * time.Second))
		_, got, err := browser.ReadMessage()
		if err != nil || string(got) != want {
			t.Fatalf("expected %s, got %s (error %v)", want, got, err)
		}
	}
	const held = `{"type":"input","buttons":["a","b"]}`
	if err := phone.WriteMessage(websocket.TextMessage, []byte(held)); err != nil {
		t.Fatal(err)
	}
	expect(held)
	phone.Close()
	expect(`{"type":"controller-disconnected"}`)
}

func TestWebSocketOrigins(t *testing.T) {
	const frontend = "https://brii-brown.vercel.app"
	t.Setenv("FRONTEND_ORIGIN", frontend)
	for origin, want := range map[string]bool{
		"":                         true,
		"http://localhost:5173":    true,
		frontend:                   true,
		frontend + ".example.org":  false,
		"https://other.vercel.app": false,
	} {
		req := httptest.NewRequest(http.MethodGet, "/ws", nil)
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		if got := upgrader.CheckOrigin(req); got != want {
			t.Errorf("origin %q allowed = %v, want %v", origin, got, want)
		}
	}
}
