package server

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	_ "image/png"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

var productClient = &http.Client{Timeout: 9 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

type productHit struct {
	Estimate     *estimate `json:"estimate,omitempty"`
	Name         string    `json:"name"`
	Manufacturer string    `json:"manufacturer"`
	Model        string    `json:"model"`
	Barcode      string    `json:"barcode"`
	Art          string    `json:"art,omitempty"`
}

// Only public product-image paths on known CDNs. No redirects, credentials,
// arbitrary hosts or query parameters from a listing or a client.
var productArtURL = regexp.MustCompile(`^https://(cdn\.shopify\.com/s/files/|www\.goodsmile\.com/gsc-webrevo-sdk-storage-prd/|img\.amiami\.com/images/|i\.ebayimg\.com/images/|mediacdn\.aent-m\.com/prod-img/|www\.entertainmentearth\.com/images/|i5\.walmartimages\.com/(asr|seo)/|m\.media-amazon\.com/images/|images-na\.ssl-images-amazon\.com/images/)[a-zA-Z0-9_./+@-]+\.(jpg|jpeg|png|webp)$`)

var primeArtURL = regexp.MustCompile(`^https://www\.prime1studio\.com/on/demandware\.static/-/Sites-p1s-master-catalog/default/dw[0-9a-f]+/images/([A-Za-z0-9_-]+)/catalog/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$`)

func allowedProductArt(src string) bool {
	return len(src) < 1024 && !strings.Contains(src, "..") && (productArtURL.MatchString(src) || primeArtURL.MatchString(src))
}

func parseProducts(reader io.Reader, code string) ([]productHit, error) {
	var data struct {
		Items []struct {
			EAN, UPC, Title, Brand, Model string
			Images                        []string
			Offers                        []struct {
				Price    json.RawMessage
				Currency string
				Updated  int64 `json:"updated_t"`
			}
		}
	}
	if err := json.NewDecoder(io.LimitReader(reader, 2<<20)).Decode(&data); err != nil {
		return nil, err
	}
	hits := []productHit{}
	clean := func(v string) string {
		v = strings.Join(strings.Fields(strings.ReplaceAll(v, "\x00", "")), " ")
		if utf8.RuneCountInString(v) > 240 {
			return string([]rune(v)[:240])
		}
		return v
	}
	for _, raw := range data.Items {
		h := productHit{Name: clean(raw.Title), Manufacturer: clean(raw.Brand), Model: clean(raw.Model), Barcode: raw.EAN}
		if !validProductCode(h.Barcode) {
			h.Barcode = raw.UPC
		}
		if !validProductCode(h.Barcode) {
			h.Barcode = ""
		}
		if h.Name == "" {
			continue
		}
		if code != "" {
			if h.Barcode != code && "0"+h.Barcode != code && h.Barcode != "0"+code {
				continue
			}
			h.Barcode = code
		}
		// Use one dated offer. Keep the currency and age visible, and never
		// substitute the all-time lowest price for an observed listing.
		latest := int64(0)
		for _, o := range raw.Offers {
			price, err := strconv.ParseFloat(strings.Trim(string(o.Price), `"`), 64)
			if err != nil || price <= 0 || o.Updated <= latest || o.Updated > time.Now().Unix() || h.Barcode == "" {
				continue
			}
			if o.Currency == "" {
				o.Currency = "USD"
			}
			v := estimate{Amount: strconv.FormatFloat(price, 'f', 2, 64), Currency: o.Currency, Date: time.Unix(o.Updated, 0).UTC().Format(time.DateOnly), Source: "https://www.upcitemdb.com/upc/" + h.Barcode}
			if v.valid() {
				h.Estimate = &v
				latest = o.Updated
			}
		}
		for _, src := range raw.Images {
			if allowedProductArt(src) {
				h.Art = src
				break
			}
		}
		hits = append(hits, h)
		if len(hits) >= 8 {
			break
		}
	}
	return hits, nil
}

func searchCollectibles(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	code := r.URL.Query().Get("barcode")
	path := "search?s=" + url.QueryEscape(q)
	if code != "" {
		if !validProductCode(code) {
			problem(w, 400, "Check the barcode digits.")
			return
		}
		path = "lookup?upc=" + code
	} else if utf8.RuneCountInString(q) < 2 || utf8.RuneCountInString(q) > 240 {
		problem(w, 400, "Enter a product name or ID.")
		return
	}
	req, _ := http.NewRequestWithContext(r.Context(), "GET", "https://api.upcitemdb.com/prod/trial/"+path, nil)
	req.Header.Set("Accept", "application/json")
	res, err := productClient.Do(req)
	if err != nil {
		problem(w, 502, "Product search unavailable. You can still add this piece manually.")
		return
	}
	defer res.Body.Close()
	if res.StatusCode == 429 {
		problem(w, 429, "UPCitemdb search limit reached. Try later or enter details manually.")
		return
	}
	if res.StatusCode != 200 {
		problem(w, 502, "Product search unavailable. You can still add this piece manually.")
		return
	}
	hits, err := parseProducts(res.Body, code)
	if err != nil {
		problem(w, 502, "Could not read the product listing.")
		return
	}
	reply(w, 200, hits)
}

// These fixed product shots also work for already saved, unboxed pieces.
// Cache only the small, bounded set of known images.
var exampleSources = map[string]string{
	"proof-2b":      "https://www.proof-toy.com/master/wp-content/uploads/2024/06/2B13_0041-683x1024.jpg",
	"proof-2b-2":    "https://www.proof-toy.com/master/wp-content/uploads/2024/06/2B1_0093_B-683x1024.jpg",
	"proof-2b-3":    "https://www.proof-toy.com/master/wp-content/uploads/2024/06/2B4_0098_B-683x1024.jpg",
	"marin-12232":   "https://www.goodsmile.com/gsc-webrevo-sdk-storage-prd/product/image/12232/Lwr2W8q3Fp1QdAYJVSey5x0KRbED7muk.jpg",
	"marin-12232-2": "https://www.goodsmile.com/gsc-webrevo-sdk-storage-prd/product/image/12232/V2PF3UTSYLBxJHEwzqycpWKgQ548N6Ru.jpg",
	"marin-12232-3": "https://www.goodsmile.com/gsc-webrevo-sdk-storage-prd/product/image/12232/Bj30KNW1Cgz4kr8wX2xAsuLnp5JMTfHv.jpg",
	"sem-02":        "https://www.prime1studio.com/on/demandware.static/-/Sites-p1s-master-catalog/default/dw75ca791a/images/SEM-02/catalog/sem-02_a02.jpg",
	"sem-02-2":      "https://www.prime1studio.com/on/demandware.static/-/Sites-p1s-master-catalog/default/dw7d96a3d5/images/SEM-02/catalog/sem-02_a01_press_mini_fix.jpg",
	"sem-02-3":      "https://www.prime1studio.com/on/demandware.static/-/Sites-p1s-master-catalog/default/dw937b7c18/images/SEM-02/catalog/sem-02_a03.jpg",
	"monolith":      "https://static.wixstatic.com/media/52610a_4a371947f3bd49db9865cebc42a29a06~mv2.png",
	"steelbook":     "https://static.wixstatic.com/media/52610a_f26a1a2faa2b48e8ab8a138f5f877813~mv2.png",
	"stalker":       "https://storage.googleapis.com/plaion-helpcenter-static-eu/assets/f933cfa3-8641-4ed6-852c-62f6a320c605.jpg",
	"frieren":       "https://www.goodsmile.com/gsc-webrevo-sdk-storage-prd/product/image/56111/751f1215c9303dc1cfbfb03e3d3b4dfb.jpg",
}
var exampleCache sync.Map

func collectibleArt(w http.ResponseWriter, r *http.Request) {
	src := r.URL.Query().Get("src")
	example := exampleSources[src]
	if example != "" {
		src = example
		if data, ok := exampleCache.Load(src); ok {
			w.Header().Set("Content-Type", http.DetectContentType(data.([]byte)))
			w.Write(data.([]byte))
			return
		}
	} else if !allowedProductArt(src) {
		http.NotFound(w, r)
		return
	}
	req, _ := http.NewRequestWithContext(r.Context(), "GET", src, nil)
	client := productClient
	if example != "" {
		// Some manufacturer galleries are slow on their first request.
		cached := *productClient
		cached.Timeout = 20 * time.Second
		client = &cached
	}
	res, err := client.Do(req)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		http.NotFound(w, r)
		return
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, (4<<20)+1))
	cfg, format, decodeErr := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || len(data) > 4<<20 || decodeErr != nil || cfg.Width > 3200 || cfg.Height > 3200 || (format != "jpeg" && format != "png" && format != "webp") {
		http.NotFound(w, r)
		return
	}
	if example != "" {
		exampleCache.Store(src, data)
	}
	w.Header().Set("Content-Type", "image/"+format)
	w.Write(data)
}

