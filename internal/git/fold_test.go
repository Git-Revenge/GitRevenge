package git

import (
	"strings"
	"testing"
)

func TestFoldPlanPutsTheFixupUnderItsCommit(t *testing.T) {
	t.Parallel()
	ids := func(items []RebaseItem) string {
		var out []string
		for _, it := range items {
			out = append(out, it.Action+" "+it.Commit)
		}
		return strings.Join(out, ", ")
	}
	items := []RebaseItem{{Commit: "t", Action: "pick"}, {Commit: "a", Action: "pick"}, {Commit: "b", Action: "pick"}, {Commit: "f", Action: "pick"}}
	plan, err := FoldPlan(items, "t", "f")
	if err != nil {
		t.Fatal(err)
	}
	if got := ids(plan); got != "pick t, fixup f, pick a, pick b" {
		t.Fatalf("plan = %s", got)
	}
	if ids(items) != "pick t, pick a, pick b, pick f" {
		t.Fatal("the list given was changed")
	}
	// The target must come first, and the fixup be there to move.
	if _, err := FoldPlan(items, "a", "f"); err == nil {
		t.Error("a target that isn't first should be refused")
	}
	if _, err := FoldPlan(items[:3], "t", "f"); err == nil {
		t.Error("a missing fixup should be refused")
	}
}
