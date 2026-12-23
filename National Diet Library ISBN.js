{
	"translatorID": "b1d7acb9-0dc0-490b-a329-fe89462a0c89",
	"label": "National Diet Library ISBN",
	"creator": "Sebastian Karcher",
	"target": "",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 98,
	"inRepository": true,
	"translatorType": 8,
	"lastUpdated": "2026-12-13 03:17:31"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Sebastian Karcher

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


// NDL Search API: https://ndlsearch.ndl.go.jp/help/api
// Data from the NDL catalogue is CC BY 4.0

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Japan: 978-4, or ISBN-10 starting with 4
	let isbn = ZU.cleanISBN(item.ISBN);
	return /^(?:9784|4)/.test(isbn || '');
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	// Restrict to the NDL's own catalogue; onlyBib drops holdings
	let query = encodeURIComponent(`isbn=${isbn} AND dpid=iss-ndl-opac`);
	let xml = await requestText('https://ndlsearch.ndl.go.jp/api/sru?operation=searchRetrieve'
		+ `&recordSchema=dcndl&recordPacking=xml&onlyBib=true&maximumRecords=1&query=${query}`);
	let doc = new DOMParser().parseFromString(xml, 'application/xml');
	let rdf = doc.getElementsByTagNameNS('http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'RDF')[0];
	if (!rdf) return;

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('6fcd05ea-498a-40d9-bae9-1a5df7c8b9d3'); // DC-NDL
	translator.setString(new XMLSerializer().serializeToString(rdf));
	await translator.translate();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "search",
		"input": {
			"ISBN": "4915512371"
		},
		"items": [
			{
				"itemType": "book",
				"title": "ハリー・ポッターと賢者の石",
				"creators": [
					{
						"lastName": "J.K.ローリング",
						"creatorType": "author",
						"fieldMode": 1
					},
					{
						"lastName": "松岡",
						"firstName": "佑子",
						"creatorType": "translator"
					}
				],
				"date": "1999-12",
				"ISBN": "9784915512377",
				"abstractNote": "9と3/4番線から魔法学校行きの汽車がでる。ハリーをまちうけていたのは夢と冒険,友情,そして生い立ちをめぐるミステリー。(日本児童図書出版協会)",
				"extra": "Original Title: Harry Potter and the philosopher's stone",
				"language": "jpn",
				"libraryCatalog": "National Diet Library",
				"numPages": "462",
				"place": "東京",
				"publisher": "静山社",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9784000113212"
		},
		"items": [
			{
				"itemType": "book",
				"title": "岩波講座日本歴史",
				"creators": [
					{
						"lastName": "大津",
						"firstName": "透",
						"creatorType": "editor"
					},
					{
						"lastName": "桜井",
						"firstName": "英治",
						"creatorType": "editor"
					},
					{
						"lastName": "藤井",
						"firstName": "譲治",
						"creatorType": "editor"
					},
					{
						"lastName": "吉田裕",
						"creatorType": "editor",
						"fieldMode": 1
					},
					{
						"lastName": "李成市",
						"creatorType": "editor",
						"fieldMode": 1
					}
				],
				"date": "2013-11",
				"ISBN": "9784000113212",
				"language": "jpn",
				"libraryCatalog": "National Diet Library",
				"numPages": "305",
				"place": "東京",
				"publisher": "岩波書店",
				"volume": "第1巻 (原始・古代 1)",
				"attachments": [],
				"tags": [
					{
						"tag": "日本--歴史"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9784088807232"
		},
		"items": [
			{
				"itemType": "book",
				"title": "鬼滅の刃: 残酷",
				"creators": [
					{
						"lastName": "吾峠",
						"firstName": "呼世晴",
						"creatorType": "author"
					}
				],
				"date": "2016-06",
				"ISBN": "9784088807232",
				"language": "jpn",
				"libraryCatalog": "National Diet Library",
				"place": "東京",
				"publisher": "集英社",
				"series": "ジャンプコミックス",
				"shortTitle": "鬼滅の刃",
				"volume": "1",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9784004316503"
		},
		"items": [
			{
				"itemType": "book",
				"title": "日本の近代とは何であったか: 問題史的考察",
				"creators": [
					{
						"lastName": "三谷",
						"firstName": "太一郎",
						"creatorType": "author"
					}
				],
				"date": "2017-03",
				"ISBN": "9784004316503",
				"language": "jpn",
				"libraryCatalog": "National Diet Library",
				"numPages": "276",
				"place": "東京",
				"publisher": "岩波書店",
				"series": "岩波新書 新赤版",
				"seriesNumber": "1650",
				"shortTitle": "日本の近代とは何であったか",
				"attachments": [],
				"tags": [
					{
						"tag": "日本--歴史"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
