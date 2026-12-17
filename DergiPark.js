{
	"translatorID": "9d642bce-9a97-45e4-8485-fe4ea6c974f6",
	"label": "DergiPark",
	"creator": "Abe Jellinek",
	"target": "^https://dergipark\\.org\\.tr/[a-z]{2}/pub/[^/]+/(article|issue)/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-17 17:33:30"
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


function detectWeb(doc, url) {
	if (/\/article\/\d+/.test(url)) {
		return 'journalArticle';
	}
	else if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('a[href*="/article/"]');
	for (let row of rows) {
		let href = row.href;
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title || !/\/pub\/[^/]+\/article\/\d+$/.test(href)) continue;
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
	let translator = Zotero.loadTranslator('web');
	// Embedded Metadata
	translator.setTranslator('951c027d-74ac-47d4-a107-9c3069ab7b48');
	translator.setDocument(doc);
	translator.setHandler('itemDone', (_obj, item) => {
		// izlik: Turkish persistent identifier, e.g. https://izlik.org/JA66MK67LM
		let izlik = doc.querySelector('a[href*="://izlik.org/"]')?.href.match(/izlik\.org\/([A-Z0-9]+)/i);
		if (izlik) {
			item.extra = (item.extra ? item.extra + '\n' : '') + 'izlik: ' + izlik[1];
		}
		item.libraryCatalog = 'DergiPark';
		item.complete();
	});
	let em = await translator.getTranslatorObject();
	em.itemType = 'journalArticle';
	await em.doWeb(doc, url);
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://dergipark.org.tr/en/pub/post/article/2099467",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Effectiveness of Exogenous Enzyme Supplementation on Feed Nutrient Digestibility in Broiler Chickens",
				"creators": [
					{
						"firstName": "Rizka Aurelia",
						"lastName": "Safitri",
						"creatorType": "author"
					},
					{
						"firstName": "Fitria Nur",
						"lastName": "Aini",
						"creatorType": "author"
					},
					{
						"firstName": "Hana Nur",
						"lastName": "Eritrina",
						"creatorType": "author"
					}
				],
				"date": "2026-12-14",
				"DOI": "10.34233/post.2099467",
				"abstractNote": "Exogenous enzyme supplementation has been proposed as a strategy to enhance nutrient utilization and feed efficiency in poultry under diverse dietary conditions. This systematic literature review synthesized evidence on the effects of exogenous enzyme supplementation on nutrient digestibility and feed efficiency in poultry and identified factors associated with variation in enzyme responses. Following the PRISMA 2020 framework, original peer-reviewed studies published between 2016 and 2026 were screened using predefined eligibility criteria, resulting in 23 included studies. Evidence was synthesized for nutrient digestibility, including crude protein, fiber/NDF, calcium, phosphorus, and metabolizable energy, as well as feed-efficiency outcomes, particularly feed conversion ratio (FCR) and growth performance. Across the included studies, exogenous enzyme supplementation showed potential to improve the digestibility of certain nutrients, particularly crude protein, while improved FCR was among the most consistent findings. Responses in fiber/NDF, calcium, phosphorus, and metabolizable energy were more variable, and improvements in nutrient utilization or FCR did not consistently coincide with improved growth performance. Variation in enzyme responses appeared to be associated with basal cereal or substrate type, dietary characteristics, and the nutritional adequacy of the basal diet, suggesting that enzyme responses are context-dependent. Exogenous enzyme supplementation may serve as a supportive strategy in poultry feed formulation, although its effects should be interpreted in relation to specific dietary characteristics and experimental conditions. Further standardized research is needed to clarify the sources of variability in enzyme responses.",
				"extra": "izlik: JA66MK67LM",
				"issue": "2",
				"journalAbbreviation": "POST",
				"language": "en",
				"libraryCatalog": "DergiPark",
				"pages": "49-69",
				"publicationTitle": "Poultry Studies",
				"url": "https://dergipark.org.tr/en/pub/post/article/2099467",
				"volume": "23",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [
					{
						"tag": "Exogenous enzyme"
					},
					{
						"tag": "Feed additives"
					},
					{
						"tag": "Feed efficiency"
					},
					{
						"tag": "Nutrient digestibility"
					},
					{
						"tag": "Poultry nutrition"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://dergipark.org.tr/en/pub/post/issue/109194",
		"items": "multiple"
	}
]
/** END TEST CASES **/
