package hostdk

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"debug/elf"
	"encoding/binary"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

const MaxUpload = 1 << 30

var packageName = regexp.MustCompile(`^datakit(_lite)?-linux-(amd64|arm64|386|arm)-([0-9][A-Za-z0-9._+-]*)\.tar\.gz$`)
var versionName = regexp.MustCompile(`^[0-9A-Za-z][0-9A-Za-z._+-]*$`)

type OfflinePackage struct {
	Version string   `json:"version"`
	Arch    string   `json:"arch"`
	Files   []string `json:"files"`
	Dir     string   `json:"-"`
}

func safeEntry(name string) bool {
	return name != "" && !path.IsAbs(name) && !strings.ContainsAny(name, "\\:\x00") && !strings.Contains("/"+name+"/", "/../")
}

// Read to EOF to verify gzip checksums, even after tar's end marker.
func walkTar(file string, limit int64, visit func(string, int64, io.Reader) error) error {
	f, err := os.Open(file)
	if err != nil {
		return err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	defer gz.Close()
	lr := &io.LimitedReader{R: gz, N: limit + 1}
	tr := tar.NewReader(lr)
	for i := 0; ; i++ {
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}
		if i > 20000 || !safeEntry(h.Name) {
			return fmt.Errorf("非法目录项 %q", h.Name)
		}
		if h.Typeflag == tar.TypeDir {
			continue
		}
		if h.Typeflag != tar.TypeReg {
			return fmt.Errorf("不支持链接或特殊文件 %s", h.Name)
		}
		if err := visit(path.Clean(h.Name), h.Size, tr); err != nil {
			return err
		}
	}
	if _, err = io.Copy(io.Discard, lr); err != nil {
		return err
	}
	if lr.N <= 0 {
		return fmt.Errorf("解压后超过大小限制")
	}
	return nil
}

