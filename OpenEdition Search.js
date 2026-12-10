{
	"translatorID": "a59c8032-7f1a-4643-865d-b433a094e4c5",
	"label": "OpenEdition Search",
	"creator": "Abe Jellinek",
	"target": "^https://search\\.openedition\\.org/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-10 17:17:11"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Abe Jellinek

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

function detectWeb(doc, _url) {
	let root = doc.querySelector('#root');
	if (root) {
		Z.monitorDOMChanges(root);
	}
	if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('a.card-link[href*=".openedition.org/"]');
	for (let row of rows) {
		let href = row.href;
		let title = ZU.trimInternal(text(row, '.title'));
		if (!href || !title) continue;
		if (checkOnly) return true;
		found = true;
		items[href] = title;
	}
	return found ? items : false;
}

async function doWeb(doc, url) {
	if (detectWeb(doc, url) != 'multiple') return;
	let items = await Zotero.selectItems(getSearchResults(doc, false));
	if (!items) return;
	for (let url of Object.keys(items)) {
		await scrape(await requestDocument(url));
	}
}

// Results point to OpenEdition Books, OpenEdition Journals, Hypotheses, and
// Calenda, so hand each one to whichever translator handles its page
async function scrape(doc) {
	let translate = Zotero.loadTranslator('web');
	translate.setDocument(doc);
	translate.setHandler('translators', () => {});
	let translators = await translate.getTranslators();
	if (!translators.length) {
		Zotero.debug('No translator found for ' + doc.location.href);
		return;
	}
	translate.setTranslator(translators[0]);
	await translate.translate();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://search.openedition.org/?q=musique+et+%C3%A9motion&mm=100&s=&searched=1&fr=2017&t=livre",
		"items": "multiple"
	}
]
/** END TEST CASES **/
