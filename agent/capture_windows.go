//go:build windows

package main

import (
	"fmt"
	"image"
	"syscall"
	"unsafe"
)

var (
	user32 = syscall.NewLazyDLL("user32.dll")
	gdi32  = syscall.NewLazyDLL("gdi32.dll")

	pGetSystemMetrics        = user32.NewProc("GetSystemMetrics")
	pSendInput               = user32.NewProc("SendInput")
	pGetDC                   = user32.NewProc("GetDC")
	pReleaseDC               = user32.NewProc("ReleaseDC")
	pCreateDCW               = gdi32.NewProc("CreateDCW")
	pCreateCompatibleDC      = gdi32.NewProc("CreateCompatibleDC")
	pCreateCompatibleBitmap  = gdi32.NewProc("CreateCompatibleBitmap")
	pSelectObject            = gdi32.NewProc("SelectObject")
	pBitBlt                  = gdi32.NewProc("BitBlt")
	pGetDIBits               = gdi32.NewProc("GetDIBits")
	pDeleteObject            = gdi32.NewProc("DeleteObject")
	pDeleteDC                = gdi32.NewProc("DeleteDC")
	pSetProcessDpiAwarenessContext = user32.NewProc("SetProcessDpiAwarenessContext")
	pSetProcessDPIAware      = user32.NewProc("SetProcessDPIAware")
)

const (
	smXVirtualScreen = 76
	smYVirtualScreen = 77
	smCVirtualScreen = 78
	smCYVirtualScreen = 79

	srccopy        = 0x00CC0020
	dibRGBColors   = 0
)

type bitmapInfoHeader struct {
	Size          uint32
	Width         int32
	Height        int32
	Planes        uint16
	BitCount      uint16
	Compression   uint32
	SizeImage     uint32
	XPelsPerMeter int32
	YPelsPerMeter int32
	ClrUsed       uint32
	ClrImportant  uint32
}

type bitmapInfo struct {
	Header bitmapInfoHeader
	Colors [1]uint32
}

// grabScreen copies the whole virtual desktop (every monitor) into an RGBA image.
func grabScreen() (image.Image, int, int, error) {
	vx := metric(smXVirtualScreen)
	vy := metric(smYVirtualScreen)
	w := metric(smCVirtualScreen)
	h := metric(smCYVirtualScreen)
	if w <= 0 || h <= 0 {
		return nil, 0, 0, fmt.Errorf("Windows would not report a screen size")
	}

	name, _ := syscall.UTF16PtrFromString("DISPLAY")
	screenDC, _, _ := pCreateDCW.Call(uintptr(unsafe.Pointer(name)), 0, 0, 0)
	if screenDC == 0 {
		return nil, 0, 0, fmt.Errorf("Windows would not open the display (another screen-recording tool holding it can cause this)")
	}
	defer pDeleteDC.Call(screenDC)

	memDC, _, _ := pCreateCompatibleDC.Call(screenDC)
	if memDC == 0 {
		return nil, 0, 0, fmt.Errorf("Windows would not create a capture surface")
	}
	defer pDeleteDC.Call(memDC)

	bitmap, _, _ := pCreateCompatibleBitmap.Call(screenDC, uintptr(w), uintptr(h))
	if bitmap == 0 {
		return nil, 0, 0, fmt.Errorf("Windows would not create a capture bitmap")
	}
	defer pDeleteObject.Call(bitmap)

	old, _, _ := pSelectObject.Call(memDC, bitmap)

	ok, _, _ := pBitBlt.Call(memDC, 0, 0, uintptr(w), uintptr(h), screenDC, uintptr(int32(vx)), uintptr(int32(vy)), srccopy)
	if ok == 0 {
		pSelectObject.Call(memDC, old)
		return nil, 0, 0, fmt.Errorf("Windows refused to copy the screen (a locked or secure desktop does this)")
	}

	// GetDIBits refuses to read a bitmap that is still selected into a device context, which is why
	// the picture has to come back out of the DC before its pixels can be read. Getting this order
	// wrong makes every frame fail while the agent still looks connected.
	pSelectObject.Call(memDC, old)

	info := bitmapInfo{}
	info.Header.Size = uint32(unsafe.Sizeof(info.Header))
	info.Header.Width = int32(w)
	info.Header.Height = int32(-h) // top-down rows
	info.Header.Planes = 1
	info.Header.BitCount = 32
	info.Header.Compression = 0
	info.Header.SizeImage = uint32(w * h * 4)

	buf := captureBuffer(w * h * 4)
	lines, _, _ := pGetDIBits.Call(
		memDC, bitmap, 0, uintptr(h),
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(unsafe.Pointer(&info)),
		dibRGBColors,
	)
	if lines == 0 {
		return nil, 0, 0, fmt.Errorf("Windows would not hand over the screen pixels")
	}

	img := captureImage(w, h)
	// Windows hands back BGRA; Go wants RGBA.
	for i := 0; i < len(buf); i += 4 {
		img.Pix[i+0] = buf[i+2]
		img.Pix[i+1] = buf[i+1]
		img.Pix[i+2] = buf[i+0]
		img.Pix[i+3] = 0xFF
	}
	return img, w, h, nil
}

