{
	"translatorID": "939dec02-14d2-47d2-bed6-f3941e2100d4",
	"label": "Telegraph India",
	"creator": "Pranesh Prakash",
	"target": "^https?://([^/]+\\.)?telegraphindia\\.com/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-08 09:59:55"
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


var ARTICLE_RE = /^https?:\/\/(?:[^/]+\.)?telegraphindia\.com\/.+\/cid\/\d+\/?$/;

function detectWeb(doc, url) {
	url = url.replace(/[?#].*$/, '');
	if (ARTICLE_RE.test(url)) {
		return 'newspaperArticle';
	}
	// Section/listing pages also carry a NewsArticle JSON-LD block for a
	// featured story, so check for article links before trusting it.
	if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	if (getNewsArticle(doc)) {
		return 'newspaperArticle';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	for (let row of doc.querySelectorAll('a[href*="/cid/"]')) {
		let href = new URL(row.getAttribute('href'), doc.location.href).href.replace(/[?#].*$/, '');
		if (!ARTICLE_RE.test(href)) continue;
		let titleEl = row.querySelector('h1, h2, h3, h4') || row;
		let title = ZU.trimInternal(titleEl.textContent);
		if (!title) continue;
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
		for (let itemUrl of Object.keys(items)) {
			await scrape(await requestDocument(itemUrl), itemUrl);
		}
	}
	else {
		await scrape(doc, url);
	}
}

function getJsonLdObjects(doc) {
	var objects = [];
	for (let script of doc.querySelectorAll('script[type="application/ld+json"]')) {
		let data;
		try {
			data = JSON.parse(script.textContent);
		}
		catch (e) {
			continue;
		}
		if (!data) continue;
		for (let obj of (Array.isArray(data) ? data : [data])) {
			if (obj && obj['@type']) objects.push(obj);
		}
	}
	return objects;
}

function hasType(obj, target) {
	var types = Array.isArray(obj['@type']) ? obj['@type'] : [obj['@type']];
	return types.includes(target);
}

function getNewsArticle(doc) {
	return getJsonLdObjects(doc).find(
		obj => hasType(obj, 'NewsArticle') || hasType(obj, 'Article')
	) || null;
}

function getBreadcrumbSection(doc) {
	var bc = getJsonLdObjects(doc).find(obj => hasType(obj, 'BreadcrumbList'));
	var list = bc && bc.itemListElement;
	if (!Array.isArray(list) || list.length < 3) return '';
	var sec = list[1] && list[1].item && list[1].item.name;
	return sec && sec !== 'Telegraph India' ? ZU.trimInternal(sec) : '';
}

async function scrape(doc, url = doc.location.href) {
	var item = new Zotero.Item('newspaperArticle');
	var data = getNewsArticle(doc);

	// title
	var ogTitle = doc.querySelector('meta[property="og:title"]');
	// JSON-LD/OG text can carry HTML entities ("Maharashtra&#039;s …")
	item.title = ZU.unescapeHTML(ZU.trimInternal(
		(data && data.headline) || (ogTitle && ogTitle.content) || doc.title
	).replace(/\s*-\s*Telegraph India\s*$/, ''));

	// creators
	if (data) {
		var authors = data.author ? (Array.isArray(data.author) ? data.author : [data.author]) : [];
		if (!authors.length && data.creator) {
			authors = Array.isArray(data.creator) ? data.creator : [data.creator];
		}
		for (let author of authors) {
			let name = typeof author === 'string' ? author : (author && author.name);
			if (name) {
				item.creators.push(ZU.cleanAuthor(name, 'author'));
			}
		}
	}
	if (!item.creators.length) {
		let authorMeta = doc.querySelector('meta[name="author"], meta[property="article:author"]');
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
		let dateMeta = doc.querySelector('meta[property="article:published_time"]');
		if (dateMeta) item.date = ZU.strToISO(dateMeta.content);
	}

	// abstract (prefer meta description; JSON-LD description is title-cased)
	var descMeta = doc.querySelector('meta[name="description"], meta[property="og:description"]');
	var abstract = (descMeta && descMeta.content) || (data && data.description);
	if (abstract) {
		item.abstractNote = ZU.unescapeHTML(ZU.trimInternal(abstract));
	}

	// section
	var section = (data && data.articleSection) || getBreadcrumbSection(doc);
	if (section) {
		item.section = Array.isArray(section) ? section[0] : section;
	}

	// url
	var canonical = doc.querySelector('link[rel="canonical"]');
	item.url = (data && data.mainEntityOfPage && data.mainEntityOfPage['@id'])
		|| (data && data.url)
		|| (canonical && canonical.href)
		|| url;

	// publication
	item.publicationTitle = (data && data.publisher && data.publisher.name)
		|| 'Telegraph India';

	// language
	if (doc.documentElement.lang) {
		item.language = doc.documentElement.lang;
	}

	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
]
/** END TEST CASES **/
