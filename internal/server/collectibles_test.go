package server

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestCollectibleValidation(t *testing.T) {
	for _, code := range []string{"4580590178878", "036000291452", "0036000291452"} {
		if !validProductCode(code) {
			t.Errorf("rejected %s", code)
		}
	}
	for _, code := range []string{"", "0000000000000", "4580590178877", "036000291453", "1234", "abcd590178878"} {
		if validProductCode(code) {
			t.Errorf("accepted %s", code)
		}
	}
	c := collectible{Name: " Monolith ", Kind: "Statue", Status: "Owned", Currency: "EUR"}
	if c.normalize() != nil || c.Name != "Monolith" {
		t.Fatal("unboxed statue should only require a name and defaults")
	}
	c.Box = true
	c.Barcode = "4580-590 178878"
	if c.normalize() != nil || c.Barcode != "4580590178878" {
		t.Fatal("box code")
	}
	for _, change := range []func(*collectible){
		func(c *collectible) { c.Kind = "Book" }, func(c *collectible) { c.Status = "Lost" },
		func(c *collectible) { c.Price = "-1" }, func(c *collectible) { c.Name = " " },
		func(c *collectible) { c.Currency = "ZZZ" }, func(c *collectible) { c.Notes = strings.Repeat("a", 2001) },
		func(c *collectible) { c.Barcode = "1234" },
	} {
		bad := c
		change(&bad)
		if bad.normalize() == nil {
			t.Errorf("accepted %+v", bad)
		}
	}
}

func TestProductSearch(t *testing.T) {
	data := `{"items":[{"ean":"4580590178878","title":"Other"},{"ean":"0036000291452","title":" Model  kit ","brand":"Studio","images":["https://invalid.example/a.png","https://mediacdn.aent-m.com/prod-img/500/52/4293652-3102616.jpg"]}]}`
	hits, err := parseProducts(strings.NewReader(data), "036000291452")
	if err != nil || len(hits) != 1 || hits[0].Name != "Model kit" || hits[0].Barcode != "036000291452" || hits[0].Art == "" {
		t.Fatal(err, hits)
	}
	for _, src := range []string{"http://mediacdn.aent-m.com/prod-img/abc.jpg", "https://mediacdn.aent-m.com.evil.example/prod-img/abc.jpg", "https://i5.walmartimages.com/asr/../abc.jpg", "https://m.media-amazon.com/images/bad.svg", "https://localhost/a.jpg"} {
		if allowedProductArt(src) {
			t.Error("allowed", src)
		}
	}
}

func TestCollectibleScanSchema(t *testing.T) {
	for _, name := range []string{"OpenAI", "Google Gemini", "OpenRouter"} {
		p := provider{Name: name, Model: "vision-test"}
		payload := p.payload([]byte("image"), "collectible")
		var format object
		if name == "OpenAI" {
			format = payload["text"].(object)["format"].(object)
		} else {
			format = payload["response_format"].(object)["json_schema"].(object)
		}
		cols := format["schema"].(object)["properties"].(object)["pieces"].(object)["items"].(object)["properties"].(object)
		if format["name"] != "collectibles" || cols["bounds"] == nil || cols["uncertain"] == nil || cols["franchise"] == nil || cols["books"] != nil || cols["barcode"] != nil {
			t.Fatal("unexpected collectible scan format")
		}
	}
}

func TestVerifiedResearchSourcesAndOffers(t *testing.T) {
	input := `{"status":"completed","output":[{"action":{"sources":[{"url":"https://store.example/piece"},{"url":"https://store.example/box"}]},"results":[{"type":"image_result","image_url":"https://i.ebayimg.com/images/g/test/s-l500.jpg","source_website_url":"https://store.example/piece"}]},{"content":[{"type":"output_text","text":"{\"question\":\"Which base?\",\"matches\":[{\"name\":\"Monolith\",\"kind\":\"Statue\",\"source\":\"https://store.example/piece\",\"price\":\"89.95\",\"currency\":\"EUR\",\"bundle\":false},{\"name\":\"Unknown\",\"kind\":\"Statue\",\"source\":\"https://unverified.example/piece\"},{\"name\":\"Monolith\",\"kind\":\"Statue\",\"source\":\"https://store.example/box\",\"price\":\"300\",\"currency\":\"EUR\",\"bundle\":true}]}"}]}]}`
	matches, question, err := readResearch(strings.NewReader(input), "Statue")
	if err != nil || len(matches) != 2 || question != "Which base?" || matches[0].Art == "" || matches[0].Estimate == nil || matches[0].Estimate.Amount != "89.95" || matches[1].Estimate != nil {
		t.Fatalf("invalid result %v %v %v", matches, question, err)
	}
	if _, _, err = readResearch(strings.NewReader(strings.Replace(input, "completed", "incomplete", 1)), "Figure"); err == nil {
		t.Fatal("accepted incomplete search")
	}
}

