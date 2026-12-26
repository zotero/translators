{
	"translatorID": "6debd0c0-902e-44b8-828e-a8f72af124eb",
	"label": "PBL",
	"creator": "Ewout ter Hoeven",
	"target": "^https?://www\\.pbl\\.nl/(publicaties|zoeken|en/(publications|search))",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-09 14:54:34"
}


/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Ewout ter Hoeven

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
	if (/\/(publicaties|publications)\//.test(url) && doc.querySelector('.node-publication-full')) {
		return "report";
	}
	if (getSearchResults(doc, true)) {
		return "multiple";
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('.node-publication-teaser');
	for (let row of rows) {
		let href = attr(row, 'a.node-publication-teaser__read-more-link', 'href');
		let title = ZU.trimInternal(text(row, '.node-publication-teaser__title'));
		if (!href || !title) continue;
		if (checkOnly) return true;
		found = true;
		items[href] = title;
	}
	return found ? items : false;
}

async function doWeb(doc, url) {
	if (detectWeb(doc, url) == "multiple") {
		let items = await Zotero.selectItems(getSearchResults(doc, false));
		if (!items) return;
		for (let itemURL of Object.keys(items)) {
			await scrape(await requestDocument(itemURL), itemURL);
		}
	}
	else {
		await scrape(doc, url);
	}
}

const LANGUAGES = {
	Nederlands: 'nl',
	Dutch: 'nl',
	Engels: 'en',
	English: 'en'
};

async function scrape(doc, url = doc.location.href) {
	let item = new Zotero.Item("report");

	item.title = ZU.trimInternal(text(doc, '.node-publication-full__page-title h1'));
	let subtitle = ZU.trimInternal(text(doc, '.node-publication-full__subtitle'));
	if (subtitle) {
		item.title += (/[?!]$/.test(item.title) ? ' ' : ': ') + subtitle;
	}

	// The "Kenmerken" (specifications) list, with Dutch or English labels
	let specs = getSpecifications(doc);
	let spec = (...labels) => labels.map(label => specs[label]).find(Boolean);

	item.date = ZU.strToISO(attr(doc, '.node-publication-full__published-date time', 'datetime'))
		|| ZU.strToISO(spec('Publicatiedatum', 'Publication date'));
	item.pages = spec('Aantal pagina’s', "Aantal pagina's", 'Page count');
	let language = spec('Publicatietaal', 'Publication language');
	item.language = LANGUAGES[language] || language;
	item.reportNumber = spec('Productnummer', 'Product number');
	item.reportType = spec('Publicatie type', 'Publication type');

	item.institution = "PBL Netherlands Environmental Assessment Agency";
	item.url = url;

	let seen = new Set();
	for (let author of doc.querySelectorAll('.node-publication-full__authors-item')) {
		let name = ZU.trimInternal(author.textContent);
		if (!name || seen.has(name)) continue;
		seen.add(name);
		item.creators.push(parseName(name));
	}

	item.abstractNote = ZU.trimInternal(text(doc, '.node-publication-full__body--text .par-intro')
		|| text(doc, '.par-intro'));

	let topic = text(doc, '.node-publication-full__main_topic a');
	if (topic) item.tags.push(ZU.trimInternal(topic));

	let pdfURL = attr(doc, '.node-publication-full__links-primary-item a.piwik-download[href]', 'href');
	if (pdfURL) {
		item.attachments.push({
			url: pdfURL,
			title: "Full Text PDF",
			mimeType: "application/pdf"
		});
	}

	item.attachments.push({
		title: "Snapshot",
		document: doc
	});

	item.complete();
}

// Keep Dutch name particles with the last name: "Sabine de Haes", "Hans van der Berg"
function parseName(name) {
	let m = name.match(/^(.+?)\s+((?:(?:van|de|der|den|het|ter|ten|te|op|in|'t)\s+)+\S.*)$/);
	if (m) return { firstName: m[1], lastName: m[2], creatorType: "author" };
	return ZU.cleanAuthor(name, "author");
}

function getSpecifications(doc) {
	let specs = {};
	for (let row of doc.querySelectorAll('.node-publication-full__specifications-item')) {
		let label = ZU.trimInternal(text(row, '.node-publication-full__specifications-item-label'));
		let value = ZU.trimInternal(text(row, '.node-publication-full__specifications-item-value'));
		if (label && value) specs[label] = value;
	}
	return specs;
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.pbl.nl/publicaties/beter-bereikbaar",
		"items": [
			{
				"itemType": "report",
				"title": "Beter bereikbaar? Veranderingen in de toegang tot voorzieningen en banen in Nederland tussen 2012 en 2022",
				"creators": [
					{
						"firstName": "Jeroen",
						"lastName": "Bastiaanssen",
						"creatorType": "author"
					},
					{
						"firstName": "Marnix",
						"lastName": "Breedijk",
						"creatorType": "author"
					}
				],
				"date": "2024-09-26",
				"abstractNote": "In het maatschappelijk debat is er in toenemende mate zorg of bereikbaarheid van voorzieningen en banen nog wel voor iedereen gegarandeerd is in Nederland. In dit rapport heeft het PBL met historische microdatasets veranderingen in de bereikbaarheid van voorzieningen en banen in Nederland onderzocht tussen 2012 en 2022, en de mate waarin veranderingen in de ruimtelijke ordening en in het vervoersysteem hieraan hebben bijdragen.",
				"institution": "PBL Netherlands Environmental Assessment Agency",
				"language": "nl",
				"libraryCatalog": "PBL",
				"pages": "77",
				"reportNumber": "5300",
				"reportType": "Rapport",
				"shortTitle": "Beter bereikbaar?",
				"url": "https://www.pbl.nl/publicaties/beter-bereikbaar",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					},
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Mobiliteit"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.pbl.nl/en/publications/global-transition-local-realities",
		"items": [
			{
				"itemType": "report",
				"title": "Global Transition, Local Realities: Governance tensions in energy transition value chains",
				"creators": [
					{
						"firstName": "Anteneh",
						"lastName": "Dagnachew",
						"creatorType": "author"
					},
					{
						"firstName": "Lucy",
						"lastName": "Oates",
						"creatorType": "author"
					},
					{
						"firstName": "Sabine",
						"lastName": "de Haes",
						"creatorType": "author"
					}
				],
				"date": "2026-11-18",
				"abstractNote": "The global energy transition is reshaping relationships between countries that produce critical minerals and green hydrogen, and those that consume them. These relationships create opportunities for investment and industrialisation in producing countries, but also tensions around how benefits, burdens, and development opportunities are distributed. This PBL report examines how these tensions affect the development objectives of resource-producing countries, and what this implies for the policies of the consuming regions like the European Union (EU) and the Netherlands.",
				"institution": "PBL Netherlands Environmental Assessment Agency",
				"language": "en",
				"libraryCatalog": "PBL",
				"reportNumber": "6097",
				"reportType": "Report",
				"shortTitle": "Global Transition, Local Realities",
				"url": "https://www.pbl.nl/en/publications/global-transition-local-realities",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					},
					{
						"title": "Snapshot",
						"mimeType": "text/html"
					}
				],
				"tags": [
					{
						"tag": "Energy and Climate Change"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.pbl.nl/publicaties",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.pbl.nl/en/search?keys=mobility",
		"items": "multiple"
	}
]
/** END TEST CASES **/
