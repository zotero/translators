{
	"translatorID": "0db77a08-502a-47e0-b7f1-a77eff3b75cd",
	"label": "ProPublica",
	"creator": "Vera de Kok",
	"target": "^https?://(www\\.)?propublica\\.org/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-11-12 18:45:43"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Vera de Kok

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
	if (/\/article\/[^/]+/.test(url) && attr(doc, 'meta[property="og:type"]', 'content') == 'article') {
		return 'newspaperArticle';
	}
	else if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('h2 a[href*="/article/"], h3 a[href*="/article/"]');
	for (let row of rows) {
		let href = row.href;
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title) continue;
		if (checkOnly) return true;
		found = true;
		items[href] = title;
	}
	return found ? items : false;
}

async function doWeb(doc, url) {
	if (detectWeb(doc, url) == 'multiple') {
		let items = await Zotero.selectItems(getSearchResults(doc, false));
		if (!items) return;
		for (let itemURL of Object.keys(items)) {
			await scrape(await requestDocument(itemURL));
		}
	}
	else {
		await scrape(doc, url);
	}
}

function getCreators(doc) {
	// parsely-author lists every credited person, including photographers and
	// graphics editors; the visible byline says which role each one has
	// ("..., graphics by Chris Alcantara"). Co-publication credits
	// ("Co-published with The Seattle Times") are not people.
	let byline = ZU.trimInternal(text(doc, '.p-article-meta-1__byline'));
	let creators = [];
	for (let meta of doc.querySelectorAll('meta[name="parsely-author"]')) {
		let name = ZU.trimInternal(meta.content);
		if (!name) continue;
		let before = byline.slice(0, Math.max(byline.indexOf(name), 0));
		let isContributor = /\b(?:graphics|photography|photos?|illustrations?|video|data|design|animation|maps?|art)\s+by\s+$/i.test(before);
		creators.push(ZU.cleanAuthor(name, isContributor ? 'contributor' : 'author'));
	}
	return creators;
}

