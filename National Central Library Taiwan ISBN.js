{
	"translatorID": "0fcecabe-96ec-4144-8549-922068a30d1e",
	"label": "National Central Library Taiwan ISBN",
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


// National Central Library (國家圖書館) catalogue, via its Alma SRU endpoint.
// The union catalogue (886NCL_NBINET) has duplicates and garbled characters,
// so query only the NCL's own institution zone.
const SRU_BASE = 'https://nbinet.alma.exlibrisgroup.com/view/sru/886NCL_INST'
	+ '?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=10&query=';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';

// Generic genre/form subject headings that only say what kind of book it is
const DROPPED_TAGS = new Set([
	'通俗作品', // popular works
	'兒童讀物', // juvenile literature
	'青少年讀物', // young adult literature
	'文集', // collected works
]);

// Literary form headings ("小說", "中國小說", "現代詩", "散文", "漫畫") and their
// LCSH equivalents. On their own they only label the book as fiction, poetry,
// etc.; the book is about that literature if it also has a criticism heading
// or subdivision. NCL also gives national literature headings ("中國文學") to
// studies without one, so those stay.
const FORM_HEADING = /^(\S*(小說|詩|詩歌|詩集|散文|童話|寓言|劇本|漫畫|圖畫書)|(.+ )?(fiction|poetry|drama|essays|short stories|prose literature)(, .+)?( \(.+\))?|picture books|comics \(graphic works\))$/i;

// Headings or subdivisions that show a book is about literature
const CRITICISM = /^(研究考訂|文學評論|文學批評|History and criticism|Themes, motives|Technique|Criticism, interpretation, etc)$/;

// Form-like subdivisions ($x) that only say what kind of book it is
const FORM_SUBDIVISION = /^(通俗作品|兒童讀物|青少年讀物|問題集|傳記|Biography|Fiction|Juvenile fiction|Juvenile literature|Periodicals|Specimens|Translations into .+)$/;

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Taiwan: 978-957, 978-986, 978-626 (and 957/986 ISBN-10s)
	let isbn = ZU.cleanISBN(item.ISBN);
	return !!isbn && /^(?:978(?:957|986|626)|957|986)/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	let isbn13 = ZU.toISBN13(isbn);
	let isbn10 = toISBN10(isbn13);
	let query = `alma.isbn=${isbn13}` + (isbn10 ? ` or alma.isbn=${isbn10}` : '');
	let xmlText = await requestText(SRU_BASE + encodeURIComponent(query));
	let doc = new DOMParser().parseFromString(xmlText, 'application/xml');
	let record = pickRecord([...doc.getElementsByTagNameNS(MARC_NS, 'record')], isbn13);
	if (!record) return;
	await translateRecord(record, isbn13);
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

// The search also returns unrelated stub records and thin ISBN-registration
// records (the full record sometimes has the ISBN only in 020$z).
// Prefer records matching the ISBN, then records the library holds,
// then a match in 020$a, then print over electronic.
function pickRecord(records, isbn13) {
	let matches = code => records.filter(record => subfields(record, '020', code)
		.some(value => ZU.cleanISBN(value) && ZU.toISBN13(value) == isbn13));
	let matchA = matches('a');
	let candidates = [...new Set([...matchA, ...matches('z')])];
	if (!candidates.length) candidates = records;
	let held = candidates.filter(record => fields(record, 'AVA').length || fields(record, 'AVE').length);
	if (held.length) candidates = held;
	let heldA = candidates.filter(record => matchA.includes(record));
	if (heldA.length) candidates = heldA;
	return candidates.find(record => !isElectronic(record)) || candidates[0];
}

function isElectronic(record) {
	let field007 = controlField(record, '007');
	return field007.startsWith('c') || subfields(record, '338', 'b').some(value => value == 'cr');
}

async function translateRecord(record, isbn13) {
	cleanSubjects(record);
	let doc = new DOMParser().parseFromString(new XMLSerializer().serializeToString(record), 'application/xml');
	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	let marcxml = await translator.getTranslatorObject();
	for (let marcRecord of await marcxml.parseDocument(doc)) {
		let item = new Zotero.Item();
		marcRecord.translate(item);
		fixItem(record, item);
		// Some full records have the ISBN only in 020$z
		if (!item.ISBN) item.ISBN = isbn13;
		// MARC.js puts the material designation from 245 $h ("Texto impreso") in medium
		if (item.itemType == 'book') delete item.medium;
		if (item.edition && isFirstEdition(item.edition)) delete item.edition;
		item.complete();
	}
}

function fixItem(record, item) {
	item.creators = getCreators(record, item.itemType);
	// MARC.js puts 245$n after $b and adds ": " after a 245$a that ends in " ="
	// (parallel title in $b), so rebuild the title in subfield order
	let title = getTitle(record);
	if (title) item.title = title;
	item.tags = item.tags
		.map(tag => (tag.tag || tag).replace(/\|/g, ''))
		.filter(tag => !DROPPED_TAGS.has(tag));

	let field008 = controlField(record, '008');
	// Dates are often in the Minguo calendar (民84 = 1995), which MARC.js reads as "84"
	let year = field008.substr(7, 4);
	if (/^\d{4}$/.test(year) && !/\d{4}/.test(item.date || '')) {
		item.date = year;
	}
	let language = field008.substr(35, 3);
	if (!item.language && /^[a-z]{3}$/.test(language)) {
		item.language = language;
	}
	// "[11], 290面": MARC.js takes the first number
	let pages = (subfields(record, '300', 'a')[0] || '').match(/(\d+)\s*面/);
	if (pages) item.numPages = pages[1];
	item.callNumber = getCallNumber(record);
	if (!item.callNumber) delete item.callNumber;
	item.libraryCatalog = 'National Central Library (Taiwan)';
}

// NCL's shelf mark for its copy (AVA $d) is the class number, the author
// number and, for most books, the year or volume ("910.93307 8674 107").
// Without the third part it is shared with other editions, and 050/082 hold
// bare class numbers, so we keep only a full shelf mark.
function getCallNumber(record) {
	let candidates = [
		...subfields(record, 'AVA', 'd'),
		...fields(record, '084').map(field => [...subfields(field, null, 'a'), ...subfields(field, null, 'b')].join(' ')),
	];
	return candidates.map(value => ZU.trimInternal(value)).find(value => value.split(' ').length >= 3) || '';
}

// Drop form ($v) and chronological ($y) subdivisions, form-like $x, and
// literary form headings when the book isn't about the literature
function cleanSubjects(record) {
	let text = value => value.replace(/[\s.]+$/, '').trim();
	let subjects = [...record.getElementsByTagNameNS(MARC_NS, 'datafield')]
		.filter(field => field.getAttribute('tag').startsWith('6'));
	let isCriticism = subjects.some(field => ['a', 'x'].some(code => subfields(field, null, code)
		.some(value => CRITICISM.test(text(value)))));
	for (let field of subjects) {
		let tag = field.getAttribute('tag');
		let heading = subfields(field, null, 'a')[0];
		if (heading && (tag == '655' || (tag == '650' && !isCriticism)) && FORM_HEADING.test(text(heading))) {
			field.remove();
			continue;
		}
		for (let subfield of [...field.getElementsByTagNameNS(MARC_NS, 'subfield')]) {
			let code = subfield.getAttribute('code');
			if (code == 'v' || code == 'y' || (code == 'x' && FORM_SUBDIVISION.test(text(subfield.textContent)))) {
				subfield.remove();
			}
		}
	}
}

function getTitle(record) {
	let field = fields(record, '245')[0];
	if (!field) return '';
	let title = '';
	let previous = '';
	for (let subfield of field.getElementsByTagNameNS(MARC_NS, 'subfield')) {
		let code = subfield.getAttribute('code');
		if (!'abnp'.includes(code)) continue;
		let value = subfield.textContent.trim();
		let text = value.replace(/[\s/:;,.=]+$/, '');
		if (!text) continue;
		if (title) {
			if (previous.endsWith('=')) title += ' = ';
			else if (code == 'b') title += ': ';
			else title += '. ';
		}
		title += text;
		previous = value;
	}
	return title;
}

// MARC.js leaves the "|" that NCL puts between surname and given name
// ("蔡|承豪") and doesn't know Chinese relator terms, so rebuild the creators.
function getCreators(record, itemType) {
	let validTypes = ZU.getCreatorsForType(itemType);
	let statements = subfields(record, '245', 'c').join(' ; ').split(/\s*;\s*/);
	let hasMainEntry = fields(record, '100').length || fields(record, '110').length;
	// Original-script forms in $c ("杜普瑞 $c(Dupré, Ben)") repeat a 700 for the same person
	let qualifiers = new Set();
	for (let tag of ['100', '700']) {
		for (let field of fields(record, tag)) {
			for (let c of subfields(field, null, 'c')) {
				for (let match of c.matchAll(/\(([^)]+)\)/g)) qualifiers.add(normalize(match[1]));
			}
		}
	}

	let entries = [];
	for (let tag of ['100', '110', '700', '710']) {
		for (let field of fields(record, tag)) {
			let personal = tag.endsWith('00');
			let name = (subfields(field, null, 'a')[0] || '').replace(/[\s,.:;/]+$/, '').trim();
			if (!/[\p{L}\p{N}]/u.test(name)) continue; // empty template fields
			if (personal && qualifiers.has(normalize(name))) continue;

			let creator;
			let matchNames;
			if (!personal) {
				let units = [name, ...subfields(field, null, 'b').map(b => b.replace(/[\s,.]+$/, ''))];
				name = units.join(CJK.test(name) ? '' : '. ');
				creator = { lastName: name, fieldMode: 1 };
				matchNames = [name, units[0]];
			}
			else if (name.includes('|')) {
				let [lastName, firstName] = name.split('|').map(part => part.trim());
				creator = firstName ? { lastName, firstName } : { lastName, fieldMode: 1 };
				matchNames = [lastName + firstName];
			}
			else if (CJK.test(name)) {
				creator = { lastName: name, fieldMode: 1 };
				matchNames = [name];
			}
			else {
				creator = ZU.cleanAuthor(name, 'author', name.includes(','));
				matchNames = [`${creator.firstName} ${creator.lastName}`, creator.lastName];
			}

			entries.push({ tag, personal, creator, type: getRole(field, matchNames, statements) });
		}
	}
	// In an edited volume, the people coded as authors (or not coded) wrote chapters
	let isEdited = !['100', '110', '111'].some(tag => fields(record, tag).length)
		&& entries.some(entry => entry.type == 'editor');

	let creators = [];
	let seen = new Set();
	for (let { tag, personal, creator, type } of entries) {
		if (isEdited && tag == '700' && (!type || type == 'author')) continue;
		if (!type) {
			if (!personal) type = 'contributor';
			else if (tag == '700' && !hasMainEntry && itemType == 'book') type = 'editor';
			else type = 'author';
		}
		if (!validTypes.includes(type)) type = 'contributor';
		creator.creatorType = type;

		let key = [creator.lastName, creator.firstName].join('|');
		if (seen.has(key)) continue;
		seen.add(key);
		creators.push(creator);
	}
	return creators;
}

