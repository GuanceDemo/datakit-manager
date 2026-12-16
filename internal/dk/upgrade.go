package dk

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/types"
)

type UpgradeTarget struct {
	Namespace string `json:"namespace"`
	Kind      string `json:"kind"`
	Name      string `json:"name"`
	UID       string `json:"uid"`
	Container string `json:"container"`
	Image     string `json:"image"`
	Manual    bool   `json:"manual"`
}

type UpgradeList struct {
	Targets  []UpgradeTarget `json:"targets"`
	Warnings []string        `json:"warnings"`
}

func upgradeTargets(w *workload) []UpgradeTarget {
	var out []UpgradeTarget
	for _, ctr := range w.template().Spec.Containers {
		if ctr.Name != "datakit" && !isDatakitImage(ctr.Image) {
			continue
		}
		out = append(out, UpgradeTarget{Namespace: w.meta().Namespace, Kind: w.kind(), Name: w.name(), UID: string(w.meta().UID), Container: ctr.Name, Image: ctr.Image, Manual: w.onDelete() || w.dep != nil && w.dep.Spec.Paused})
	}
	return out
}

// List each kind independently so a namespace-scoped account can still upgrade its own workloads.
func (c *Client) UpgradeTargets(ctx context.Context) UpgradeList {
	out := UpgradeList{Targets: []UpgradeTarget{}, Warnings: []string{}}
	list := func(kind, ns string) error {
		if kind == "DaemonSet" {
			ds, err := c.cs.AppsV1().DaemonSets(ns).List(ctx, metav1.ListOptions{})
			if err != nil {
				return err
			}
			for i := range ds.Items {
				out.Targets = append(out.Targets, upgradeTargets(&workload{ds: &ds.Items[i]})...)
			}
		} else {
			deps, err := c.cs.AppsV1().Deployments(ns).List(ctx, metav1.ListOptions{})
			if err != nil {
				return err
			}
			for i := range deps.Items {
				out.Targets = append(out.Targets, upgradeTargets(&workload{dep: &deps.Items[i]})...)
			}
		}
		return nil
	}
	for _, kind := range []string{"DaemonSet", "Deployment"} {
		err := list(kind, metav1.NamespaceAll)
		if apierrors.IsForbidden(err) && c.Namespace != "" {
			err = list(kind, c.Namespace)
			if err == nil {
				out.Warnings = append(out.Warnings, kind+" 仅有权限列出命名空间 "+c.Namespace)
			}
		}
		if err != nil {
			out.Warnings = append(out.Warnings, fmt.Sprintf("读取 %s 失败：%v", kind, err))
		}
	}
	sort.SliceStable(out.Targets, func(i, j int) bool {
		a, b := out.Targets[i], out.Targets[j]
		if a.Namespace != b.Namespace {
			return a.Namespace < b.Namespace
		}
		if a.Kind != b.Kind {
			return a.Kind < b.Kind
		}
		return a.Name < b.Name
	})
	return out
}

type UpgradeResult struct {
	Target    UpgradeTarget `json:"target"`
	Error     string        `json:"error"`
	Unchanged bool          `json:"unchanged"`
}

func (c *Client) UpgradeImages(ctx context.Context, targets []UpgradeTarget, image string) ([]UpgradeResult, error) {
	image = strings.TrimSpace(image)
	if len(targets) == 0 || image == "" || strings.ContainsAny(image, " \t\r\n") || strings.Contains(image, "://") {
		return nil, fmt.Errorf("请选择实例并填写有效的容器镜像地址")
	}
	results := make([]UpgradeResult, 0, len(targets))
	for _, t := range targets {
		result := UpgradeResult{Target: t}
		if err := c.upgradeImage(ctx, &result, image); err != nil {
			result.Error = err.Error()
		}
		results = append(results, result)
	}
	return results, nil
}

func (c *Client) upgradeImage(ctx context.Context, r *UpgradeResult, image string) error {
	t := r.Target
	if t.Namespace == "" || t.Name == "" {
		return fmt.Errorf("缺少命名空间或名称")
	}
	apps := c.cs.AppsV1()
	var w workload
	var err error
	switch t.Kind {
	case "DaemonSet":
		w.ds, err = apps.DaemonSets(t.Namespace).Get(ctx, t.Name, metav1.GetOptions{})
	case "Deployment":
		w.dep, err = apps.Deployments(t.Namespace).Get(ctx, t.Name, metav1.GetOptions{})
	default:
		return fmt.Errorf("不支持的工作负载类型")
	}
	if err != nil {
		return err
	}
	for _, current := range upgradeTargets(&w) {
		if current.Container != t.Container || current.UID != t.UID {
			continue
		}
		r.Target = current
		if current.Image == image {
			r.Unchanged = true
			return nil
		}
		if current.Image != t.Image {
			return fmt.Errorf("该实例镜像在选择后发生变化，请刷新后重试")
		}
		// Strategic merge keys containers by name. Guard against concurrent template changes.
		patch, err := json.Marshal(map[string]any{
			"metadata": map[string]string{"resourceVersion": w.meta().ResourceVersion},
			"spec": map[string]any{"template": map[string]any{"spec": map[string]any{
				"containers": []map[string]string{{"name": current.Container, "image": image}},
			}}},
		})
		if err != nil {
			return err
		}
		if w.ds != nil {
			_, err = apps.DaemonSets(t.Namespace).Patch(ctx, t.Name, types.StrategicMergePatchType, patch, metav1.PatchOptions{})
		} else {
			_, err = apps.Deployments(t.Namespace).Patch(ctx, t.Name, types.StrategicMergePatchType, patch, metav1.PatchOptions{})
		}
		return err
	}
	return fmt.Errorf("DataKit 实例已变更或不存在，请重新选择")
}
