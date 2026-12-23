{
	"translatorID": "59c15fd1-0d6c-4c92-ab36-944c3084fcda",
	"label": "BNE ISBN",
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


// Biblioteca Nacional de España (BNE), the Spanish national library and
// legal-deposit catalogue, via the SRU service of its Alma catalogue
const SRU_BASE = 'https://catalogo.bne.es/view/sru/34BNE_INST?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=10&query=';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';

// MARC relator codes that MARC.js maps to a creator type; others become contributors
const KNOWN_RELATORS = ['aut', 'edt', 'trl', 'ctb', 'cmp'];
// BNE codes for people who edit or compile a work
const EDITOR_RELATORS = ['pbd', 'com', 'edc', 'edt'];

// Generic genre/form terms (BNE genre/form thesaurus, form subdivisions and
// the publisher categories of e-book records) that only say what kind of book it is
const DROPPED_TAGS = new Set([
	'Conferencias',
	'Congresos y asambleas',
	'Cuentos',
	'Ensayos',
	'Ficción moderna y contemporánea',
	'Novelas',
	'Obras de divulgación',
	'Poesías líricas',
]);

// Literary form headings ("Novela española", "Poesía hispanoamericana",
// "Cuentos"). On their own they only label the book as fiction, poetry, etc.;
// with a criticism subdivision (650 only) the book is about that literature.
const FORM_HEADING = /^((Novela|Poesía|Cuento|Narrativa|Ensayo|Relato|Romance)s?|Teatro|(Novela|Poesía|Cuento|Literatura|Narrativa|Ensayo|Teatro|Prosa|Relato)s?( (?!comparada$)[a-záéíóúüñ]+)+)$/;

// Subdivisions that show a 650 literary heading is about the literature
const CRITICISM_SUBDIVISIONS = [
	'Historia y crítica',
	'Crítica e interpretación',
	'Temas, motivos',
	'Técnica',
	'History and criticism',
	'Criticism, interpretation, etc',
];

// $x subdivisions that only say what kind of book it is
const FORM_SUBDIVISION = /^(Biografías|Autobiografías|Antologías|Traducciones .+)$/;

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Spain: 84, 978-84, 979-13
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return false;
	return isbn.length == 10 ? isbn.startsWith('84') : /^(97884|97913)/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	// Ask for both forms, since older records only carry the ISBN-10
	let isbn13 = ZU.toISBN13(isbn);
	let isbn10 = toISBN10(isbn13);
	let query = `alma.isbn=${isbn13}`;
	if (isbn10) query += ` or alma.isbn=${isbn10}`;
	let xmlText = await requestText(SRU_BASE + encodeURIComponent(query));
	let doc = new DOMParser().parseFromString(xmlText.normalize('NFC'), 'application/xml');
	let record = pickRecord([...doc.getElementsByTagNameNS(MARC_NS, 'record')], isbn13);
	if (!record) return;
	let contributors = addRelators(record);
	cleanSubjects(record);
	// MARC.js reads the language only from 041, which most BNE records lack
	let field008 = record.querySelector('controlfield[tag="008"]');
	let language = field008 && field008.textContent.substr(35, 3);
	let extent = record.querySelector('datafield[tag="300"] > subfield[code="a"]');

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	translator.setString(new XMLSerializer().serializeToString(record));
	translator.setHandler('itemDone', (_obj, item) => {
		let seen = new Set();
		item.creators = item.creators.filter((creator) => {
			// MARC.js makes contributors editors when a book has no author
			if (creator.creatorType == 'editor' && contributors.includes(creator.lastName)) {
				creator.creatorType = 'contributor';
			}
			let key = [creator.lastName, creator.firstName, creator.creatorType].join('\t');
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
		item.tags = item.tags.filter(tag => !DROPPED_TAGS.has(tag.tag || tag));
		if (!item.language && /^[a-z]{3}$/.test(language)) item.language = language;
		// "1 recurso en línea" isn't a page count
		if (extent && /recurso/i.test(extent.textContent)) delete item.numPages;
		item.notes = item.notes.filter(note => !/^Registro generado automáticamente/.test(note.note));
		// 080 holds UDC class numbers shared by many books, not shelf marks
		delete item.callNumber;
		item.libraryCatalog = 'Biblioteca Nacional de España';
		// MARC.js puts the material designation from 245 $h ("Texto impreso") in medium
		if (item.itemType == 'book') delete item.medium;
		if (item.edition && isFirstEdition(item.edition)) delete item.edition;
		item.complete();
	});
	await translator.translate();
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

// Prefer a record whose own ISBN (not a related one) is the one we're looking
// for, and print over electronic
function pickRecord(records, isbn13) {
	let matching = records.filter(record => [...record.querySelectorAll('datafield[tag="020"] > subfield[code="a"]')]
		.some((subfield) => {
			let isbn = ZU.cleanISBN(subfield.textContent);
			return isbn && ZU.toISBN13(isbn) == isbn13;
		}));
	let candidates = matching.length ? matching : records;
	return candidates.find(record => !isElectronic(record)) || candidates[0];
}

function isElectronic(record) {
	let field007 = record.querySelector('controlfield[tag="007"]');
	if (field007 && field007.textContent.startsWith('c')) return true;
	return [...record.querySelectorAll('datafield[tag="338"] > subfield[code="b"]')]
		.some(subfield => subfield.textContent.trim() == 'cr');
}

// Give every 100/700 a relator code MARC.js understands. BNE codes editors and
// coordinators as "pbd" (director de la publicación), which MARC.js doesn't know,
// and older records have no codes at all, so we look the person up in the
// statement of responsibility instead ("edición de Dámaso López García").
// In a collection without a main author but with an editor, the people coded
// "aut" or not coded at all wrote chapters, so we drop them. Returns the last names of everyone marked as a contributor.
function addRelators(record) {
	let statement = record.querySelector('datafield[tag="245"] > subfield[code="c"]');
	let segments = statement ? statement.textContent.split(/\s*;\s*/) : [];
	let fields = [...record.querySelectorAll('datafield[tag="100"], datafield[tag="700"]')];
	let isCollection = !record.querySelector('datafield[tag="100"], datafield[tag="110"]');
	let contributors = [];
	let pending = [];
	let uncoded = [];
	for (let field of fields) {
		let name = field.querySelector('subfield[code="a"]');
		if (!name) continue;
		let relator = field.querySelector('subfield[code="4"]');
		let code;
		if (relator) {
			code = relator.textContent.trim();
			if (EDITOR_RELATORS.includes(code)) code = 'edt';
			else if (!KNOWN_RELATORS.includes(code)) code = 'ctb';
		}
		else if (field.getAttribute('tag') == '700') {
			let lastName = name.textContent.split(',')[0].trim();
			let segment = segments.find(s => s.includes(lastName));
			code = segment && getRelatorFromStatement(segment);
			if (!code) {
				uncoded.push(field);
				continue;
			}
			relator = record.ownerDocument.createElementNS(MARC_NS, 'subfield');
			relator.setAttribute('code', '4');
			field.appendChild(relator);
		}
		else {
			continue;
		}
		relator.textContent = code;
		pending.push([relator, name, field]);
	}
	let isEdited = isCollection && pending.some(([relator]) => relator.textContent == 'edt');
	if (isEdited) {
		for (let field of uncoded) field.remove();
	}
	for (let [relator, name, field] of pending) {
		if (isEdited && relator.textContent == 'aut') {
			field.remove();
			continue;
		}
		if (relator.textContent == 'ctb') {
			contributors.push(ZU.cleanAuthor(name.textContent, 'contributor', true).lastName);
		}
	}
	return contributors;
}

// Drop form ($v) and chronological ($y) subdivisions, form-like $x, and
// literary form headings that aren't about the literature
function cleanSubjects(record) {
	let text = subfield => subfield.textContent.replace(/[\s.]+$/, '').trim();
	for (let field of record.querySelectorAll('datafield[tag^="6"]')) {
		let tag = field.getAttribute('tag');
		let heading = field.querySelector('subfield[code="a"]');
		if (heading && (tag == '650' || tag == '655') && FORM_HEADING.test(text(heading))) {
			let isCriticism = tag == '650'
				&& [...field.querySelectorAll('subfield[code="x"]')]
					.some(subfield => CRITICISM_SUBDIVISIONS.includes(text(subfield)));
			if (!isCriticism) {
				field.remove();
				continue;
			}
		}
		for (let subfield of field.querySelectorAll('subfield[code="v"], subfield[code="y"], subfield[code="x"]')) {
			if (subfield.getAttribute('code') != 'x' || FORM_SUBDIVISION.test(text(subfield))) subfield.remove();
		}
	}
}

function getRelatorFromStatement(segment) {
	if (/traduc|\btrad\./i.test(segment)) return 'trl';
	if (/edici[oó]n (?:de|a cargo)|\bed\.|coord|dirigid|direcci[oó]n de|compila|recopila/i.test(segment)) return 'edt';
	if (/pr[oó]logo|introducci[oó]n|ilustr|notas|ep[ií]logo|presentaci[oó]n/i.test(segment)) return 'ctb';
	return false;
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
			"ISBN": "9788491235934"
		},
		"items": [
			{
				"itemType": "book",
				"title": "¿Qué universidades necesita el siglo XXI? reflexiones a cien años de la reforma de Córdoba",
				"creators": [
					{
						"firstName": "Carlos Iván",
						"lastName": "Moreno",
						"creatorType": "editor"
					},
					{
						"firstName": "Pedro",
						"lastName": "Pérez Herrero",
						"creatorType": "editor"
					}
				],
				"date": "2018",
				"ISBN": "9788491235934",
				"extra": "OCLC: 1081332263",
				"language": "spa",
				"libraryCatalog": "Biblioteca Nacional de España",
				"numPages": "154",
				"place": "[Alcalá de Henares] [Guadalajara] [Hamburgo] Madrid",
				"publisher": "Instituto Universitario de Investigación en Estudios Latinoamericanos ; Universidad de Guadalajara ; Fundación EU-LAC ; Marcial Pons",
				"series": "Colección Instituto Universitario de Investigación en Estudios Latinoamericanos",
				"shortTitle": "¿Qué universidades necesita el siglo XXI?",
				"attachments": [],
				"tags": [
					{
						"tag": "Universidades"
					}
				],
				"notes": [
					{
						"note": "Recoge las ponencias presentadas en el Coloquio Internacional del mismo título, que se celebró en la Universidad de Guadalajara (México) en noviembre de 2017 con participación de la Fundación EU-LAC"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9788433940735"
		},
		"items": [
			{
				"itemType": "book",
				"title": "31 canciones",
				"creators": [
					{
						"firstName": "Nick",
						"lastName": "Hornby",
						"creatorType": "author"
					},
					{
						"firstName": "Fernando",
						"lastName": "González Corugedo",
						"creatorType": "translator"
					}
				],
				"date": "2019",
				"ISBN": "9788433940735",
				"language": "spa",
				"libraryCatalog": "Biblioteca Nacional de España",
				"publisher": "Editorial Anagrama",
				"series": "Panorama de narrativas",
				"seriesNumber": "582",
				"attachments": [],
				"tags": [
					{
						"tag": "Rock (Música)"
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
			"ISBN": "8437613949"
		},
		"items": [
			{
				"itemType": "book",
				"title": "El agente secreto",
				"creators": [
					{
						"firstName": "Joseph",
						"lastName": "Conrad",
						"creatorType": "author"
					},
					{
						"firstName": "Dámaso",
						"lastName": "López García",
						"creatorType": "editor"
					}
				],
				"date": "1995",
				"ISBN": "9788437613949",
				"extra": "OCLC: 434227279",
				"language": "spa",
				"libraryCatalog": "Biblioteca Nacional de España",
				"numPages": "367",
				"place": "Madrid",
				"publisher": "Cátedra",
				"series": "Letras universales",
				"seriesNumber": "229",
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
			"ISBN": "9791387745745"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Ábaco de la pérdida: memorias en verso",
				"creators": [
					{
						"firstName": "Sholeh",
						"lastName": "Wolpé",
						"creatorType": "author"
					},
					{
						"firstName": "Corina",
						"lastName": "Oproae",
						"creatorType": "translator"
					}
				],
				"date": "2022",
				"ISBN": "9791387745745",
				"extra": "OCLC: 1601783336",
				"language": "spa",
				"libraryCatalog": "Biblioteca Nacional de España",
				"numPages": "222",
				"place": "Madrid",
				"publisher": "Visor Libros",
				"series": "Colección Visor de Poesía",
				"seriesNumber": "Volumen MCCLXXIV",
				"shortTitle": "Ábaco de la pérdida",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
