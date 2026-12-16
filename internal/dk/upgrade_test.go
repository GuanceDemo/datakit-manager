package dk

import (
	"context"
	"testing"

	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes/fake"
)

func TestUpgradeMixedWorkloads(t *testing.T) {
	ctx := context.Background()
	ds := officialDS(false)
	ds.Spec.UpdateStrategy.Type = appsv1.OnDeleteDaemonSetStrategyType
	dep := &appsv1.Deployment{ObjectMeta: metav1.ObjectMeta{Name: "receiver", Namespace: "other"}, Spec: appsv1.DeploymentSpec{Template: corev1.PodTemplateSpec{Spec: corev1.PodSpec{Containers: []corev1.Container{
		{Name: "sidecar", Image: "proxy:1"}, {Name: "datakit", Image: "private/collector:2", Args: []string{"start"}},
	}}}}}
	other := dep.DeepCopy()
	other.Name = "ignored"
	other.Spec.Template.Spec.Containers = other.Spec.Template.Spec.Containers[:1]
	untouched := ds.DeepCopy()
	untouched.Name = "untouched"
	sts := &appsv1.StatefulSet{ObjectMeta: metav1.ObjectMeta{Name: "stateful", Namespace: "other"}, Spec: appsv1.StatefulSetSpec{Template: dep.Spec.Template}}
	cs := fake.NewSimpleClientset(ds, dep, other, untouched, sts)
	c := NewClientFor(cs, ds.Namespace)
	list := c.UpgradeTargets(ctx)
	if len(list.Targets) != 3 || !list.Targets[0].Manual || list.Targets[2].Namespace != "other" {
		t.Fatalf("%+v", list)
	}
	picked := []UpgradeTarget{list.Targets[0], list.Targets[2]}
	image := "registry:5000/private/datakit:3"
	results, err := c.UpgradeImages(ctx, picked, image)
	if err != nil || len(results) != 2 || results[0].Error != "" || results[1].Error != "" {
		t.Fatalf("%v %+v", err, results)
	}
	got, _ := cs.AppsV1().Deployments("other").Get(ctx, "receiver", metav1.GetOptions{})
	ctrs := got.Spec.Template.Spec.Containers
	if ctrs[0].Image != "proxy:1" || ctrs[1].Image != image || ctrs[1].Args[0] != "start" {
		t.Fatalf("%+v", ctrs)
	}
	updated := c.UpgradeTargets(ctx).Targets
	if updated[0].Image != image || updated[1].Image != list.Targets[1].Image {
		t.Fatalf("%+v", updated)
	}
	results, err = c.UpgradeImages(ctx, []UpgradeTarget{picked[0], updated[2]}, image+"-new")
	if err != nil || results[0].Error == "" || results[1].Error != "" {
		t.Fatalf("partial result: %+v %v", results, err)
	}
	results, _ = c.UpgradeImages(ctx, picked[:1], image)
	if !results[0].Unchanged {
		t.Fatalf("%+v", results)
	}
}
