// Chitti Agent — the desktop half of Chitti Remote.
//
// It shows the screen to the Chitti dashboard and carries the operator's mouse and keyboard back
// into Windows. Nothing third-party is involved: the same Chitti server that runs the dashboard is
// the only thing this talks to, and the session dies when the window closes.
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"image"
	"image/jpeg"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const agentVersion = "1.0.1"

type pairResponse struct {
	OK       bool   `json:"ok"`
	AgentKey string `json:"agentKey"`
	FPS      int    `json:"fps"`
	MaxWidth int    `json:"maxWidth"`
	Error    string `json:"error"`
}

type frameResponse struct {
	OK    bool           `json:"ok"`
	Stop  bool           `json:"stop"`
	Error string         `json:"error"`
	Input []inputCommand `json:"input"`
}

type inputCommand struct {
	Type   string `json:"type"`
	X      float64
	Y      float64
	Button string
	Dy     int32 `json:"dy"`
	VK     uint16 `json:"vk"`
	Down   bool   `json:"down"`
}

var (
	server    = flag.String("server", "https://chitti.ranstechdigital.com", "Chitti server address")
	code      = flag.String("code", "", "six-digit code shown in the dashboard")
	quality   = flag.Int("quality", 55, "JPEG quality (30-80)")
	maxWidth  = flag.Int("max-width", 1440, "largest picture width sent to the dashboard")
	frames    = flag.Int("fps", 8, "frames per second")
	mu        sync.Mutex
	busySend = false
	httpc    = &http.Client{Timeout: 20 * time.Second}
)

func logf(format string, args ...any) {
	fmt.Printf("%s  %s\n", time.Now().Format("15:04:05"), fmt.Sprintf(format, args...))
}

func main() {
	flag.Parse()
	runtime.LockOSThread()
	enableHighDpi()

	fmt.Println()
	fmt.Println("  Chitti Agent " + agentVersion + " — remote control from your dashboard")
	fmt.Println("  ------------------------------------------------")
	fmt.Printf("  Server: %s\n\n", *server)

	// Prove the screen can actually be read before spending a pairing code on it: a machine that
	// refuses capture would otherwise look connected in the dashboard and just stay black forever.
	if _, _, _, err := grabScreen(); err != nil {
		logf("✗ Chitti cannot read this screen: %v", err)
		fmt.Println()
		fmt.Println("  The dashboard would show a black screen, so the session is not starting.")
		fmt.Println("  Try this, then run the file again:")
		fmt.Println("    • run it as your normal user, not through another remote-control tool")
		fmt.Println("    • close anything else that is recording or sharing the screen")
		fmt.Println("    • if it keeps failing, your antivirus may be blocking screen capture")
		waitForEnter()
		os.Exit(1)
	}
	logf("✓ Screen capture works")

	c := strings.TrimSpace(*code)
	for len(digitsOnly(c)) != 6 {
		fmt.Print("  Type the 6-digit code shown in Chitti: ")
		var line string
		fmt.Scanln(&line)
		c = strings.TrimSpace(line)
	}

	key, err := pair(strings.TrimRight(*server, "/"), c)
	if err != nil {
		logf("✗ %v", err)
		waitForEnter()
		os.Exit(1)
	}
	logf("✓ Paired. Keep this window open — closing it ends the session.")

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-stop
		fmt.Println("\n  Closing…")
		endSession(key)
		os.Exit(0)
	}()

	interval := time.Second / time.Duration(max(1, *frames))
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	failures := 0
	for range ticker.C {
		if busySend {
			continue
		}
		busySend = true
		ended, err := publishFrame(key)
		busySend = false
		if ended {
			logf("■ The session was closed in Chitti. Goodbye.")
			waitForEnter()
			return
		}
		if err != nil {
			failures++
			if failures == 3 {
				logf("… trouble: %v — still trying", err)
				reportNotice(key, err.Error())
			}
			if failures > 0 && failures%30 == 0 {
				logf("… still trying to reach %s", *server)
			}
			time.Sleep(time.Second)
			continue
		}
		if failures > 0 {
			logf("✓ Back online")
			failures = 0
			reportNotice(key, "")
		}
	}
}

