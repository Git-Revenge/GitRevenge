package git

import (
	"bytes"
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// The menu from #1221, in Windows-1252 as an older editor on Windows saves it: "é" and "à" are
// a byte each, which isn't UTF-8.
func menu(price string) string {
	return "nom = \"caf\xe9\"\nville = \"Orl\xe9ans\"\nprix = " + price + "\nfin = \"d\xe9j\xe0\"\n"
}

func TestEveryByteComesBackAsItWas(t *testing.T) {
	t.Parallel()
	all := make([]byte, 256)
	for i := range all {
		all[i] = byte(i)
	}
	text := decode(all, Windows1252)
	if !utf8.ValidString(text) || utf8.RuneCountInString(text) != 256 {
		t.Fatalf("a character for each byte, in UTF-8: %d characters, valid %v", utf8.RuneCountInString(text), utf8.ValidString(text))
	}
	got, err := Encode(text, Windows1252)
	if err != nil || !bytes.Equal(got, all) {
		t.Fatalf("Encode(decode(bytes)) = %x, %v", got, err)
	}
	if want := "café €5 “quoted”"; decode([]byte("caf\xe9 \x805 \x93quoted\x94"), Windows1252) != want {
		t.Errorf("Windows-1252 reads as itself: %q", decode([]byte("caf\xe9 \x805 \x93quoted\x94"), Windows1252))
	}
	if decode([]byte("caf\xe9"), "") != "caf\xe9" {
		t.Error("UTF-8 is given as it is")
	}
}

func TestEncodeRefusesACharacterWindows1252Lacks(t *testing.T) {
	t.Parallel()
	_, err := Encode("café → bar", Windows1252)
	var ue *UnencodableError
	if !errors.As(err, &ue) || ue.Char != '→' {
		t.Fatalf("err = %v", err)
	}
	if got, err := Encode("café → bar", ""); err != nil || string(got) != "café → bar" {
		t.Errorf("UTF-8 takes any character: %q, %v", got, err)
	}
	if _, err := Encode("x", "shift_jis"); err == nil {
		t.Error("an encoding it doesn't know is an error")
	}
}

// Go's JSON encoder turns each byte that isn't UTF-8 into U+FFFD, so the page never had the
// file's text: staging part of it was always refused, and the conflict tool wrote U+FFFD.
func TestContentsOfAFileThatIsntUTF8(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("menu.ini", menu("3"), "Add the menu")
	fx.WriteFile("menu.ini", menu("4"))
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	fc, err := repo.Contents(ctx, "menu.ini", IndexVersion("menu.ini"), WorkTreeVersion("menu.ini"), false)
	if err != nil {
		t.Fatal(err)
	}
	if fc.Kind != "text" || fc.Encoding != Windows1252 {
		t.Fatalf("kind %q, encoding %q", fc.Kind, fc.Encoding)
	}
	if want := "nom = \"café\"\nville = \"Orléans\"\nprix = 4\nfin = \"déjà\"\n"; fc.New.Text != want {
		t.Errorf("new = %q, want %q", fc.New.Text, want)
	}
	if !utf8.ValidString(fc.Old.Text) || !strings.Contains(fc.Old.Text, "prix = 3") {
		t.Errorf("old = %q", fc.Old.Text)
	}

	// The same bytes read the same on both sides, so a side that is UTF-8 is read a byte per
	// character too.
	fx.WriteFile("menu.ini", "nom = \"café\"\n")
	fc, _ = repo.Contents(ctx, "menu.ini", IndexVersion("menu.ini"), WorkTreeVersion("menu.ini"), false)
	if fc.Encoding != Windows1252 || fc.New.Text != "nom = \"cafÃ©\"\n" {
		t.Errorf("encoding %q, new = %q", fc.Encoding, fc.New.Text)
	}

	// When both are UTF-8, nothing changes.
	fx.Git("add", "menu.ini")
	fx.WriteFile("menu.ini", "nom = \"café!\"\n")
	fc, _ = repo.Contents(ctx, "menu.ini", IndexVersion("menu.ini"), WorkTreeVersion("menu.ini"), false)
	if fc.Encoding != "" || fc.New.Text != "nom = \"café!\"\n" {
		t.Errorf("encoding %q, new = %q", fc.Encoding, fc.New.Text)
	}
}

func TestVersionAs(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("menu.ini", menu("3"), "Add the menu")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	if got, err := repo.VersionAs(ctx, IndexVersion("menu.ini"), Windows1252, ""); err != nil || !strings.HasPrefix(got, "nom = \"café\"") {
		t.Errorf("as Windows-1252: %q, %v", got, err)
	}
	if _, err := repo.VersionAs(ctx, IndexVersion("menu.ini"), "", ""); !errors.Is(err, ErrNotUTF8) {
		t.Errorf("as UTF-8: %v", err)
	}
	if got, err := repo.VersionAs(ctx, WorkTreeVersion("absent.txt"), "", ""); err != nil || got != "" {
		t.Errorf("a file that isn't there: %q, %v", got, err)
	}
}

// latinConflict leaves menu.ini conflicted: both branches changed the price.
func latinConflict(t *testing.T) *gittest.Repo {
	t.Helper()
	fx := gittest.New(t)
	fx.CommitFile("menu.ini", menu("3"), "Add the menu")
	fx.Branch("topic")
	fx.CommitFile("menu.ini", menu("5"), "Topic: five")
	fx.Checkout("main")
	fx.CommitFile("menu.ini", menu("4"), "Main: four")
	if err := fx.Merge("topic"); err == nil {
		t.Fatal("expected a conflict")
	}
	return fx
}

func TestAConflictInAFileThatIsntUTF8(t *testing.T) {
	t.Parallel()
	fx := latinConflict(t)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	cf, err := repo.Conflict(ctx, "menu.ini")
	if err != nil {
		t.Fatal(err)
	}
	if cf.Binary || cf.Encoding != Windows1252 {
		t.Fatalf("binary %v, encoding %q", cf.Binary, cf.Encoding)
	}
	for name, text := range map[string]string{"base": cf.Base.Text, "ours": cf.Ours.Text, "theirs": cf.Theirs.Text, "merged": cf.Merged.Text, "diff3": cf.Diff3} {
		if !utf8.ValidString(text) || strings.ContainsRune(text, '�') || !strings.Contains(text, "café") {
			t.Errorf("%s = %q", name, text)
		}
	}
	places := ConflictTexts(cf.Diff3)
	if len(places) != 1 || places[0].Ours != "prix = 4\n" || places[0].Theirs != "prix = 5\n" {
		t.Fatalf("places = %+v", places)
	}

	// The tool's result, with ours taken: written with the file's own bytes.
	result := strings.Replace(cf.Ours.Text, "prix = 4", "prix = 4.50", 1)
	if err := repo.ResolveWith(ctx, "menu.ini", result, cf.Encoding); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(fx.Path("menu.ini"))
	if string(b) != strings.Replace(menu("4"), "prix = 4", "prix = 4.50", 1) {
		t.Errorf("on disk = %q", b)
	}
	if fx.Git("diff", "--name-only", "--diff-filter=U") != "" || fx.Git("show", ":menu.ini") != strings.TrimSuffix(string(b), "\n") {
		t.Errorf("not staged as written: %q", fx.Git("show", ":menu.ini"))
	}
}

func TestResolveWithWritesNothingThatDidntSurvive(t *testing.T) {
	t.Parallel()
	fx := latinConflict(t)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	was, _ := os.ReadFile(fx.Path("menu.ini"))

	// Text read as UTF-8, for a file that isn't: what the page held before #1221.
	if err := repo.ResolveWith(ctx, "menu.ini", "nom = \"caf�\"\n", ""); !errors.Is(err, ErrNotUTF8) {
		t.Errorf("as UTF-8: %v", err)
	}
	// A character the file's encoding has no byte for.
	var ue *UnencodableError
	if err := repo.ResolveWith(ctx, "menu.ini", "nom = \"café →\"\n", Windows1252); !errors.As(err, &ue) {
		t.Errorf("unencodable: %v", err)
	}
	if b, _ := os.ReadFile(fx.Path("menu.ini")); !bytes.Equal(b, was) {
		t.Errorf("the file was written: %q", b)
	}
	if fx.Git("diff", "--name-only", "--diff-filter=U") != "menu.ini" {
		t.Error("the file should still be conflicted")
	}
}

func TestBlockHistoryOfAFileThatIsntUTF8(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	first := fx.CommitFile("menu.ini", menu("3"), "Add the menu")
	second := fx.CommitFile("menu.ini", menu("4"), "Four")
	fx.CommitFile("notes.txt", "café\n", "UTF-8 notes")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	got, err := repo.BlockHistory(context.Background(), "menu.ini", second, 1, 3)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].ID != second || got[1].ID != first {
		t.Fatalf("versions = %+v", got)
	}
	for _, v := range got {
		if v.Encoding != Windows1252 || v.Lines[0].Text != "nom = \"café\"" {
			t.Errorf("%s: encoding %q, lines %+v", v.Subject, v.Encoding, v.Lines)
		}
	}
	utf, err := repo.BlockHistory(context.Background(), "notes.txt", "HEAD", 1, 1)
	if err != nil || len(utf) != 1 || utf[0].Encoding != "" || utf[0].Lines[0].Text != "café" {
		t.Errorf("UTF-8 lines = %+v, %v", utf, err)
	}
}
