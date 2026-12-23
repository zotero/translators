{
	"translatorID": "5ac61d92-2fb0-4b15-a9a5-9905ad3af2e8",
	"label": "National and University Library Zagreb ISBN",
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


// The National and University Library in Zagreb (NSK) keeps the Croatian
// national bibliography; we use the SRU service of its Alma catalogue
const SRU_BASE = 'https://katalog.nsk.hr/view/sru/385BUKINET_ZANSK?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=10&query=';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';

// NSK codes people who compile ("priredili") a work as "com"
const EDITOR_RELATORS = ['edt', 'com', 'pbd'];
// Writers of the text, including introductions and afterwords
const AUTHOR_RELATORS = ['aut', 'aui', 'aft'];
// Relator terms in $e, in parentheses in Croatian or in English
const RELATOR_TERMS = {
	autor: 'aut',
	autorica: 'aut',
	'autor teksta': 'aut',
	author: 'aut',
	urednik: 'edt',
	urednica: 'edt',
	priređivač: 'edt',
	priređivačica: 'edt',
	editor: 'edt',
	prevoditelj: 'trl',
	prevoditeljica: 'trl',
	translator: 'trl',
};

// Generic genre/form terms and form subdivisions that only say what kind of
// book it is
const DROPPED_TAGS = new Set([
	'Congresses',
	'Elektroničke knjige',
	'Popularna djela',
	'Priručnici',
	'Romani',
	'Sažeci',
	'Udžbenici',
	'Zbirke tekstova',
	'Zbornici s konferencija',
]);

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Croatia: 953, 978-953
	let isbn = ZU.cleanISBN(item.ISBN);
	return !!isbn && /^(978)?953/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	// The catalogue doesn't match across ISBN forms, so ask for both
	let isbn13 = ZU.toISBN13(isbn);
	let isbn10 = toISBN10(isbn13);
	let query = `alma.isbn=${isbn13}`;
	if (isbn10) query += ` or alma.isbn=${isbn10}`;
	let xmlText = await requestText(SRU_BASE + encodeURIComponent(query));
	let doc = new DOMParser().parseFromString(xmlText.normalize('NFC'), 'application/xml');
	let record = pickRecord([...doc.getElementsByTagNameNS(MARC_NS, 'record')], isbn13);
	if (!record) return;
	// Without any name entry, MARC.js makes the first person in the subjects
	// (600) the author, but that's who the book is about
	let hasNames = !!record.querySelector('datafield[tag="100"], datafield[tag="110"], datafield[tag="700"], datafield[tag="710"]');
	let contributors = addRelators(record);
	// Form ($v) and period ($y) subdivisions of subjects say little about the
	// content ("Dokumenti", "1868.-1918.")
	for (let subfield of record.querySelectorAll('datafield[tag^="6"] > subfield[code="v"], datafield[tag^="6"] > subfield[code="y"]')) {
		subfield.remove();
	}
	// A volume of a multipart monograph links to the whole work in 773, which
	// MARC.js would take for a journal
	let leader = record.querySelector('leader');
	if (leader && leader.textContent.charAt(7) == 'm') {
		for (let field of record.querySelectorAll('datafield[tag="773"]')) {
			field.remove();
		}
	}
	// MARC.js reads the language only from 041, which older records lack
	let field008 = record.querySelector('controlfield[tag="008"]');
	let language = field008 && field008.textContent.substr(35, 3);

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	translator.setString(new XMLSerializer().serializeToString(record));
	translator.setHandler('itemDone', (_obj, item) => {
		let seen = new Set();
		if (!hasNames) item.creators = [];
		item.creators = item.creators.filter((creator) => {
			let key = [creator.lastName, creator.firstName].join('\t');
			// MARC.js makes contributors editors when a book has no author
			if (creator.creatorType == 'editor' && contributors.has(key)) {
				creator.creatorType = 'contributor';
			}
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
		restoreOrdinals(item, record);
		let tags = new Set();
		item.tags = item.tags.filter((tag) => {
			tag = tag.tag || tag;
			if (tags.has(tag) || DROPPED_TAGS.has(tag.replace(/\.$/, ''))) return false;
			tags.add(tag);
			return true;
		});
		if (!item.language && /^[a-z]{3}$/.test(language)) item.language = language;
		// A conference main entry (111) isn't a book field
		delete item.meetingName;
		// UDC class numbers aren't shelf marks
		delete item.callNumber;
		item.libraryCatalog = 'National and University Library in Zagreb';
		// MARC.js puts the material designation from 245 $h ("Texto impreso") in medium
		if (item.itemType == 'book') delete item.medium;
		if (item.edition && isFirstEdition(item.edition)) delete item.edition;
		item.complete();
	});
	await translator.translate();
}

// MARC.js strips the final period from the title, but in Croatian a period
// after a number makes it an ordinal ("Hrvatski sabor 1861.")
function restoreOrdinals(item, record) {
	let getPart = (code) => {
		let subfield = record.querySelector(`datafield[tag="245"] > subfield[code="${code}"]`);
		return subfield ? subfield.textContent.replace(/\s*[:;/=]\s*$/, '').trim() : '';
	};
	let mainTitle = getPart('a');
	let subtitle = getPart('b');
	if (/\d\.$/.test(mainTitle)) {
		let stripped = mainTitle.slice(0, -1);
		for (let field of ['title', 'shortTitle']) {
			let value = item[field];
			if (value && value.startsWith(stripped) && value.charAt(stripped.length) != '.') {
				item[field] = mainTitle + value.substr(stripped.length);
			}
		}
	}
	if (/\d\.$/.test(subtitle) && item.title && item.title.endsWith(subtitle.slice(0, -1))) {
		item.title += '.';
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

// Prefer a record whose own ISBN (not a related one) is the one we're looking
// for, and print over electronic. 020 $a has trailing ISBD punctuation
// ("9789537840822 :"), which cleanISBN ignores.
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

// Give every 100/700 a single relator code MARC.js understands. NSK often
// repeats $4 ("aut", "edt" for a contributor who also edited), which MARC.js
// joins into one unknown code; it codes compilers "com"; some records give
// only a term in $e ("(prevoditelj)"); and records converted from UNIMARC
// have no codes at all, so we look the person up in the statement of
// responsibility instead ("urednik Milan Žegarac Peharnik").
// In a collection without a main author but with an editor, the people coded
// "aut" or without a role wrote chapters or poems; we leave them out.
// Returns the names (last + first) of everyone marked as a contributor.
function addRelators(record) {
	let statement = record.querySelector('datafield[tag="245"] > subfield[code="c"]');
	let segments = statement ? statement.textContent.split(/\s*;\s*/) : [];
	let fields = [...record.querySelectorAll('datafield[tag="100"], datafield[tag="700"]')];
	let isCollection = !record.querySelector('datafield[tag="100"], datafield[tag="110"]');
	let pending = [];
	for (let field of fields) {
		let name = field.querySelector('subfield[code="a"]');
		if (!name) continue;
		let codes = [...field.querySelectorAll('subfield[code="4"]')].map(subfield => subfield.textContent.trim());
		let term = field.querySelector('subfield[code="e"]');
		if (!codes.length && term) {
			let code = RELATOR_TERMS[term.textContent.replace(/[\s.,;:()]+/g, ' ').trim().toLowerCase()];
			if (code) codes.push(code);
		}
		let isMain = field.getAttribute('tag') == '100';
		if (!codes.length && !isMain) {
			let lastName = name.textContent.split(',')[0].trim();
			let segment = segments.find(s => s.includes(lastName));
			let code = segment && getRelatorFromStatement(segment);
			if (code) codes.push(code);
		}
		for (let subfield of field.querySelectorAll('subfield[code="4"], subfield[code="e"]')) {
			subfield.remove();
		}
		let code = null;
		if (isMain && codes.includes('aut')) code = 'aut';
		else if (codes.some(c => EDITOR_RELATORS.includes(c))) code = 'edt';
		else if (codes.includes('aut')) code = 'aut';
		else if (codes.includes('trl')) code = 'trl';
		else if (codes.length) code = 'ctb';
		// Any role besides writing the text (illustrator, etc.)
		let hasOtherRole = codes.some(c => !AUTHOR_RELATORS.includes(c));
		pending.push([field, name, code, hasOtherRole]);
	}
	let hasEditor = pending.some(([, , code]) => code == 'edt');
	let contributors = new Set();
	for (let [field, name, code, hasOtherRole] of pending) {
		if (isCollection && hasEditor && code != 'edt' && code != 'trl') {
			if (!hasOtherRole) {
				field.remove();
				continue;
			}
			code = 'ctb';
		}
		if (!code) continue;
		let relator = record.ownerDocument.createElementNS(MARC_NS, 'subfield');
		relator.setAttribute('code', '4');
		relator.textContent = code;
		field.appendChild(relator);
		if (code == 'ctb') {
			let creator = ZU.cleanAuthor(name.textContent, 'contributor', true);
			contributors.add([creator.lastName, creator.firstName].join('\t'));
		}
	}
	return contributors;
}

function getRelatorFromStatement(segment) {
	if (/prijevod|prevel?[aoei]\b|prevoditelj/i.test(segment)) return 'trl';
	if (/\buredi[ol]|urednik|urednica|uredništvo|\bured\.|priredi[ol]|priređivač|\bpriredi\b|sastavi[ol]|odabra[ol]|\bizbor\b/i.test(segment)) return 'edt';
	if (/ilustr|crtež|fotografij|snimi|predgovor|pogovor|kazal|bilješk|recenz/i.test(segment)) return 'ctb';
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
			"ISBN": "9789533558011"
		},
		"items": [
			{
				"itemType": "book",
				"title": "10 % čovjek: zašto su mikrobi u tijelu ključni za zdravlje i sreću",
				"creators": [
					{
						"firstName": "Alanna",
						"lastName": "Collen",
						"creatorType": "author"
					},
					{
						"firstName": "Vedran",
						"lastName": "Pavlić",
						"creatorType": "translator"
					},
					{
						"firstName": "Mat",
						"lastName": "Taylor",
						"creatorType": "contributor"
					},
					{
						"firstName": "Srđan",
						"lastName": "Grbić",
						"creatorType": "contributor"
					}
				],
				"date": "2024",
				"ISBN": "9789533558011",
				"language": "hrv",
				"libraryCatalog": "National and University Library in Zagreb",
				"numPages": "367",
				"place": "Zagreb",
				"publisher": "Naklada Ljevak",
				"series": "Biblioteka Popularna znanost / Naklada Ljevak",
				"shortTitle": "10 % čovjek",
				"attachments": [],
				"tags": [
					{
						"tag": "Crijeva"
					},
					{
						"tag": "Mikrobiologija"
					},
					{
						"tag": "Mikrobni metabolizam"
					},
					{
						"tag": "Mikroorganizmi"
					},
					{
						"tag": "Terapijska primjena"
					}
				],
				"notes": [
					{
						"note": "Prijevod djela: 10 % human : how your body’s microbes hold Slika autorice i bilješka o njoj na omotu"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9531501246"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Autobiografija u Hrvatskoj: nacrt povijesti žanra i tipologija narativnih oblika",
				"creators": [
					{
						"firstName": "Andrea",
						"lastName": "Zlatar Violić",
						"creatorType": "author"
					}
				],
				"date": "1998",
				"ISBN": "9789531501248",
				"language": "hrv",
				"libraryCatalog": "National and University Library in Zagreb",
				"numPages": "202",
				"place": "Zagreb",
				"publisher": "Matica hrvatska",
				"series": "Mala knjižnica MH ; kolo 7. Novi niz",
				"seriesNumber": "knj. 39",
				"shortTitle": "Autobiografija u Hrvatskoj",
				"attachments": [],
				"tags": [
					{
						"tag": "Autobiografija"
					},
					{
						"tag": "Autobiografska proza"
					},
					{
						"tag": "Hrvatska autobiografska proza"
					},
					{
						"tag": "Teorija"
					}
				],
				"notes": [
					{
						"note": "Bilješke uz tekst"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9539717191"
		},
		"items": [
			{
				"itemType": "book",
				"title": "6. samoborski haiku susreti: zbornik",
				"creators": [
					{
						"firstName": "Franko",
						"lastName": "Bušić",
						"creatorType": "contributor"
					},
					{
						"firstName": "Zlatko",
						"lastName": "Juras",
						"creatorType": "contributor"
					},
					{
						"firstName": "Milan",
						"lastName": "Žegarac Peharnik",
						"creatorType": "editor"
					},
					{
						"firstName": "Đurđa",
						"lastName": "Debogović",
						"creatorType": "contributor"
					}
				],
				"date": "1998",
				"ISBN": "9789539717191",
				"language": "hrv",
				"libraryCatalog": "National and University Library in Zagreb",
				"numPages": "55",
				"place": "Samobor",
				"publisher": "Matica hrvatska",
				"shortTitle": "6. samoborski haiku susreti",
				"attachments": [],
				"tags": [],
				"notes": [
					{
						"note": "Nakl. 300 primj Str. 3-5: Hrvatski haiku u međunarodnim antologijama / Vladimir Devide Zastupljeni autori: J. [Joško] Amanda, Danica Bartulović, Robert Bebek, Tomislav Marijan Bilosnić, Nediljko Boban, Nada Zidar Bogadi, Jadranka Brnčić, Franko Bušić, Slavica Čilaš, Vladimir Devide, Dragan Eldić, Željko Funda, Anto Gardaš, Ante Mate Ivandić, Ivan Ivančan, Ivica Jembrih, Zlatko Juras, Enes Kišević, Ivan Knežević, Marinko Kovačević, Ivka Kraljević, Ana Kušić, Tomislav Maretić, Dubravko Marijanović, Duško Matas, Vlasta Mažunarić, Višnja McMaster, Boris Milošević, Ružica Mokos, Ranka Novosel, Boris Nazansky, Zdenko Oreč, Zvonko Petrović, Dunja Pezelj, Darko Plažanin, Živko Prodanović, Katarina Pšak, Sunčica Šamec, Marinko Španović, Ante Tičić, Nada Topić, Mirko Varga, Boško Vitas, Boris Vrga, Dragan Vučetić, Mladen Vuković, Petar Vulić, Milan Žegarac Peharnik"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789537840792"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Hrvatski sabor 1861.: zaključci i drugi važniji spisi",
				"creators": [
					{
						"firstName": "Arijana",
						"lastName": "Kolak Bošnjak",
						"creatorType": "editor"
					},
					{
						"firstName": "Tomislav",
						"lastName": "Markus",
						"creatorType": "editor"
					},
					{
						"firstName": "Stjepan",
						"lastName": "Matković",
						"creatorType": "editor"
					}
				],
				"date": "2018",
				"ISBN": "9789537840792",
				"language": "hrv",
				"libraryCatalog": "National and University Library in Zagreb",
				"numPages": "361",
				"place": "Zagreb",
				"publisher": "Hrvatski institut za povijest",
				"series": "Biblioteka Hrvatska povjesnica. 4, Građa",
				"seriesNumber": "19",
				"shortTitle": "Hrvatski sabor 1861.",
				"attachments": [],
				"tags": [
					{
						"tag": "Hrvatska"
					},
					{
						"tag": "Hrvatska (do 1918)"
					},
					{
						"tag": "Hrvatski sabor"
					},
					{
						"tag": "Politička povijest"
					}
				],
				"notes": [
					{
						"note": "Kratice: str. 349 Bilješka o priređivačima: str. 351-352"
					}
				],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
