package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"regexp"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func sockets(t *testing.T) func(string) *websocket.Conn {
	srv := httptest.NewServer(http.HandlerFunc(handleWebSocket))
	t.Cleanup(srv.Close)
	return func(query string) *websocket.Conn {
		t.Helper()
		c, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http")+"/ws?"+query, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		return c
	}
}
func readEvent(t *testing.T, c *websocket.Conn) map[string]any {
	t.Helper()
	c.SetReadDeadline(time.Now().Add(3 * time.Second))
	var v map[string]any
	if err := c.ReadJSON(&v); err != nil {
		t.Fatal(err)
	}
	return v
}
func expectEvent(t *testing.T, c *websocket.Conn, want string) {
	t.Helper()
	var expected map[string]any
	if err := json.Unmarshal([]byte(want), &expected); err != nil {
		t.Fatal(err)
	}
	if got := readEvent(t, c); !reflect.DeepEqual(got, expected) {
		t.Fatalf("got %v, want %s", got, want)
	}
}
func pairingURL(t *testing.T, c *websocket.Conn) string {
	v := readEvent(t, c)
	code, _ := v["code"].(string)
	if v["type"] != "session-created" || !regexp.MustCompile("^[0-9]{6}$").MatchString(code) {
		t.Fatal(v)
	}
	return "role=controller&code=" + code
}

const paired = `{"type":"paired","player":1}`
const connected = `{"type":"controller-connected","player":1}`
const invalid = `{"type":"error","reason":"invalid-code"}`

func TestPairingLifecycle(t *testing.T) {
	dial := sockets(t)
	a := dial("role=console")
	url := pairingURL(t, a)
	expectEvent(t, dial("role=controller&code=bad"), invalid)
	p := dial(url)
	expectEvent(t, p, paired)
	expectEvent(t, a, connected)

	p.Close()
	expectEvent(t, a, `{"type":"controller-disconnected","player":1}`)
	q := dial(url)
	expectEvent(t, q, paired)
	expectEvent(t, a, connected)
	a.Close()
	expectEvent(t, q, `{"type":"session-closed"}`)
	if _, _, err := q.ReadMessage(); err == nil {
		t.Fatal("controller still connected")
	}
	expectEvent(t, dial(url), invalid)
}

func TestIsolatedRouting(t *testing.T) {
	dial := sockets(t)
	a, b := dial("role=console"), dial("role=console")
	x, y := pairingURL(t, a), pairingURL(t, b)
	if x == y {
		t.Fatal("duplicate active code")
	}
	p, q := dial(x), dial(y)
	expectEvent(t, p, paired)
	expectEvent(t, q, paired)
	expectEvent(t, a, connected)
	expectEvent(t, b, connected)
	for _, typ := range []string{"input", "motion", "recenter-ir"} {
		msg := `{"type":"` + typ + `","buttons":["a"],"stickX":0.5,"ir":{"x":3},"player":`
		if err := p.WriteMessage(websocket.TextMessage, []byte(msg+"4}")); err != nil {
			t.Fatal(err)
		}
		expectEvent(t, a, msg+"1}")
		if err := q.WriteJSON(map[string]string{"type": "motion", "source": "b"}); err != nil {
			t.Fatal(err)
		}
		expectEvent(t, b, `{"type":"motion","source":"b","player":1}`)
	}
}

func TestCompetingControllers(t *testing.T) {
	dial := sockets(t)
	a := dial("role=console")
	url := pairingURL(t, a)
	var winners atomic.Int32
	t.Run("race", func(t *testing.T) {
		for range 8 {
			t.Run("pair", func(t *testing.T) {
				t.Parallel()
				v := readEvent(t, dial(url))
				if v["type"] == "paired" {
					winners.Add(1)
				} else if v["reason"] != "session-full" {
					t.Fatal(v)
				}
			})
		}
	})
	if winners.Load() != 4 {
		t.Fatal(winners.Load())
	}
}

func TestFourPlayers(t *testing.T) {
	dial := sockets(t)
	console := dial("role=console")
	url := pairingURL(t, console)
	var phones [4]*websocket.Conn
	pair := func(slot int) {
		t.Helper()
		phones[slot-1] = dial(url)
		expectEvent(t, phones[slot-1], fmt.Sprintf(`{"type":"paired","player":%d}`, slot))
		expectEvent(t, console, fmt.Sprintf(`{"type":"controller-connected","player":%d}`, slot))
	}
	for i := range phones {
		pair(i + 1)
	}
	expectEvent(t, dial(url), `{"type":"error","reason":"session-full"}`)
	phones[1].Close()
	expectEvent(t, console, `{"type":"controller-disconnected","player":2}`)
	pair(2)
	for i, phone := range phones {
		if err := phone.WriteJSON(map[string]any{"type": "motion", "player": 99}); err != nil {
			t.Fatal(err)
		}
		expectEvent(t, console, fmt.Sprintf(`{"type":"motion","player":%d}`, i+1))
	}
	console.Close()
	for _, phone := range phones {
		expectEvent(t, phone, `{"type":"session-closed"}`)
	}
}