func pair(base, c string) (string, error) {
	body, _ := json.Marshal(map[string]string{"code": c, "machine": machineName(), "os": osName()})
	resp, err := httpc.Post(base+"/api/remote/pair", "application/json", bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("cannot reach %s: %w", base, err)
	}
	defer resp.Body.Close()
	var out pairResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return "", fmt.Errorf("unexpected answer from the server (HTTP %d)", resp.StatusCode)
	}
	if !out.OK {
		if out.Error == "" {
			out.Error = "the code was refused"
		}
		return "", fmt.Errorf("%s", out.Error)
	}
	if out.FPS > 0 {
		*frames = out.FPS
	}
	if out.MaxWidth > 0 {
		*maxWidth = out.MaxWidth
	}
	return out.AgentKey, nil
}

func publishFrame(key string) (ended bool, err error) {
	img, w, h, err := grabScreen()
	if err != nil {
		return false, err
	}
	pic := downscale(img, *maxWidth)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, pic, &jpeg.Options{Quality: *quality}); err != nil {
		return false, err
	}
	req, err := http.NewRequest("POST", strings.TrimRight(*server, "/")+"/api/remote/frame", bytes.NewReader(buf.Bytes()))
	if err != nil {
		return false, err
	}
	req.Header.Set("Content-Type", "image/jpeg")
	req.Header.Set("x-chitti-agent", key)
	req.Header.Set("x-chitti-width", strconv.Itoa(w))
	req.Header.Set("x-chitti-height", strconv.Itoa(h))

	resp, err := httpc.Do(req)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 410 {
		return true, nil
	}
	if resp.StatusCode != 200 {
		var body frameResponse
		_ = json.NewDecoder(resp.Body).Decode(&body)
		if body.Error != "" {
			return false, fmt.Errorf("server said %d (%s)", resp.StatusCode, body.Error)
		}
		return false, fmt.Errorf("server said %d", resp.StatusCode)
	}
	var out frameResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return false, nil
	}
	if out.Stop {
		return true, nil
	}
	mu.Lock()
	for _, cmd := range out.Input {
		applyInput(cmd, w, h)
	}
	mu.Unlock()
	return false, nil
}

// endSession tells Chitti the window is closing, so the dashboard flips to "session closed" at once
// instead of waiting for the session to go cold.
func endSession(key string) {
	body, _ := json.Marshal(map[string]string{"agentKey": key})
	req, err := http.NewRequest("POST", strings.TrimRight(*server, "/")+"/api/remote/end", bytes.NewReader(body))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := httpc.Do(req)
	if err == nil {
		resp.Body.Close()
	}
}

// reportNotice puts a plain-language reason in front of the operator when this PC cannot do its
// part — a black screen with no explanation is the worst possible outcome.
func reportNotice(key, message string) {
	if key == "" {
		return
	}
	body, _ := json.Marshal(map[string]string{"agentKey": key, "message": message})
	req, err := http.NewRequest("POST", strings.TrimRight(*server, "/")+"/api/remote/notice", bytes.NewReader(body))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := httpc.Do(req)
	if err == nil {
		resp.Body.Close()
	}
}

func downscale(src image.Image, maxW int) image.Image {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if maxW <= 0 || w <= maxW {
		return src
	}
	nh := int(float64(h) * float64(maxW) / float64(w))
	dst := image.NewRGBA(image.Rect(0, 0, maxW, nh))
	sx := float64(w) / float64(maxW)
	sy := float64(h) / float64(nh)
	for y := 0; y < nh; y++ {
		syr := int(float64(y) * sy)
		for x := 0; x < maxW; x++ {
			sxr := int(float64(x) * sx)
			r, g, bl, a := src.At(b.Min.X+sxr, b.Min.Y+syr).RGBA()
			i := dst.PixOffset(x, y)
			dst.Pix[i+0] = uint8(r >> 8)
			dst.Pix[i+1] = uint8(g >> 8)
			dst.Pix[i+2] = uint8(bl >> 8)
			dst.Pix[i+3] = uint8(a >> 8)
		}
	}
	return dst
}

func digitsOnly(s string) string {
	out := make([]rune, 0, len(s))
	for _, r := range s {
		if r >= '0' && r <= '9' {
			out = append(out, r)
		}
	}
	return string(out)
}

func waitForEnter() {
	fmt.Print("\n  Press Enter to close…")
	fmt.Scanln()
}
