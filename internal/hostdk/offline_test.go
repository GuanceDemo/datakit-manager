package hostdk

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"os"
	"path/filepath"
	"testing"
)

func tarBytes(t *testing.T, entries map[string][]byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	w := tar.NewWriter(gz)
	for name, b := range entries {
		if err := w.WriteHeader(&tar.Header{Name: name, Mode: 0755, Size: int64(len(b))}); err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(b); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	if err := gz.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestOfflinePackage(t *testing.T) {
	binary := make([]byte, 128)
	copy(binary, "\x7fELF\x02\x01")
	binary[18] = 62
	names := offlineFiles("amd64", "2.21.0")
	files := map[string][]byte{
		names[0]: binary,
		names[1]: tarBytes(t, map[string][]byte{"./datakit": binary}),
		names[3]: tarBytes(t, map[string][]byte{"._data": []byte("metadata"), "data/version.json": []byte("{}")}),
	}
	write := func(dir, name string, b []byte) {
		if err := os.WriteFile(filepath.Join(dir, name), b, 0600); err != nil {
			t.Fatal(err)
		}
	}
	check := func(dir string, ok bool) {
		t.Helper()
		pkg, err := ValidateOffline(dir)
		if (err == nil) != ok || ok && (pkg.Version != "2.21.0" || pkg.Arch != "amd64") {
			t.Fatalf("%+v %v", pkg, err)
		}
	}
	dir := t.TempDir()
	for n, b := range files {
		write(dir, n, b)
	}
	check(dir, true)
	write(dir, names[2], tarBytes(t, map[string][]byte{"dk_upgrader": binary}))
	check(dir, true)
	write(dir, names[2], tarBytes(t, map[string][]byte{"dk_upgrader": binary, "../bad": binary}))
	check(dir, false)
	write(dir, names[2], []byte("invalid"))
	check(dir, false)
	for _, prefix := range []string{"", "bundle/", "nested/bundle/", "../"} {
		var buf bytes.Buffer
		z := zip.NewWriter(&buf)
		set := map[string][]byte{}
		for name, b := range files {
			w, err := z.Create(prefix + name)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = w.Write(b); err != nil {
				t.Fatal(err)
			}
			set[prefix+name] = b
		}
		if err := z.Close(); err != nil {
			t.Fatal(err)
		}
		for name, b := range map[string][]byte{"official.zip": buf.Bytes(), "official.tar.gz": tarBytes(t, set)} {
			d := t.TempDir()
			write(d, name, b)
			check(d, prefix == "" || prefix == "bundle/")
		}
	}
	for _, bad := range []map[string][]byte{
		{names[0]: binary, names[1]: files[names[1]]},
		{names[0]: binary, names[1]: files[names[1]], names[3]: tarBytes(t, map[string][]byte{"other/data": []byte("abc")})},
		{names[0]: binary, names[1]: tarBytes(t, map[string][]byte{"dir/datakit": binary}), names[3]: files[names[3]]},
		{"installer-linux-arm64": binary, names[1]: files[names[1]], names[3]: files[names[3]]},
		{names[0]: binary, names[1]: files[names[1]], names[3]: files[names[3]], "dk_upgrader-linux-amd64-1.0.tar.gz": binary},
	} {
		d := t.TempDir()
		for n, b := range bad {
			write(d, n, b)
		}
		check(d, false)
	}
}

func TestOfficialOfflineFiles(t *testing.T) {
	dir := os.Getenv("DKM_OFFLINE_TEST_DIR")
	if dir == "" {
		t.Skip("set DKM_OFFLINE_TEST_DIR to a directory of official installation files")
	}
	pkg, err := ValidateOffline(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Log(pkg.Arch, pkg.Version, pkg.Files)
}
