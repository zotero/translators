{
	"translatorID": "a94c0974-09f9-4644-9d32-8def2beb7893",
	"label": "Gegnir ISBN",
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


// Gegnir, the union catalogue of Icelandic libraries (including the National
// and University Library of Iceland), via the SRU service of its Alma network zone
const SRU_BASE = 'https://leitir.is/view/sru/354ILC_NETWORK?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=10&query=';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';
// Holdings code of the National and University Library (legal deposit)
const NATIONAL_LIBRARY = '354ILC_LBS';

// Relator terms in $e, mostly Icelandic. Other terms (myndhöfundur,
// höfundur viðprents, kápuhönnun, lesari, ...) make a contributor.
const RELATOR_TERMS = {
	höfundur: 'author',
	author: 'author',
	ritstjóri: 'editor',
	ritstjórn: 'editor',
	samantekt: 'editor',
	editor: 'editor',
	þýðandi: 'translator',
	translator: 'translator',
};

// Generic genre/form terms that only say what kind of book it is
const DROPPED_TAGS = new Set([
	'Greinasöfn', // collected essays
	'Hljóðbækur', // audiobooks
	'Léttlestrarbækur', // easy readers
	'Rafbækur', // e-books
]);

// Literary form headings: national literatures ("Íslenskar bókmenntir"),
// literary genres in the Icelandic subject list, and their LCSH equivalents
const FORM_HEADING = new RegExp(
	'^(\\S+ar bókmenntir|Ljóð|Söguljóð|Skáldsögur|Smásögur|Sakamálasögur|Spennusögur|Ástarsögur|Gamansögur'
	+ '|Leikrit|Sýnisbækur bókmennta|Barnabókmenntir \\(skáldverk\\)|Unglingabókmenntir \\(skáldverk\\)'
	+ '|(\\S+ )?(fiction|poetry|drama|literature|prose literature|essays|short stories)(, \\S+)*( \\(.+\\))?)$',
	'i'
);

// The Icelandic subject list has no subdivisions: a record about literature
// carries a criticism heading of its own ("Bókmenntagreining", "Íslensk bókmenntasaga")
const CRITICISM_HEADING = /bókmenntasaga$|^(Bókmenntagreining|Ljóðgreining|Bókmenntarannsóknir)$/i;

// Subdivisions that show a 650 literary heading is about the literature
const CRITICISM_SUBDIVISIONS = [
	'History and criticism',
	'Themes, motives',
	'Technique',
	'Criticism, interpretation, etc',
	'Criticism and interpretation',
	'Histoire et critique',
];

// Form headings and $x subdivisions that only say what kind of book it is:
// biographies and translations ("Þýðingar úr þýsku")
const FORM_SUBDIVISION = /^(Biography|Biographies|Ævisögur|Sjálfsævisögur|Æviþættir|Fiction|Juvenile fiction|Juvenile literature|Periodicals|Specimens|Translations|Translations into .+|Þýðingar (úr|á) .+)$/i;

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Iceland: 978-9935, 978-9979 (and 9935/9979 ISBN-10s)
	let isbn = ZU.cleanISBN(item.ISBN);
	return !!isbn && /^(978)?(9935|9979)/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	// Older records only carry the ISBN-10
	let isbn13 = ZU.toISBN13(isbn);
	let isbn10 = toISBN10(isbn13);
	let query = `alma.isbn=${isbn13}` + (isbn10 ? ` or alma.isbn=${isbn10}` : '');
	let xmlText = await requestText(SRU_BASE + encodeURIComponent(query));
	let doc = new DOMParser().parseFromString(xmlText.normalize('NFC'), 'application/xml');
	let record = pickRecord([...doc.getElementsByTagNameNS(MARC_NS, 'record')], isbn13);
	if (!record) return;
	prepareRecord(record);

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	translator.setString(new XMLSerializer().serializeToString(record));
	translator.setHandler('itemDone', (_obj, item) => {
		item.creators = getCreators(record, item.itemType);
		item.tags = item.tags.filter(tag => !DROPPED_TAGS.has(tag.tag || tag));
		// MARC.js reads the language only from 041
		let language = controlField(record, '008').substr(35, 3);
		if (!item.language && /^[a-z]{3}$/.test(language)) item.language = language;
		// Class numbers (Dewey, UDC, …) aren't shelf marks
		delete item.callNumber;
		if (!item.ISBN) item.ISBN = isbn13;
		item.libraryCatalog = 'Gegnir';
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

// The search can return other editions, e-books and brief records. Prefer a
// record with the ISBN as a valid one (else as an invalid one), then one the
// National Library holds, then a full print record.
function pickRecord(records, isbn13) {
	let best;
	let bestScore = -1;
	for (let record of records) {
		let score = 0;
		if (getISBNs(record, true).includes(isbn13)) score += 16;
		else if (getISBNs(record, false).includes(isbn13)) score += 8;
		if (subfields(record, '852', 'a').includes(NATIONAL_LIBRARY)) score += 4;
		if (!isElectronic(record)) score += 2;
		if (!isBrief(record)) score += 1;
		if (score > bestScore) {
			best = record;
			bestScore = score;
		}
	}
	return best;
}

function isElectronic(record) {
	return controlField(record, '007').startsWith('c') || subfields(record, '338', 'b').includes('cr');
}

// Leader/17: minimal, partial, abbreviated or prepublication level
function isBrief(record) {
	let leader = record.getElementsByTagNameNS(MARC_NS, 'leader')[0];
	return !!leader && '3578K'.includes(leader.textContent.charAt(17));
}

// Valid ISBNs are in 020 $a; invalid ones are in $z, or in $a with "$q rangt" (wrong)
function getISBNs(record, valid) {
	return fields(record, '020').flatMap((field) => {
		let wrong = subfields(field, null, 'q').includes('rangt');
		let values = valid
			? (wrong ? [] : subfields(field, null, 'a'))
			: [...subfields(field, null, 'z'), ...(wrong ? subfields(field, null, 'a') : [])];
		return values.map(value => ZU.cleanISBN(value) && ZU.toISBN13(value)).filter(Boolean);
	});
}

function prepareRecord(record) {
	for (let field of fields(record, '020')) {
		if (subfields(field, null, 'q').includes('rangt')) field.remove();
	}
	// Host links that aren't for display would make a journal article of a book
	for (let field of fields(record, '773')) {
		if (field.getAttribute('ind1') == '1') field.remove();
	}
	cleanSubjects(record);
}

function cleanSubjects(record) {
	let text = subfield => subfield.textContent.replace(/[\s.]+$/, '').trim();
	let subjects = [...record.getElementsByTagNameNS(MARC_NS, 'datafield')]
		.filter(field => field.getAttribute('tag').startsWith('6'));
	let hasCriticism = subjects.some(field => field.getAttribute('tag') == '650'
		&& subfields(field, null, 'a').some(value => CRITICISM_HEADING.test(value.replace(/[\s.]+$/, ''))));
	for (let field of subjects) {
		let tag = field.getAttribute('tag');
		let heading = [...field.getElementsByTagNameNS(MARC_NS, 'subfield')]
			.find(subfield => subfield.getAttribute('code') == 'a');
		if (!heading) continue;
		if (['650', '655'].includes(tag) && FORM_SUBDIVISION.test(text(heading))) {
			field.remove();
			continue;
		}
		if (['650', '655'].includes(tag) && FORM_HEADING.test(text(heading))) {
			let isCriticism = tag == '650' && (hasCriticism
				|| subfields(field, null, 'x').some(value => CRITICISM_SUBDIVISIONS.includes(value.replace(/[\s.]+$/, ''))));
			if (!isCriticism) {
				field.remove();
				continue;
			}
		}
		// Drop form ($v) and chronological ($y) subdivisions and form-like $x
		for (let subfield of [...field.getElementsByTagNameNS(MARC_NS, 'subfield')]) {
			let code = subfield.getAttribute('code');
			if (code == 'v' || code == 'y' || (code == 'x' && FORM_SUBDIVISION.test(text(subfield)))) {
				subfield.remove();
			}
		}
	}
}

// MARC.js puts personal names without a comma ("Þórbergur Þórðarson") whole
// into lastName with an empty firstName, ignores Icelandic relator terms and adds publishers (710
// "útgefandi") as contributors, so rebuild the creators from 100/110/700/710.
function getCreators(record, itemType) {
	let validTypes = ZU.getCreatorsForType(itemType);
	let statements = subfields(record, '245', 'c').join(' ; ').split(/\s*;\s*/);
	let hasMainEntry = fields(record, '100').length || fields(record, '110').length;
	let entries = [];
	for (let tag of ['100', '110', '700', '710']) {
		for (let field of fields(record, tag)) {
			// Name/title entries are related works
			if (subfields(field, null, 't').length) continue;
			let name = (subfields(field, null, 'a')[0] || '').replace(/[\s,.:;/]+$/, '').trim();
			if (!name) continue;
			let role = getRole(field, name, statements);
			if (role === false) continue;
			entries.push({ tag, field, name, role });
		}
	}
	// In an edited volume, the people coded as authors (or not coded) wrote chapters
	let isEdited = !hasMainEntry && entries.some(entry => entry.role == 'editor');

	let creators = [];
	let seen = new Set();
	for (let { tag, field, name, role } of entries) {
		let personal = tag.endsWith('00');
		if (isEdited && tag == '700' && (!role || role == 'author')) continue;
		let creator;
		if (!personal) {
			let units = [name, ...subfields(field, null, 'b').map(b => b.replace(/[\s,.]+$/, ''))];
			creator = { lastName: units.join('. '), fieldMode: 1 };
		}
		else if (name.includes(',')) {
			creator = ZU.cleanAuthor(name, 'author', true);
		}
		else {
			// Icelanders are entered under their given name, and the
			// patronymic is no surname to invert on
			creator = { lastName: name, fieldMode: 1 };
		}
		if (!role) {
			if (!personal) role = 'contributor';
			else if (tag == '700' && !hasMainEntry) role = 'editor';
			else role = 'author';
		}
		if (!validTypes.includes(role)) role = 'contributor';
		creator.creatorType = role;

		let key = [creator.lastName, creator.firstName].join('\t');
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
	pbl: false,
};

// Role from $4, then $e, then the statement of responsibility (245 $c),
// e.g. "Jórunn Sigurðardóttir þýddi". Returns false for publishers.
function getRole(field, name, statements) {
	for (let code of subfields(field, null, '4')) {
		if (code in RELATOR_CODES) return RELATOR_CODES[code];
	}
	let terms = subfields(field, null, 'e').map(term => term.toLowerCase().replace(/[\s.,;:]+$/, ''));
	if (terms.length) {
		if (terms.every(term => term == 'útgefandi' || term == 'publisher')) return false;
		// Editors of a collection are often also coded as authors of a chapter
		// ("$e ritstjórn $e höfundur")
		let roles = terms.map(term => RELATOR_TERMS[term]).filter(Boolean);
		if (roles.includes('editor')) return 'editor';
		return roles[0] || 'contributor';
	}
	let given = name.split(/[\s,]+/).filter(part => part.length > 2);
	let statement = statements.find(segment => given.every(part => segment.includes(part)))
		|| statements.find(segment => given.some(part => segment.includes(part)));
	return statement ? getRoleFromStatement(statement) : null;
}

function getRoleFromStatement(statement) {
	if (/þýdd|þýðing|þýð\.|translat/i.test(statement)) return 'translator';
	if (/ritstj|ritstýr|umsjón|tók saman|safnaði|edit|compiled/i.test(statement)) return 'editor';
	if (/teikn|myndskr|myndir|mynd(?:ir)? eftir|formál|inngang|eftirmál|illustr|introduc|forew/i.test(statement)) return 'contributor';
	return null;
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
			"ISBN": "9789935231413"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Ásýnd heimsins: um listir og fagurfræði í hugmyndaheimi nútímans",
				"creators": [
					{
						"lastName": "Gunnar J. Árnason",
						"fieldMode": 1,
						"creatorType": "author"
					}
				],
				"date": "2017",
				"ISBN": "9789935231413",
				"abstractNote": "Listir og fagurfræði hafa gegnt stóru hlutverki í kenningum margra af helstu hugsuðum nútímans frá 18. öld fram undir lok 20. aldar. Hvernig hafa kenningar um listir mótað hugarheim okkar og hugmyndir um heiminn, náttúruna og mannlega tilveru. (Heimild: Bókatíðindi)",
				"language": "ice",
				"libraryCatalog": "Gegnir",
				"numPages": "364",
				"place": "Reykjavík",
				"publisher": "Háskólaútgáfan ; Listaháskóli Íslands",
				"shortTitle": "Ásýnd heimsins",
				"attachments": [],
				"tags": [
					{
						"tag": "Fagurfræði"
					},
					{
						"tag": "Heimspeki"
					},
					{
						"tag": "Listheimspeki"
					},
					{
						"tag": "Listir"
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
			"ISBN": "9789935231574"
		},
		"items": [
			{
				"itemType": "book",
				"title": "The buildings of medieval Reykholt: the wider context",
				"creators": [
					{
						"lastName": "Guðrún Sveinbjarnardóttir",
						"fieldMode": 1,
						"creatorType": "editor"
					},
					{
						"lastName": "Bergur Þorgeirsson",
						"fieldMode": 1,
						"creatorType": "editor"
					}
				],
				"date": "2017",
				"ISBN": "9789935231574",
				"language": "ice",
				"libraryCatalog": "Gegnir",
				"numPages": "293",
				"place": "Reykjavík",
				"publisher": "Háskólaútgáfan ; Snorrastofa",
				"series": "Publications of Snorrastofa",
				"seriesNumber": "9",
				"shortTitle": "The buildings of medieval Reykholt",
				"attachments": [],
				"tags": [
					{
						"tag": "Byggingar"
					},
					{
						"tag": "Fornleifarannsóknir"
					},
					{
						"tag": "Miðaldir"
					},
					{
						"tag": "Reykholt í Borgarfirði"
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
			"ISBN": "9979308990"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Ástarsögur af Frans",
				"creators": [
					{
						"firstName": "Christine",
						"lastName": "Nöstlinger",
						"creatorType": "author"
					},
					{
						"lastName": "Jórunn Sigurðardóttir",
						"fieldMode": 1,
						"creatorType": "translator"
					}
				],
				"date": "1995",
				"ISBN": "9789979308997",
				"language": "ice",
				"libraryCatalog": "Gegnir",
				"numPages": "61",
				"place": "Reykjavík",
				"publisher": "Mál og menning",
				"series": "Litlir lestrarhestar",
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
			"ISBN": "997930801X"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Bréf til Láru",
				"creators": [
					{
						"lastName": "Þórbergur Þórðarson",
						"fieldMode": 1,
						"creatorType": "author"
					}
				],
				"date": "1995",
				"ISBN": "9789979308010",
				"edition": "8. útgáfa",
				"language": "ice",
				"libraryCatalog": "Gegnir",
				"numPages": "158",
				"place": "Reykjavík",
				"publisher": "Mál og menning",
				"attachments": [],
				"tags": [
					{
						"tag": "Guðfræði"
					},
					{
						"tag": "Spíritismi"
					},
					{
						"tag": "Trúarbrögð"
					}
				],
				"notes": [
					{
						"note": "Efni: Ávarp ; Akureyri - æskuminningar ; Afturhald og framsókn ; Predikari sannleikans ; Lærisveinarnir ; Ferð um Strandir ; Endaslepp langferð ; Gönguferð um Vestfirði ; Í Flatey ; Stúlka úr Flatey ; Helga ; Köttur, kvæði, nútímabókmenntir ; Memblóka og Emolon ; Hjónabandið ; Vér verðum að breyta skipulaginu ; Heimska og mannúðarleysi ; Guðspekingar, spíritistar, kristindómur ; Klekar og kirkja - Katólska kirkjan ; Trúariðkanir ; Milli tveggja heima ; Morð, morð! ; Morðbrugg ; Fyrsta uppgötvun mín í lífeðlisfræði ; Frumleikur ; Ástir ; Í fylgd afa ; Orðasöfnun ; Bændamenningin ; Þjóðsögur ; Guðspeki, spíritismi, þjóðmál ; Sósíaldemókratar og kommúnistar ; Ritsnilld mín ; Gaman og glens ; Jólaræða ; Morgunn hins efsta dags ; Kveðjuorð"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789979328414"
		},
		"items": [
			{
				"itemType": "book",
				"title": "10x10 leikir: 100 skemmtilegir leikir fyrir krakka á öllum aldri",
				"creators": [
					{
						"lastName": "Sóley Ósk Elídóttir",
						"fieldMode": 1,
						"creatorType": "author"
					},
					{
						"lastName": "Margrét Einarsdóttir Laxness",
						"fieldMode": 1,
						"creatorType": "contributor"
					}
				],
				"date": "2007",
				"ISBN": "9789979328414 9789979330509",
				"abstractNote": "Skondin og skemmtileg bók til að lesa upphátt fyrir yngstu fiskiæturnar. (Heimild: Bókatíðindi)",
				"language": "ice",
				"libraryCatalog": "Gegnir",
				"numPages": "123",
				"place": "Reykjavík",
				"publisher": "Mál og menning",
				"shortTitle": "10x10 leikir",
				"attachments": [],
				"tags": [
					{
						"tag": "Leikir"
					}
				],
				"notes": [
					{
						"note": "Einnig kom út kiljuútg. 2009"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789935934536"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Ástusögur: líf og list Ástu Sigurðardóttur",
				"creators": [
					{
						"lastName": "Guðrún Steinþórsdóttir",
						"fieldMode": 1,
						"creatorType": "editor"
					},
					{
						"lastName": "Sigrún Margrét Guðmundsdóttir",
						"fieldMode": 1,
						"creatorType": "editor"
					}
				],
				"date": "2021",
				"ISBN": "9789935934536",
				"language": "ice",
				"libraryCatalog": "Gegnir",
				"numPages": "271",
				"place": "Reykjavík",
				"publisher": "Lesstofan",
				"shortTitle": "Ástusögur",
				"attachments": [],
				"tags": [
					{
						"tag": "20. öld"
					},
					{
						"tag": "Bókmenntagreining"
					},
					{
						"tag": "Skáldkonur"
					},
					{
						"tag": "Ásta Sigurðardóttir"
					},
					{
						"tag": "Íslensk bókmenntasaga"
					}
				],
				"notes": [
					{
						"note": "Í bókinni eru níu greinar um verk Ástu og ævi hennar, einnig skrifa sjö skáldkonur texta innblásna af listsköpun Ástu"
					}
				],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
