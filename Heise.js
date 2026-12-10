{
	"translatorID": "54c3bec7-c1bc-4ffa-b103-53759845b6c4",
	"label": "Heise",
	"creator": "optiprime, ApoB-100",
	"target": "^https?://www\\.heise\\.de/(suche|select|forum)/",
	"minVersion": "3.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsv",
	"lastUpdated": "2026-12-10 17:03:18"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Heise Translator
	Copyright © 2021 optiprime, ApoB-100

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

const magazines = {
	"c't": { ISSN: '0724-8679' },
	iX: { ISSN: '0935-9680' },
	"Technology Review": { ISSN: '1613-0138' },
	"Make Magazin": { ISSN: '2364-2548' },
	"Mac & i": { ISSN: '2193-8938' },
	"c't Fotografie": { ISSN: '2196-3878' },
	"Heise Magazine": { ISSN: '2196-3878' }
};
	
function detectWeb(doc, url) {
	if (url.includes('/forum/')) {
		if (doc.querySelector('#thread .first_posting .thread_title')) {
			return 'forumPost';
		}
		return false;
	}
	if (url.includes('/select')) {
		return 'magazineArticle';
	}
	else if (url.includes('/suche')) {
		if (getSearchResults(doc, true)) {
			return 'multiple';
		}
	}
	return false;
}

async function doWeb(doc, url) {
	let type = detectWeb(doc, url);
	if (type == 'multiple') {
		let items = await Zotero.selectItems(getSearchResults(doc, false));
		if (!items) return;
		for (let url of Object.keys(items)) {
			let itemDoc = await requestDocument(url);
			if (url.includes('/select/')) {
				scrape(itemDoc);
			}
			else {
				await scrapeEM(itemDoc, url);
			}
		}
	}
	else if (type == 'forumPost') {
		scrapeForumPost(doc);
	}
	else {
		scrape(doc);
	}
}

async function scrapeEM(doc, url) {
	let translator = Zotero.loadTranslator('web');
	// Embedded Metadata
	translator.setTranslator('951c027d-74ac-47d4-a107-9c3069ab7b48');
	translator.setDocument(doc);
	translator.setHandler('itemDone', (_obj, item) => {
		item.url = url;
		item.complete();
	});
	let em = await translator.getTranslatorObject();
	em.itemType = 'newspaperArticle';
	await em.doWeb(doc, url);
}

function scrapeForumPost(doc) {
	let posting = doc.querySelector('#thread .first_posting');
	let item = new Zotero.Item('forumPost');
	item.title = ZU.trimInternal(text(posting, '.thread_title'));
	// Don't let replies get "Re" as their short title
	if (/^Re:/i.test(item.title)) {
		item.shortTitle = '';
	}
	let author = ZU.trimInternal(text(posting, '.author .pseudonym'));
	if (author) {
		item.creators.push({ lastName: author, creatorType: 'author', fieldMode: 1 });
	}
	// UTC timestamp
	item.date = ZU.strToISO(attr(posting, 'time.posting_timestamp', 'data-mysql-beautify-date'));
	item.forumTitle = ZU.trimInternal(text(doc, '.forum_headline'));
	item.postType = 'Forenbeitrag';
	item.language = 'de';
	item.url = attr(posting, '.thread_title a', 'href') || doc.location.href;
	item.attachments.push({
		title: 'Snapshot',
		document: doc
	});
	item.complete();
}

function getSearchResults(doc, checkOnly) {
	let items = {};
	let found = false;
	for (let row of doc.querySelectorAll('article[data-content-id] > a[href]')) {
		let href = row.href;
		let title = ZU.trimInternal(text(row, '[data-upscore-title]'));
		if (!href || !title) continue;
		if (checkOnly) return true;
		found = true;
		items[href] = title;
	}
	return found ? items : false;
}

function scrape(doc) {
	let elements = ZU.xpath(doc, '//script[@type="application/ld+json"]');
	if (Array.isArray(elements)) {
		let data = JSON.parse(elements[0].textContent)[0];

		let item = new Zotero.Item('magazineArticle');
		item.publisher = data.publisher.name;
		item.publicationTitle = data.isPartOf.isPartOf.isPartOf.name;
		item.ISSN = magazines[item.publicationTitle].ISSN;
		item.volume = data.isPartOf.isPartOf.volumeNumber;
		item.issue = data.isPartOf.issueNumber;
		item.title = data.headline;
		if (item.title) {
			if (data.alternativeHeadline) {
				item.title += ': ' + data.alternativeHeadline;
			}
		}
		else {
			item.title = data.alternativeHeadline;
			if (!item.title) {
				item.title = '[Untitled]';
			}
		}
		item.shortTitle = data.headline;
		item.attachments = [{
			url: data.mainEntityOfPage,
			title: 'Snapshot',
			mimeType: 'text/html',
			snapshot: true
		}];
		item.creators = [];
		if (data.author.name) {
			item.creators.push(ZU.cleanAuthor(data.author.name, 'author'));
		}
		item.abstractNote = data.description;
		if (data.pageStart) {
			item.pages = data.pageStart;
			if (data.pageEnd && data.pageEnd != data.pageStart) {
				item.pages += '-' + data.pageEnd;
			}
		}
		if (data.datePublished) {
			item.date = data.datePublished.split('T')[0];
		}
		item.language = data.inLanguage;
		if (data.keywords) {
			item.tags = data.keywords.split(',');
		}
		item.url = data.mainEntityOfPage;
		
		item.complete();
	}
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.heise.de/suche/?q=raspberry&sort_by=date&make=ct&provider=magazine",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.heise.de/select/ct/2021/7/2031014484690149069",
		"items": [
			{
				"itemType": "magazineArticle",
				"title": "Impressum",
				"creators": [
					{
						"firstName": "",
						"lastName": "c't",
						"creatorType": "author"
					}
				],
				"date": "2021-03-12",
				"ISSN": "0724-8679",
				"issue": 7,
				"language": "de",
				"libraryCatalog": "Heise",
				"pages": 193,
				"publicationTitle": "c't",
				"url": "https://www.heise.de/select/ct/2021/7/2031014484690149069",
				"volume": 2021,
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html",
						"snapshot": true
					}
				],
				"tags": [
					{
						"tag": "Impressum"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.heise.de/forum/heise-online/Kommentare/Sogar-Chatverlaeufe-KI-Anbieter-geben-Daten-ihrer-Nutzer-weiter/Re-Perversion-der-Werbebranche/posting-46668804/show/",
		"items": [
			{
				"itemType": "forumPost",
				"title": "Re: Perversion der Werbebranche",
				"creators": [
					{
						"lastName": "Axel M",
						"creatorType": "author",
						"fieldMode": 1
					}
				],
				"date": "2026-10-07",
				"forumTitle": "Sogar Chatverläufe: KI-Anbieter geben Daten ihrer Nutzer weiter",
				"language": "de",
				"postType": "Forenbeitrag",
				"url": "https://www.heise.de/forum/heise-online/Kommentare/Sogar-Chatverlaeufe-KI-Anbieter-geben-Daten-ihrer-Nutzer-weiter/Re-Perversion-der-Werbebranche/posting-46668804/show/",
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
	}
]
/** END TEST CASES **/
