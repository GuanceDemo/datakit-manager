package app

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"datakit-manager/internal/hostdk"
)

type offlineUpload struct {
	mu        sync.Mutex
	host, dir string
	size      int64
	files     int
	sealed    bool
	pkg       hostdk.OfflinePackage
}

func (s *Service) BeginOfflineUpload(host string) (string, error) {
	if _, _, err := s.store.GetHost(host); err != nil {
		return "", err
	}
	dir, err := os.MkdirTemp("", "dkm-upgrade-")
	if err != nil {
		return "", err
	}
	var nonce [24]byte
	rand.Read(nonce[:])
	id := hex.EncodeToString(nonce[:])
	s.uploads.Store(id, &offlineUpload{host: host, dir: dir})
	time.AfterFunc(time.Hour, func() { s.DiscardOfflineUpload(id) })
	return id, nil
}

func (s *Service) upload(id string) (*offlineUpload, error) {
	u, ok := s.uploads.Load(id)
	if !ok {
		return nil, errors.New("上传已过期，请重新选择文件")
	}
	return u.(*offlineUpload), nil
}

func (s *Service) DiscardOfflineUpload(id string) {
	if v, ok := s.uploads.LoadAndDelete(id); ok {
		u := v.(*offlineUpload)
		u.mu.Lock()
		defer u.mu.Unlock()
		u.sealed = true
		os.RemoveAll(u.dir)
	}
}

func (s *Service) OfflineChunk(id, name string, offset int64, data string) error {
	u, err := s.upload(id)
	if err != nil {
		return err
	}
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, "/\\:\x00") || !filepath.IsLocal(name) || len(data) > 6<<20 {
		return errors.New("上传文件名或分块大小无效")
	}
	b, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		return err
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.sealed || len(b) == 0 || u.size+int64(len(b)) > hostdk.MaxUpload {
		return errors.New("上传已结束、文件为空或总大小超过 1 GiB")
	}
	flags := os.O_WRONLY | os.O_APPEND
	if offset == 0 {
		if u.files >= 4 {
			return errors.New("最多上传四个安装文件")
		}
		flags |= os.O_CREATE | os.O_EXCL
	}
	f, err := os.OpenFile(filepath.Join(u.dir, name), flags, 0600)
	if err != nil {
		return err
	}
	defer f.Close()
	if offset == 0 {
		u.files++
	}
	st, err := f.Stat()
	if err != nil {
		return err
	}
	if st.Size() != offset {
		return fmt.Errorf("%s 分块顺序错误", name)
	}
	n, err := f.Write(b)
	u.size += int64(n)
	return err
}

func (s *Service) CheckOfflineUpload(id string) (hostdk.OfflinePackage, error) {
	u, err := s.upload(id)
	if err != nil {
		return hostdk.OfflinePackage{}, err
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.sealed {
		return hostdk.OfflinePackage{}, errors.New("上传已结束")
	}
	u.sealed = true
	pkg, err := hostdk.ValidateOffline(u.dir)
	if err == nil {
		u.pkg = pkg
	}
	return pkg, err
}
