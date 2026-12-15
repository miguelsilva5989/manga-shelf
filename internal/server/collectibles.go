package server

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"image/jpeg"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// A box barcode can identify several pieces. Copies also have independent
// condition, location and photos, so only the internal id is unique.
const collectibleSchema = `
CREATE TABLE IF NOT EXISTS collectibles (
 id bigserial PRIMARY KEY,
 details jsonb NOT NULL,
 photo bytea,
 revision bigint NOT NULL DEFAULT 1
);
`

type estimate struct {
	Amount   string `json:"amount"`
	Currency string `json:"currency"`
	Source   string `json:"source,omitempty"`
	Date     string `json:"date,omitempty"`
}

func validLink(link string) bool {
	u, err := url.Parse(link)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && len(link) <= 1500
}
func (v estimate) valid() bool {
	if !collectiblePrice.MatchString(v.Amount) || (!validCurrency(v.Currency) && v.Currency != "JPY") {
		return false
	}
	if v.Source == "" {
		return v.Date == ""
	}
	_, err := time.Parse(time.DateOnly, v.Date)
	return validLink(v.Source) && err == nil
}

type collectible struct {
	CatalogArt   string    `json:"catalogArt,omitempty"`
	Height       string    `json:"heightCm"`
	Estimate     *estimate `json:"estimate,omitempty"`
	Name         string    `json:"name"`
	Kind         string    `json:"kind"`
	Status       string    `json:"status"`
	Franchise    string    `json:"franchise"`
	Character    string    `json:"character"`
	Edition      string    `json:"edition"`
	Manufacturer string    `json:"manufacturer"`
	Model        string    `json:"model"`
	Barcode      string    `json:"barcode"`
	Box          bool      `json:"box"`
	Scale        string    `json:"scale"`
	Condition    string    `json:"condition"`
	Location     string    `json:"location"`
	Price        string    `json:"price"`
	Currency     string    `json:"currency"`
	Notes        string    `json:"notes"`
}

var collectibleKinds = []string{"Figure", "Statue", "Collector's edition", "SteelBook", "Replica", "Plush", "Diorama", "Other"}
var collectiblePrice = regexp.MustCompile(`^[0-9]{1,6}(\.[0-9]{1,2})?$`)

func validProductCode(code string) bool {
	if len(code) != 12 && len(code) != 13 {
		return false
	}
	sum := 0
	for i, c := range code {
		if c < '0' || c > '9' {
			return false
		}
		sum += int(c-'0') * (1 + 2*((len(code)-1-i)%2))
	}
	return sum != 0 && sum%10 == 0
}

func (c *collectible) normalize() error {
	if c.CatalogArt != "" && exampleSources[c.CatalogArt] == "" && !allowedProductArt(c.CatalogArt) {
		return errors.New("Choose a supported catalog photo.")
	}
	for _, field := range []*string{&c.Name, &c.Kind, &c.Status, &c.Franchise, &c.Character, &c.Edition, &c.Manufacturer, &c.Model, &c.Barcode, &c.Scale, &c.Condition, &c.Location, &c.Price, &c.Currency, &c.Notes} {
		*field = strings.TrimSpace(*field)
		limit := 240
		if field == &c.Notes {
			limit = 2000
		}
		if strings.ContainsRune(*field, 0) || utf8.RuneCountInString(*field) > limit {
			return errors.New("Use up to 240 characters per field and 2,000 for notes.")
		}
	}
	if c.Name == "" || !slices.Contains(collectibleKinds, c.Kind) || !slices.Contains([]string{"Owned", "Wishlist", "Preordered"}, c.Status) {
		return errors.New("Enter a name and choose a type and status.")
	}
	c.Barcode = strings.NewReplacer(" ", "", "-", "").Replace(c.Barcode)
	if c.Barcode != "" && !validProductCode(c.Barcode) {
		return errors.New("Check the 12 or 13 barcode digits. Use Product ID for other codes.")
	}
	if c.Height != "" {
		if h, err := strconv.ParseFloat(c.Height, 64); err != nil || !collectiblePrice.MatchString(c.Height) || h <= 0 || h > 10000 {
			return errors.New("Check the height in centimetres.")
		}
	}
	if c.Estimate != nil && !c.Estimate.valid() {
		return errors.New("Check the estimated value and source.")
	}
	if c.Price != "" && !collectiblePrice.MatchString(c.Price) || (!validCurrency(c.Currency) && c.Currency != "JPY") {
		return errors.New("Check the purchase price and currency.")
	}
	return nil
}

type savedCollectible struct {
	ID       int64       `json:"id"`
	Revision int64       `json:"revision"`
	Details  collectible `json:"details"`
	HasPhoto bool        `json:"hasPhoto"`
}

