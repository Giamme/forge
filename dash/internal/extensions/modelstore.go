package extensions

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"hash"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/paths"
	"github.com/Giamme/forge/dash/internal/reach"
)

// The model store: every file the app fetched for an extension's model, named by its SHA-256, so two
// extensions that run the same weights share one copy. A file is in the store only once its whole
// content matched the hash the manifest names; one still coming is beside it as <hash>.part, and goes
// on from where it stopped, also after a restart of the app.

// The states of a model.
const (
	ModelMissing = "missing" // nothing here yet
	ModelWaiting = "waiting" // asked for, behind another
	ModelGetting = "getting"
	ModelPaused  = "paused" // some of it is here, and nothing is coming
	ModelReady   = "ready"
	ModelFailed  = "failed"
)

var (
	ErrNoModel  = errors.New("there is no such model in this extension")
	ErrNoStore  = errors.New("the app has no folder to keep models in")
	ErrModelOff = errors.New("the extension is not on: accept its card first")
)

// ModelState is one model of an extension that is on, as the app and the extension see it.
type ModelState struct {
	Extension string   `json:"extension"` // the extension's key
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	About     string   `json:"about,omitempty"`
	License   string   `json:"license"`
	Home      string   `json:"home,omitempty"`
	Needs     []string `json:"needs,omitempty"`
	Memory    int      `json:"memory,omitempty"`
	Hosts     []string `json:"hosts,omitempty"`
	Size      int64    `json:"size"` // what the app fetches, in bytes
	Have      int64    `json:"have"`
	Rate      int64    `json:"rate,omitempty"` // bytes a second, while it comes
	State     string   `json:"state"`
	Problem   string   `json:"problem,omitempty"`
	Files     []string `json:"files"`
}

// modelStore keeps the files and fetches them, one model at a time.
type modelStore struct {
	dir     string
	net     func() netConfig
	changed func()
	// idle is how long a download may stand still before it is tried again; retry the pause before
	// the first new try, doubled each time.
	idle  time.Duration
	retry time.Duration

	mu    sync.Mutex
	jobs  map[string]*modelJob // by extension key and model id
	queue []*modelJob
	busy  bool
}

type modelJob struct {
	key, id string
	model   Model
	state   string
	problem string
	rate    int64
	cancel  context.CancelFunc
}

func newModelStore(dir string, netOf func() netConfig, changed func()) *modelStore {
	return &modelStore{dir: dir, net: netOf, changed: changed, idle: time.Minute, retry: time.Second, jobs: map[string]*modelJob{}}
}

func jobKey(key, id string) string { return key + "\x00" + id }

// path is where a file with that hash is, once it is whole.
func (s *modelStore) path(sum string) string { return filepath.Join(s.dir, sum[:2], sum) }

func (s *modelStore) part(sum string) string { return filepath.Join(s.dir, sum+".part") }

// have is how much of a file is here, and whether all of it is.
func (s *modelStore) have(f ModelFile) (int64, bool) {
	if info, err := os.Stat(s.path(f.SHA256)); err == nil && info.Size() == f.Size {
		return f.Size, true
	}
	if info, err := os.Stat(s.part(f.SHA256)); err == nil {
		return min(info.Size(), f.Size), false
	}
	return 0, false
}

// state is a model as it stands.
func (s *modelStore) state(key string, m Model) ModelState {
	out := ModelState{Extension: key, ID: m.ID, Title: m.Title, About: m.About, License: m.License, Home: m.Home,
		Needs: m.Needs, Memory: m.Memory, Hosts: m.Hosts(), Size: m.Bytes(), State: ModelReady}
	// The job is read before the disk: one that failed has thrown away what it does not keep by then.
	var job modelJob
	s.mu.Lock()
	if at := s.jobs[jobKey(key, m.ID)]; at != nil {
		job = *at
	}
	s.mu.Unlock()
	missing := false
	for _, f := range m.Files {
		out.Files = append(out.Files, f.Path)
		if !f.Fetched() {
			continue
		}
		n, whole := s.have(f)
		out.Have += n
		missing = missing || !whole
	}
	if !missing {
		return out
	}
	out.State = ModelMissing
	if out.Have > 0 {
		out.State = ModelPaused
	}
	if job.state != "" {
		out.State, out.Problem, out.Rate = job.state, job.problem, job.rate
	}
	return out
}

