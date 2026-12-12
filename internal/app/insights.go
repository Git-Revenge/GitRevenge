package app

import (
	"encoding/base64"
	"os"
)

// SaveFile asks where to save a file (an export) and writes the base64 content there. It
// returns the chosen path, or "" if the user cancelled.
func (a *App) SaveFile(title, defaultName, contentBase64 string) (string, error) {
	data, err := base64.StdEncoding.DecodeString(contentBase64)
	if err != nil {
		return "", err
	}
	path, err := a.saveFileDialog(title, defaultName)
	if err != nil || path == "" {
		return "", err
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return "", userError("Couldn't save " + path + ": " + err.Error())
	}
	return path, nil
}
