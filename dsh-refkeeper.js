{
	"translatorID": "6afda4c5-b9b1-4d88-9650-a8570917db94",
	"label": "dsh-refkeeper",
	"creator": "ymwang92",
	"target": "^https?://(localhost|127\\.0\\.0\\.1):3001/zotero/",
	"minVersion": "5.0.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": false,
	"translatorType": 8,
	"lastUpdated": "2026-12-15 00:00:00"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 ymwang92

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

// If Refkeeper's default HTTP port changes, update the port in target above.

function detectSearch(item) {
	return !!(item.DOI || item.ISBN);
}

function refkeeperCreator(name) {
	var value = (name || '').trim();
	var comma = value.indexOf(',');
	if (comma < 0) {
		var parts = value.split(/\s+/u);
		var last = parts.pop() || '';
		return { creatorType: 'author', lastName: last, firstName: parts.join(' ') };
	}
	return {
		creatorType: 'author',
		lastName: value.slice(0, comma).trim(),
		firstName: value.slice(comma + 1).trim()
	};
}

async function doSearch(item) {
	var parameter = item.DOI ? 'doi' : 'isbn';
	var identifier = item.DOI || item.ISBN;
	var url = 'http://127.0.0.1:3001/zotero/search?' + parameter + '=' + encodeURIComponent(identifier);
	var result;
	try {
		var response = await Zotero.HTTP.request('GET', url);
		result = JSON.parse(response.responseText);
	}
	catch (e) {
		// The Refkeeper service may not be running. Return no items instead of
		// letting the request failure abort the search.
		return;
	}

	for (var entry of result.items || []) {
		var z = new Zotero.Item(entry.itemType);
		var fields = ['title', 'date', 'volume', 'issue', 'pages', 'publisher', 'DOI', 'url', 'publicationTitle'];

		for (var field of fields) {
			if (Object.prototype.hasOwnProperty.call(entry, field) && entry[field] !== null && entry[field] !== undefined) {
				z[field] = entry[field];
			}
		}

		if (Object.prototype.hasOwnProperty.call(entry, 'creators') && entry.creators !== null && entry.creators !== undefined) {
			z.creators = entry.creators.map(function (creator) {
				return refkeeperCreator(creator.name);
			});
		}

		await z.complete();
	}
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "search",
		"input": {
			"DOI": "10.1126/science.1259855"
		},
		"url": "http://127.0.0.1:3001/zotero/search?doi=10.1126%2Fscience.1259855",
		"items": []
	}
]
/** END TEST CASES **/
