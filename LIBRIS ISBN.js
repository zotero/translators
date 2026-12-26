{
	"translatorID": "5f506a9a-8076-4e1e-950c-f55d32003aae",
	"label": "LIBRIS ISBN",
	"creator": "Sebastian Berlin",
	"target": "",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 98,
	"inRepository": true,
	"translatorType": 8,
	"lastUpdated": "2026-12-14 22:02:39"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2023 Sebastian Berlin
	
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

// Generic genre/form terms that only say what kind of book it is
const DROPPED_TAGS = new Set([
	'Bok',
	'Ej skönlitteratur',
	'Skönlitteratur',
	'Barn- och ungdomslitteratur',
	'Bilderböcker',
	'Kapitelböcker',
	'Mellanåldersböcker',
	'Småbarnsbilderböcker',
	'Ungdomsböcker',
]);

// Literary form headings (SAO, Svenska genre- och formtermer, LCSH). On their
// own they only label the book as fiction, poetry, etc.; the book is about the
// literature if it has a criticism heading or subdivision. The children's
// genre/form terms (barngf) are all of this kind.
const FORM_HEADING = new RegExp(
	'^(\\S+ (skönlitteratur|litteratur|lyrik|dramatik|prosa|poesi)|romaner|noveller|dikter|lyrik|poesi|dramatik'
	+ '|deckare|kriminalromaner|spänningsromaner|thrillers|fantasy|science fiction|skräck|sagor|antologier'
	+ '|(\\S+ )?(fiction|poetry|drama|prose literature|essays|short stories)(, .+)?( \\(.+\\))?|\\S+ literature)$',
	'i'
);

// Form headings that only say the book is a biography or a festschrift
const FORM_TERM = /^((själv)?biografier|festskrifter)$/i;

// Headings and subdivisions that show a book is about literature
const CRITICISM = /^(litteraturhistoria|litteraturvetenskap|litteraturkritik|historia och kritik|teman, motiv|teknik|kritik och tolkning|History and criticism|Themes, motives|Technique|Criticism, interpretation, etc)$/i;

// Form-like $x subdivisions
const FORM_SUBDIVISION = /^((själv)?biografi(er)?|antologier|översättningar.*|Biography|Fiction|Juvenile fiction|Juvenile literature|Periodicals|Specimens|Translations into .+)$/i;

// Relator codes MARC.js knows; other explicit roles (hnr, ill, ...) become contributors
const KNOWN_RELATORS = ['aut', 'edt', 'trl', 'ctb', 'cmp'];

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') {
		return false;
	}

	// Filter by registration group 91 (Sweden).
	let isbn = ZU.cleanISBN(item.ISBN);
	return /^(978)?91/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	let xmlText = await requestText(`https://libris.kb.se/xsearch?query=ISBN:${isbn}`);
	let doc = new DOMParser().parseFromString(xmlText, 'text/xml');
	let record = pickRecord([...doc.querySelectorAll('collection > record')]);
	if (!record) return;
	let contributors = addRelators(record);
	cleanSubjects(record);

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	translator.setString(new XMLSerializer().serializeToString(record));
	translator.setHandler('itemDone', (_obj, item) => {
		for (let creator of item.creators) {
			// MARC.js makes everyone an editor when a book has no author
			if (creator.creatorType == 'editor' && contributors.includes(creator.lastName)) {
				creator.creatorType = 'contributor';
			}
		}
		item.tags = item.tags.filter(tag => !DROPPED_TAGS.has(tag.tag || tag));
		// SAB (084), Dewey (082) and UDC (080) are class numbers shared by
		// many books, not shelf marks
		delete item.callNumber;
		// MARC.js puts the material designation from 245 $h ("Texto impreso") in medium
		if (item.itemType == 'book') delete item.medium;
		if (item.edition && isFirstEdition(item.edition)) delete item.edition;
		item.complete();
	});
	await translator.translate();
}

// The search also returns thin SwePub/DiVA research-publication records and
// digitized copies of print books. Prefer full catalog records, and print over
// digitized.
function pickRecord(records) {
	let full = records.filter(record => record.querySelector('datafield[tag="040"]')
		&& record.querySelector('datafield[tag="245"] > subfield[code="a"]'));
	let candidates = full.length ? full : records;
	return candidates.find(record => !isElectronic(record)) || candidates[0];
}