// get puts a model in the queue; one that is there already stays where it is.
func (s *modelStore) get(key string, m Model) error {
	var need int64
	for _, f := range m.Files {
		if f.Fetched() {
			n, whole := s.have(f)
			if !whole {
				need += f.Size - n
			}
		}
	}
	if need == 0 {
		return nil
	}
	if err := os.MkdirAll(s.dir, 0o700); err != nil {
		return err
	}
	// Half a gigabyte stays free: a full disk stops more than this download.
	if free, ok := freeSpace(s.dir); ok && free < need+512<<20 {
		return fmt.Errorf("%s needs %s more, and the disk has %s free", m.Title, SizeText(need), SizeText(free))
	}
	s.mu.Lock()
	k := jobKey(key, m.ID)
	if job := s.jobs[k]; job != nil && (job.state == ModelGetting || job.state == ModelWaiting) {
		s.mu.Unlock()
		return nil
	}
	job := &modelJob{key: key, id: m.ID, model: m, state: ModelWaiting}
	s.jobs[k] = job
	s.queue = append(s.queue, job)
	if !s.busy {
		s.busy = true
		go s.run()
	}
	s.mu.Unlock()
	s.changed()
	return nil
}

// pause stops a model's download and keeps what came.
func (s *modelStore) pause(key, id string) {
	s.mu.Lock()
	job := s.jobs[jobKey(key, id)]
	if job != nil {
		s.queue = slices.DeleteFunc(s.queue, func(j *modelJob) bool { return j == job })
		delete(s.jobs, jobKey(key, id))
		if job.cancel != nil {
			job.cancel()
		}
	}
	s.mu.Unlock()
	if job != nil {
		s.changed()
	}
}

// run fetches the queue's models one after the other, then ends.
func (s *modelStore) run() {
	for {
		s.mu.Lock()
		if len(s.queue) == 0 {
			s.busy = false
			s.mu.Unlock()
			return
		}
		job := s.queue[0]
		s.queue = s.queue[1:]
		ctx, cancel := context.WithCancel(context.Background())
		job.state, job.cancel = ModelGetting, cancel
		s.mu.Unlock()
		s.changed()

		err := s.fetch(ctx, job)
		cancel()

		s.mu.Lock()
		if s.jobs[jobKey(job.key, job.id)] == job {
			if err != nil {
				job.state, job.problem, job.rate = ModelFailed, err.Error(), 0
			} else {
				delete(s.jobs, jobKey(job.key, job.id))
			}
		}
		s.mu.Unlock()
		s.changed()
	}
}

// fetch fetches the files of one model that are not here.
func (s *modelStore) fetch(ctx context.Context, job *modelJob) error {
	meter := &modelMeter{s: s, job: job, since: time.Now()}
	for _, f := range job.model.Files {
		if !f.Fetched() {
			continue
		}
		if _, whole := s.have(f); whole {
			continue
		}
		if err := s.fetchFile(ctx, f, meter); err != nil {
			return fmt.Errorf("%s: %w", f.Path, err)
		}
	}
	return nil
}

// modelMeter tells the pages how fast the bytes come, four times a second at most.
type modelMeter struct {
	s     *modelStore
	job   *modelJob
	since time.Time
	bytes int64
}

func (m *modelMeter) add(n int) {
	m.bytes += int64(n)
	passed := time.Since(m.since)
	if passed < 250*time.Millisecond {
		return
	}
	rate := int64(float64(m.bytes) / passed.Seconds())
	m.s.mu.Lock()
	if m.job.rate > 0 {
		rate = (3*m.job.rate + rate) / 4 // steady enough to read
	}
	m.job.rate = rate
	m.s.mu.Unlock()
	m.since, m.bytes = time.Now(), 0
	m.s.changed()
}

// final is an error another try would meet again.
type final struct{ error }

func (f final) Unwrap() error { return f.error }

// tries is how often a download that brings nothing is tried before it fails.
const tries = 5

// fetchFile fetches one file: it goes on where the last try stopped, and keeps the file only when its
// content matches the hash.
func (s *modelStore) fetchFile(ctx context.Context, f ModelFile, meter *modelMeter) error {
	part, err := os.OpenFile(s.part(f.SHA256), os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return err
	}
	defer part.Close()
	sum := sha256.New()
	have, err := io.Copy(sum, io.LimitReader(part, f.Size))
	if err != nil {
		return err
	}
	pause := s.retry
	for failed := 0; have < f.Size; {
		n, restart, err := s.fetchRange(ctx, f, part, sum, have, meter)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if restart {
			sum.Reset()
			have = 0
		}
		have += n
		if err == nil {
			continue
		}
		var last final
		if errors.As(err, &last) {
			return err
		}
		if n > 0 {
			failed, pause = 0, s.retry
		}
		if failed++; failed == tries {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(pause):
		}
		pause *= 2
	}
	if got := hex.EncodeToString(sum.Sum(nil)); got != f.SHA256 {
		part.Close()
		_ = os.Remove(s.part(f.SHA256))
		return fmt.Errorf("what came is not the file the extension names (its hash is %s…, not %s…), so it was thrown away", got[:12], f.SHA256[:12])
	}
	if err := part.Sync(); err != nil {
		return err
	}
	if err := part.Close(); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path(f.SHA256)), 0o700); err != nil {
		return err
	}
	return paths.Replace(s.part(f.SHA256), s.path(f.SHA256))
}

