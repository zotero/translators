{
	"translatorID": "edc4e3b6-9486-457e-a465-df82382dbebe",
	"label": "MIT Technology Review",
	"creator": "Pranesh Prakash",
	"target": "^https?://(www\\.|mobile\\.)?technologyreview\\.com/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-08 09:55:11"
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
	url = url.replace(/[?#].+/, '');
	var path = url.replace(/^https?:\/\/[^/]+/, '');
	// modern dated articles: /YYYY/MM/DD/<id>/<slug>/
	// legacy: /s/<id>/<slug>/ and mobile /story/<id>/
	if (/^\/(?:19|20)\d{2}\/\d{2}\/\d{2}\/\d{7,8}\//.test(path)
			|| /^\/s\/\d{6,7}\//.test(path)
			|| /^\/story\/\d{7,8}\//.test(path)) {
		return 'magazineArticle';
	}
	if (getNewsArticle(doc)) {
		return 'magazineArticle';
	}
	if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

var ARTICLE_RE = /^https?:\/\/(?:www\.|mobile\.)?technologyreview\.com\/(?:(?:19|20)\d{2}\/\d{2}\/\d{2}\/\d{7,8}\/|s\/\d{6,7}\/|story\/\d{7,8}\/)/;

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	for (let row of doc.querySelectorAll('a[href]')) {
		let href = row.href;
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title) continue;
		// drop AMP mirrors and query strings
		href = href.replace(/\/amp\/?$/, '').replace(/[?#].*$/, '');
		if (!ARTICLE_RE.test(href)) continue;
		if (checkOnly) return true;
		if (items[href]) continue;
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

function getNewsArticle(doc) {
	for (let script of doc.querySelectorAll('script[type="application/ld+json"]')) {
		var data;
		try {
			data = JSON.parse(script.textContent);
		}
		catch (e) {
			continue;
		}
		if (!data) continue;
		var arr = Array.isArray(data) ? data : [data];
		for (let obj of arr) {
			var type = obj && obj['@type'];
			if (!type) continue;
			var types = Array.isArray(type) ? type : [type];
			if (types.includes('NewsArticle') || types.includes('Article')) {
				return obj;
			}
		}
	}
	return null;
}

async function scrape(doc, url = doc.location.href) {
	var item = new Zotero.Item('magazineArticle');
	var data = getNewsArticle(doc);

	// title
	var ogTitle = doc.querySelector('meta[property="og:title"]');
	item.title = ZU.trimInternal(
		(data && data.headline) || (ogTitle && ogTitle.content) || doc.title
	).replace(/\s*\|\s*MIT Technology Review\s*$/, '');

	// creators
	if (data) {
		var authors = data.author ? (Array.isArray(data.author) ? data.author : [data.author]) : [];
		if (!authors.length && data.creator) {
			authors = Array.isArray(data.creator) ? data.creator : [data.creator];
		}
		for (let author of authors) {
			if (author && author.name) {
				item.creators.push(ZU.cleanAuthor(author.name, 'author'));
			}
		}
	}
	if (!item.creators.length) {
		var authorMeta = doc.querySelector('meta[name="author"], meta[property="article:author"]');
		if (authorMeta) {
			for (let name of authorMeta.content.split(/\s*(?:,| and )\s*/i)) {
				if (name) item.creators.push(ZU.cleanAuthor(name, 'author'));
			}
		}
	}

	// date
	if (data && data.datePublished) {
		item.date = ZU.strToISO(data.datePublished);
	}
	if (!item.date) {
		var dateMeta = doc.querySelector('meta[property="article:published_time"]');
		if (dateMeta) item.date = ZU.strToISO(dateMeta.content);
	}

	// abstract
	if (data && data.description) {
		item.abstractNote = data.description;
	}
	if (!item.abstractNote) {
		var descMeta = doc.querySelector('meta[name="description"], meta[property="og:description"]');
		if (descMeta) item.abstractNote = descMeta.content;
	}

	// url
	var canonical = doc.querySelector('link[rel="canonical"]');
	item.url = (data && data.url) || (canonical && canonical.href) || url;

	// publication
	item.publicationTitle = (data && data.publisher && data.publisher.name)
		|| (doc.querySelector('meta[property="og:site_name"]') && doc.querySelector('meta[property="og:site_name"]').content)
		|| 'MIT Technology Review';

	// language
	if (doc.documentElement.lang) {
		item.language = doc.documentElement.lang;
	}

	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.technologyreview.com/2026/09/23/1144940/ai-hype-index-ai-loves-cheating/",
		"items": [
			{
				"itemType": "magazineArticle",
				"creators": [
					{
						"firstName": "Michelle",
						"lastName": "Kim",
						"creatorType": "author"
					}
				],
				"notes": [],
				"tags": [],
				"seeAlso": [],
				"attachments": [],
				"title": "The AI Hype Index: AI loves cheating",
				"date": "2026-09-23",
				"abstractNote": "MIT Technology Review’s highly subjective take on the latest buzz about AI",
				"url": "https://www.technologyreview.com/2026/09/23/1144940/ai-hype-index-ai-loves-cheating/",
				"publicationTitle": "MIT Technology Review",
				"language": "en",
				"libraryCatalog": "MIT Technology Review",
				"shortTitle": "The AI Hype Index"
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.technologyreview.com/",
		"items": "multiple"
	}
]
/** END TEST CASES **/
