{
	"translatorID": "02d1e2bc-6a21-40f8-a3e5-611e7700b6b4",
	"label": "Yale Law Journal",
	"creator": "Pranesh Prakash",
	"target": "^https?://(www\\.)?yalelawjournal\\.org/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-08 09:57:58"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Pranesh Prakash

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
	if (getSearchResults(doc, true)) return 'multiple';
	let path = url.replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '');
	if (/^\/(?:article|essay|forum|note|comment|feature|review|introduction|tribute|exchanges)\/(?!list$|collections$|essay$|exchanges$|fellow-essays$|supreme-court-collection$)[a-z0-9][a-z0-9-]*\/?$/.test(path)) {
		return 'journalArticle';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('h3 a[href]');
	for (let row of rows) {
		let href = row.href;
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title) continue;
		if (!/(?:article|essay|forum|note|comment|feature|review|introduction|tribute|exchanges)\/[a-z0-9][a-z0-9-]*\/?$/.test(href)) continue;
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
		for (let url of Object.keys(items)) {
			await scrape(await requestDocument(url));
		}
	}
	else {
		await scrape(doc, url);
	}
}

async function scrape(doc, url = doc.location.href) {
	let item = new Zotero.Item('journalArticle');
	item.url = doc.querySelector('meta[property="og:url"]')?.content || url;

	let h1 = doc.querySelector('main h1, h1');
	if (h1) {
		item.title = ZU.trimInternal(h1.textContent);
	}
	else {
		let ogTitle = doc.querySelector('meta[property="og:title"]');
		if (ogTitle) item.title = ZU.trimInternal(ogTitle.content.replace(/\s*\|\s*Yale Law Journal\s*$/, ''));
	}

	let authorLinks = h1 ? h1.parentElement.querySelectorAll('a[href*="/author/"]') : [];
	if (authorLinks.length) {
		for (let a of authorLinks) {
			item.creators.push(ZU.cleanAuthor(ZU.trimInternal(a.textContent), 'author'));
		}
	}
	else {
		let authorMeta = doc.querySelector('meta[property="article:author"]');
		if (authorMeta) {
			for (let name of authorMeta.content.split(/\s*(?:&|,| and )\s*/i)) {
				if (name) item.creators.push(ZU.cleanAuthor(name, 'author'));
			}
		}
	}

	let date = doc.querySelector('meta[property="article:published_time"]');
	if (date) item.date = ZU.strToISO(date.content);

	let typeLink = h1 ? h1.previousElementSibling?.querySelector('a') : null;
	item.publicationTitle = typeLink && /\/forum\//.test(typeLink.href) ? 'Yale Law Journal Forum' : 'Yale Law Journal';

	let citation = doc.body.textContent.match(/Preferred Citation:[\s\S]*?(\d+)\s+Yale L\.J\.\s*(?:F\.)?\s+(\d+(?:[-\u2013]\d+)?)\s*\((\d{4})\)/);
	if (citation) {
		item.volume = citation[1];
		item.pages = citation[2];
		if (!item.date) item.date = citation[3];
	}

	for (let t of doc.querySelectorAll('a[href^="/explore/"], a[href*="yalelawjournal.org/explore/"]')) {
		let tag = ZU.trimInternal(t.textContent);
		// Topic links repeat in the header and footer
		if (tag && !item.tags.includes(tag)) item.tags.push(tag);
	}

	let description = doc.querySelector('meta[property="og:description"], meta[name="twitter:description"]');
	if (description && description.content) {
		item.abstractNote = description.content;
	}

	let pdf = doc.querySelector('a[href*="/pdf/"], a.download-pdf-btn');
	if (pdf) {
		item.attachments.push({
			title: 'Yale Law Journal Full Text PDF',
			url: pdf.href,
			mimeType: 'application/pdf'
		});
	}

	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://yalelawjournal.org/article/promise-as-contract",
		"items": [
			{
				"itemType": "journalArticle",
				"creators": [
					{
						"firstName": "Daniel",
						"lastName": "Markovits",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [
					{
						"tag": "Bankruptcy"
					},
					{
						"tag": "Business Law"
					},
					{
						"tag": "Contracts"
					},
					{
						"tag": "Corporate Law"
					},
					{
						"tag": "Criminal Law"
					},
					{
						"tag": "Family Law"
					},
					{
						"tag": "Legal Philosophy"
					},
					{
						"tag": "State & Local Government Law"
					}
				],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Yale Law Journal Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"url": "https://yalelawjournal.org/article/promise-as-contract",
				"title": "Promise as Contract",
				"date": "2026-11-30",
				"publicationTitle": "Yale Law Journal",
				"abstractNote": "Promises establish solidarity among the parties to them, and contracts exemplify this solidarity.  Understanding contract law in terms of solidarity...",
				"libraryCatalog": "Yale Law Journal"
			}
		]
	},
	{
		"type": "web",
		"url": "https://yalelawjournal.org/forum/list",
		"items": "multiple"
	}
]
/** END TEST CASES **/