// fetchRange asks for what is missing of a file and appends it. restart says the server sent the file
// from its start, so what was here before does not count.
func (s *modelStore) fetchRange(ctx context.Context, f ModelFile, part *os.File, sum hash.Hash, have int64, meter *modelMeter) (n int64, restart bool, err error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	transport := s.net().transport()
	transport.ResponseHeaderTimeout = s.idle
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, CheckRedirect: func(r *http.Request, via []*http.Request) error {
		// The hash says which file it is, so it may come from another public host over https.
		if len(via) >= MaxRedirects {
			return fmt.Errorf("more than %d redirects", MaxRedirects)
		}
		if r.URL.Scheme != "https" || r.URL.User != nil || r.URL.Port() != "" && r.URL.Port() != "443" {
			return refusal("a redirect to " + clipText(r.URL.Redacted(), 200) + ", which is not https on the default port")
		}
		return nil
	}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, f.URL, nil)
	if err != nil {
		return 0, false, final{err}
	}
	req.Header.Set("User-Agent", "forge-dash")
	req.Header.Set("Accept-Encoding", "identity")
	if have > 0 {
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-", have))
	}
	resp, err := client.Do(req)
	if err != nil {
		var refused refusal
		if errors.As(err, &refused) {
			return 0, false, final{refused}
		}
		return 0, false, reach.Words(host(f.URL), urlError(err))
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusPartialContent && have > 0 && strings.HasPrefix(resp.Header.Get("Content-Range"), fmt.Sprintf("bytes %d-", have)):
	case resp.StatusCode == http.StatusOK, resp.StatusCode == http.StatusRequestedRangeNotSatisfiable, resp.StatusCode == http.StatusPartialContent:
		restart = have > 0
		if err := part.Truncate(0); err != nil {
			return 0, restart, final{err}
		}
		have = 0
		sum.Reset()
		if resp.StatusCode != http.StatusOK {
			return 0, restart, fmt.Errorf("%s did not send the part asked for", host(f.URL))
		}
	case resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500:
		return 0, false, fmt.Errorf("%s answered %s", host(f.URL), resp.Status)
	default:
		return 0, false, final{fmt.Errorf("%s answered %s", host(f.URL), resp.Status)}
	}
	if _, err := part.Seek(have, io.SeekStart); err != nil {
		return 0, restart, final{err}
	}
	// A download that stands still is ended, so the next try can go on.
	still := time.AfterFunc(s.idle, cancel)
	defer still.Stop()
	buf := make([]byte, 256<<10)
	for have+n < f.Size {
		k, err := resp.Body.Read(buf)
		if k > 0 {
			still.Reset(s.idle)
			k = int(min(int64(k), f.Size-have-n))
			if _, werr := part.Write(buf[:k]); werr != nil {
				return n, restart, final{werr}
			}
			sum.Write(buf[:k])
			n += int64(k)
			meter.add(k)
		}
		if err != nil && have+n < f.Size {
			if errors.Is(err, io.EOF) {
				return n, restart, fmt.Errorf("%s sent %s of %s", host(f.URL), SizeText(have+n), SizeText(f.Size))
			}
			return n, restart, fmt.Errorf("the download from %s broke off", host(f.URL))
		}
	}
	return n, restart, nil
}

func host(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return "the server"
	}
	return u.Hostname()
}

// remove deletes the files of a model that keep does not name.
func (s *modelStore) remove(key string, m Model, keep map[string]bool) error {
	s.pause(key, m.ID)
	var failed error
	for _, f := range m.Files {
		if !f.Fetched() || keep[f.SHA256] {
			continue
		}
		for _, p := range []string{s.path(f.SHA256), s.part(f.SHA256)} {
			if err := os.Remove(p); err != nil && !errors.Is(err, fs.ErrNotExist) {
				failed = err
			}
		}
	}
	s.changed()
	return failed
}

// StoredModel is a file in the store that no extension names any more.
type storedFile struct {
	path string
	size int64
}

// unused are the store's files that keep does not name.
func (s *modelStore) unused(keep map[string]bool) []storedFile {
	var out []storedFile
	_ = filepath.WalkDir(s.dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || !d.Type().IsRegular() {
			return nil
		}
		sum := strings.TrimSuffix(d.Name(), ".part")
		if len(sum) != 64 || keep[sum] {
			return nil
		}
		if info, err := d.Info(); err == nil {
			out = append(out, storedFile{p, info.Size()})
		}
		return nil
	})
	return out
}

