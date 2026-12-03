package git

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// crlfConflict leaves notes.txt conflicted, its lines ending in "\r\n" on disk: both branches
// reworded lines four and eight of ten. With autocrlf the repository stores "\n" and git checks
// the file out with "\r\n", as Git for Windows sets it up; without it, "\r\n" is stored as is.
func crlfConflict(t *testing.T, autocrlf bool) *gittest.Repo {
	t.Helper()
	fx := gittest.New(t)
	if autocrlf {
		fx.Git("config", "core.autocrlf", "true")
	}
	write := func(four, eight string) {
		lines := []string{"one", "two", "three", four, "five", "six", "seven", eight, "nine", "ten"}
		fx.WriteFile("notes.txt", strings.Join(lines, "\r\n")+"\r\n")
	}
	write("four", "eight")
	fx.Commit("Start the notes")
	fx.Branch("topic")
	write("four, as the topic has it", "eight, as the topic has it")
	fx.Commit("Topic: reword four and eight")
	fx.Checkout("main")
	write("four, as main has it", "eight, as main has it")
	fx.Commit("Main: reword four and eight")
	if err := fx.Merge("topic"); err == nil {
		t.Fatal("expected a conflict")
	}
	if b, err := os.ReadFile(fx.Path("notes.txt")); err != nil || lineEnding(b) != "\r\n" {
		t.Fatalf("the test expects \\r\\n on disk: %q, %v", b, err)
	}
	return fx
}

// The conflict tool counts a line break as one character, as its editor does: with "\r\n" in
// the text, every place was off by a character for each line above it (#1219).
func TestAConflictInACRLFFileComesWithLF(t *testing.T) {
	t.Parallel()
	for _, autocrlf := range []bool{true, false} {
		t.Run(fmt.Sprint("autocrlf=", autocrlf), func(t *testing.T) {
			t.Parallel()
			fx := crlfConflict(t, autocrlf)
			cf, err := OpenRepo(newTestRunner(t), fx.Dir).Conflict(context.Background(), "notes.txt")
			if err != nil {
				t.Fatal(err)
			}
			for name, text := range map[string]string{"base": cf.Base.Text, "ours": cf.Ours.Text, "theirs": cf.Theirs.Text, "merged": cf.Merged.Text, "diff3": cf.Diff3} {
				if strings.Contains(text, "\r") {
					t.Errorf("%s has \\r: %q", name, text)
				}
			}
			if want := "one\ntwo\nthree\nfour, as main has it\nfive\nsix\nseven\neight, as main has it\nnine\nten\n"; cf.Ours.Text != want {
				t.Errorf("ours = %q, want %q", cf.Ours.Text, want)
			}
			// The re-merge is git's merge again, so the tool works from it and shows each
			// place's original.
			if cf.Diff3 == "" || !SameMerge(cf.Merged.Text, cf.Diff3) {
				t.Errorf("diff3 isn't the same merge as the file on disk:\n%s\n---\n%s", cf.Diff3, cf.Merged.Text)
			}
			if places := ConflictTexts(cf.Diff3); len(places) != 2 || places[1].Base != "eight\n" || places[1].Theirs != "eight, as the topic has it\n" {
				t.Errorf("places = %+v", places)
			}
		})
	}
}

func TestResolveWithGivesTheResultTheFilesLineEnding(t *testing.T) {
	t.Parallel()
	for _, autocrlf := range []bool{true, false} {
		t.Run(fmt.Sprint("autocrlf=", autocrlf), func(t *testing.T) {
			t.Parallel()
			fx := crlfConflict(t, autocrlf)
			repo := OpenRepo(newTestRunner(t), fx.Dir)
			// What the tool sends: ours at place 1 and theirs at place 2, with "\n".
			result := "one\ntwo\nthree\nfour, as main has it\nfive\nsix\nseven\neight, as the topic has it\nnine\nten\n"
			if err := repo.ResolveWith(context.Background(), "notes.txt", result, ""); err != nil {
				t.Fatal(err)
			}
			b, err := os.ReadFile(fx.Path("notes.txt"))
			if want := strings.ReplaceAll(result, "\n", "\r\n"); err != nil || string(b) != want {
				t.Fatalf("on disk = %q, %v; want %q", b, err, want)
			}
			if st := status(t, repo)["notes.txt"]; st.Conflicted || !st.Staged() {
				t.Fatalf("after resolving: %+v", st)
			}
			// Against ours, the one change is line eight: no line changed only how it ends.
			if got := fx.Git("diff", "--cached", "--numstat", "HEAD"); got != "1\t1\tnotes.txt" {
				t.Fatalf("staged against HEAD = %q", got)
			}
		})
	}
}

func TestResolveWithAFileWhoseLinesEndBothWays(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ name, disk, want string }{
		{"mostly CRLF", "a\r\nb\r\nc\n", "x\r\ny\r\n"},
		{"mostly LF", "a\nb\nc\r\n", "x\ny\n"},
		{"as many of each", "a\r\nb\n", "x\ny\n"},
		{"one line", "a", "x\ny\n"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			fx := gittest.New(t)
			fx.CommitFile("f.txt", "a\n", "start")
			fx.WriteFile("f.txt", c.disk)
			repo := OpenRepo(newTestRunner(t), fx.Dir)
			if err := repo.ResolveWith(context.Background(), "f.txt", "x\ny\n", ""); err != nil {
				t.Fatal(err)
			}
			if b, _ := os.ReadFile(fx.Path("f.txt")); string(b) != c.want {
				t.Fatalf("on disk = %q, want %q", b, c.want)
			}
		})
	}
}

func TestLineEnding(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{
		"":                "\n",
		"one line":        "\n",
		"a\nb\n":          "\n",
		"a\r\nb\r\n":      "\r\n",
		"a\r\nb\n":        "\n",
		"a\r\nb\r\nc\n":   "\r\n",
		"a\nb\nc\r\n":     "\n",
		"a\rb\r":          "\n",
		"a\r\nb\r\nc\r\n": "\r\n",
	} {
		if got := lineEnding([]byte(in)); got != want {
			t.Errorf("lineEnding(%q) = %q, want %q", in, got, want)
		}
	}
	for _, c := range []struct{ text, eol, want string }{
		{"a\nb\n", "\r\n", "a\r\nb\r\n"},
		{"a\r\nb\n", "\r\n", "a\r\nb\r\n"},
		{"a\r\nb\n", "\n", "a\nb\n"},
		{"a\nb", "\r\n", "a\r\nb"},
		{"", "\r\n", ""},
	} {
		if got := withLineEnding(c.text, c.eol); got != c.want {
			t.Errorf("withLineEnding(%q, %q) = %q, want %q", c.text, c.eol, got, c.want)
		}
	}
}
