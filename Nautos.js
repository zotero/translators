{
	"translatorID": "0e85821d-263a-49b2-be07-2bc75ab2c98b",
	"label": "Nautos",
	"creator": "Felix Jung",
	"target": "^https?://(www\\.)?nautos\\.de/[^/]+/search/item-detail/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-10 14:57:22"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Felix Jung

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


// Nautos is DIN Media's standards portal. Each institution has its own
// tenant path (e.g. /8C4/ for TU Darmstadt). The detail view is rendered by
// Angular: every field is a .details-row with a language-independent data-cy.
// Full texts are delivered encrypted and decrypted in Nautos's own viewer, so
// this translator saves metadata only.

function detectWeb(doc, _url) {
	let root = doc.querySelector('app-root') || doc.body;
	Z.monitorDOMChanges(root);
	if (row(doc, 'documentNumber')) {
		return 'standard';
	}
	return false;
}

async function doWeb(doc, url) {
	await scrape(doc, url);
}

async function scrape(doc, url = doc.location.href) {
	let item = new Zotero.Item('standard');
	let lang = value(doc, 'originalLanguage') || 'de';
	let number = value(doc, 'documentNumber');
	let date = value(doc, 'dateOfIssue').replace(/(-00)+$/, '');

	// Nautos writes " - " where the printed standard has a dash
	item.title = localized(doc, 'title', lang).replace(/ - /g, ' – ');
	item.number = number;
	item.date = date;
	item.shortTitle = date ? `${number}:${date}` : number;
	item.language = lang;
	item.type = text(doc, '[data-cy="documentType"] .entry-list span:nth-child(2)');

	let valid = value(doc, 'valid');
	if (/^(ja|yes)/i.test(valid)) item.status = 'aktuell';
	else if (/^(nein|no)/i.test(valid)) item.status = 'zurückgezogen';

	item.organization = text(doc, '[data-cy="issuing"] a');
	let committee = text(doc, '[data-cy="author"] a');
	let workingCommittee = value(doc, 'author').match(/\bNA \d{3}-[\d-]+ [A-Z]+\b/);
	if (workingCommittee) committee += ', ' + workingCommittee[0];
	item.committee = committee;

	item.publisher = value(doc, 'publishing');
	if (/DIN Media|Beuth/.test(item.publisher)) item.place = 'Berlin';
	let pages = value(doc, 'fulltextPages');
	if (/^\d+$/.test(pages)) item.numPages = pages;

	// The abstract ends with a literal "*<a href=…>Inhaltsverzeichnis</a>"
	item.abstractNote = localized(doc, 'abstract', lang).replace(/\*?<a\b.*$/, '');

	// DIN Media DOIs are 10.31030/ + the full-text ID of the original version,
	// but not every edition has one registered, so check with the handle API
	let fulltextID = text(doc, '[data-cy="edvNr"] .inline-list > span');
	if (/^\d+$/.test(fulltextID)) {
		let doi = '10.31030/' + fulltextID;
		try {
			let handle = await requestJSON('https://doi.org/api/handles/' + doi);
			if (handle.responseCode == 1) item.DOI = doi;
		}
		catch (e) {
			Z.debug(`DOI ${doi} not registered`);
		}
	}

	// Prefer the public product page over the tenant/proxy URL
	let productID = value(doc, 'productId').match(/\d{6,}/);
	item.url = productID ? 'https://www.dinmedia.de/de/norm/-/' + productID[0] : url;

	let extra = [];
	let ics = Array.from(doc.querySelectorAll('[data-cy="classificationIcs"] .entry-list > span:first-child'))
		.map(span => span.textContent.trim());
	if (ics.length) extra.push('ICS: ' + ics.join(', '));
	let replaces = Array.from(doc.querySelectorAll('[data-cy="replaces"] .link'))
		.map(span => ZU.trimInternal(span.textContent));
	if (replaces.length) extra.push('Replaces: ' + replaces.join(', '));
	let international = value(doc, 'internationalRelationship')
		.replace(/^(IDT|MOD|NEQ|EQV)\s+(.*,\s*\1)$/, '$2');
	if (international) extra.push('International relationship: ' + international);
	item.extra = extra.join('\n');

	item.libraryCatalog = 'Nautos';
	item.complete();
}

function row(doc, key) {
	return doc.querySelector(`.details-row[data-cy="${key}"]`);
}

// Text of a row's value (the element after its label)
function value(doc, key) {
	let valueElem = row(doc, key)?.children[1];
	return valueElem ? ZU.trimInternal(valueElem.textContent) : '';
}

// Language-tagged sub-entry, e.g. data-cy="titleDe", falling back to the others
function localized(doc, key, lang) {
	for (let l of [lang, 'de', 'en', 'fr']) {
		let tag = l.charAt(0).toUpperCase() + l.slice(1).toLowerCase();
		let entry = row(doc, key)?.querySelector(`[data-cy="${key}${tag}"] > span:not(.label-with-colon)`);
		if (entry) return ZU.trimInternal(entry.textContent);
	}
	return '';
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.nautos.de/8C4/search/item-detail/DE30056162",
		"items": [
			{
				"itemType": "standard",
				"title": "Ausführung von Arbeiten im Spezialtiefbau – Verpressanker; Deutsche Fassung EN 1537:2013",
				"creators": [],
				"date": "2014-07",
				"DOI": "10.31030/2074368",
				"abstractNote": "Diese Norm gilt für den Einbau und die Überwachung von Dauer- und Kurzzeitankern. Sie behandelt Anker, die gespannt und nach EN ISO 22477-5 geprüft werden können. Die Planung und die Bemessung von Verpressankern erfordern Erfahrung und Kenntnisse auf diesem Spezialgebiet. Die Aspekte der Bemessung werden in EN 1997-1, Eurocode 7: Entwurf, Berechnung und Bemessung in der Geotechnik - Teil 1: Allgemeine Regeln behandelt. Diese Norm befasst sich nicht mit anderen Verankerungsverfahren wie Zugpfählen, Schraubbohrpfählen, mechanischen Verankerungen, Bodennägeln, Spreizhülsenankern oder Zuggliedern mit Ankerwänden.",
				"committee": "DIN-Normenausschuss Bauwesen (NABau), NA 005-05-17 AA",
				"extra": "ICS: 93.020\nReplaces: DIN EN 1537 (2013-09)\nInternational relationship: EN 1537 (2013-07), IDT",
				"language": "de",
				"libraryCatalog": "Nautos",
				"numPages": "63",
				"number": "DIN EN 1537",
				"organization": "DIN Deutsches Institut für Normung e. V.",
				"place": "Berlin",
				"publisher": "DIN Media GmbH",
				"shortTitle": "DIN EN 1537:2014-07",
				"status": "aktuell",
				"type": "Norm",
				"url": "https://www.dinmedia.de/de/norm/-/195118093",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.nautos.de/8C4/search/item-detail/DE30052432",
		"items": [
			{
				"itemType": "standard",
				"title": "Ausführung von Arbeiten im Spezialtiefbau – Verpressanker; Deutsche Fassung EN 1537:2013",
				"creators": [],
				"date": "2013-09",
				"abstractNote": "Diese Norm gilt für den Einbau und die Überwachung von Dauer- und Kurzzeitankern. Sie behandelt Anker, die gespannt und nach EN ISO 22477-5 geprüft werden können. Die Planung und die Bemessung von Verpressankern erfordern Erfahrung und Kenntnisse auf diesem Spezialgebiet. Die Aspekte der Bemessung werden in EN 1997-1, Eurocode 7: Entwurf, Berechnung und Bemessung in der Geotechnik - Teil 1: Allgemeine Regeln behandelt. Diese Norm befasst sich nicht mit anderen Verankerungsverfahren wie Zugpfählen, Schraubbohrpfählen, mechanischen Verankerungen, Bodennägeln, Spreizhülsenankern oder Zuggliedern mit Ankerwänden.",
				"committee": "DIN-Normenausschuss Bauwesen (NABau), NA 005-05-17 AA",
				"extra": "ICS: 93.020\nReplaces: DIN EN 1537 (2001-01), DIN EN 1537 (2009-12), DIN EN 1537 Berichtigung 1 (2011-12)\nInternational relationship: EN 1537 (2013-07), IDT",
				"language": "de",
				"libraryCatalog": "Nautos",
				"numPages": "65",
				"number": "DIN EN 1537",
				"organization": "DIN Deutsches Institut für Normung e. V.",
				"place": "Berlin",
				"publisher": "DIN Media GmbH",
				"shortTitle": "DIN EN 1537:2013-09",
				"status": "zurückgezogen",
				"type": "Norm",
				"url": "https://www.dinmedia.de/de/norm/-/170078720",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
