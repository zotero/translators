/*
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
*/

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

async function doSearch(item) {
  var parameter = item.DOI ? 'doi' : 'isbn';
  var identifier = item.DOI || item.ISBN;
  var url = 'http://127.0.0.1:3001/zotero/search?' + parameter + '=' + encodeURIComponent(identifier);
  var response = await Zotero.HTTP.request('GET', url);
  var result = JSON.parse(response.responseText);

  for (var entry of result.items || []) {
    var z = new Zotero.Item(entry.itemType);
    var fields = ['title', 'date', 'volume', 'issue', 'pages', 'publisher', 'DOI', 'url', 'publicationTitle'];

    for (var field of fields) {
      if (Object.prototype.hasOwnProperty.call(entry, field) && entry[field] != null) {
        z[field] = entry[field];
      }
    }

    if (Object.prototype.hasOwnProperty.call(entry, 'creators') && entry.creators != null) {
      z.creators = entry.creators.map(function (creator) {
        return ZU.cleanAuthor(creator.name, 'author', true);
      });
    }

    await z.complete();
  }
}

/* BEGIN TEST CASES */
[
  {
    "type": "search",
    "url": "http://127.0.0.1:3001/zotero/search?doi=10.1126%2Fscience.1259855",
    "items": [
      {
        "itemType": "journalArticle",
        "title": "Trajectories of the Earth System in the Anthropocene",
        "creators": [
          {
            "creatorType": "author",
            "name": "Steffen, Will"
          }
        ],
        "date": "2015",
        "volume": "347",
        "issue": "6223",
        "pages": "1259855",
        "publisher": "American Association for the Advancement of Science",
        "DOI": "10.1126/science.1259855",
        "url": "https://doi.org/10.1126/science.1259855",
        "publicationTitle": "Science"
      }
    ]
  }
]
