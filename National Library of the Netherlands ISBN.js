{
	"translatorID": "0d79b61d-6b46-41a6-81ea-dd5585ba4691",
	"label": "National Library of the Netherlands ISBN",
	"creator": "Sebastian Karcher",
	"target": "",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 98,
	"inRepository": true,
	"translatorType": 8,
	"lastUpdated": "2026-12-14 22:02:38"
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


// Koninklijke Bibliotheek (KB). The SRU service finds the record by ISBN, and
// the OAI-PMH service supplies it as MARC21.
// https://github.com/KBNLresearch/intro-kb-apis
const SRU_BASE = 'https://jsru.kb.nl/sru/sru?version=1.2&operation=searchRetrieve&recordSchema=dcx&x-collection=GGC&maximumRecords=10&query=';
const OAI_BASE = 'https://services.kb.nl/mdo/oai?verb=GetRecord&metadataPrefix=marc21&identifier=GGC:AC:';

const ns = {
	srw: 'http://www.loc.gov/zing/srw/',
	srwdc: 'info:srw/schema/1/dc-v1.1',
	dc: 'http://purl.org/dc/elements/1.1/',
	dcterms: 'http://purl.org/dc/terms/',
	dcx: 'http://krait.kb.nl/coop/tel/handbook/telterms.html',
	xsi: 'http://www.w3.org/2001/XMLSchema-instance'
};

const MARC_NS = 'http://www.loc.gov/MARC21/slim';

// MARC relator codes that MARC.js maps to a creator type; others become contributors
const KNOWN_RELATORS = ['aut', 'edt', 'trl', 'ctb', 'cmp', 'pbl', 'pub'];

// Literary form headings: GTT and Brinkman genres ("Romans", "Gedichten",
// "romans en novellen") and their LCSH equivalents. On their own they only
// label the book as fiction, poetry, etc.; with a criticism subdivision (650
// only) the book is about that literature.
const FORM_HEADING = /^(romans( en novellen)?|gedichten|.*verhalen|(amateur)?toneelstukken|jeugdboeken|kinderboeken|prentenboeken|sprookjes|(.+ )?(fiction|poetry|drama|prose literature|essays|short stories)(, .+)?( \(.+\))?|.+ literature(, .+)?( \(.+\))?)$/i;

// Form headings: GTT marks them "(vorm)" or "(teksten)"
const FORM_TERM = /\((vorm|teksten)\)$|^((auto)?biografieën|bloemlezingen|feest- en gedenkbundels)$/i;

// Subdivisions that show a 650 literary heading is about the literature
const CRITICISM_SUBDIVISIONS = [
	'History and criticism',
	'Themes, motives',
	'Technique',
	'Criticism, interpretation, etc',
	'Histoire et critique',
];

// Form-like $x subdivisions
const FORM_SUBDIVISION = /^(Biography|Fiction|Juvenile fiction|Juvenile literature|Periodicals|Specimens|Translations into .+)$/i;

// Brinkman and children's-book (CBK) headings put their subdivisions after a
// semicolon or colon ("romans en novellen ; oorspr. - Nederlands",
// "Nederlandse letterkunde ; 19e eeuw", "Groenten; gedichten"). These parts
// only give the form, the original language or the period.
const BRINKMAN_FORM_PART = /^(vertaald|oorspr(\.|onkelijk)( - .+)?|.*\beeuw|romans( en novellen)?|gedichten|verhalen|toneelstukken( \(teksten\))?|(auto)?biografieën|bloemlezingen|tijdschriften)$/i;

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Netherlands and Flanders: 90, 94, 978-90, 978-94
	let isbn = ZU.cleanISBN(item.ISBN);
	return !!isbn && /^(978)?(90|94)/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	// The index only matches the form stored in the record (ISBN-10 on older
	// records, ISBN-13 on newer ones), so ask for both
	let isbn13 = ZU.toISBN13(isbn);
	let isbn10 = toISBN10(isbn13);
	let query = `dcterms:ISBN=${isbn13}`;
	if (isbn10) query += ` or dcterms:ISBN=${isbn10}`;
	let sru = await requestText(SRU_BASE + encodeURIComponent(query));
	let dc = pickRecord(new DOMParser().parseFromString(sru.normalize('NFC'), 'application/xml'), isbn13);
	if (!dc) return;

	let ppn = (ZU.xpathText(dc, './dcx:recordIdentifier | ./dc:identifier[@xsi:type="dcterms:URI"]', ns, ' ') || '')
		.match(/PPN[=:](\d+X?)/i);
	if (ppn) {
		try {
			if (await translateMARC(ppn[1])) return;
		}
		catch (e) {
			Z.debug(e);
		}
	}
	Z.debug('No MARC21 record available; falling back to Dublin Core');
	translateDCX(dc, isbn);
}