func TestOfferDateAndCurrency(t *testing.T) {
	hits, err := parseProducts(strings.NewReader(`{"items":[{"ean":"4580590178878","title":"Figure","offers":[{"price":"20.50","updated_t":1741234672},{"price":30,"currency":"EUR","updated_t":1708252139}]}]}`), "")
	if err != nil || len(hits) != 1 || hits[0].Estimate == nil || hits[0].Estimate.Currency != "USD" || hits[0].Estimate.Date != "2025-03-06" || hits[0].Estimate.Amount != "20.50" {
		t.Fatal(hits, err)
	}
}

func TestGroupVision(t *testing.T) {
	scan := func(value string) ([]scannedPiece, error) {
		data, _ := json.Marshal(object{"status": "completed", "output": []object{{"content": []object{{"type": "output_text", "text": value}}}}})
		return readCollectibleScan(strings.NewReader(string(data)))
	}
	rows, err := scan(`{"pieces":[{"kind":"Statue","name":"First","bounds":{"left":0,"right":450,"top":80,"bottom":800}},{"kind":"Figure","name":"Second","question":"Which edition?","bounds":{"left":601,"right":1111,"top":0,"bottom":1000}}]}`)
	if err != nil || len(rows) != 2 || rows[0].Bounds == nil || rows[1].Bounds != nil || !rows[1].Uncertain {
		t.Fatal(rows, err)
	}
	for _, bad := range []string{`{"pieces":[]}`, `{"pieces":[{"name":"Book","kind":"Manga"}]}`, `{"pieces":[` + strings.Repeat(`{"kind":"Figure"},`, 20) + `{"kind":"Statue"}]}`} {
		if _, err := scan(bad); err == nil {
			t.Error("accepted invalid photo result")
		}
	}
}

func TestCollectibleDisplayChoice(t *testing.T) {
	piece := collectible{Name: "Frieren", Kind: "Figure", Status: "Owned", Currency: "JPY", CatalogArt: "frieren"}
	if err := piece.normalize(); err != nil {
		t.Fatal(err)
	}
	photo := []byte{1, 2}
	input := collectibleInput{Details: piece, Photo: &photo}
	if _, err := input.prepare(); err == nil {
		t.Fatal("cannot retain a personal photo alongside catalog art")
	}
	piece.CatalogArt = "https://invalid.example/photo.jpg"
	if piece.normalize() == nil {
		t.Fatal("accepted unknown artwork URL")
	}
}

func TestManufacturerGalleries(t *testing.T) {
	const page = "https://www.goodsmile.com/en/product/12232/Marin%2BKitagawa%2BSwimsuit%2BVer."
	const root = "/gsc-webrevo-sdk-storage-prd/product/image/"
	data := []byte(`<img src="` + root + `12233/other.jpg"><img src="` + root + `12232/one.jpg">
 <img src="` + root + `12232/one.jpg"><img src="https://www.goodsmile.com` + root + `12232/two.jpg">
 <img src="https://evil.example` + root + `12232/bad.jpg"><img src="` + root + `12232/../bad.jpg">`)
	photos := galleryImages(page, data)
	if len(photos) != 2 || photos[0] != "https://www.goodsmile.com"+root+"12232/one.jpg" || photos[1] != "https://www.goodsmile.com"+root+"12232/two.jpg" {
		t.Fatal(photos)
	}
	const prime = "https://www.prime1studio.com/niera-1-4-scale-2b-yorha-no-2-type-b/SEM-02.html"
	const path = "/on/demandware.static/-/Sites-p1s-master-catalog/default/dw123ab/images/"
	data = []byte(`<a href="` + path + `SEM-01DX/catalog/other.jpg"><a href="` + path + `SEM-02/catalog/right.jpg"><a href="` + path + `SEM-02/media/banner.jpg">`)
	photos = galleryImages(prime, data)
	if len(photos) != 1 || photos[0] != "https://www.prime1studio.com"+path+"SEM-02/catalog/right.jpg" {
		t.Fatal(photos)
	}
	if len(galleryImages(prime+".evil", data)) > 0 || allowedProductArt("https://www.prime1studio.com"+path+"SEM-02/catalog/../unrelated.jpg") {
		t.Error("accepted an untrusted gallery")
	}
}

func TestCollectibleChangeBroadcast(t *testing.T) {
	var changes collectibleChanges
	version, first := changes.snapshot()
	other, second := changes.snapshot()
	if version != other {
		t.Fatal("unstable version")
	}
	changes.notify()
	for _, ch := range []<-chan struct{}{first, second} {
		select {
		case <-ch:
		default:
			t.Fatal("missed a change")
		}
	}
	next, ch := changes.snapshot()
	if next == version {
		t.Fatal("version did not advance")
	}
	select {
	case <-ch:
		t.Fatal("new devices should wait for another change")
	default:
	}
}
