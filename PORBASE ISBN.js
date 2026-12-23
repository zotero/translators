{
	"translatorID": "06abd038-e978-4981-9398-a2bc45d8137f",
	"label": "PORBASE ISBN",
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


// PORBASE, the Portuguese union catalogue, run by the Biblioteca Nacional de Portugal
// URN service: https://opendata.bnportugal.gov.pt/eng_services.htm
const URN_BASE = 'https://urn.porbase.org/isbn/unimarc/marcxchange?id=';

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Portugal: 972, 978-972, 978-989 (and early 989 ISBN-10s)
	let isbn = ZU.cleanISBN(item.ISBN);
	return !!isbn && /^(978)?(972|989)/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	// The service only matches the form stored in 010$a (ISBN-10 on older records,
	// ISBN-13 on newer ones), so try the other form if the first one misses
	let forms = [isbn];
	let other = isbn.length == 10 ? ZU.toISBN13(isbn) : toISBN10(isbn);
	if (other) forms.push(other);

	for (let form of forms) {
		let xmlText = await requestText(URN_BASE + form);
		// A miss returns <urn-response><error>Registo inexistente</error></urn-response>
		if (!xmlText.includes('<record')) continue;
		await translateRecords(xmlText);
		return;
	}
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

async function translateRecords(xmlText) {
	// MarcXchange is MARCXML with looser rules, so swap the namespace and use MARCXML.
	// PORBASE sends the UNIMARC non-sorting markers as literal question marks
	// ("?A ?causa das coisas"), so drop them at the start of subfields.
	xmlText = xmlText
		.replace(/info:lc\/xmlns\/marcxchange-v2/g, 'http://www.loc.gov/MARC21/slim')
		.replace(/(<subfield code="[^"]*">)\?([^?<]{1,10})\?/g, '$1$2');
	let xml = new DOMParser().parseFromString(xmlText, 'application/xml');

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	let marcxml = await translator.getTranslatorObject();
	for (let record of await marcxml.parseDocument(xml)) {
		let item = new Zotero.Item();
		record.translate(item);
		// Local workaround: MARC.js's UNIMARC branch makes every 70X an author and
		// ignores 215. Remove this once MARC.js honours $4 relator codes and 215$a.
		fixCreators(record, item);
		let pages = record.getFieldSubfields('215')[0];
		let pagesMatch = pages && pages.a && pages.a.match(/(\d+)(?:,\s*\[\d+\])?\s*p\b/);
		if (pagesMatch) item.numPages = pagesMatch[1];
		// 675 holds UDC class numbers shared by many books, not shelf marks
		delete item.callNumber;
		item.libraryCatalog = 'PORBASE';
		// MARC.js puts the material designation from 245 $h ("Texto impreso") in medium
		if (item.itemType == 'book') delete item.medium;
		if (item.edition && isFirstEdition(item.edition)) delete item.edition;
		item.complete();
	}
}

// UNIMARC relator codes (based on "Bibliotheque nationale de France.js")
const RELATORS = {
	'070': 'author',
	305: 'author',
	330: 'author',
	220: 'editor', // compiler
	300: 'editor', // "dir." (scientific direction)
	340: 'editor',
	730: 'translator',
	'020': 'commenter',
	210: 'commenter',
	212: 'commenter',
	180: 'cartographer',
	230: 'composer',
	460: 'interviewee',
	470: 'interviewer',
	660: 'recipient',
	// No matching creator type
	320: false, // donor
	610: false, // printer
	650: false, // publisher
};

// In a book without a main entry (700/710) but with an editor, the people
// coded as authors (or not coded at all) wrote chapters, so we drop them.
function fixCreators(record, item) {
	let validTypes = ZU.getCreatorsForType(item.itemType);
	// Statement of responsibility, e.g. "coord. Hermínio Martins, José Luís Garcia"
	let statements = record.getFieldSubfields('200')
		.flatMap(field => [field.f, field.g])
		.filter(Boolean)
		.flatMap(statement => statement.split(/\s*;\s*/));
	let hasMainEntry = record.getFieldSubfields('700').length || record.getFieldSubfields('710').length;
	let entries = [];
	for (let tag = 700; tag <= 712; tag++) {
		if (tag > 702 && tag < 710) continue;
		for (let field of record.getFieldSubfields(String(tag))) {
			if (!field.a) continue;
			let code = field['4'] && field['4'].split(' ')[0];
			let type = null;
			if (code) {
				type = RELATORS[code] === undefined ? 'contributor' : RELATORS[code];
			}
			else {
				let statement = statements.find(segment => segment.includes(field.a.replace(/,\s*$/, '')));
				type = statement ? getRoleFromStatement(statement) : null;
			}
			if (type === false) continue;
			entries.push({ tag, field, type });
		}
	}
	let isEdited = !hasMainEntry && entries.some(entry => entry.type == 'editor');

	item.creators = [];
	for (let { tag, field, type } of entries) {
		let corporate = tag >= 710;
		if (isEdited && !corporate && (!type || type == 'author')) continue;
		if (!type) {
			// 700/701 and 710/711 are main and alternative responsibility,
			// 702/712 secondary responsibility
			type = tag % 10 == 2 ? 'contributor' : 'author';
		}
		if (!validTypes.includes(type)) type = 'contributor';
		if (corporate) {
			item.creators.push({ lastName: field.a, creatorType: type, fieldMode: 1 });
		}
		else {
			let name = field.b ? field.a.replace(/,\s*$/, '') + ', ' + field.b : field.a;
			item.creators.push(ZU.cleanAuthor(name, type, true));
		}
	}
}

function getRoleFromStatement(statement) {
	if (/\btrad(\.|u[cç])/i.test(statement)) return 'translator';
	if (/\b(org\.|organiza|coord|dir\.|dire[cç]|ed\.|edi[cç]|sele[cç]|compil|recolha)/i.test(statement)) return 'editor';
	if (/\b(il\.|ilustr|pref|introd|rev\.|revis|colab|notas)/i.test(statement)) return 'contributor';
	return null;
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
			"ISBN": "9789896413231"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Orgulho e preconceito",
				"creators": [
					{
						"firstName": "Jane",
						"lastName": "Austen",
						"creatorType": "author"
					},
					{
						"firstName": "José Miguel",
						"lastName": "Silva",
						"creatorType": "translator"
					},
					{
						"firstName": "Anabela Prates",
						"lastName": "Carvalho",
						"creatorType": "contributor"
					},
					{
						"firstName": "Michelle Nobre",
						"lastName": "Dias",
						"creatorType": "contributor"
					},
					{
						"firstName": "Mónica",
						"lastName": "Rodrigues",
						"creatorType": "contributor"
					}
				],
				"date": "2012",
				"ISBN": "9789896413231",
				"language": "por",
				"libraryCatalog": "PORBASE",
				"numPages": "344",
				"place": "Lisboa",
				"publisher": "Relógio d'Água",
				"series": "Clássicos",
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
			"ISBN": "9789726712374"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Desenvolvimento económico e mudança social: Portugal nos últimos dois séculos homenagem a Miriam Halpern Pereira",
				"creators": [
					{
						"firstName": "José Vicente",
						"lastName": "Serrão",
						"creatorType": "editor"
					},
					{
						"firstName": "Magda",
						"lastName": "Pinheiro",
						"creatorType": "editor"
					},
					{
						"firstName": "Maria de Fátima Sá e Melo",
						"lastName": "Ferreira",
						"creatorType": "editor"
					}
				],
				"date": "2009",
				"ISBN": "9789726712374",
				"language": "por",
				"libraryCatalog": "PORBASE",
				"numPages": "693",
				"place": "Lisboa",
				"publisher": "Imprensa de Ciências Sociais",
				"shortTitle": "Desenvolvimento económico e mudança social",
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
			"ISBN": "9789726711117"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Dilemas da civilização tecnológica",
				"creators": [
					{
						"firstName": "Hermínio",
						"lastName": "Martins",
						"creatorType": "editor"
					},
					{
						"firstName": "José Luís",
						"lastName": "Garcia",
						"creatorType": "editor"
					},
					{
						"firstName": "Helena Mateus",
						"lastName": "Jerónimo",
						"creatorType": "contributor"
					}
				],
				"date": "2003",
				"ISBN": "9789726711117",
				"language": "por",
				"libraryCatalog": "PORBASE",
				"numPages": "377",
				"place": "Lisboa",
				"publisher": "Imprensa de Ciências Sociais",
				"series": "Estudos e investigações",
				"seriesNumber": "28",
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
			"ISBN": "972400600X"
		},
		"items": [
			{
				"itemType": "book",
				"title": "A nova história",
				"creators": [
					{
						"firstName": "Jacques",
						"lastName": "Le Goff",
						"creatorType": "editor"
					},
					{
						"firstName": "Roger",
						"lastName": "Chartier",
						"creatorType": "editor"
					},
					{
						"firstName": "Jacques",
						"lastName": "Revel",
						"creatorType": "editor"
					},
					{
						"firstName": "Maria Helena",
						"lastName": "Arinto",
						"creatorType": "translator"
					},
					{
						"firstName": "Rosa",
						"lastName": "Esteves",
						"creatorType": "translator"
					}
				],
				"date": "1990",
				"ISBN": "9789724006000",
				"language": "por",
				"libraryCatalog": "PORBASE",
				"numPages": "590",
				"place": "Coimbra",
				"publisher": "Almedina",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
