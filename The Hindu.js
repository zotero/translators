{
	"translatorID": "06142d59-fa9c-48c3-982b-6e7c67d3d6b8",
	"label": "The Hindu",
	"creator": "Philipp Zumstein",
	"target": "^https?://www\\.thehindu\\.com/",
	"minVersion": "3.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-08 12:13:00"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2017 Philipp Zumstein
	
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

/**
This translator interfaces with www.thehindu.com on the current content
of the newspaper. The other translator "The Hindu (old)" deals with older
content (pre 2009)
**/

function detectWeb(doc, url) {
	if (url.indexOf('.ece')>-1) {
		if (url.includes('/podcast/') || ZU.xpathText(doc, '//meta[@property="article:section"]/@content') == 'Podcast') {
			return "podcast";
		}
		return "newspaperArticle";
	} else if (url.indexOf('/search/?') && getSearchResults(doc, true)) {
		return "multiple";
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = ZU.xpath(doc, '//div[contains(@class, "story-card-33-news") or contains(@class, "story-card-news")]//a[contains(@href, ".ece")]');
	for (var i=0; i<rows.length; i++) {
		var href = rows[i].href;
		var title = ZU.trimInternal(rows[i].textContent);
		if (!href || !title) continue;
		if (checkOnly) return true;
		found = true;
		items[href] = title;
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
			for (var i in items) {
				articles.push(i);
			}
			ZU.processDocuments(articles, scrape);
		});
	} else {
		scrape(doc, url);
	}
}

function scrape(doc, url) {
	var isPodcast = url.includes('/podcast/')
		|| ZU.xpathText(doc, '//meta[@property="article:section"]/@content') == 'Podcast';
	var translator = Zotero.loadTranslator('web');
	// Embedded Metadata
	translator.setTranslator('951c027d-74ac-47d4-a107-9c3069ab7b48');
	//translator.setDocument(doc);
	
	translator.setHandler('itemDone', function (obj, item) {
		var creatorType = isPodcast ? 'podcaster' : 'author';
		//fix the authors
		var authors = ZU.xpath(doc, '//div[contains(@class, "author-container")]/span');
		if (!authors.length) {
			authors = ZU.xpath(doc, '//div[contains(@class, "author-name")]');
		}
		if (authors.length > 0) {
			item.creators = [];
			for (var i = 0; i < authors.length; i++) {
				insertCreator(authors[i].textContent, item, creatorType);
			}
		}
		var ldScripts = ZU.xpath(doc, '//script[@type="application/ld+json"]');
		var audioObj = null;
		var newsObj = null;
		for (var j = 0; j < ldScripts.length; j++) {
			var data = null;
			try {
				data = JSON.parse(ldScripts[j].textContent);
			}
			catch (e) {}
			if (data && data['@type'] == 'NewsArticle') {
				newsObj = data;
			}
			else if (data && data['@type'] == 'AudioObject') {
				audioObj = data;
			}
		}
		if (!item.creators.length && newsObj && newsObj.author) {
			var ldAuthors = Array.isArray(newsObj.author) ? newsObj.author : [newsObj.author];
			for (var k = 0; k < ldAuthors.length; k++) {
				if (ldAuthors[k] && ldAuthors[k].name) {
					insertCreator(ldAuthors[k].name, item, creatorType);
				}
			}
		}
		if (!item.date) {
			item.date = ZU.xpathText(doc, '//meta[@name="publish-date"]/@content');
		}
		var utcontainer = ZU.xpathText(doc, '(//div[contains(@class, "ut-container")]/span)[1]');
		//test that we are not already in the date node (name of places should not contain any number)
		if (utcontainer && !utcontainer.match(/\d/g)) {
			item.place = ZU.capitalizeTitle(utcontainer.replace(/,\s*$/, ''), true);
		}
		item.language = "en-IN";
		if (isPodcast) {
			delete item.section;
			delete item.publicationTitle;
			delete item.ISSN;
			item.publisher = "The Hindu";
			if (audioObj) {
				if (audioObj.encodingFormat && !item.audioFileType) {
					item.audioFileType = audioObj.encodingFormat.toUpperCase();
				}
				if (audioObj.name && audioObj.name.includes(' | ') && !item.seriesTitle) {
					item.seriesTitle = audioObj.name.split(' | ').pop().trim();
				}
			}
		}
		else {
			item.publicationTitle = "The Hindu";
			item.ISSN = "0971-751X";
		}
		item.complete();
	});

	translator.getTranslatorObject(function(trans) {
		trans.itemType = isPodcast ? "podcast" : "newspaperArticle";
		trans.doWeb(doc, url);
	});
}


