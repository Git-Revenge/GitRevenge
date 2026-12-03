package git

import (
	"strconv"
	"strings"
)

// Overwritten is what git said was in the way when it refused to check out, merge or pull
// because that would overwrite local work (#1229).
type Overwritten struct {
	// Op is git's word for what it refused: "checkout", "merge" and so on. "" when its only
	// list was of folders, which doesn't name it.
	Op string
	// Changed are tracked files with local changes, staged or not.
	Changed []string
	// Untracked are untracked files where the other side has a file of the same name.
	Untracked []string
	// Removed are untracked files or folders it would have to remove: a file where the other
	// side has a folder, or a folder holding untracked files where it has a file.
	Removed []string
}

// The refusals' headings, each followed by its files, one to a line after a tab.
const (
	changedHeading   = "Your local changes to the following files would be overwritten by "
	untrackedHeading = "The following untracked working tree files would be overwritten by "
	removedHeading   = "The following untracked working tree files would be removed by "
	foldersHeading   = "Updating the following directories would lose untracked files in them:"
)

// ParseOverwritten reads git's refusal to overwrite local work: the files under "Your local
// changes to the following files would be overwritten by checkout:", and under "The following
// untracked working tree files would be overwritten by checkout:" (or removed), which git
// prints together. ok is false when stderr has none of them.
func ParseOverwritten(stderr string) (o Overwritten, ok bool) {
	headings := []struct {
		text string
		list *[]string
	}{{changedHeading, &o.Changed}, {untrackedHeading, &o.Untracked}, {removedHeading, &o.Removed}}
	var into *[]string
	for line := range strings.SplitSeq(stderr, "\n") {
		line = strings.TrimRight(line, "\r")
		if into != nil && strings.HasPrefix(line, "\t") {
			name := line[1:]
			// A name with a tab, a newline, a quote or a backslash in it comes quoted, as C
			// would write it, whatever core.quotePath says.
			if strings.HasPrefix(name, `"`) {
				if u, err := strconv.Unquote(name); err == nil {
					name = u
				}
			}
			*into = append(*into, name)
			continue
		}
		into = nil
		msg := strings.TrimPrefix(line, "error: ")
		if msg == foldersHeading {
			into = &o.Removed
			continue
		}
		for _, h := range headings {
			if rest, found := strings.CutPrefix(msg, h.text); found {
				if op, found := strings.CutSuffix(rest, ":"); found {
					o.Op, into = op, h.list
				}
			}
		}
	}
	return o, len(o.Changed)+len(o.Untracked)+len(o.Removed) > 0
}