function toISBN10(isbn13) {
	if (!isbn13.startsWith('978')) return false;
	let body = isbn13.substr(3, 9);
	let sum = 0;
	for (let i = 0; i < 9; i++) {
		sum += (10 - i) * parseInt(body[i]);
	}
	let check = (11 - (sum % 11)) % 11;
	return body + (check == 10 ? 'X' : check);
}

function getISBNs(dc) {
	return ZU.xpath(dc, './dc:identifier[@xsi:type="dcterms:ISBN"]', ns)
		.map(node => ZU.cleanISBN(node.textContent))
		.filter(Boolean)
		.map(isbn => ZU.toISBN13(isbn));
}

// The search also returns e-book records that list the print ISBN as a second
// ISBN, so prefer a print record whose first ISBN is the one we're looking for
function pickRecord(doc, isbn13) {
	let records = ZU.xpath(doc, '//srw:recordData/srwdc:dc', ns);
	let isOnline = dc => ZU.xpath(dc, './dc:type', ns)
		.some(node => /online|e-?book|elektronisch/i.test(node.textContent));
	let best;
	let bestScore = -1;
	for (let dc of records) {
		let isbns = getISBNs(dc);
		let score = (isbns[0] == isbn13 ? 2 : 0) + (isOnline(dc) ? 0 : 1);
		if (score > bestScore) {
			best = dc;
			bestScore = score;
		}
	}
	return best;
}