async function scrape(doc, url = doc.location.href) {
	let translator = Zotero.loadTranslator('web');
	translator.setTranslator('951c027d-74ac-47d4-a107-9c3069ab7b48'); // Embedded Metadata
	translator.setDocument(doc);

	translator.setHandler('itemDone', (_obj, item) => {
		item.itemType = 'newspaperArticle';
		item.publicationTitle = 'ProPublica';
		item.language = 'en-US';
		item.url = attr(doc, 'link[rel="canonical"]', 'href') || url;
		item.title = attr(doc, 'meta[property="og:title"]', 'content') || item.title;
		// Local (US Eastern) publication time, with offset
		let published = attr(doc, 'meta[name="parsely-pub-date"]', 'content')
			|| attr(doc, 'meta[property="article:published_time"]', 'content');
		if (published) {
			item.date = ZU.strToISO(published);
		}
		let creators = getCreators(doc);
		if (creators.length) {
			item.creators = creators;
		}
		item.tags = [];
		let tags = attr(doc, 'meta[name="parsely-tags"]', 'content');
		for (let tag of tags.split(',')) {
			if (tag.startsWith('topic:')) {
				item.tags.push({ tag: tag.slice('topic:'.length) });
			}
		}
		item.complete();
	});

	await translator.translate();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.propublica.org/article/draftkings-sports-gambling-problem-vip-fanduel",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "I Deliberately Bet Like a Problem Gambler. DraftKings Made Me a VIP.",
				"creators": [
					{
						"firstName": "Jake",
						"lastName": "Pearson",
						"creatorType": "author"
					},
					{
						"firstName": "Chris",
						"lastName": "Alcantara",
						"creatorType": "contributor"
					}
				],
				"date": "2026-09-26",
				"abstractNote": "Amid growing public health concerns, operators like DraftKings have touted “responsible gaming” tools and prompts. But as I went off the deep end, I found they were no match for the incentives and product design pushing me to keep going.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"url": "https://www.propublica.org/article/draftkings-sports-gambling-problem-vip-fanduel",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Sports"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/general-dynamics-artillery-factory-failed",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "Fiasco in the Factory: Taxpayers Funded a $533 Million Artillery Plant That Made Nothing",
				"creators": [
					{
						"firstName": "Jesse",
						"lastName": "Coburn",
						"creatorType": "author"
					}
				],
				"date": "2026-08-12",
				"abstractNote": "General Dynamics opened a Texas factory to churn out artillery shells for Ukraine, but the machines kept breaking. Robot arms smashed into things. Hunks of metal crashed to the floor. There was even a real-life dumpster fire.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"shortTitle": "Fiasco in the Factory",
				"url": "https://www.propublica.org/article/general-dynamics-artillery-factory-failed",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Military"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/military-defense-spending-budget-series",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "The $1 Trillion Black Box",
				"creators": [
					{
						"firstName": "Jesse",
						"lastName": "Coburn",
						"creatorType": "author"
					},
					{
						"firstName": "Ruth",
						"lastName": "Talbot",
						"creatorType": "author"
					}
				],
				"date": "2026-08-19",
				"abstractNote": "The U.S. military budget is vast and opaque. Projects touted as engineering marvels end up facing years of delays and ballooning costs. ProPublica has launched a series to report on the Pentagon’s spending.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"url": "https://www.propublica.org/article/military-defense-spending-budget-series",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Military"
					},
					{
						"tag": "Trump Administration"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/followers-of-christ-oregon-city-evelyn-marshall-phillips",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "A Newborn Died in a Faith-Healing Sect. The State — and One Ex-Believer — Stepped in to Save Her Twin.",
				"creators": [
					{
						"firstName": "Noelle",
						"lastName": "Crombie",
						"creatorType": "author"
					},
					{
						"firstName": "Beth",
						"lastName": "Nakamura",
						"creatorType": "contributor"
					}
				],
				"date": "2026-11-11",
				"abstractNote": "The stories of Evelyn and Marshall Phillips offer a rare view into the Followers of Christ — and reveal both the power and limits of Oregon’s efforts to compel parents to seek medical care for their children.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"url": "https://www.propublica.org/article/followers-of-christ-oregon-city-evelyn-marshall-phillips",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Health Care"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/walter-white-faith-healing-oregon",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "Prophecy, Scorn and a Rejection of This World: The Forbidding Vision of a Faith-Healing Preacher",
				"creators": [
					{
						"firstName": "Noelle",
						"lastName": "Crombie",
						"creatorType": "author"
					}
				],
				"date": "2026-11-11",
				"abstractNote": "Before he died years ago, Walter White led an Oregon offshoot of the Followers of Christ, shaping everything from members’ insular worldview to their sexual practices. No one ever succeeded him, leaving the sect all the more reliant on his teachings.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"shortTitle": "Prophecy, Scorn and a Rejection of This World",
				"url": "https://www.propublica.org/article/walter-white-faith-healing-oregon",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/article/shrub-oak-international-school-lawsuit-washington-state-autism",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "Neglect at Boarding School for Autistic Youth Left a Student With Vision Loss, Lawsuit Alleges",
				"creators": [
					{
						"firstName": "Jodi S.",
						"lastName": "Cohen",
						"creatorType": "author"
					},
					{
						"firstName": "Jennifer Smith",
						"lastName": "Richards",
						"creatorType": "author"
					}
				],
				"date": "2024-07-26",
				"abstractNote": "Washington education officials have told public districts in the state not to send new students to Shrub Oak International School in New York, citing ProPublica’s reporting and a visit to the campus.",
				"language": "en-US",
				"libraryCatalog": "www.propublica.org",
				"publicationTitle": "ProPublica",
				"url": "https://www.propublica.org/article/shrub-oak-international-school-lawsuit-washington-state-autism",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Education"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.propublica.org/topics/education",
		"items": "multiple"
	}
]
/** END TEST CASES **/
