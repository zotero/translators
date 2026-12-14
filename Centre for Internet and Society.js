{
	"translatorID": "ba972075-f858-44de-aff6-6e280a19efb1",
	"translatorType": 4,
	"label": "Centre for Internet and Society",
	"creator": "Pranesh Prakash",
	"target": "^https?://(www\\.)?cis-india\\.org/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": false,
	"lastUpdated": "2026-12-08 09:59:27"
}

/*
	***** BEGIN LICENSE BLOCK *****
	Copyright © 2026 Centre for Internet and Society
	This file is part of Zotero.
	Zotero is free software: you can redistribute it and/or modify
	it under the terms of the GNU Affero General Public License as
	published by the Free Software Foundation, either version 3 of the
	License, or (at your option) any later version.
	Zotero is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
	GNU Affero General Public License for more details.
	You should have received a copy of the GNU Affero General Public
	License along with Zotero. If not, see <http://www.gnu.org/licenses/>.
	***** END LICENSE BLOCK *****
*/

// Section blogs live at /<section>/blog/<slug>; section landing pages
// (/<section>, /<section>/blog) and image viewers are not items.
const ITEM_RE = /\/(?:[a-z0-9-]+\/)?blog\/[a-z0-9][a-z0-9-]*\/?$/;

function detectWeb(doc, url) {
	url = url.replace(/[?#].*$/, '');
	if (ITEM_RE.test(url) && doc.querySelector('#parent-fieldname-title')) {
		return 'blogPost';
	}
	if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('a.tile[href], ul li a[href]');
	for (let row of rows) {
		let href = row.href.replace(/[?#].*$/, '');
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title || !ITEM_RE.test(href)) continue;
		if (checkOnly) return true;
		if (items[href]) continue;
		found = true;
		items[href] = title;
	}
	return found ? items : false;
}

async function doWeb(doc, _url) {
	if (detectWeb(doc, _url) == 'multiple') {
		let items = await Zotero.selectItems(getSearchResults(doc, false));
		if (!items) return;
		for (let url of Object.keys(items)) {
			await scrape(await requestDocument(url));
		}
	}
	else {
		await scrape(doc, _url);
	}
}

async function scrape(doc, _url = doc.location.href) {
	var item = new Zotero.Item('blogPost');

	item.title = ZU.trimInternal(getText(doc, '#parent-fieldname-title'));

	// Date from sidebar meta
	var dateEl = doc.querySelector('.portletBlogMeta .date');
	if (dateEl) {
		item.date = ZU.strToISO(dateEl.textContent.trim());
	}

	// Authors from sidebar
	var authorEl = doc.querySelector('.portletAuthorInfo h5');
	if (authorEl) {
		var authors = authorEl.textContent.trim().split(/\s*,\s*/);
		// Handle "X, Y, and Z" — split on comma then clean up "and" prefix
		for (let i = 0; i < authors.length; i++) {
			let name = authors[i].replace(/^and\s+/, '').trim();
			if (name) {
				item.creators.push(ZU.cleanAuthor(name, 'author'));
			}
		}
	}

	// Abstract from meta description
	var descEl = doc.querySelector('meta[name="description"]');
	if (descEl) {
		item.abstractNote = ZU.trimInternal(descEl.content);
	}

	// Publication
	item.publicationTitle = 'Centre for Internet and Society';

	// URL
	item.url = _url;

	// Tags
	var tagEls = doc.querySelectorAll('#category .link-category');
	for (let tagEl of tagEls) {
		item.tags.push(tagEl.textContent.trim());
	}

	item.attachments.push({
		title: 'Snapshot',
		document: doc,
		documentType: 'html'
	});

	item.complete();
}

function getText(doc, selector) {
	var el = doc.querySelector(selector);
	return el ? el.textContent : '';
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://cis-india.org/internet-governance/blog/information-disorders-and-their-regulation",
		"items": [
			{
				"itemType": "blogPost",
				"creators": [
					{
						"firstName": "Torsha",
						"lastName": "Sarkar",
						"creatorType": "author"
					},
					{
						"firstName": "Shruti",
						"lastName": "Trikanad",
						"creatorType": "author"
					},
					{
						"firstName": "Anoushka",
						"lastName": "Soni",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [
					{
						"tag": "Access to Knowledge"
					},
					{
						"tag": "Information Disorders"
					},
					{
						"tag": "Information Security"
					},
					{
						"tag": "Information Technology"
					},
					{
						"tag": "Internet Governance"
					}
				],
				"seeAlso": [],
				"attachments": [
					{
						"title": "Snapshot",
						"documentType": "html",
						"mimeType": "text/html"
					}
				],
				"title": "Information Disorders and their Regulation",
				"date": "2024-01-31",
				"abstractNote": "The Indian media and digital sphere, perhaps a crude reflection of the socio-economic realities of the Indian political landscape, presents a unique and challenging setting for studying information disorders.",
				"url": "https://cis-india.org/internet-governance/blog/information-disorders-and-their-regulation",
				"blogTitle": "Centre for Internet and Society"
			}
		]
	}
]
/** END TEST CASES **/
