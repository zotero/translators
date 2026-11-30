{
	"translatorID": "0a20339f-f666-44fe-9fba-08af96027d64",
	"label": "Valgresultat",
	"creator": "Vera de Kok",
	"target": "^https?://(www\\.)?valgresultat\\.no/valg/\\d{4}/(st|ko|fy|sa)\\b",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-11-30 17:12:34"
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

// valgresultat.no (Valgdirektoratet, the Norwegian Directorate of Elections)
// is a single-page app: the HTML is an empty shell. The app's own JSON API
// takes the same name-based path as the page URL:
//   page: https://valgresultat.no/valg/2023/ko/troms%20romsa/senja
//   API:  https://valgresultat.no/api/2023/ko/troms%20romsa/senja

const ELECTIONS = {
	st: 'Stortingsvalget',
	ko: 'Kommunestyrevalget',
	fy: 'Fylkestingsvalget',
	sa: 'Sametingsvalget'
};

// Levels below the municipality get the parent area's name appended
const SUB_LEVELS = ['bydel', 'stemmekrets'];

function detectWeb(doc, url) {
	if (getApiPath(url)) {
		return 'dataset';
	}
	return false;
}

function getApiPath(url) {
	let m = url.match(/^https?:\/\/(?:www\.)?valgresultat\.no\/valg(\/\d{4}\/(?:st|ko|fy|sa)(?:\/[^?#]*)?)/i);
	if (!m) return null;
	return m[1].replace(/\/+$/, '').toLowerCase();
}

async function doWeb(doc, url) {
	await scrape(url);
}

async function scrape(url) {
	let json = await requestJSON('https://valgresultat.no/api' + getApiPath(url));
	let id = json.id;
	let links = json._links || {};

	let item = new Zotero.Item('dataset');
	let title = (ELECTIONS[id.valgtype.toLowerCase()] || 'Valget') + ' ' + id.valgaar;
	if (id.nivaa != 'land') {
		let area = id.navn;
		if (SUB_LEVELS.includes(id.nivaa) && links.up && links.up.navn) {
			area += ', ' + links.up.navn;
		}
		title += ': ' + area;
	}
	item.title = title;
	// The title is constructed here and the area after the colon matters,
	// so don't let Zotero derive a short title from the part before it
	item.shortTitle = '';

	let lastVotes = json.tidspunkt && json.tidspunkt.sisteStemmer;
	item.date = lastVotes ? lastVotes.split('T')[0] : id.valgaar;
	item.repository = 'Valgdirektoratet';
	item.language = 'no';
	item.url = (links.self && links.self.hrefNavn)
		? 'https://valgresultat.no/valg' + links.self.hrefNavn
		: url.replace(/[?#].*$/, '');
	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2023/ko/troms%20romsa/senja#partyDistribution",
		"items": [
			{
				"itemType": "dataset",
				"title": "Kommunestyrevalget 2023: Senja",
				"creators": [],
				"date": "2023-09-13",
				"language": "no",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2023/ko/troms+romsa/senja",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2023/fy/vestland#seats",
		"items": [
			{
				"itemType": "dataset",
				"title": "Fylkestingsvalget 2023: Vestland",
				"creators": [],
				"date": "2023-09-15",
				"language": "no",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2023/fy/vestland",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2021/st",
		"items": [
			{
				"itemType": "dataset",
				"title": "Stortingsvalget 2021",
				"creators": [],
				"date": "2021-09-21",
				"language": "no",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2021/st",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://valgresultat.no/valg/2023/ko/oslo/oslo/frogner",
		"items": [
			{
				"itemType": "dataset",
				"title": "Kommunestyrevalget 2023: Frogner, Oslo",
				"creators": [],
				"date": "2023-09-13",
				"language": "no",
				"libraryCatalog": "Valgresultat",
				"repository": "Valgdirektoratet",
				"url": "https://valgresultat.no/valg/2023/ko/oslo/oslo/frogner",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