const RELATOR_CODES = {
	aut: 'author',
	edt: 'editor',
	com: 'editor',
	trl: 'translator',
	ill: 'contributor',
	ctb: 'contributor',
};

// Role from $4, then $e, then the statement of responsibility (245$c),
// e.g. "班.杜普瑞(Ben Dupré)著 ; 龐元媛譯"
function getRole(field, matchNames, statements) {
	for (let code of subfields(field, null, '4')) {
		if (RELATOR_CODES[code]) return RELATOR_CODES[code];
	}
	for (let term of subfields(field, null, 'e')) {
		let role = roleFromTerm(term);
		if (role) return role;
	}
	for (let statement of statements) {
		for (let matchName of matchNames) {
			let index = matchName ? statement.lastIndexOf(matchName) : -1;
			if (index == -1) continue;
			let tail = statement.substr(index + matchName.length)
				.replace(/[(（[][^)）\]]*[)）\]]/g, '')
				.replace(/^等/, '');
			let role = roleFromTerm(tail);
			if (role) return role;
		}
	}
	return null;
}

function roleFromTerm(term) {
	term = term.toLowerCase().replace(/[\s.,;:()[\]（）]+$/, '');
	if (!term) return null;
	if (/(?:譯|譯者|譯註|譯注|translator|trans)$/.test(term)) return 'translator';
	if (/製作$/.test(term)) return null;
	if (/(?:編著|著|撰|撰文|撰稿|作|作者|author)$/.test(term)) return 'author';
	if (/(?:編|編輯|編者|編纂|editor|compiler|ed)$/.test(term)) return 'editor';
	if (/(?:繪|繪圖|繪者|插畫|插圖|illustrator)$/.test(term)) return 'contributor';
	return null;
}