// Product pages sometimes supply a photo even when image search did not.
// Restrict both the page and its declared image to the same manufacturer ID.
var smileProduct = regexp.MustCompile(`^https://www\.goodsmile\.com/(?:en|ja|zh)/product/([0-9]+)(?:/(?:[a-zA-Z0-9_+.~-]|%2[Bb]|%20)*)?/?$`)
var primeProduct = regexp.MustCompile(`^https://www\.prime1studio\.com/[a-zA-Z0-9_-]+/([a-zA-Z0-9_-]+)\.html$`)
var galleryLink = regexp.MustCompile(`(?:src|href|content)=["']([^"']+)["']`)

func manufacturerGallery(ctx context.Context, source string) []string {
	page, _, _ := strings.Cut(source, "?")
	page, _, _ = strings.Cut(page, "#")
	if strings.Contains(page, "..") || (!smileProduct.MatchString(page) && !primeProduct.MatchString(page)) {
		return nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, page, nil)
	if err != nil {
		return nil
	}
	res, err := productClient.Do(req)
	if err != nil {
		return nil
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 512<<10))
	if err != nil {
		return nil
	}
	return galleryImages(page, data)
}

func galleryImages(page string, data []byte) []string {
	smile, prime := smileProduct.FindStringSubmatch(page), primeProduct.FindStringSubmatch(page)
	if smile == nil && prime == nil {
		return nil
	}
	var photos []string
	for _, match := range galleryLink.FindAllSubmatch(data, -1) {
		link := string(match[1])
		if smile != nil {
			const origin = "https://www.goodsmile.com"
			if strings.HasPrefix(link, "/") {
				link = origin + link
			}
			if !strings.HasPrefix(link, origin+"/gsc-webrevo-sdk-storage-prd/product/image/"+smile[1]+"/") {
				continue
			}
		} else {
			if strings.HasPrefix(link, "/") {
				link = "https://www.prime1studio.com" + link
			}
			image := primeArtURL.FindStringSubmatch(link)
			if image == nil || image[1] != prime[1] {
				continue
			}
		}
		if !allowedProductArt(link) {
			continue
		}
		for key, src := range exampleSources {
			if src == link {
				link = key
				break
			}
		}
		if !slices.Contains(photos, link) {
			photos = append(photos, link)
		}
		if len(photos) == 3 {
			break
		}
	}
	return photos
}