func (item *savedCollectible) scan(row interface{ Scan(...any) error }) error {
	var raw []byte
	if err := row.Scan(&item.ID, &item.Revision, &raw, &item.HasPhoto); err != nil {
		return err
	}
	return json.Unmarshal(raw, &item.Details)
}

const collectibleColumns = "id,revision,details,photo IS NOT NULL"

func (s *shelf) collectibles(w http.ResponseWriter, r *http.Request) {
	// Capture the version before querying so a concurrent write always triggers another read.
	version, _ := s.pieceChanges.snapshot()
	w.Header().Set("X-Collectibles-Version", version)
	rows, err := s.DB.QueryContext(r.Context(), "SELECT "+collectibleColumns+" FROM collectibles ORDER BY id DESC")
	if err != nil {
		problem(w, 500, "Could not load collectibles.")
		return
	}
	defer rows.Close()
	list := []savedCollectible{}
	for rows.Next() {
		var item savedCollectible
		if item.scan(rows) != nil {
			problem(w, 500, "Could not read collectibles.")
			return
		}
		list = append(list, item)
	}
	if rows.Err() != nil {
		problem(w, 500, "Could not load collectibles.")
		return
	}
	reply(w, 200, list)
}

func (s *shelf) collectiblePhoto(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var photo []byte
	if err != nil || s.DB.QueryRowContext(r.Context(), "SELECT photo FROM collectibles WHERE id=$1", id).Scan(&photo) != nil || len(photo) == 0 {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Write(photo)
}

func cleanCollectiblePhoto(raw []byte) ([]byte, error) {
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width > 1600 || cfg.Height > 1600 {
		return nil, errors.New("Choose a smaller JPEG photo.")
	}
	img, err := jpeg.Decode(bytes.NewReader(raw))
	var out bytes.Buffer
	if err != nil || jpeg.Encode(&out, img, &jpeg.Options{Quality: 90}) != nil {
		return nil, errors.New("Unreadable collectible photo.")
	}
	return out.Bytes(), nil
}

type collectibleInput struct {
	Details collectible `json:"details"`
	Photo   *[]byte     `json:"photo"`
}

func (v *collectibleInput) prepare() ([]byte, error) {
	if err := v.Details.normalize(); err != nil {
		return nil, err
	}
	if v.Photo == nil || len(*v.Photo) == 0 {
		return nil, nil
	}
	if v.Details.CatalogArt != "" {
		return nil, errors.New("Choose one display photo.")
	}
	return cleanCollectiblePhoto(*v.Photo)
}

func (s *shelf) changeCollectible(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var id, rev int64
	if r.Method != http.MethodPost {
		id, _ = strconv.ParseInt(r.PathValue("id"), 10, 64)
		rev, _ = strconv.ParseInt(r.URL.Query().Get("revision"), 10, 64)
		if id <= 0 || rev <= 0 {
			problem(w, 400, "Invalid collectible or revision.")
			return
		}
	}
	conflict := "This piece changed or was removed. Reload the shelf before editing."
	if r.Method == http.MethodDelete {
		res, err := s.DB.ExecContext(ctx, "DELETE FROM collectibles WHERE id=$1 AND revision=$2", id, rev)
		if err != nil {
			problem(w, 500, "Could not remove this piece.")
			return
		}
		if n, _ := res.RowsAffected(); n == 0 {
			problem(w, 409, conflict)
			return
		}
		s.pieceChanges.notify()
		reply(w, 200, true)
		return
	}
	// Omission retains the photo unless the owner chose catalog art.
	// An explicit empty byte string clears it.
	var input collectibleInput
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 5<<20))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF {
		problem(w, 400, "Check the details and photo size.")
		return
	}
	photo, err := input.prepare()
	if err != nil {
		problem(w, 400, err.Error())
		return
	}
	data, _ := json.Marshal(input.Details)
	var row *sql.Row
	if r.Method == http.MethodPost {
		row = s.DB.QueryRowContext(ctx, "INSERT INTO collectibles(details,photo) VALUES($1,$2) RETURNING "+collectibleColumns, data, photo)
	} else {
		row = s.DB.QueryRowContext(ctx, `UPDATE collectibles SET details=$1,photo=CASE WHEN $3 THEN $2::bytea ELSE photo END,revision=revision+1
    WHERE id=$4 AND revision=$5 RETURNING `+collectibleColumns, data, photo, input.Photo != nil || input.Details.CatalogArt != "", id, rev)
	}
	var item savedCollectible
	if err := item.scan(row); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			problem(w, 409, conflict)
		} else {
			problem(w, 500, "Could not save this piece.")
		}
		return
	}
	s.pieceChanges.notify()
	reply(w, 200, item)
}
