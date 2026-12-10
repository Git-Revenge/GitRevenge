package git

import (
	"context"
	"fmt"
	"strings"
)

// Formats is how a repository stores its data. Git 3.0 changes both defaults, from sha1 and
// files to sha256 and reftable, and a repository can use either of each.
type Formats struct {
	// Objects is the object hash: "sha1" or "sha256".
	Objects string `json:"objects"`
	// Refs is the ref storage: "files" or "reftable".
	Refs string `json:"refs"`
}

// Formats reads the repository's object and ref formats.
func (r *Repo) Formats(ctx context.Context) (Formats, error) {
	out, err := r.ReadString(ctx, "rev-parse", "--show-object-format", "--show-ref-format")
	if err != nil {
		return Formats{}, err
	}
	f := strings.Fields(out)
	if len(f) != 2 {
		return Formats{}, fmt.Errorf("unexpected rev-parse output %q", out)
	}
	return Formats{Objects: f[0], Refs: f[1]}, nil
}