// Give every 700 a relator code MARC.js understands. Records code unknown roles
// as "oth" or not at all, so we look the person up in the statement of
// responsibility instead ("redaktörer: Erik Amnå och Lena Johannesson"). In a
// book without a main author but with an editor, the people coded as authors
// (or not coded at all) wrote chapters, so we drop them.
// Returns the last names of everyone marked as a contributor.
function addRelators(record) {
	let statement = record.querySelector('datafield[tag="245"] > subfield[code="c"]');
	let segments = statement ? statement.textContent.split(/\s*;\s*/) : [];
	let entries = [];
	for (let field of record.querySelectorAll('datafield[tag="700"]')) {
		let name = field.querySelector('subfield[code="a"]');
		if (!name || field.querySelector('subfield[code="t"]')) continue;
		let codes = [...field.querySelectorAll('subfield[code="4"]')].map(subfield => subfield.textContent.trim());
		codes = codes.filter(code => code != 'oth');
		let code = codes.includes('edt') ? 'edt' : codes[0];
		if (code && !KNOWN_RELATORS.includes(code)) code = 'ctb';
		if (!code) {
			let lastName = name.textContent.split(',')[0].trim();
			let segment = segments.find(s => s.includes(lastName));
			code = segment && getRelatorFromStatement(segment);
		}
		for (let subfield of field.querySelectorAll('subfield[code="4"]')) subfield.remove();
		if (code) {
			let relator = record.ownerDocument.createElementNS(record.namespaceURI, 'subfield');
			relator.setAttribute('code', '4');
			relator.textContent = code;
			field.appendChild(relator);
		}
		entries.push({ field, name, code });
	}
	let isEdited = !record.querySelector('datafield[tag^="1"]') && entries.some(entry => entry.code == 'edt');
	let contributors = [];
	for (let { field, name, code } of entries) {
		if (isEdited && (!code || code == 'aut')) field.remove();
		else if (code == 'ctb') contributors.push(ZU.cleanAuthor(name.textContent, 'contributor', true).lastName);
	}
	return contributors;
}

function getRelatorFromStatement(segment) {
	if (/översätt|övers\.|tolkning/i.test(segment)) return 'trl';
	if (/redakt|\bred\.|redigera|sammanställ|utgiven av|\bedited|\bed\./i.test(segment)) return 'edt';
	if (/illustr|bild(er)? av|förord|inledning|efterord|foto/i.test(segment)) return 'ctb';
	return false;
}

// Drop form ($v) and chronological ($y, 648) subdivisions, form-like $x,
// and biography, festschrift and literary form headings
function cleanSubjects(record) {
	let text = subfield => subfield.textContent.replace(/[\s.]+$/, '').trim();
	let subjects = [...record.querySelectorAll('datafield[tag^="6"]')]
		.filter(field => field.getAttribute('tag') != '653');
	let isCriticism = subjects.some(field => [...field.querySelectorAll('subfield[code="a"], subfield[code="x"]')]
		.some(subfield => CRITICISM.test(text(subfield))));
	for (let field of subjects) {
		let tag = field.getAttribute('tag');
		let heading = field.querySelector('subfield[code="a"]');
		heading = heading ? text(heading) : '';
		let thesaurus = field.querySelector('subfield[code="2"]');
		if (tag == '648'
				|| (tag == '655' && ((thesaurus && thesaurus.textContent.trim() == 'barngf') || FORM_HEADING.test(heading) || FORM_TERM.test(heading)))
				|| (tag == '650' && (FORM_TERM.test(heading) || (!isCriticism && FORM_HEADING.test(heading))))) {
			field.remove();
			continue;
		}
		for (let subfield of field.querySelectorAll('subfield[code="v"], subfield[code="y"], subfield[code="x"]')) {
			if (subfield.getAttribute('code') != 'x' || FORM_SUBDIVISION.test(text(subfield))) subfield.remove();
		}
	}
}