// At eight frames a second a fresh 33 MB buffer per frame would keep the garbage collector busy on
// a big desktop, so the two large allocations are kept and reused while the screen size holds.
var (
	captureBuf []byte
	captureImg *image.RGBA
)

func captureBuffer(size int) []byte {
	if len(captureBuf) != size {
		captureBuf = make([]byte, size)
	}
	return captureBuf
}

func captureImage(w, h int) *image.RGBA {
	if captureImg == nil || captureImg.Bounds().Dx() != w || captureImg.Bounds().Dy() != h {
		captureImg = image.NewRGBA(image.Rect(0, 0, w, h))
	}
	return captureImg
}

// enableHighDpi lets Windows draw the capture at the monitor's real resolution instead of the
// shrunken, blurry version a DPI-unaware program is handed.
func enableHighDpi() {
	const perMonitorAwareV2 = ^uintptr(3) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 (-4)
	if r, _, _ := pSetProcessDpiAwarenessContext.Call(perMonitorAwareV2); r != 0 {
		return
	}
	pSetProcessDPIAware.Call()
}

func metric(index int) int {
	v, _, _ := pGetSystemMetrics.Call(uintptr(index))
	return int(int32(v))
}

const (
	inputMouse    = 0
	inputKeyboard = 1

	mouseMove       = 0x0001
	mouseLeftDown   = 0x0002
	mouseLeftUp     = 0x0004
	mouseRightDown  = 0x0008
	mouseRightUp    = 0x0010
	mouseMiddleDown = 0x0020
	mouseMiddleUp   = 0x0040
	mouseWheel      = 0x0800
	mouseAbsolute   = 0x8000
	mouseVirtual    = 0x4000

	keyUp = 0x0002
)

type mouseInput struct {
	Dx, Dy    int32
	MouseData uint32
	Flags     uint32
	Time      uint32
	_         uint32
	ExtraInfo uintptr
}

type keyInput struct {
	Vk, Scan  uint16
	Flags     uint32
	Time      uint32
	_         uint32
	ExtraInfo uintptr
}

type inputEvent struct {
	Type  uint32
	_     uint32
	Union [32]byte
}

func send(events ...inputEvent) {
	if len(events) == 0 {
		return
	}
	pSendInput.Call(uintptr(len(events)), uintptr(unsafe.Pointer(&events[0])), unsafe.Sizeof(events[0]))
}

func mouseEvent(flags uint32, x, y float64, data uint32) inputEvent {
	mi := mouseInput{
		Dx:        int32(x * 65535),
		Dy:        int32(y * 65535),
		MouseData: data,
		Flags:     flags | mouseAbsolute | mouseVirtual,
	}
	ev := inputEvent{Type: inputMouse}
	*(*mouseInput)(unsafe.Pointer(&ev.Union[0])) = mi
	return ev
}

func keyEvent(vk uint16, up bool) inputEvent {
	ki := keyInput{Vk: vk}
	if up {
		ki.Flags = keyUp
	}
	ev := inputEvent{Type: inputKeyboard}
	*(*keyInput)(unsafe.Pointer(&ev.Union[0])) = ki
	return ev
}

// applyInput turns one command from the dashboard into Windows input.
func applyInput(cmd inputCommand, w, h int) {
	switch cmd.Type {
	case "move":
		send(mouseEvent(mouseMove, cmd.X, cmd.Y, 0))
	case "click":
		down, up := buttonFlags(cmd.Button)
		send(mouseEvent(mouseMove, cmd.X, cmd.Y, 0))
		send(mouseEvent(down, cmd.X, cmd.Y, 0), mouseEvent(up, cmd.X, cmd.Y, 0))
	case "down":
		down, _ := buttonFlags(cmd.Button)
		send(mouseEvent(down, 0, 0, 0))
	case "up":
		_, up := buttonFlags(cmd.Button)
		send(mouseEvent(up, 0, 0, 0))
	case "wheel":
		// Browser deltaY is positive downwards; Windows wants the opposite sign.
		send(mouseEvent(mouseWheel, 0, 0, uint32(int32(-cmd.Dy)*4)))
	case "key":
		send(keyEvent(cmd.VK, !cmd.Down))
	}
}

func buttonFlags(button string) (down, up uint32) {
	switch button {
	case "right":
		return mouseRightDown, mouseRightUp
	case "middle":
		return mouseMiddleDown, mouseMiddleUp
	default:
		return mouseLeftDown, mouseLeftUp
	}
}

func osName() string {
	return "Windows"
}

func machineName() string {
	if v, ok := syscall.Getenv("COMPUTERNAME"); ok && v != "" {
		return v
	}
	return "Windows PC"
}
