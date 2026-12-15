package catalog

import "testing"

func TestExactDistributorSeries(t *testing.T) {
	const page = `<a href="/series/ABC/magus-of-the-library-art/">Art</a><a href="/series/MO2/magus-of-the-library/">Books</a>`
	if got := distributorSeries("magus-of-the-library", page); got != prh+"/series/MO2/magus-of-the-library/" {
		t.Fatal(got)
	}
	if distributorSeries("magus", page) != "" || distributorSeries("magus-of-the-library", page+`<a href="/series/DEF/magus-of-the-library/">`) != "" {
		t.Fatal("ambiguous series")
	}
	const listing = `<div class="book" ttl="Magus of the Library 9" data-isbn="9798900741482" data-format="Paperback"><div class="img"><a href="/books/853265/magus-of-the-library-9/">
 <script type="application/ld+json">{"mainEntity":[[],{"hasPart":[{"volumeNumber":9,"url":"https://www.penguinrandomhouse.com/books/853265/magus-of-the-library-9","isbn":9798900741482,"inLanguage":"en","bookFormat":"Paperback","datePublished":"2027-05-18"}]}]}</script>`
	list := prhEntries("magus-of-the-library", listing)
	if len(list) != 1 || list[0].Date != "2027-05-18" || list[0].Number != 9 {
		t.Fatal(list)
	}
	list[0].Date = ""
	list[0].ISBN = "9781632368232"
	printDates(listing, list)
	if list[0].Date != "" {
		t.Fatal("used the wrong print ISBN")
	}
}

func TestSevenSeasPrintDates(t *testing.T) {
	const book = `<a class="series-volume" href="https://sevenseasentertainment.com/books/parallel-paradise-vol-1/"> <h3>Parallel Paradise Vol. 1</h3> <b>Release Date</b>: Mar 31, 2020</br> <b>Early Digital:</b> Feb 11, 2020</br> <b>Format:</b> Manga</br> <b>ISBN:</b> 978-1-947804-71-5 </a>`
	entries := seasEntries("parallel-paradise", book+book)
	if len(entries) != 1 || entries[0].Number != 1 || entries[0].Date != "2020-03-31" || entries[0].ISBN != "9781947804715" {
		t.Fatal(entries)
	}
	if len(seasEntries("paradise", book)) != 0 {
		t.Fatal("wrong series")
	}
}

func TestPublisherSpellingVariants(t *testing.T) {
	paths := ivreaPaths("One Punch-Man")
	if len(paths) != 2 || paths[0] != "onepunchman" || paths[1] != "one-punch-man" || ivreaPaths("SPY × FAMILY")[0] != "spyxfamily" || len(ivreaPaths("")) != 0 {
		t.Fatal(paths)
	}
	const page = `<div class="book" ttl="Don't Toy With Me, Miss Nagatoro 6" data-isbn="9781949980981" data-format="Paperback"><div class="img"><a href="/books/663677/dont-toy-with-me-miss-nagatoro-6-by-nanashi/">`
	if list := prhEntries("don-t-toy-with-me-miss-nagatoro", page); len(list) != 1 || list[0].Number != 6 {
		t.Fatal(list)
	}
	if _, list := distributedBooks(t.Context(), "don-t-toy-with-me-miss-nagatoro", "vertical", "Hardcover"); len(list) != 0 {
		t.Fatal("mixed print formats")
	}
}
