package semdiff

import (
	"context"
	"strings"
	"testing"
	"time"

	ts "github.com/odvcencio/gotreesitter"
)

func TestNestsTooDeep(t *testing.T) {
	t.Parallel()
	deep := func(n int) string { return strings.Repeat("(", n) + strings.Repeat(")", n) }
	tests := []struct {
		name string
		src  string
		want bool
	}{
		{"nothing", "", false},
		{"ordinary code", "func f() { g(a[1], h({x: [1, 2]})) }\n", false},
		{"at the limit", deep(maxNesting), false},
		{"one past it", deep(maxNesting + 1), true},
		{"never closed", strings.Repeat("[", maxNesting+1), true},
		{"mixed brackets", strings.Repeat("({[", maxNesting/3+1), true},
		// Many brackets, none of them deep: closing ones bring the depth back down.
		{"many shallow calls", strings.Repeat("f(a[0]);\n", 50_000), false},
		// A closing bracket with nothing open doesn't count against what follows.
		{"stray closers first", strings.Repeat(")", 5000) + deep(maxNesting), false},
	}
	for _, tt := range tests {
		if got := nestsTooDeep(tt.src); got != tt.want {
			t.Errorf("%s: nestsTooDeep = %v, want %v", tt.name, got, tt.want)
		}
	}
}

// #1175: a file whose brackets nest hundreds of thousands deep used to take minutes to read,
// past any time limit and after its caller had stopped waiting. It gets the line diff at once,
// whatever limit it's read with.
func TestAFileThatNestsTooDeepGetsTheLineDiffAtOnce(t *testing.T) {
	deep := func(name string) string {
		return name + " = " + strings.Repeat("(", 300_000) + "1" + strings.Repeat(")", 300_000) + "\n"
	}
	for _, limit := range []time.Duration{0, PatientRead, LongRead} {
		start := time.Now()
		res, err := Diff(context.Background(), deep("x"), deep("y"), Options{Language: "javascript", ReadTime: limit})
		if err != nil {
			t.Fatal(err)
		}
		if res.Engine != EngineLines || res.Fallback != FallbackNesting {
			t.Errorf("limit %v: engine %q, fallback %q, want lines and %q", limit, res.Engine, res.Fallback, FallbackNesting)
		}
		// Sized so the old code took minutes: a minute's allowance is for a busy machine.
		if took := time.Since(start); took > time.Minute {
			t.Errorf("limit %v: took %v", limit, took)
		}
	}
}

// Nesting as deep as real code goes, and deeper, is still read as code.
func TestOrdinaryNestingIsStillReadAsCode(t *testing.T) {
	t.Parallel()
	nested := func(name string) string {
		return "const " + name + " = " + strings.Repeat("[", 200) + "1" + strings.Repeat("]", 200) + ";\n"
	}
	res, err := Diff(context.Background(), nested("x"), nested("y"), Options{Language: "javascript", ReadTime: PatientRead})
	if err != nil {
		t.Fatal(err)
	}
	if res.Engine != EngineCode {
		t.Errorf("engine %q, fallback %q, want it read as code", res.Engine, res.Fallback)
	}
}

// A parse that doesn't come back is never waited on past its time: the read says it ran out
// of time, the parse is left to end by itself, and while enough of those are still running no
// more are started: those reads say the parser was busy.
func TestAParseThatDoesntComeBackIsGivenUpOn(t *testing.T) {
	release := make(chan struct{})
	started := make(chan struct{}, 8)
	was := runParser
	runParser = func(p *ts.Parser, src []byte) (*ts.Tree, error) {
		started <- struct{}{}
		<-release
		return was(p, src)
	}
	defer func() { runParser = was }()
	l := byID("go")
	src := "package p\n\nfunc f() {}\n"

	limit := 20 * time.Millisecond
	for i := 0; i < maxAbandoned; {
		start := time.Now()
		r := readVersion(context.Background(), l, src, limit, false)
		if r.stop != FallbackTime {
			t.Fatalf("read %d: stop = %q, want %q", i, r.stop, FallbackTime)
		}
		if took := time.Since(start); took > limit+parseGrace+5*time.Second {
			t.Errorf("read %d came back after %v", i, took)
		}
		// On a busy machine the time can be up before the parse starts, and then none was: read
		// again with longer, rather than wait for a parse that never comes.
		if int(abandoned.Load()) == i {
			if limit *= 2; limit > time.Minute {
				t.Fatalf("read %d never started a parse", i)
			}
			continue
		}
		<-started
		i++
	}
	if n := abandoned.Load(); n != maxAbandoned {
		t.Fatalf("%d parses counted as left running, want %d", n, maxAbandoned)
	}

	// With that many still running, the next read doesn't start one, and says why: not that
	// the file took too long, which a longer limit could fix (#1310).
	start := time.Now()
	if r := readVersion(context.Background(), l, src, PatientRead, false); r.stop != FallbackBusy {
		t.Errorf("stop = %q, want %q", r.stop, FallbackBusy)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("a read that started no parse came back after %v", took)
	}
	select {
	case <-started:
		t.Error("a parse was started while the limit of parses left running was reached")
	default:
	}

	// Once they end, they no longer count, and files are read as code again.
	close(release)
	waitForNoneAbandoned(t)
	if r := readVersion(context.Background(), l, src, PatientRead, false); r.stop != "" {
		t.Errorf("once they ended, a read stops with %q", r.stop)
	}
}

// waitForNoneAbandoned waits for the parses that were given up on to end.
func waitForNoneAbandoned(t *testing.T) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); abandoned.Load() != 0; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("%d parses still counted as running after they ended", abandoned.Load())
		}
	}
}

// A read nobody wants any more comes back without waiting for a parser that doesn't.
func TestACancelledReadDoesntWaitForTheParser(t *testing.T) {
	release := make(chan struct{})
	was := runParser
	runParser = func(p *ts.Parser, src []byte) (*ts.Tree, error) {
		<-release
		return was(p, src)
	}
	defer func() { runParser = was }()
	defer func() {
		close(release)
		waitForNoneAbandoned(t)
	}()

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(20 * time.Millisecond)
		cancel()
	}()
	start := time.Now()
	// No time limit at all: only the cancel ends the wait.
	r := readVersion(ctx, byID("go"), "package p\n", -1, false)
	if took := time.Since(start); took > parseGrace+5*time.Second {
		t.Errorf("came back after %v", took)
	}
	if r.stop != FallbackTime {
		t.Errorf("stop = %q, want %q", r.stop, FallbackTime)
	}
}