/* Check for some author name conventions unique to the Hindu */
/* Right now we are using the following:

  1) PTI, a news agency, is often credited as an author on The
  Hindu articles. We just change the author status to
  "contributor", and retain the capitalization.

  2) Some articles are bylined "Special Correspondent". Again, we
  change the author status to "contributor".

*/
function insertCreator(authorName, newItem, creatorType) {
	authorName = ZU.trimInternal(authorName || '');
	if (!authorName) return;
	authorName = ZU.capitalizeTitle(authorName.toLowerCase(), true);
	if (authorName == "Pti") {
		newItem.creators.push({
			lastName: "PTI",
			creatorType: 'contributor',
			fieldMode: 1
		});
	} else if (authorName == "Special Correspondent") {
		newItem.creators.push({
			lastName: "Special Correspondent",
			creatorType: 'contributor',
			fieldMode: 1
		});
	} else {
		newItem.creators.push(ZU.cleanAuthor(authorName, creatorType || "author"));
	}
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "http://www.thehindu.com/news/national/telegram-no-more-stop-100-stop/article4914819.ece",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [
					{
						"firstName": "Shiv Sahay",
						"lastName": "Singh",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [
					{
						"tag": "BSNL"
					},
					{
						"tag": "Telegram"
					},
					{
						"tag": "Telegram service discontinuation"
					},
					{
						"tag": "Telegraph service"
					}
				],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "Telegram no more STOP 100 STOP",
				"publicationTitle": "The Hindu",
				"section": "India",
				"date": "2013-07-14T17:42:52+05:30",
				"url": "https://www.thehindu.com/news/national/telegram-no-more-stop-100-stop/article4914819.ece",
				"abstractNote": "India bids adieu to the telegram after 163 years",
				"language": "en-IN",
				"libraryCatalog": "www.thehindu.com",
				"ISSN": "0971-751X"
			}
		]
	},
	{
		"type": "web",
		"url": "http://www.thehindu.com/features/once-favoured-now-forgotten/article4912011.ece?homepage=true",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [
					{
						"firstName": "Anusha",
						"lastName": "Parthasarathy",
						"creatorType": "author"
					},
					{
						"firstName": "Lakshmi",
						"lastName": "Krupa",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [
					{
						"tag": "Cassette tapes"
					},
					{
						"tag": "Dial-up"
					},
					{
						"tag": "Floppy discs"
					},
					{
						"tag": "Gramophone"
					},
					{
						"tag": "Pager"
					},
					{
						"tag": "Roll films"
					},
					{
						"tag": "Transistor radio"
					},
					{
						"tag": "Typewriter"
					},
					{
						"tag": "VCR"
					}
				],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "Once favoured, now forgotten",
				"publicationTitle": "The Hindu",
				"section": "Metroplus",
				"date": "2013-07-14T18:29:36+05:30",
				"url": "https://www.thehindu.com/features/metroplus/once-favoured-now-forgotten/article4912011.ece",
				"abstractNote": "An important part of people’s lives for many years, the telegram is now no more. And, we can’t help but think of such integral aspects of our growing up years that have now disappeared or have become less significant. Though they have moved aside  so we could embrace a better lifestyle, they will always remain an ode to an age when life was much simpler. Anusha Parthasarathy and Lakshmi Krupa press the rewind button",
				"language": "en-IN",
				"libraryCatalog": "www.thehindu.com",
				"ISSN": "0971-751X"
			}
		]
	},
	{
		"type": "web",
		"url": "http://www.thehindu.com/business/Economy/petrol-prices-to-go-up-by-rs-155-per-litre/article4914855.ece",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [
					{
						"lastName": "PTI",
						"creatorType": "contributor",
						"fieldMode": 1
					}
				],
				"notes": [],
				"tags": [
					{
						"tag": "Petrol price hike"
					},
					{
						"tag": "Rupee fall"
					},
					{
						"tag": "oil imports"
					},
					{
						"tag": "oil marketing companies"
					}
				],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "Petrol prices to go up by Rs. 1.55 per litre",
				"publicationTitle": "The Hindu",
				"section": "Economy",
				"date": "2013-07-14T17:57:17+05:30",
				"url": "https://www.thehindu.com/business/Economy/petrol-prices-to-go-up-by-rs-155-per-litre/article4914855.ece",
				"abstractNote": "This is the fourth increase since June. It was raised by 75 paise on June 1, followed by a Rs. 2 per litre increase on June 16 and a Rs. 1.82 per litre hike on June 29.",
				"language": "en-IN",
				"libraryCatalog": "www.thehindu.com",
				"ISSN": "0971-751X"
			}
		]
	},
	{
		"type": "web",
		"url": "http://www.thehindu.com/opinion/columns/Chandrasekhar/the-forgotten-software-boom/article4914571.ece",
		"items": [
			{
				"itemType": "newspaperArticle",
				"creators": [],
				"notes": [],
				"tags": [
					{
						"tag": "IT industry"
					},
					{
						"tag": "ITeS"
					},
					{
						"tag": "NASSCOM"
					},
					{
						"tag": "economic slowdown"
					}
				],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"title": "The forgotten software boom",
				"publicationTitle": "The Hindu",
				"section": "Chandrasekhar",
				"date": "2013-07-14T13:57:47+05:30",
				"url": "https://www.thehindu.com/opinion/columns/Chandrasekhar/the-forgotten-software-boom/article4914571.ece",
				"abstractNote": "Chandrasekhar News:The forgotten software boom",
				"language": "en-IN",
				"libraryCatalog": "www.thehindu.com",
				"ISSN": "0971-751X"
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.thehindu.com/podcast/can-air-pollution-affect-our-mental-health-in-focus-podcast/article71761135.ece",
		"items": [
			{
				"itemType": "podcast",
				"creators": [
					{
						"firstName": "Shiksha",
						"lastName": "Jural",
						"creatorType": "podcaster"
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
				"title": "Can air pollution affect our mental health? | In Focus Podcast",
				"url": "https://www.thehindu.com/podcast/can-air-pollution-affect-our-mental-health-in-focus-podcast/article71761135.ece",
				"abstractNote": "Explores how air pollution may impact mental health, linking PM2.5 exposure to anxiety, depression, and neuropsychiatric risks in India.",
				"language": "en-IN",
				"audioFileType": "MP3",
				"seriesTitle": "In Focus Podcast",
				"shortTitle": "Can air pollution affect our mental health?"
			}
		]
	}
]
/** END TEST CASES **/
