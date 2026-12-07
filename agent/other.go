//go:build !windows

package main

import (
	"fmt"
	"image"
	"os"
	"runtime"
)

// Chitti Remote controls Windows desktops. This stub keeps the module building elsewhere so the
// workflow and `go vet` can check it on any machine.

func grabScreen() (image.Image, int, int, error) {
	return nil, 0, 0, fmt.Errorf("Chitti Agent only runs on Windows")
}

func applyInput(cmd inputCommand, w, h int) {}

func enableHighDpi() {}

func osName() string { return runtime.GOOS }

func machineName() string {
	if v, err := os.Hostname(); err == nil && v != "" {
		return v
	}
	return "computer"
}
