package graph

import (
	"regexp"
	"strings"
)

// mergeKind is what a merge's subject, in git's own wording, says it did (#1202). A busy team
// merges its trunk into each branch to keep up, and pulls with merges, and each of those drew
// a line across every lane between. They're drawn as a ring on the merging commit instead.
type mergeKind uint8

const (
	// mergePlain is any other merge, or a subject git didn't write.
	mergePlain mergeKind = iota
	// mergeBack takes a Trunk branch into another branch: "Merge branch 'main' into topic".
	mergeBack
	// mergePull brings in a branch's own copy from a remote: "Merge branch 'main' of host into
	// main", or "Merge remote-tracking branch 'origin/main' into main".
	mergePull
)

// mergeWords matches the subjects git writes for a merge of one branch, and GitLab's, which
// quote the branch merged into as well (#1224). Group 1 is set for a remote-tracking branch, 2
// is the branch, 3 is " of <where>" from a pull, and 4 is the branch merged into, without its
// quotes, which git leaves out for main and master (merge.suppressDest).
var mergeWords = regexp.MustCompile(`^Merge (remote-tracking )?branch '([^']+)'( of \S+)?(?: into '?([^'\s]+)'?)?$`)

// mergeKindOf reads a commit's subject. trunk says whether a branch name is a Trunk branch;
// without it there are no back-merges, only pulls.
func mergeKindOf(subject string, parents int, trunk func(string) bool) mergeKind {
	if parents < 2 || !strings.HasPrefix(subject, "Merge ") {
		return mergePlain
	}
	m := mergeWords.FindStringSubmatch(subject)
	if m == nil {
		return mergePlain
	}
	name, from, into := m[2], m[3], m[4]
	remote := m[1] != ""
	if remote {
		// origin/main is main, on a remote.
		if _, rest, ok := strings.Cut(name, "/"); ok {
			name = rest
		}
	}
	if into == "" {
		// Merged into main or master: a pull, if it's their own copy coming in.
		if (remote || from != "") && (name == "main" || name == "master") {
			return mergePull
		}
		return mergePlain
	}
	if name == into {
		return mergePull
	}
	if trunk != nil && trunk(name) && !trunk(into) {
		return mergeBack
	}
	return mergePlain
}
