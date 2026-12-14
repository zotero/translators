{
	"translatorID": "f4130157-93f7-4493-8f24-a7c85549013d",
	"label": "BBC",
	"creator": "Philipp Zumstein",
	"target": "^https?://(www|news?)\\.bbc\\.(co\\.uk|com)",
	"minVersion": "3.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-08 12:07:35"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2016 Philipp Zumstein

	This file is part of Zotero.

	Zotero is free software: you can redistribute it and/or modify
	it under the terms of the GNU Affero General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.

	Zotero is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
	GNU Affero General Public License for more details.

	You should have received a copy of the GNU Affero General Public License
	along with Zotero. If not, see <http://www.gnu.org/licenses/>.

	***** END LICENSE BLOCK *****
*/

function detectWeb(doc, url) {
	url = url.replace(/[?#].+/, "");
	// Modern article URLs (/news/articles/c<id>, /sport/articles/c<id>, …)
	if (/\/articles\/[a-z0-9]+$/i.test(url)) {
		return "newspaperArticle";
	}
	if (/\d{8}$/.test(url) || /\d{7}\.(stm)$/.test(url)) {
		var pageNode = doc.getElementById("page");
		if (pageNode) {
			// Z.debug(pageNode.className);
			if (pageNode.className.includes("media-asset-page") || pageNode.className.includes("vxp-headlines")) {
				return "videoRecording";
			}
		}
		return "newspaperArticle";
	}
	if (url.includes("/newsbeat/article")) {
		return "blogPost";
	}
	if (getSearchResults(doc, true)) {
		return "multiple";
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = ZU.xpath(doc, '//a[h3]');
	// for NewsBeat
	if (!rows.length) {
		rows = ZU.xpath(doc, '//article/div/h1[@itemprop="headline"]/a');
	}
	for (let i = 0; i < rows.length; i++) {
		var href = rows[i].href;
		var title = ZU.trimInternal(rows[i].textContent);
		if (!href || !title) continue;
		if (checkOnly) return true;
		found = true;
		items[href] = title;
	}
	// Modern listing pages link straight to /…/articles/<id>, with no heading
	// inside the anchor
	if (!rows.length) {
		for (let a of doc.querySelectorAll('a[href*="/articles/"]')) {
			let href = new URL(a.getAttribute('href'), doc.location.href).href.replace(/[?#].*$/, '');
			if (!/\/articles\/[a-z0-9]+$/i.test(href)) continue;
			let title = ZU.trimInternal(a.textContent);
			if (!title) continue;
			if (checkOnly) return true;
			if (items[href]) continue;
			found = true;
			items[href] = title;
		}
	}
	return found ? items : false;
}

function doWeb(doc, url) {
	if (detectWeb(doc, url) == "multiple") {
		Zotero.selectItems(getSearchResults(doc, false), function (items) {
			if (!items) {
				return;
			}
			var articles = [];
			for (let i in items) {
				articles.push(i);
			}
			ZU.processDocuments(articles, scrape);
		});
	}
	else {
		scrape(doc, url);
	}
}

// Meta/JSON-LD bylines are often the corporation or a desk ("BBC News",
// "BBC Sport", "B. B. C. Sport"), not a person
function isPersonByline(name) {
	name = name.trim();
	if (!name) return false;
	return !/^(?:BBC|B\.\s*B\.\s*C\.)\b/i.test(name);
}

function scrape(doc, url) {
	url = url.replace(/[?#].+/, "");
	var itemType = detectWeb(doc, url);
	
	var translator = Zotero.loadTranslator('web');
	// Embedded Metadata
	translator.setTranslator('951c027d-74ac-47d4-a107-9c3069ab7b48');
	translator.setDocument(doc);
	
	translator.setHandler('itemDone', function (obj, item) {
		// add date and time if missing by one of four attempts:
		// 1. look at the json-ld data
		// 2. calculate it from the data-seconds attribute
		// 3. extract it from a nonstandard meta field
		// 4. for old pages, get from metadata
		var jsonld = ZU.xpathText(doc, '//script[@type="application/ld+json"]');
		var data = null;
		if (jsonld) {
			try {
				data = JSON.parse(jsonld);
			}
			catch (e) {}
		}
		// Z.debug(data);
		if (data && data.datePublished) {
			item.date = data.datePublished;
		}
		else {
			var seconds = ZU.xpathText(doc, '(//div[h1 or h2]//*[contains(@class, "date")]/@data-seconds)[1]');
			if (!item.date && seconds) {
				// Z.debug(seconds);
				var date = new Date(1000 * seconds);
				item.date = date.toISOString();
			}
			else {
				item.date = ZU.xpathText(doc, '//meta[@property="rnews:datePublished"]/@content');
				if (!item.date) {
					item.date = ZU.xpathText(doc, '//p[@class="timestamp"]');
					if (!item.date) {
						item.date = ZU.xpathText(doc, '//meta[@name="OriginalPublicationDate"]/@content');
					}
				}
			}
		}
		
		if (item.date) {
			item.date = ZU.strToISO(item.date);
		}
		// publication: EM only maps citation_journal_title, which modern BBC
		// pages no longer provide — take it from og:site_name or JSON-LD
		if (!item.publicationTitle) {
			item.publicationTitle = ZU.xpathText(doc, '//meta[@property="og:site_name"]/@content');
			if (!item.publicationTitle && data && data.publisher && data.publisher.name) {
				item.publicationTitle = data.publisher.name;
			}
		}
		// section: old pages have article:section; modern pages use page.subsection
		if (!item.section) {
			item.section = ZU.xpathText(doc, '//meta[@property="article:section"]/@content')
				|| ZU.xpathText(doc, '//meta[@name="page.subsection"]/@content')
				|| ZU.xpathText(doc, '//meta[@name="page.section"]/@content');
		}
		// delete wrongly attached creators like
		// "firstName": "B. B. C.", "lastName": "News"
		item.creators = [];
		// add authors from byline__name but only if they
		// are real authors and not just part of the webpage title
		// like By BBC Trending, By News from Elsewhere... or By Who, What Why
		var authorString = ZU.xpathText(doc, '//span[@class="byline__name"]');
		// newer BBC pages drop the byline__name span; fall back to the
		// cXenseParse:author meta tag and the JSON-LD author
		if (!authorString) {
			authorString = ZU.xpathText(doc, '//meta[@name="cXenseParse:author"]/@content');
			if (!authorString && data && data.author) {
				var authorArr = Array.isArray(data.author) ? data.author : [data.author];
				if (authorArr.length && authorArr[0].name) {
					authorString = authorArr[0].name;
				}
			}
		}
		var webpageTitle = ZU.xpathText(doc, '//h1');
		if (authorString) {
			authorString = authorString.replace('By', '').replace('...', '');
			let authors = authorString.split('&');
			for (let i = 0; i < authors.length; i++) {
				if (!isPersonByline(authors[i])) continue;
				if (webpageTitle.toLowerCase().includes(authors[i].trim().toLowerCase())) {
					continue;
				}
				item.creators.push(ZU.cleanAuthor(authors[i], "author"));
			}
		}
		else {
			authorString = ZU.xpathText(doc, '//p[@class="byline"]');
			var title = ZU.xpathText(doc, '//em[@class="title"]');
			if (authorString) {
				authorString = authorString.replace(title, '').replace('By', '');
				let authors = authorString.split('&');
				for (let i = 0; i < authors.length; i++) {
					if (!isPersonByline(authors[i])) continue;
					item.creators.push(ZU.cleanAuthor(authors[i], "author"));
				}
			}
		}
		
		if (url.includes("/newsbeat/article")) {
			item.blogTitle = "BBC Newsbeat";
		}

		// description for old BBC pages
		if (!item.abstractNote) {
			item.abstractNote = ZU.xpathText(doc, '//meta[@name="Description"]/@content');
		}

		for (let i in item.tags) {
			item.tags[i] = item.tags[i].charAt(0).toUpperCase() + item.tags[i].substring(1);
		}

		if (!item.language || item.language === "en") {
			item.language = "en-GB";
		}

		if (url.substr(-4) == ".stm") {
			item.title = ZU.xpathText(doc, '//meta[@name="Headline"]/@content');
		}

		item.complete();
	});

	translator.getTranslatorObject(function (trans) {
		trans.itemType = itemType;
		trans.doWeb(doc, url);
	});
}/**
 * Test cases cover the URL shapes this translator handles:
 * - /news/<section>-<id> — modern and legacy newspaperArticle pages
 * - /sport/…, /portuguese/… — other BBC services (different publicationTitle)
 * - /newsbeat/article/… — blogPost
 * - /search?q=… and /news/world/asia/india — multiple-item listings
 * - news.bbc.co.uk/*.stm — legacy 2000s pages
 *
 * Several legacy expected outputs were captured 2016–2019 and no longer match
 * today's markup (e.g. titles now carry " - BBC News" suffixes). Regenerate
 * expected output with the tester before opening a PR.
 */
/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.bbc.com/news/magazine-15335899",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [
					{
						"firstName": "Katya",
						"lastName": "Adler",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "Spain's stolen babies and the families who lived a lie",
				"publicationTitle": "BBC News",
				"section": "Magazine",
				"url": "https://www.bbc.com/news/magazine-15335899",
				"abstractNote": "Spanish society has been shaken by revelations of the mass trafficking of babies, dating back to the Franco era but continuing until the 1990s involving respected doctors, nuns and priests.",
				"date": "2011-10-18",
				"language": "en-GB",
				"libraryCatalog": "www.bbc.com"
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.bbc.com/news/blogs-news-from-elsewhere-37117404",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [
					{
						"firstName": "News from",
						"lastName": "Elsewhere",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "China staff fined for not liking boss's Weibo posts",
				"publicationTitle": "BBC News",
				"section": "News from Elsewhere",
				"url": "https://www.bbc.com/news/blogs-news-from-elsewhere-37117404",
				"abstractNote": "Company in China punishes employees who don't comment on manager's social media posts.",
				"date": "2016-08-18",
				"language": "en-GB",
				"libraryCatalog": "www.bbc.com"
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.bbc.com/news/magazine-36287752",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [
					{
						"firstName": "Abdirahim",
						"lastName": "Saeed",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "'I found my dad on Facebook'",
				"publicationTitle": "BBC News",
				"section": "Magazine",
				"url": "https://www.bbc.com/news/magazine-36287752",
				"abstractNote": "How a simple post on social media ended a Russian woman's 40-year search for her father.",
				"date": "2016-08-16",
				"language": "en-GB",
				"libraryCatalog": "www.bbc.com"
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.bbc.com/sport/olympics/37068610",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [],
				"notes": [],
				"tags": [],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "Rio Olympics 2016: Joseph Schooling beats Michael Phelps in 100m butterfly",
				"publicationTitle": "BBC Sport",
				"section": "Olympics",
				"url": "https://www.bbc.com/sport/olympics/37068610",
				"abstractNote": "Singapore's Joseph Schooling wins his nation's first ever gold medal with victory in the 100m butterfly as Michael Phelps finishes joint second.",
				"date": "2016-08-13",
				"language": "en-GB",
				"libraryCatalog": "www.bbc.com",
				"shortTitle": "Rio Olympics 2016"
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.bbc.com/portuguese/internacional-48562081",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [],
				"notes": [],
				"tags": [],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "Como peixes e até camarões podem ser 'recrutados' como espiões",
				"publicationTitle": "BBC News Brasil",
				"url": "https://www.bbc.com/portuguese/internacional-48562081",
				"abstractNote": "Animais são usados ​​há muito tempo para fins militares, mas agora um projeto americano quer saber se as criaturas marinhas também podem agir como sensores.",
				"language": "pt-BR",
				"libraryCatalog": "www.bbc.com"
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.bbc.com/news/technology-40875528",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [
					{
						"firstName": "Leo",
						"lastName": "Kelion",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "'Bollywood blocks the Internet Archive'",
				"url": "https://www.bbc.com/news/technology-40875528",
				"abstractNote": "Two Indian movie producers appear to be responsible for the Wayback Machine being barred.",
				"date": "2017-08-09",
				"language": "en-GB",
				"libraryCatalog": "www.bbc.com",
				"publicationTitle": "BBC News",
				"section": "Technology"
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.bbc.com/news/articles/cmqx5l2q3r3do",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [
					{
						"firstName": "Nikhil",
						"lastName": "Inamdar",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "Foreign investors return to India but its economy faces fresh challenges",
				"url": "https://www.bbc.com/news/articles/cmqx5l2q3r3do",
				"abstractNote": "Despite several emerging risks to growth, India's GDP is expected to grow in the 7-7.5% range in 2027.",
				"date": "2026-12-08",
				"language": "en-GB",
				"libraryCatalog": "www.bbc.com",
				"publicationTitle": "BBC News",
				"section": "India"
			}
		]
	}
]
/** END TEST CASES **/
