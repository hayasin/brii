package main

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"math/big"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const enabledPlayers = 1

type Session struct {
	code    string
	console *websocket.Conn
	// Serialize slot changes and data writes to preserve lifecycle ordering.
	mu          sync.Mutex
	closed      bool
	controllers [4]*websocket.Conn
}

type registry struct {
	mu     sync.Mutex
	active map[string]*Session
}

var sessions = registry{active: make(map[string]*Session)}

func (r *registry) create(c *websocket.Conn) *Session {
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	for i := 0; i < 1000000; i++ {
		code := fmt.Sprintf("%06d", (int(n.Int64())+i)%1000000)
		if r.active[code] == nil {
			s := &Session{code: code, console: c}
			s.mu.Lock() // Gate pairing until session-created is written.
			r.active[code] = s
			return s
		}
	}
	return nil
}

func send(c *websocket.Conn, value any) bool {
	c.SetWriteDeadline(time.Now().Add(2 * time.Second))
	if c.WriteJSON(value) != nil {
		c.Close()
		return false
	}
	return true
}

func reject(c *websocket.Conn, reason string) {
	send(c, map[string]string{"type": "error", "reason": reason})
}

func heartbeat(c *websocket.Conn, done <-chan struct{}) {
	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-done:
			return
		case <-ticker.C:
		}
		// Gorilla permits control frames concurrently with data writes.
		if c.WriteControl(websocket.PingMessage, nil, time.Now().Add(2*time.Second)) != nil {
			c.Close()
			return
		}
	}
}

func (r *registry) console(c *websocket.Conn) {
	s := r.create(c)
	if s == nil {
		reject(c, "session-unavailable")
		return
	}
	ok := send(c, map[string]string{"type": "session-created", "code": s.code})
	s.mu.Unlock()
	for ok {
		if _, _, err := c.ReadMessage(); err != nil {
			break
		}
	}
	r.mu.Lock()
	delete(r.active, s.code)
	r.mu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
	for i, p := range s.controllers {
		if p != nil {
			send(p, map[string]string{"type": "session-closed"})
			p.Close()
			s.controllers[i] = nil
		}
	}
}

func (s *Session) pair(c *websocket.Conn) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		reject(c, "invalid-code")
		return 0
	}
	for i, p := range s.controllers[:enabledPlayers] {
		if p != nil {
			continue
		}
		player := i + 1
		if !send(c, map[string]any{"type": "paired", "player": player}) ||
			!send(s.console, map[string]any{"type": "controller-connected", "player": player}) {
			return 0
		}
		s.controllers[i] = c
		return player
	}
	reject(c, "session-full")
	return 0
}

func (r *registry) controller(c *websocket.Conn, code string) {
	r.mu.Lock()
	s := r.active[code]
	r.mu.Unlock()
	if s == nil {
		reject(c, "invalid-code")
		return
	}
	player := s.pair(c)
	if player == 0 {
		return
	}
	defer func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.controllers[player-1] == c {
			s.controllers[player-1] = nil
			send(s.console, map[string]any{"type": "controller-disconnected", "player": player})
		}
	}()
	for {
		kind, data, err := c.ReadMessage()
		if err != nil {
			return
		}
		var event map[string]json.RawMessage
		if kind != websocket.TextMessage || json.Unmarshal(data, &event) != nil {
			continue
		}
		var typ string
		if json.Unmarshal(event["type"], &typ) != nil {
			continue
		}
		switch typ {
		case "input", "motion", "recenter-ir", "ir", "joystick", "button":
		default:
			continue
		}
		for key := range event {
			if strings.EqualFold(key, "player") {
				delete(event, key)
			}
		}
		event["player"], _ = json.Marshal(player)
		s.mu.Lock()
		ok := !s.closed && send(s.console, event)
		s.mu.Unlock()
		if !ok {
			return
		}
	}
}