// Bundles may have one common parent directory. Never extract archive paths directly.
func unpackBundle(file, dir string) error {
	parent := ""
	var total int64
	count := 0
	add := func(name string, size int64, r io.Reader) error {
		base := path.Base(name)
		// Finder may add metadata next to or above a folder of downloads.
		if base == ".DS_Store" || strings.HasPrefix(name, "__MACOSX/") || strings.HasPrefix(base, "._") {
			return nil
		}
		if parent == "" {
			parent = path.Dir(name)
		}
		if path.Dir(name) != parent || !safeEntry(name) || base == "." || strings.Count(name, "/") > 1 {
			return fmt.Errorf("安装文件须在根目录或同一层子目录：%s", name)
		}
		total += size
		count++
		if count > 4 || size <= 0 || total > MaxUpload {
			return fmt.Errorf("离线包文件数量或大小不正确")
		}
		out, err := os.OpenFile(filepath.Join(dir, base), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return err
		}
		n, err := io.Copy(out, io.LimitReader(r, size+1))
		closeErr := out.Close()
		if err != nil || n != size {
			return fmt.Errorf("%s 内容不完整", name)
		}
		return closeErr
	}
	if !strings.HasSuffix(strings.ToLower(file), ".zip") {
		return walkTar(file, MaxUpload+1<<20, add)
	}
	z, err := zip.OpenReader(file)
	if err != nil {
		return err
	}
	defer z.Close()
	for _, entry := range z.File {
		if !safeEntry(entry.Name) {
			return fmt.Errorf("非法路径 %s", entry.Name)
		}
		if entry.FileInfo().IsDir() {
			continue
		}
		if !entry.Mode().IsRegular() || entry.UncompressedSize64 > MaxUpload {
			return fmt.Errorf("非法文件 %s", entry.Name)
		}
		r, err := entry.Open()
		if err != nil {
			return err
		}
		err = add(path.Clean(entry.Name), int64(entry.UncompressedSize64), r)
		r.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func checkBinary(r io.Reader, size int64, arch string) error {
	var header [64]byte
	machines := map[string]elf.Machine{"amd64": elf.EM_X86_64, "arm64": elf.EM_AARCH64, "386": elf.EM_386, "arm": elf.EM_ARM}
	if _, err := io.ReadFull(r, header[:]); err != nil || string(header[:4]) != "\x7fELF" || header[5] != 1 || elf.Machine(binary.LittleEndian.Uint16(header[18:])) != machines[arch] {
		return fmt.Errorf("不是 linux-%s 可执行文件", arch)
	}
	// Check that the ELF section table still fits in the file after upload.
	order := binary.LittleEndian
	var offset, count, width uint64
	if arch == "amd64" || arch == "arm64" {
		if header[4] != 2 {
			return fmt.Errorf("需要 64 位程序")
		}
		offset = order.Uint64(header[40:])
		width = uint64(order.Uint16(header[58:]))
		count = uint64(order.Uint16(header[60:]))
	} else {
		if header[4] != 1 {
			return fmt.Errorf("需要 32 位程序")
		}
		offset = uint64(order.Uint32(header[32:]))
		width = uint64(order.Uint16(header[46:]))
		count = uint64(order.Uint16(header[48:]))
	}
	if offset > uint64(size) || count*width > uint64(size)-offset {
		return fmt.Errorf("ELF 文件不完整")
	}
	return nil
}

// ValidateOffline operates only on the isolated, completed upload.
func ValidateOffline(dir string) (OfflinePackage, error) {
	var pkg OfflinePackage
	entries, err := os.ReadDir(dir)
	if err != nil {
		return pkg, err
	}
	if len(entries) == 1 {
		file := entries[0].Name()
		if packageName.MatchString(file) || file == "data.tar.gz" {
			return pkg, fmt.Errorf("请同时选择 installer、DataKit 主包和 data.tar.gz")
		}
		dest := filepath.Join(dir, "unpacked")
		if err = os.Mkdir(dest, 0700); err != nil {
			return pkg, err
		}
		if err = unpackBundle(filepath.Join(dir, file), dest); err != nil {
			return pkg, fmt.Errorf("离线包结构不正确：%w", err)
		}
		dir = dest
		entries, err = os.ReadDir(dir)
		if err != nil {
			return pkg, err
		}
	}
	names := map[string]bool{}
	var main string
	for _, e := range entries {
		if !e.Type().IsRegular() {
			return pkg, fmt.Errorf("不支持的目录项 %s", e.Name())
		}
		names[e.Name()] = true
		if m := packageName.FindStringSubmatch(e.Name()); m != nil {
			main = e.Name()
			pkg.Arch = m[2]
			pkg.Version = m[3]
		}
	}
	if main == "" {
		return pkg, fmt.Errorf("缺少 datakit-linux-架构-版本.tar.gz 主包")
	}
	files := offlineFiles(pkg.Arch, pkg.Version)
	files[1] = main
	if !names[files[2]] {
		files = append(files[:2], files[3])
	}
	for _, name := range files {
		if !names[name] {
			return pkg, fmt.Errorf("缺少 %s，请核对架构和版本", name)
		}
	}
	if len(files) != len(names) {
		return pkg, fmt.Errorf("存在多余文件或升级器架构、版本不匹配")
	}
	for i, name := range files {
		file := filepath.Join(dir, name)
		if i == 0 {
			f, err := os.Open(file)
			if err != nil {
				return pkg, err
			}
			st, statErr := f.Stat()
			if statErr != nil {
				f.Close()
				return pkg, statErr
			}
			err = checkBinary(f, st.Size(), pkg.Arch)
			f.Close()
			if err != nil {
				return pkg, fmt.Errorf("%s：%w", name, err)
			}
			continue
		}
		expected := "datakit"
		if name == "data.tar.gz" {
			expected = "data/"
		} else if strings.HasPrefix(name, "dk_upgrader") {
			expected = "dk_upgrader"
		}
		found := false
		err = walkTar(file, 3<<30, func(n string, size int64, r io.Reader) error {
			if expected == "data/" {
				// The official data archive can include AppleDouble metadata.
				if n == "._data" || strings.HasPrefix(path.Base(n), "._") {
					return nil
				}
				if !strings.HasPrefix(n, expected) {
					return fmt.Errorf("不属于 data/ 的文件 %s", n)
				}
				if size > 0 {
					found = true
				}
			} else if n == expected {
				if found {
					return fmt.Errorf("重复的 %s", n)
				}
				found = true
				return checkBinary(r, size, pkg.Arch)
			}
			return nil
		})
		if err != nil {
			return pkg, fmt.Errorf("%s：%w", name, err)
		}
		if !found {
			return pkg, fmt.Errorf("%s 缺少 %s", name, expected)
		}
	}
	pkg.Files = files
	pkg.Dir = dir
	return pkg, nil
}
