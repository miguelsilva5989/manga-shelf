package catalog

import (
	"strings"

	"app/internal/library"
)

func imprintFamily(ed string) string {
	switch Slug(ed) {
	case "kodansha", "kodansha-usa", "kodansha-comics", "vertical", "vertical-comics":
		return "kodansha"
	case "ghost-ship", "seven-seas", "seven-seas-entertainment":
		return "seven-seas"
	case "viz", "viz-media", "viz-media-llc", "shonen-jump", "shonen-sunday", "viz-signature", "shojo-beat":
		return "viz"
	case "ivrea", "editorial-ivrea", "ivrea-espana":
		return "ivrea"
	}
	return Slug(ed)
}

func VerifyAlias(b Book, alias library.CatalogAlias, r *Report, owned map[int]string) bool {
	if r == nil || len(owned) == 0 || len(r.Releases) == 0 {
		return false
	}
	exact := false
	for _, v := range r.Releases {
		if code := owned[v.Number]; code != "" {
			if code != v.ISBN {
				return false
			}
			exact = true
		}
	}
	if exact {
		return true
	}
	// Without a saved ISBN, a different subtitle needs a second identifier
	// from the existing distributor jacket, in addition to the name and imprint.
	if b.Edition == "" || imprintFamily(alias.Edition) != imprintFamily(b.Edition) {
		return false
	}
	a, z := strings.ReplaceAll(Slug(b.Title), "-", ""), strings.ReplaceAll(Slug(alias.Title), "-", "")
	if a == "" || z == "" {
		return false
	}
	if a == z {
		return true
	}
	if len(a) < 5 || !strings.HasPrefix(z, a) {
		return false
	}
	for _, v := range r.Releases {
		if v.Label() == b.Volume && library.ValidISBN(v.ISBN) && b.ArtworkURL != "" && strings.Split(v.Cover, "?")[0] == strings.Split(b.ArtworkURL, "?")[0] {
			return true
		}
	}
	return false
}
