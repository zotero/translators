{
	"translatorID": "c69ef351-a2e4-4a56-8867-1ebca5cd0be8",
	"label": "National Library of Luxembourg ISBN",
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


// The Bibliothèque nationale du Luxembourg (BnL) runs the Luxembourg ISBN
// agency and receives the legal deposit; we use the SRU service of its Alma
// catalogue
const SRU_BASE = 'https://www.a-z.lu/view/sru/352LUX_BNL?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=10&query=';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';

// Codes for people who edit, direct or curate a work
const EDITOR_RELATORS = ['edt', 'pbd', 'com', 'cur'];
// Relator terms in $e (BnL uses French ones) for names without a code
const RELATOR_TERMS = {
	auteur: 'aut',
	autrice: 'aut',
	'éditeur intellectuel': 'edt',
	'éditrice intellectuelle': 'edt',
	'directeur éditorial': 'edt',
	'directrice éditoriale': 'edt',
	traducteur: 'trl',
	traductrice: 'trl',
	'organisme de publication': 'isb',
};

// Generic genre/form terms and form subdivisions (BnL's RAMEAU-based
// headings) that only say what kind of book it is
const DROPPED_TAGS = new Set([
	'Biobibliographie',
	'Catalogues d\'exposition',
	'Chronologie',
	'Guides pratiques',
	'Livres illustrés pour enfants',
	'Manuels d\'enseignement',
	'Manuels d\'enseignement primaire',
	'Manuels d\'enseignement secondaire',
	'Miscellanées',
	'Ouvrages illustrés',
	'Ouvrages pour la jeunesse',
	'Récits personnels',
	'Textes',
]);

// Literary form headings ("Littérature luxembourgeoise de langue française",
// "Roman policier", "Théâtre (genre littéraire) luxembourgeois"). On their own
// they only label the book as fiction, poetry, etc.; with a criticism
// subdivision (650 only) the book is about that literature.
const FORM_HEADING = /^(?:Littérature|Roman|Poésie|Théâtre|Nouvelles|Contes|Fables|Essai|Bandes dessinées)(?: \(genre littéraire\))?(?: (?!et )\p{Ll}.*)?$/u;

// Subdivisions that show a 650 literary heading is about the literature
const CRITICISM_SUBDIVISIONS = [
	'Histoire et critique',
	'Thèmes, motifs',
	'Technique',
	'Critique et interprétation',
	'Histoire',
	'Étude et enseignement',
];

// Form subdivisions. BnL's headings follow RAMEAU, which puts them in $x.
const FORM_SUBDIVISION = /^(?:Actes de congrès|Anthologies|Bibliographie|Biographies|Catalogues(?: d'exposition)?|Chronologie|Contes|Correspondance|Dictionnaires(?: .+)?|Entretiens|Expositions|Guides pratiques|Guides touristiques et de visite|Manuels d'enseignement.*|Miscellanées|Ouvrages de vulgarisation|Ouvrages illustrés|Ouvrages pour la jeunesse|Périodiques?|Problèmes et exercices|Questions d'examens|Recueils|Récits personnels|Romans|Statistiques|Traductions.*)$/;

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Luxembourg: 99959, 978-99959, 978-99987. Luxembourg publishers also
	// have blocks in the French (2) and German (3) groups, but there's no
	// published list of them.
	let isbn = ZU.cleanISBN(item.ISBN);
	return !!isbn && /^(?:978(?:99959|99987)|99959)/.test(isbn);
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
	prepareRecord(record);
	let contributors = addRelators(record);
	// Without any name entry, MARC.js makes the first person in the subjects
	// (600) the author, but that's who the book is about
	let hasNames = !!record.querySelector('datafield[tag="100"], datafield[tag="110"], datafield[tag="700"], datafield[tag="710"]');
	// MARC.js joins repeated 041 $a ("fre ger") and only reads 041, which
	// many records lack
	let language = getSubfields(record, '041', 'a')[0];
	if (!/^[a-z]{3}$/.test(language)) {
		let field008 = record.querySelector('controlfield[tag="008"]');
		language = field008 && field008.textContent.substr(35, 3);
	}
	// MARC.js only looks for an OCLC number in the first 035, which at BnL is
	// the local system number
	let oclc = getSubfields(record, '035', 'a').find(value => value.startsWith('(OCoLC)'));

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	translator.setString(new XMLSerializer().serializeToString(record));
	translator.setHandler('itemDone', (_obj, item) => {
		if (!hasNames) item.creators = [];
		let seen = new Set();
		item.creators = item.creators.filter((creator) => {
			let key = [creator.lastName, creator.firstName].join('\t');
			// MARC.js makes everyone an editor in a book without a 100
			if (creator.creatorType == 'editor' && contributors.has(key)) {
				creator.creatorType = 'contributor';
			}
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
		let tags = new Set();
		item.tags = item.tags.filter((tag) => {
			tag = tag.tag || tag;
			if (tags.has(tag) || DROPPED_TAGS.has(tag)) return false;
			tags.add(tag);
			return true;
		});
		if (/^[a-z]{3}$/.test(language) && !['und', 'zxx'].includes(language)) {
			item.language = language;
		}
		if (oclc && !item.extra) item.extra = 'OCLC: ' + oclc.substring(7);
		// The bibliographic record has only class numbers (Dewey 082 with an
		// author word, "839.35 Hein") and old local codes (090/099), none of
		// which marks one book
		delete item.callNumber;
		item.libraryCatalog = 'Bibliothèque nationale du Luxembourg';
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

function getSubfields(record, tag, code) {
	return [...record.querySelectorAll(`datafield[tag="${tag}"] > subfield[code="${code}"]`)]
		.map(subfield => subfield.textContent.trim());
}

function matchesISBN(record, code, isbn13) {
	return getSubfields(record, '020', code).some((value) => {
		let isbn = ZU.cleanISBN(value);
		return isbn && ZU.toISBN13(isbn) == isbn13;
	});
}

// Prefer a record with the ISBN (in 020 $a, or else as a cancelled ISBN in
// $z), then one the library holds (AVA/AVE), then the ISBN in $a, then print
// over electronic, then a full record over a brief one
function pickRecord(records, isbn13) {
	let best;
	let bestScore = -1;
	for (let record of records) {
		let matchA = matchesISBN(record, 'a', isbn13);
		let score = 0;
		if (matchA || matchesISBN(record, 'z', isbn13)) score += 16;
		if (record.querySelector('datafield[tag="AVA"], datafield[tag="AVE"]')) score += 8;
		if (matchA) score += 4;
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
	let field007 = record.querySelector('controlfield[tag="007"]');
	if (field007 && field007.textContent.startsWith('c')) return true;
	return getSubfields(record, '338', 'b').includes('cr');
}

// Leader/17: minimal, partial, abbreviated, or prepublication level
function isBrief(record) {
	let leader = record.querySelector('leader');
	return !!leader && '3578K'.includes(leader.textContent.charAt(17));
}

function prepareRecord(record) {
	// BnL marks non-filing articles with angle brackets ("<<Der>> echte
	// Kanufahrer")
	for (let subfield of record.getElementsByTagNameNS(MARC_NS, 'subfield')) {
		if (subfield.textContent.includes('<<')) {
			subfield.textContent = subfield.textContent.replace(/<<([^>]*)>>/g, '$1');
		}
	}
	// MARC.js takes place and publisher from the first 264 with them, which
	// can be the printer (264 _3), and joins repeated subfields with a space
	let publication = record.querySelector('datafield[tag="264"][ind2="1"]');
	if (publication) {
		for (let field of record.querySelectorAll('datafield[tag="264"]')) {
			if ('023'.includes(field.getAttribute('ind2'))) field.remove();
		}
		for (let code of ['a', 'b']) {
			let subfields = [...publication.querySelectorAll(`subfield[code="${code}"]`)];
			if (subfields.length < 2) continue;
			subfields[0].textContent = subfields
				.map(subfield => subfield.textContent.replace(/[\s:;,]+$/, '').trim())
				.join(' ; ');
			for (let subfield of subfields.slice(1)) subfield.remove();
		}
	}
	// A 773 on a monograph isn't a host item, and MARC.js would make a
	// journal article of it
	let leader = record.querySelector('leader');
	if (leader && leader.textContent.charAt(7) == 'm') {
		for (let field of record.querySelectorAll('datafield[tag="773"]')) {
			field.remove();
		}
	}
	// The issuing body ("organisme de publication") is the publisher
	for (let field of record.querySelectorAll('datafield[tag="710"]')) {
		if (getCodes(field).includes('isb')) field.remove();
	}
	// MARC.js reads only $a of corporate names ("Luxembourg" for
	// "Luxembourg. Ministère de l'Éducation nationale")
	for (let field of record.querySelectorAll('datafield[tag="110"], datafield[tag="710"]')) {
		let units = [...field.querySelectorAll('subfield[code="a"], subfield[code="b"]')];
		if (units.length < 2 || units[0].getAttribute('code') != 'a') continue;
		units[0].textContent = units.map(unit => unit.textContent.replace(/[\s.,]+$/, '').trim()).join('. ');
		for (let unit of units.slice(1)) unit.remove();
	}
	// MARC.js joins general notes with a space and strips their final periods
	let notes = [...record.querySelectorAll('datafield[tag="500"] > subfield[code="a"]')];
	if (notes.length > 1) {
		notes[0].textContent = notes.map(note => note.textContent.trim().replace(/\.$/, '')).join('. ');
		for (let note of notes.slice(1)) note.parentNode.remove();
	}
	// Name/title entries (700 $t) are related works, not creators
	for (let field of record.querySelectorAll('datafield[tag="700"], datafield[tag="710"]')) {
		if (field.querySelector('subfield[code="t"]')) field.remove();
	}
	// Subjects: drop literary form headings, and form and chronological
	// subdivisions, which MARC.js would make separate tags
	let text = subfield => subfield.textContent.replace(/[\s.]+$/, '').trim();
	for (let field of record.querySelectorAll('datafield[tag="650"], datafield[tag="655"]')) {
		let heading = field.querySelector('subfield[code="a"]');
		if (!heading || !FORM_HEADING.test(text(heading))) continue;
		let isCriticism = field.getAttribute('tag') == '650'
			&& [...field.querySelectorAll('subfield[code="x"]')]
				.some(subfield => CRITICISM_SUBDIVISIONS.includes(text(subfield)));
		if (!isCriticism) field.remove();
	}
	for (let subfield of record.querySelectorAll('datafield[tag^="6"] > subfield')) {
		let code = subfield.getAttribute('code');
		if (code == 'v' || code == 'y' || code == 'x' && FORM_SUBDIVISION.test(text(subfield))) {
			subfield.remove();
		}
	}
}

// Relator codes from $4, or from the terms in $e if there are none
function getCodes(field) {
	let codes = [...field.querySelectorAll('subfield[code="4"]')]
		.map(subfield => subfield.textContent.trim())
		.filter(Boolean);
	if (codes.length) return codes;
	return [...field.querySelectorAll('subfield[code="e"]')]
		.map(subfield => subfield.textContent.replace(/[\s.,;:()]+$/, '').trim().toLowerCase())
		.filter(Boolean)
		.map(term => RELATOR_TERMS[term] || 'oth');
}

// Give every 100/700 a single relator code MARC.js understands. BnL repeats
// $4 for people with several roles ("aut", "pht"), which MARC.js joins into
// one unknown code; uses codes MARC.js doesn't know (ill, pht, ive, pbd, ...),
// which it treats as authors; and older records have no codes at all, so we
// look the person up in the statement of responsibility instead ("hrsg. und
// komment. von Joseph Groben").
// A main entry (100) with only another role (artist, photographer) is the
// book's creator. In an edited collection without a main entry, the people
// coded "aut" or without a role wrote chapters, so we leave them out.
// Returns the names (last + first) of everyone marked as a contributor.
function addRelators(record) {
	let statement = record.querySelector('datafield[tag="245"] > subfield[code="c"]');
	let segments = statement ? statement.textContent.split(/\s*;\s*/) : [];
	let isCollection = !record.querySelector('datafield[tag="100"], datafield[tag="110"], datafield[tag="111"]');
	let pending = [];
	for (let field of record.querySelectorAll('datafield[tag="100"], datafield[tag="700"]')) {
		let name = field.querySelector('subfield[code="a"]');
		if (!name) continue;
		let isMain = field.getAttribute('tag') == '100';
		let codes = getCodes(field);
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
		else if (codes.length) code = isMain ? 'aut' : 'ctb';
		pending.push([field, name, code]);
	}
	let hasEditor = pending.some(([, , code]) => code == 'edt')
		|| segments.some(segment => getRelatorFromStatement(segment) == 'edt');
	let contributors = new Set();
	for (let [field, name, code] of pending) {
		if (isCollection && hasEditor && (!code || code == 'aut')) {
			field.remove();
			continue;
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

// Statements are in French, German, Luxembourgish or English: "traduction",
// "aus dem Franz. vum", "hrsg. von", "sous la dir. de", "Red.:", "ill.",
// "Texte:", or just the names
function getRelatorFromStatement(segment) {
	if (/traduc|(?<!\p{L})trad\.|übersetz|(?<!\p{L})übers\.|iwwersat|iwwersetz|translat|(?<!\p{L})aus dem |(?<!\p{L})ad\. op|op lëtzebuergesch/iu.test(segment)) {
		return 'trl';
	}
	if (/(?<!\p{L})(?:hrsg|hg|éd|ed|dir|réd|red|coord|komm|commiss)\.|herausgegeben|herausgeber|[ée]dit[ée]|[ée]diteur|[ée]dition|editor|edited|sous la direction|coordin|coordonn|a cura|rédaction|redaktion|redaktioun|zesummegestallt|compil|curated|commissaires?\s*:/iu.test(segment)) {
		return 'edt';
	}
	if (/(?<!\p{L})ill\.|illustr|gezeechent|zeichnungen|photo|foto|préf|vorwort|postface|nachwort|collab|mitarb|essay by|avec la participation/iu.test(segment)) {
		return 'ctb';
	}
	if (/(?<!\p{L})(?:texte?s?|auteurs?|autor\p{L}*|verzielt|geschriwwen|written)(?!\p{L})/iu.test(segment)) {
		return 'aut';
	}
	// Just a list of names
	return segment.includes(':') ? false : 'aut';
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
			"ISBN": "9789995942106"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Aschengänger: Erzählung einer langen Reise",
				"creators": [
					{
						"firstName": "Jay",
						"lastName": "Schiltz",
						"creatorType": "author"
					}
				],
				"date": "2016",
				"ISBN": "9789995942106",
				"language": "ger",
				"libraryCatalog": "Bibliothèque nationale du Luxembourg",
				"numPages": "112",
				"place": "Luxembourg",
				"publisher": "Éd. Guy Binsfeld",
				"shortTitle": "Aschengänger",
				"attachments": [],
				"tags": [
					{
						"tag": "Camps de concentration"
					},
					{
						"tag": "Shoah"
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
			"ISBN": "9789995942137"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Als flösse die Mosel mitten durch sein Herz: Ausgewählte Werke",
				"creators": [
					{
						"firstName": "Nikolaus",
						"lastName": "Hein",
						"creatorType": "author"
					},
					{
						"firstName": "Joseph",
						"lastName": "Groben",
						"creatorType": "editor"
					}
				],
				"date": "2016",
				"ISBN": "9789995942137",
				"extra": "OCLC: 959576414",
				"language": "ger",
				"libraryCatalog": "Bibliothèque nationale du Luxembourg",
				"numPages": "621",
				"place": "Luxembourg",
				"publisher": "Ed. G. Binsfeld",
				"shortTitle": "Als flösse die Mosel mitten durch sein Herz",
				"attachments": [],
				"tags": [
					{
						"tag": "Hein, Nikolaus"
					}
				],
				"notes": [
					{
						"note": "Mit einer CD von Vertonungen von Gedichten und Originalaufnahmen von Nikolaus Hein"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789995942120"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Your heart of ice is hot as vice: miniatures",
				"creators": [
					{
						"firstName": "Guy",
						"lastName": "Rewenig",
						"creatorType": "author"
					},
					{
						"firstName": "Sandra",
						"lastName": "Schmit",
						"creatorType": "translator"
					}
				],
				"date": "2016",
				"ISBN": "9789995942120",
				"language": "eng",
				"libraryCatalog": "Bibliothèque nationale du Luxembourg",
				"numPages": "178",
				"place": "Luxembourg",
				"publisher": "Éd. Guy Binsfeld",
				"shortTitle": "Your heart of ice is hot as vice",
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
			"ISBN": "9789995910778"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Fil d'Ariane: parcours de textes. 1",
				"creators": [
					{
						"firstName": "Doris",
						"lastName": "Feiereisen",
						"creatorType": "author"
					},
					{
						"firstName": "Yves",
						"lastName": "Loose",
						"creatorType": "author"
					},
					{
						"firstName": "Fabio",
						"lastName": "Cancellieri",
						"creatorType": "author"
					},
					{
						"lastName": "Luxembourg. Ministère de l'Éducation nationale, de l'Enfance et de la Jeunesse",
						"creatorType": "contributor",
						"fieldMode": 1
					}
				],
				"date": "2016",
				"ISBN": "9789995910778",
				"edition": "2ème éd. révisée",
				"language": "fre",
				"libraryCatalog": "Bibliothèque nationale du Luxembourg",
				"numPages": "247",
				"place": "Luxembourg",
				"publisher": "Binsfeld ; SCRIPT",
				"series": "ED/ES",
				"seriesNumber": "347",
				"shortTitle": "Fil d'Ariane",
				"attachments": [],
				"tags": [
					{
						"tag": "Français (langue)"
					},
					{
						"tag": "Vocabulaire de base"
					}
				],
				"notes": [
					{
						"note": "La p. de titre porte en plus: basé sur Fil d'Ariane 6e - éd. Didier Paris. Unité 4 (poésie et fables) a été supprimée par rapport à la 1ère éd"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789998794405"
		},
		"items": [
			{
				"itemType": "book",
				"title": "La crise du logement au Luxembourg et les moyens d'en sortir",
				"creators": [
					{
						"firstName": "Max",
						"lastName": "Leners",
						"creatorType": "editor"
					},
					{
						"firstName": "Jean-Michel",
						"lastName": "Campanella",
						"creatorType": "contributor"
					},
					{
						"firstName": "Gary",
						"lastName": "Diderich",
						"creatorType": "contributor"
					},
					{
						"firstName": "Pierre",
						"lastName": "Hurt",
						"creatorType": "contributor"
					},
					{
						"firstName": "Max",
						"lastName": "Molitor",
						"creatorType": "contributor"
					},
					{
						"firstName": "Christine",
						"lastName": "Muller",
						"creatorType": "contributor"
					},
					{
						"firstName": "Alexandra",
						"lastName": "Oxaceley",
						"creatorType": "contributor"
					},
					{
						"firstName": "Antoine",
						"lastName": "Paccoud",
						"creatorType": "contributor"
					},
					{
						"firstName": "Carole",
						"lastName": "Reckinger",
						"creatorType": "contributor"
					},
					{
						"firstName": "Michel-Edouard",
						"lastName": "Ruben",
						"creatorType": "contributor"
					},
					{
						"firstName": "André",
						"lastName": "Roeltgen",
						"creatorType": "contributor"
					},
					{
						"firstName": "Pit",
						"lastName": "Scholtes",
						"creatorType": "contributor"
					},
					{
						"firstName": "Denis",
						"lastName": "Scuto",
						"creatorType": "contributor"
					},
					{
						"firstName": "Pit",
						"lastName": "Weyer",
						"creatorType": "contributor"
					}
				],
				"date": "2022",
				"ISBN": "9789998794405",
				"language": "fre",
				"libraryCatalog": "Bibliothèque nationale du Luxembourg",
				"numPages": "127",
				"place": "Luxembourg",
				"publisher": "Fondation Robert Krieps",
				"attachments": [],
				"tags": [
					{
						"tag": "Gestion des crises"
					},
					{
						"tag": "Luxembourg"
					},
					{
						"tag": "Politique du logement"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
