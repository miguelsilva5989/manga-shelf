package catalog

import (
	"regexp"
	"strconv"
	"strings"
)

var printPrice = regexp.MustCompile(`<span class="type-md type-lg--md type-xl--lg line-solid weight-bold">\$([0-9]+\.[0-9]{2})\*`)
var yenPrice = regexp.MustCompile(`<p class="book-price">\$([0-9]+\.[0-9]{2}) US`)

func cents(price string) int {
	n, _ := strconv.Atoi(strings.ReplaceAll(price, ".", ""))
	if n < 1 || n > 99999999 {
		return 0
	}
	return n
}
