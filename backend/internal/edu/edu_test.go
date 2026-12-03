package edu

import "testing"

func TestCovers(t *testing.T) {
	base := Status{Active: true, Kind: "institution", PackID: "manual_1", Institution: "A School", Role: "admin"}
	if !Covers(base) {
		t.Error("an active institution pack with every app places its administrator")
	}
	cases := map[string]Status{
		"inactive":       {Kind: "institution", PackID: "p", Institution: "A", Role: "admin"},
		"personal":       {Active: true, Kind: "personal", PackID: "p", Institution: "A", Role: "admin"},
		"no pack id":     {Active: true, Kind: "institution", Institution: "A", Role: "admin"},
		"no name":        {Active: true, Kind: "institution", PackID: "p", Institution: " ", Role: "admin"},
		"trial":          {Active: true, Kind: "institution", PackID: "p", Institution: "A", Role: ""},
		"revU not in it": {Active: true, Kind: "institution", PackID: "p", Institution: "A", Role: "member", Apps: []string{"schedu"}},
	}
	for name, st := range cases {
		if Covers(st) {
			t.Errorf("%s: must not place anyone", name)
		}
	}
	withRevU := base
	withRevU.Role, withRevU.Apps = "member", []string{"schedu", "revu"}
	if !Covers(withRevU) {
		t.Error("a pack limited to apps that include revU places its users")
	}
}