function isElectronic(record) {
	let field007 = record.querySelector('controlfield[tag="007"]');
	if (field007 && field007.textContent.startsWith('c')) return true;
	return [...record.querySelectorAll('datafield[tag="338"] > subfield[code="b"]')]
		.some(subfield => subfield.textContent.trim() == 'cr');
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
			"ISBN": "978-91-977109-4-7"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Så fungerar Wikipedia: allt du behöver veta om hur man bidrar, om kritiken och kvalitetssatsningarna",
				"creators": [
					{
						"firstName": "Lennart",
						"lastName": "Guldbrandsson",
						"creatorType": "author"
					}
				],
				"date": "2008",
				"ISBN": "9789197710947",
				"edition": "Ny utg.",
				"language": "swe",
				"libraryCatalog": "LIBRIS ISBN",
				"numPages": "244",
				"place": "Ronneby",
				"publisher": "Hexa",
				"shortTitle": "Så fungerar Wikipedia",
				"attachments": [],
				"tags": [
					{
						"tag": "Electronic information resource searching"
					},
					{
						"tag": "Electronic publishing"
					},
					{
						"tag": "Elektronisk publicering"
					},
					{
						"tag": "Elektronisk publicering"
					},
					{
						"tag": "Elektroniska informationsresurser"
					},
					{
						"tag": "Wikier"
					},
					{
						"tag": "Wikier"
					},
					{
						"tag": "Wikipedia"
					},
					{
						"tag": "Wikis"
					},
					{
						"tag": "information processing"
					},
					{
						"tag": "internet"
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
			"ISBN": "9789188306708"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Demokrati och makt: vänbok till Lennart Lundquist",
				"creators": [
					{
						"firstName": "Lennart",
						"lastName": "Lundquist",
						"creatorType": "contributor"
					},
					{
						"firstName": "Ylva",
						"lastName": "Stubbergaard",
						"creatorType": "editor"
					},
					{
						"firstName": "Patrik",
						"lastName": "Hall",
						"creatorType": "editor"
					}
				],
				"date": "2008",
				"ISBN": "9789188306708",
				"language": "swe dan",
				"libraryCatalog": "LIBRIS ISBN",
				"numPages": "492",
				"place": "Lund",
				"publisher": "Statsvetenskaplig tidskrift",
				"shortTitle": "Demokrati och makt",
				"attachments": [],
				"tags": [
					{
						"tag": "Demokrati"
					},
					{
						"tag": "Makt (samhällsvetenskap)"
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
			"ISBN": "9176107647"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Demokratins estetik",
				"creators": [
					{
						"firstName": "Erik",
						"lastName": "Amnå",
						"creatorType": "editor"
					},
					{
						"firstName": "Lena",
						"lastName": "Johannesson",
						"creatorType": "editor"
					}
				],
				"date": "1999",
				"ISBN": "9789176107645",
				"language": "swe",
				"libraryCatalog": "LIBRIS ISBN",
				"numPages": "291",
				"place": "Stockholm",
				"publisher": "Fakta info direkt",
				"series": "Statens offentliga utredningar",
				"seriesNumber": "1999:129",
				"attachments": [],
				"tags": [
					{
						"tag": "Estetik"
					},
					{
						"tag": "Offentligt tryck"
					},
					{
						"tag": "politiska aspekter"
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
			"ISBN": "9188876659"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Harry Potter och de vises sten",
				"creators": [
					{
						"firstName": "J. K.",
						"lastName": "Rowling",
						"creatorType": "author"
					},
					{
						"firstName": "Lena",
						"lastName": "Fries-Gedin",
						"creatorType": "translator"
					}
				],
				"date": "1999",
				"ISBN": "9789188876652",
				"language": "swe",
				"libraryCatalog": "LIBRIS ISBN",
				"numPages": "379",
				"place": "Stockholm",
				"publisher": "Tiden",
				"attachments": [],
				"tags": [
					{
						"tag": "Föräldralös"
					},
					{
						"tag": "Häxor"
					},
					{
						"tag": "Internatskolor"
					},
					{
						"tag": "Magi"
					},
					{
						"tag": "Pojkar"
					},
					{
						"tag": "Potter, Harry"
					},
					{
						"tag": "Trollkarlar"
					}
				],
				"notes": [
					{
						"note": "Även tillg. med tryckår: [Ny tr.], 2000 ; 3.-5. tr., 2000 Första svenska uppl. 1999 Serie/fortsättningsverk: Harry Potter och de vises sten -- Harry Potter och Hemligheternas kammare -- Harry Potter och fången från Azkaban -- Harry Potter och den flammande bägaren -- Harry Potter och Fenixorden -- Harry Potter och halvblodsprinsen -- Harry Potter och dödsrelikerna"
					}
				],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
