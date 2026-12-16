package catalog

import (
	"testing"

	"github.com/BurntSushi/toml"
)

func TestCollectorSamples(t *testing.T) {
	samples, err := Samples()
	if err != nil {
		t.Fatal(err)
	}
	for _, sample := range samples {
		t.Run(sample.ID, func(t *testing.T) {
			var doc struct {
				Inputs map[string]any `toml:"inputs"`
			}
			if _, err := toml.Decode(sample.Sample, &doc); err != nil {
				t.Fatal(err)
			}
			if doc.Inputs[sample.Input] == nil {
				t.Fatalf("missing inputs.%s", sample.Input)
			}
		})
	}
}
