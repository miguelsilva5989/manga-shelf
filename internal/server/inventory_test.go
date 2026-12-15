package server

import (
	"strings"
	"testing"
)

func TestReadInventoryMove(t *testing.T) {
	for _, tc := range []struct{ location, want string }{
		{"  Bookcase  B ·  Shelf 2   ", "Bookcase B · Shelf 2"},
		{strings.Repeat("本", 100), strings.Repeat("本", 100)},
		{"", ""},
	} {
		move, err := readInventoryMove(strings.NewReader(`{"books":[{"id":1,"location":""},{"id":2,"location":"A"}],"location":"` + tc.location + `"}`))
		if err != nil || *move.Location != tc.want || *move.Books[1].Location != "A" {
			t.Fatalf("unexpected move %#v, error %v", move, err)
		}
	}
}

func TestRejectInvalidInventoryMove(t *testing.T) {
	for _, input := range []string{
		`{"books":[],"location":"A"}`,
		`{"books":[{"id":0,"location":""}],"location":"A"}`,
		`{"books":[{"id":1}],"location":"A"}`,
		`{"books":[{"id":1,"location":null}],"location":"A"}`,
		`{"books":[{"id":1,"location":""},{"id":1,"location":"B"}],"location":"A"}`,
		`{"books":[{"id":1,"location":""}]}`,
		`{"books":[{"id":1,"location":""}],"location":null}`,
		`{"books":[{"id":1,"location":""}],"location":"  "}`,
		`{"books":[{"id":1,"location":""}],"location":"\u0000"}`,
		`{"books":[{"id":1,"location":""}],"location":"` + strings.Repeat("本", 101) + `"}`,
		`{"books":[{"id":1,"location":""}],"location":"A"}{}`,
	} {
		if _, err := readInventoryMove(strings.NewReader(input)); err == nil {
			t.Errorf("accepted invalid request %s", input)
		}
	}
}