// Models are the models of the extensions that are on, with what of them is here.
func (m *Manager) Models() []ModelState {
	out := []ModelState{}
	if m.models == nil {
		return out
	}
	for _, e := range m.on() {
		for _, model := range e.Manifest.Models {
			out = append(out, m.models.state(e.Key, model))
		}
	}
	slices.SortFunc(out, func(a, b ModelState) int {
		return strings.Compare(a.Extension+"\x00"+a.ID, b.Extension+"\x00"+b.ID)
	})
	return out
}

// on are the extensions that are on now.
func (m *Manager) on() []Extension {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]Extension, 0, len(m.live))
	for _, e := range m.live {
		out = append(out, e)
	}
	return out
}

func (m *Manager) model(key, id string) (Model, error) {
	if m.models == nil {
		return Model{}, ErrNoStore
	}
	e, ok := m.Live(key)
	if !ok {
		return Model{}, ErrModelOff
	}
	model, ok := e.Manifest.ModelNamed(id)
	if !ok {
		return Model{}, ErrNoModel
	}
	return model, nil
}

// GetModel starts fetching a model, or goes on with one that was paused.
func (m *Manager) GetModel(key, id string) error {
	model, err := m.model(key, id)
	if err != nil {
		return err
	}
	return m.models.get(key, model)
}

// PauseModel stops a model's download and keeps what came.
func (m *Manager) PauseModel(key, id string) error {
	if _, err := m.model(key, id); err != nil {
		return err
	}
	m.models.pause(key, id)
	return nil
}

// RemoveModel deletes a model's files, but those another extension's model needs too.
func (m *Manager) RemoveModel(key, id string) error {
	model, err := m.model(key, id)
	if err != nil {
		return err
	}
	return m.models.remove(key, model, m.modelFiles(key, id))
}

// modelFiles are the hashes every extension found names, but those of the model skipID of skipKey alone.
func (m *Manager) modelFiles(skipKey, skipID string) map[string]bool {
	keep := map[string]bool{}
	for _, e := range m.List("").Extensions {
		if e.Manifest == nil {
			continue
		}
		for _, model := range e.Manifest.Models {
			if e.Key == skipKey && model.ID == skipID {
				continue
			}
			for _, f := range model.Files {
				if f.Fetched() {
					keep[f.SHA256] = true
				}
			}
		}
	}
	return keep
}

// UnusedModels is how much of the store no extension names any more.
func (m *Manager) UnusedModels() (files int, bytes int64) {
	if m.models == nil {
		return 0, 0
	}
	for _, f := range m.models.unused(m.modelFiles("", "")) {
		files, bytes = files+1, bytes+f.size
	}
	return files, bytes
}

// RemoveUnusedModels deletes what UnusedModels counts.
func (m *Manager) RemoveUnusedModels() error {
	if m.models == nil {
		return ErrNoStore
	}
	var failed error
	for _, f := range m.models.unused(m.modelFiles("", "")) {
		if err := os.Remove(f.path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			failed = err
		}
	}
	return failed
}

// OpenModelFile opens a file of a model of the extension, for the /ext/ routes to serve: one that
// ships in the folder from there, else from the store once it is whole.
func (m *Manager) OpenModelFile(e Extension, id, name string) (io.ReadSeekCloser, time.Time, error) {
	model, ok := e.Manifest.ModelNamed(id)
	if !ok {
		return nil, time.Time{}, fs.ErrNotExist
	}
	for _, f := range model.Files {
		if f.Path != name {
			continue
		}
		if !f.Fetched() {
			file, err := openPlain(e.fsys, f.Path)
			if err != nil {
				return nil, time.Time{}, err
			}
			seeker, ok := file.(io.ReadSeekCloser)
			if !ok {
				file.Close()
				return nil, time.Time{}, fs.ErrInvalid
			}
			return seeker, time.Time{}, nil
		}
		if m.models == nil {
			return nil, time.Time{}, fs.ErrNotExist
		}
		if _, whole := m.models.have(f); !whole {
			return nil, time.Time{}, fs.ErrNotExist
		}
		file, err := os.Open(m.models.path(f.SHA256))
		if err != nil {
			return nil, time.Time{}, err
		}
		info, err := file.Stat()
		if err != nil {
			file.Close()
			return nil, time.Time{}, err
		}
		return file, info.ModTime(), nil
	}
	return nil, time.Time{}, fs.ErrNotExist
}