async function translateMARC(ppn) {
	let text = await requestText(OAI_BASE + ppn);
	let metadata = text.match(/<metadata>\s*([\s\S]*<\/record>)\s*<\/metadata>/);
	if (!metadata) return false;
	// The MARC record comes without a namespace, which MARCXML needs
	let xml = new DOMParser().parseFromString(
		metadata[1].normalize('NFC').replace(/^<record>/, `<record xmlns="${MARC_NS}">`),
		'application/xml'
	);
	let contributors = addRelators(xml);
	cleanSubjects(xml);
	// MARC.js would add the fuller form of the name ($q) as a separate tag
	for (let q of xml.querySelectorAll('datafield[tag="600"] > subfield[code="q"]')) {
		q.remove();
	}

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	let marcxml = await translator.getTranslatorObject();
	let records = await marcxml.parseDocument(xml);
	if (!records.length) return false;
	let item = new Zotero.Item();
	records[0].translate(item);
	for (let creator of item.creators) {
		// MARC.js makes contributors editors when a book has no author
		if (creator.creatorType == 'editor' && contributors.includes(creator.lastName)) {
			creator.creatorType = 'contributor';
		}
		moveParticles(creator);
	}
	// Subject headings from several thesauri repeat each other
	let seen = new Set();
	item.tags = item.tags.filter((tag) => {
		let key = (tag.tag || tag).toLowerCase();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
	// 084 holds a subject class (e.g. "20 Geschiedenis"), not a shelfmark
	delete item.callNumber;
	// Drop "cop." and "[etc.]"
	if (item.date) item.date = item.date.replace(/^cop\.\s*/, '');
	if (item.place) item.place = item.place.replace(/\s*\[etc\.\]$/, '');
	item.libraryCatalog = 'KB National Library of the Netherlands';
	// MARC.js puts the material designation from 245 $h ("Texto impreso") in medium
	if (item.itemType == 'book') delete item.medium;
	if (item.edition && isFirstEdition(item.edition)) delete item.edition;
	item.complete();
	return true;
}

// Give every 700 a relator code MARC.js understands. Newer records have codes,
// but some MARC.js doesn't know (ill, wpr) and older records have none, so we
// look the person up in the statement of responsibility instead
// ("vert. [uit het Frans] door Frans de Haan").
// In a book without a main author but with an editor, the people coded as
// authors (or not coded at all) wrote chapters, so we drop them.
// Returns the last names of everyone marked as a contributor.
function addRelators(xml) {
	let statement = xml.querySelector('datafield[tag="245"] > subfield[code="c"]');
	let segments = statement ? statement.textContent.split(/\s*;\s*/) : [];
	let contributors = [];
	let chapterAuthors = [];
	for (let field of xml.querySelectorAll('datafield[tag="700"]')) {
		let name = field.querySelector('subfield[code="a"]');
		if (!name) continue;
		let relator = field.querySelector('subfield[code="4"]');
		if (!relator) {
			let lastName = name.textContent.split(',')[0].trim();
			let segment = segments.find(s => s.includes(lastName));
			let code = segment && getRelatorFromStatement(segment);
			if (!code) {
				chapterAuthors.push(field);
				continue;
			}
			relator = xml.createElementNS(MARC_NS, 'subfield');
			relator.setAttribute('code', '4');
			field.appendChild(relator);
			relator.textContent = code;
		}
		else if (!KNOWN_RELATORS.includes(relator.textContent.trim())) {
			relator.textContent = 'ctb';
		}
		let code = relator.textContent.trim();
		if (code == 'aut') chapterAuthors.push(field);
		if (code == 'ctb') {
			contributors.push(ZU.cleanAuthor(name.textContent, 'contributor', true).lastName);
		}
	}
	let isEdited = !xml.querySelector('datafield[tag="100"], datafield[tag="110"]')
		&& [...xml.querySelectorAll('datafield[tag="700"] > subfield[code="4"]')]
			.some(relator => relator.textContent.trim() == 'edt');
	if (isEdited) {
		for (let field of chapterAuthors) field.remove();
	}
	return contributors;
}

// Drop form ($v) and chronological ($y, 648) subdivisions, form-like $x,
// form headings, and literary form headings that aren't about the literature
function cleanSubjects(xml) {
	let text = subfield => subfield.textContent.replace(/[\s.]+$/, '').trim();
	for (let field of xml.querySelectorAll('datafield[tag^="6"]')) {
		let tag = field.getAttribute('tag');
		if (tag == '648') {
			field.remove();
			continue;
		}
		let heading = field.querySelector('subfield[code="a"]');
		let thesaurus = field.querySelector('subfield[code="2"]');
		if (heading && thesaurus && ['btr', 'cbk'].includes(thesaurus.textContent.trim())) {
			heading.textContent = cleanBrinkman(text(heading));
			if (!heading.textContent) {
				field.remove();
				continue;
			}
		}
		if (heading && (tag == '650' || tag == '655')) {
			if (FORM_TERM.test(text(heading))) {
				field.remove();
				continue;
			}
			if (FORM_HEADING.test(text(heading))) {
				let isCriticism = tag == '650'
					&& [...field.querySelectorAll('subfield[code="x"]')]
						.some(subfield => CRITICISM_SUBDIVISIONS.includes(text(subfield)));
				if (!isCriticism) {
					field.remove();
					continue;
				}
			}
		}
		for (let subfield of field.querySelectorAll('subfield[code="v"], subfield[code="y"], subfield[code="x"]')) {
			if (subfield.getAttribute('code') != 'x' || FORM_SUBDIVISION.test(text(subfield))) subfield.remove();
		}
	}
}

function cleanBrinkman(heading) {
	return heading.split(/\s*[;:]\s*/)
		.filter(part => part && !BRINKMAN_FORM_PART.test(part))
		.join(' ; ');
}

function getRelatorFromStatement(segment) {
	if (/\bvert(\.|aling|aald)|\bvertaler/i.test(segment)) return 'trl';
	if (/\bred(\.|actie)|\bsamengesteld|\bbewerk|\bonder redactie/i.test(segment)) return 'edt';
	if (/\bmet medew|\bill(\.|ustrat)|\bvoorwoord|\binleiding|\bnawoord|\bfoto/i.test(segment)) return 'ctb';
	return false;
}

// "Haan, Frans de" -> firstName "Frans", lastName "de Haan"
function moveParticles(creator) {
	if (!creator.firstName) return;
	let match = creator.firstName.match(/^(.+?)((?:\s+(?:van|de|der|den|het|ter|ten|te|op|in|uit|'t))+)$/);
	if (match) {
		creator.firstName = match[1];
		creator.lastName = match[2].trim() + ' ' + creator.lastName;
	}
}

function translateDCX(dc, isbn) {
	let text = (path, sep) => ZU.xpathText(dc, path, ns, sep);
	let item = new Zotero.Item('book');
	item.title = text('./dc:title[@xsi:type="dcx:maintitle"]') || text('./dc:title');
	let subtitle = text('./dc:title[@xsi:type="dcx:subtitle"]');
	if (subtitle) item.title += ': ' + subtitle;
	for (let node of ZU.xpath(dc, './dc:creator', ns)) {
		item.creators.push(ZU.cleanAuthor(node.textContent, 'author', true));
	}
	for (let node of ZU.xpath(dc, './dc:contributor', ns)) {
		item.creators.push(ZU.cleanAuthor(node.textContent, 'contributor', true));
	}
	item.creators.forEach(moveParticles);
	let publisher = text('./dc:publisher');
	if (publisher) {
		let [place, name] = publisher.split(/\s+:\s+/);
		if (name) {
			item.place = place.replace(/\s*\[etc\.\]$/, '');
			item.publisher = name;
		}
		else {
			item.publisher = publisher;
		}
	}
	item.date = (text('./dc:date') || '').replace(/^cop\.\s*/, '');
	let pages = (text('./dcterms:extent', ' ; ') || '').match(/(\d+)\s*(?:p\b|pagina)/);
	if (pages) item.numPages = pages[1];
	item.language = text('./dc:language[@xsi:type="dcterms:ISO639-2"]');
	item.ISBN = getISBNs(dc)[0] || isbn;
	// Keep subject headings; skip NUR codes, classifications and audience/genre labels
	// and form, period and literary form headings, as for MARC
	for (let node of ZU.xpath(dc, './dc:subject[@xsi:type="dcx:GOO" or @xsi:type="dcx:Brinkman" or @xsi:type="dcx:person"]', ns)) {
		let subject = node.textContent.replace(/[\s.]+$/, '').trim();
		if (node.getAttribute('xsi:type') == 'dcx:Brinkman') subject = cleanBrinkman(subject);
		if (node.getAttribute('xsi:type') != 'dcx:person'
			&& (FORM_TERM.test(subject) || FORM_HEADING.test(subject) || /^\d+-\d+$/.test(subject))) {
			continue;
		}
		if (subject) item.tags.push(subject);
	}
	item.libraryCatalog = 'KB National Library of the Netherlands';
	// MARC.js puts the material designation from 245 $h ("Texto impreso") in medium
	if (item.itemType == 'book') delete item.medium;
	if (item.edition && isFirstEdition(item.edition)) delete item.edition;
	item.complete();
}

// First-edition statements ("1st ed.", "1. utgave", "初版") aren't cited
const FIRST_EDITION = /^(?:(?:1|i|first|primera|primeira|première|premiere|prima|erste|eerste|første|forste|första|fyrsta|ensimmäinen|prvo|prva|první|pierwsze)(?:\s*(?:\.|st|ª|º|a|o|e|er|re|ère|ste|-?a))*\.?\s*(?:ed|edn|edition|edición|edicion|edição|edicao|éd|édition|edizione|auflage|aufl|ausgabe|ausg|uitgave|uitg|druk|utgave|utg|utgåva|utgåvan|upplaga|upplagan|uppl|udgave|udgaven|utgaven|útgáfan|udg|útgáfa|útg|painos|p|izdanje|izd|vydání|vyd|wydanie|wyd|oplag)|(?:ed|edición|edição|éd|wyd|izd|vyd|aufl|utg|udg|útg)\.?\s*(?:1|i)|(?:初版|第1版|第一版)(?:第?\d+刷)?|chu ban|shohan|מהדורה ראשונה|מהד(?:ורה|')?\s*1)\.?$/i;
const PRINTING = /^(?:\d+|i+)(?:\s*(?:\.|st|nd|rd|th|ª|º|e|er|re|ère))*\.?\s*(?:oplag|opplag|oppl|impr|impression|printing|tirage|nakład|reimpr|reimpresión|reimpressão|nachdruck|tryk|tryckning|prentun|painos|刷)\.?$|^第?\d+刷$/i;

function isFirstEdition(edition) {
	let parts = edition.replace(/[[\]]/g, '')
		.split(/\s*[,;/]\s*|\s+-\s+/)
		.map(part => part.trim())
		.filter(Boolean);
	return parts.some(part => FIRST_EDITION.test(part))
		&& parts.every(part => FIRST_EDITION.test(part) || PRINTING.test(part));
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "search",
		"input": {
			"ISBN": "9789045014678"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Een leven",
				"creators": [
					{
						"firstName": "Simone",
						"lastName": "Veil",
						"creatorType": "author"
					},
					{
						"firstName": "Frans",
						"lastName": "de Haan",
						"creatorType": "translator"
					}
				],
				"date": "2009",
				"ISBN": "9789045014678",
				"extra": "OCLC: 313751820",
				"language": "dut",
				"libraryCatalog": "KB National Library of the Netherlands",
				"numPages": "294",
				"place": "Amsterdam",
				"publisher": "Atlas",
				"attachments": [],
				"tags": [
					{
						"tag": "Frankrijk"
					},
					{
						"tag": "Staatslieden"
					},
					{
						"tag": "Veil, Simone"
					}
				],
				"notes": [
					{
						"note": "Oorspr. uitgave: Une vie (2007) Persoonlijke en politieke autobiografie van Simone Veil (1927), afkomstig uit een Franse, seculiere joodse familie, die Auschwitz overleefde en een belangrijke politieke carrière had"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9057120909"
		},
		"items": [
			{
				"itemType": "book",
				"title": "De wereld van het World Wide Web: het oorspronkelijke ontwerp en de uiteindelijke bestemming van het World Wide Web, beschreven door zijn uitvinder",
				"creators": [
					{
						"firstName": "Tim",
						"lastName": "Berners-Lee",
						"creatorType": "author"
					},
					{
						"firstName": "Mark",
						"lastName": "Fischetti",
						"creatorType": "contributor"
					},
					{
						"firstName": "E. H.",
						"lastName": "van Steenis-Perelaër",
						"creatorType": "translator"
					},
					{
						"firstName": "Marlou",
						"lastName": "Wijsman",
						"creatorType": "editor"
					}
				],
				"date": "2000",
				"ISBN": "9789057120909",
				"extra": "OCLC: 67704629",
				"language": "dut",
				"libraryCatalog": "KB National Library of the Netherlands",
				"numPages": "230",
				"place": "Amsterdam",
				"publisher": "Nieuwezijds",
				"shortTitle": "De wereld van het World Wide Web",
				"attachments": [],
				"tags": [
					{
						"tag": "Internet"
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
			"ISBN": "9789021477800"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Gelukkige dagen",
				"creators": [
					{
						"firstName": "Renée",
						"lastName": "van Marissing",
						"creatorType": "author"
					}
				],
				"date": "2023",
				"ISBN": "9789021477800",
				"extra": "OCLC: 1409624637",
				"language": "dut",
				"libraryCatalog": "KB National Library of the Netherlands",
				"numPages": "256",
				"place": "Amsterdam",
				"publisher": "Querido",
				"attachments": [],
				"tags": [
					{
						"tag": "Lesbische vrouwen"
					},
					{
						"tag": "Liefde"
					},
					{
						"tag": "Vriendschap"
					},
					{
						"tag": "Ziekte van Alzheimer"
					}
				],
				"notes": [
					{
						"note": "Sil is zesenveertig en heeft de ziekte van Alzheimer. Met haar werk heeft ze moeten stoppen. Ze denkt veel aan vroeger, de groep vrienden met wie ze toneelvoorstellingen maakte; dag en nacht brachten ze samen door en de toekomst leek onbegrensd. En nu moet Sil zich tot haar eigen kleine leven verhouden. Haar geliefde Lina probeert met de hulp van Sils vrienden voor haar te zorgen, maar Sil glijdt steeds verder weg in verwarring en eenzaamheid. Gelukkige dagen geeft een schrijnend en ontroerend beeld van de wereld van een vrouw die al jong lijdt aan dementie en is daarnaast een bijzondere roman over de waarde van vriendschap. Het beschrijft de tederheid die ontstaat wanneer liefde niet langer kan worden uitgedrukt in woorden en onderzoekt de betekenis van taal wanneer het denken gaat haperen. Waar vind je houvast terwijl je langzaam verdwijnt? Bron: Flaptekst, uitgeversinformatie Analytische annotatie: Een vrouw met de ziekte van Alzheimer probeert zich met hulp van haar vrienden tot haar beperkte leven te verhouden, maar glijdt steeds verder weg in verwarring en eenzaamheid"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789401472319"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Atlas van WO II: de Tweede Wereldoorlog in meer dan 100 kaarten",
				"creators": [
					{
						"firstName": "Rupa",
						"lastName": "Roa",
						"creatorType": "editor"
					},
					{
						"firstName": "Ashutosh",
						"lastName": "Bharti",
						"creatorType": "contributor"
					},
					{
						"firstName": "Peter",
						"lastName": "Snow",
						"creatorType": "contributor"
					},
					{
						"firstName": "Simon",
						"lastName": "Adams",
						"creatorType": "contributor"
					},
					{
						"firstName": "Sylvia",
						"lastName": "Birnie",
						"creatorType": "translator"
					}
				],
				"date": "2020",
				"ISBN": "9789401472319",
				"edition": "Derde druk",
				"extra": "OCLC: 1197638539",
				"language": "dut",
				"libraryCatalog": "KB National Library of the Netherlands",
				"numPages": "288",
				"place": "Tielt",
				"publisher": "Lannoo",
				"shortTitle": "Atlas van WO II",
				"attachments": [],
				"tags": [
					{
						"tag": "Atlassen"
					},
					{
						"tag": "Wereldoorlog II"
					}
				],
				"notes": [
					{
						"note": "Vertaald uit het Engels 1e druk Nederlandse uitgave: ©2019"
					}
				],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
