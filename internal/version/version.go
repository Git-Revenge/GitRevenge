// Package version exposes the application version.
package version

// Version is stamped at build time by scripts/build.mjs and scripts/dev.mjs:
//
//	-ldflags "-X github.com/git-revenge/gitrevenge/internal/version.Version=1.3.0"
//
// A release gets its tag. Any other build gets the version after the latest release, such as
// 1.3.1-dev, so it never needs bumping by hand (#1325). This is only what a build nothing
// stamped says, such as `go test` or a plain `go build`.
var Version = "0.0.0-dev"
