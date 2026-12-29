// Package live polls forge's data server once for every page and pushes what changed: the run list
// and each run a page has open, as JSON Patch (RFC 6902) operations on the answer the page already has.
package live

import (
	"encoding/json"
	"reflect"
	"sort"
	"strconv"
	"strings"
)

// Op is one JSON Patch operation: "add", "remove" or "replace" at Path (a JSON Pointer).
type Op struct {
	Op    string
	Path  string
	Value any
}

// MarshalJSON writes value for add and replace, null included, and leaves it out of remove.
func (o Op) MarshalJSON() ([]byte, error) {
	if o.Op == "remove" {
		return json.Marshal(struct {
			Op   string `json:"op"`
			Path string `json:"path"`
		}{o.Op, o.Path})
	}
	return json.Marshal(struct {
		Op    string `json:"op"`
		Path  string `json:"path"`
		Value any    `json:"value"`
	}{o.Op, o.Path, o.Value})
}

// Diff is the patch that turns a into b, both decoded JSON (map[string]any, []any, string, float64,
// bool, nil). Objects are compared key by key and lists of the same length item by item, so a task
// whose status changed is one small operation; a list that grew or shrank is replaced whole.
func Diff(a, b any) []Op {
	var ops []Op
	diff(a, b, "", &ops)
	return ops
}

func diff(a, b any, path string, ops *[]Op) {
	switch av := a.(type) {
	case map[string]any:
		bv, ok := b.(map[string]any)
		if !ok {
			break
		}
		keys := make([]string, 0, len(av)+len(bv))
		for key := range av {
			keys = append(keys, key)
		}
		for key := range bv {
			if _, seen := av[key]; !seen {
				keys = append(keys, key)
			}
		}
		sort.Strings(keys) // the same input, the same patch
		for _, key := range keys {
			here := path + "/" + escape(key)
			old, had := av[key]
			now, has := bv[key]
			switch {
			case had && !has:
				*ops = append(*ops, Op{Op: "remove", Path: here})
			case !had && has:
				*ops = append(*ops, Op{Op: "add", Path: here, Value: now})
			default:
				diff(old, now, here, ops)
			}
		}
		return
	case []any:
		bv, ok := b.([]any)
		if !ok || len(av) != len(bv) {
			break
		}
		for i := range av {
			diff(av[i], bv[i], path+"/"+strconv.Itoa(i), ops)
		}
		return
	}
	if !reflect.DeepEqual(a, b) {
		*ops = append(*ops, Op{Op: "replace", Path: path, Value: b})
	}
}

// escape makes an object key a JSON Pointer token.
func escape(key string) string {
	return strings.ReplaceAll(strings.ReplaceAll(key, "~", "~0"), "/", "~1")
}