function normalize(name) {
	return name.toLowerCase().replace(/[\s.,|]+/g, '');
}

function fields(record, tag) {
	return [...record.getElementsByTagNameNS(MARC_NS, 'datafield')]
		.filter(field => field.getAttribute('tag') == tag);
}

// With a tag, read from the record's fields; with tag null, from one field
function subfields(node, tag, code) {
	let nodes = tag ? fields(node, tag) : [node];
	return nodes.flatMap(field => [...field.getElementsByTagNameNS(MARC_NS, 'subfield')]
		.filter(subfield => subfield.getAttribute('code') == code)
		.map(subfield => subfield.textContent.trim()));
}

function controlField(record, tag) {
	let field = [...record.getElementsByTagNameNS(MARC_NS, 'controlfield')]
		.find(node => node.getAttribute('tag') == tag);
	return field ? field.textContent : '';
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
			"ISBN": "9786263179516"
		},
		"items": [
			{
				"itemType": "book",
				"title": "50則非知不可的政治學概念 = 50 political ideas you really need to know",
				"creators": [
					{
						"lastName": "杜普瑞",
						"fieldMode": 1,
						"creatorType": "author"
					},
					{
						"lastName": "龐",
						"firstName": "元媛",
						"creatorType": "translator"
					}
				],
				"date": "2022",
				"ISBN": "9786263179516",
				"callNumber": "570 8435 111",
				"edition": "三版",
				"language": "chi",
				"libraryCatalog": "National Central Library (Taiwan)",
				"numPages": "218",
				"place": "台北市",
				"publisher": "五南圖書出版股份有限公司",
				"series": "博雅科普",
				"seriesNumber": "18",
				"attachments": [],
				"tags": [
					{
						"tag": "Philosophy"
					},
					{
						"tag": "Political science"
					},
					{
						"tag": "政治學"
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
			"ISBN": "9575622375"
		},
		"items": [
			{
				"itemType": "book",
				"title": "故宮臺灣史料概述",
				"creators": [
					{
						"lastName": "莊",
						"firstName": "吉發",
						"creatorType": "editor"
					}
				],
				"date": "1995",
				"ISBN": "9789575622374",
				"language": "chi",
				"libraryCatalog": "National Central Library (Taiwan)",
				"numPages": "290",
				"place": "臺北市",
				"publisher": "國立故宮博物院",
				"attachments": [],
				"tags": [
					{
						"tag": "史料"
					},
					{
						"tag": "臺灣"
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
			"ISBN": "9789860588262"
		},
		"items": [
			{
				"itemType": "book",
				"title": "重建臺灣音樂史. 2018: 音樂家的生命史研究和傳記書寫 = Reconstructing music history in Taiwan",
				"creators": [
					{
						"lastName": "顏",
						"firstName": "綠芬",
						"creatorType": "editor"
					}
				],
				"date": "2019",
				"ISBN": "9789860588262",
				"callNumber": "910.93307 8674 107",
				"language": "chi eng",
				"libraryCatalog": "National Central Library (Taiwan)",
				"numPages": "339",
				"place": "新北市",
				"publisher": "文化部",
				"shortTitle": "重建臺灣音樂史. 2018",
				"attachments": [],
				"tags": [
					{
						"tag": "中華民國"
					},
					{
						"tag": "音樂史"
					}
				],
				"notes": [
					{
						"note": "主辦單位: 文化部 執行單位: 國立臺北藝術大學 協辦單位: 臺灣音樂館"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789571171203"
		},
		"items": [
			{
				"itemType": "book",
				"title": "50則非知不可的政治學概念",
				"creators": [
					{
						"lastName": "杜普瑞",
						"fieldMode": 1,
						"creatorType": "author"
					},
					{
						"lastName": "龐",
						"firstName": "元媛",
						"creatorType": "translator"
					}
				],
				"date": "2013",
				"ISBN": "9789571171203",
				"language": "chi",
				"libraryCatalog": "National Central Library (Taiwan)",
				"numPages": "207",
				"place": "臺北市",
				"publisher": "五南",
				"series": "EZ learn",
				"attachments": [],
				"tags": [
					{
						"tag": "Political science"
					},
					{
						"tag": "政治學"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
