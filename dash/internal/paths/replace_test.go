package paths

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestAFileIsReplacedThoughSomebodyLooksAtItForAMoment(t *testing.T) {
	dir := t.TempDir()
	from, to := filepath.Join(dir, "new"), filepath.Join(dir, "kept")
	for path, text := range map[string]string{from: "new", to: "old"} {
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	reader, err := os.Open(to)
	if err != nil {
		t.Fatal(err)
	}
	gone := make(chan error)
	time.AfterFunc(200*time.Millisecond, func() { gone <- reader.Close() })
	replaced := make(chan error, 1)
	go func() { replaced <- Replace(from, to) }()
	if err := <-gone; err != nil {
		t.Fatal(err)
	}
	if err := <-replaced; err != nil {
		t.Fatal(err)
	}
	if text, err := os.ReadFile(to); err != nil || string(text) != "new" {
		t.Fatalf("%q %v", text, err)
	}
}

func TestReplaceSaysAtOnceWhatIsNotThere(t *testing.T) {
	dir := t.TempDir()
	began := time.Now()
	if err := Replace(filepath.Join(dir, "none"), filepath.Join(dir, "kept")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if took := time.Since(began); took > heldFor/2 {
		t.Fatalf("it took %s", took)
	}
}
