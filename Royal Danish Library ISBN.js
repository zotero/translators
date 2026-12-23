{
	"translatorID": "546595e5-2d5a-43e3-97d0-c94f43dd0fb3",
	"label": "Royal Danish Library ISBN",
	"creator": "Sebastian Karcher",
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


// The catalogue of the Royal Danish Library (KB), via the SRU service of its
// Alma institution zone. It merges the catalogues of the former Royal Library,
// the State and University Library in Aarhus and the university libraries,
// so one ISBN often has several records.
const SRU_BASE = 'https://kbdk-kgl.alma.exlibrisgroup.com/view/sru/45KBDK_KGL?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=10&query=';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';

// Relator codes in $4. Records converted from the national bibliography
// (danMARC2) also use local codes (dkbea adapter, dkind narrator, ...),
// which make a contributor like every code not listed here.
const RELATOR_CODES = {
	aut: 'author',
	edt: 'editor',
	ed: 'editor',
	red: 'editor',
	com: 'editor',
	trl: 'translator',
	pbl: false,
};

// Relator terms in $e. Other terms make a contributor.
const RELATOR_TERMS = {
	forfatter: 'author',
	author: 'author',
	redaktør: 'editor',
	red: 'editor',
	editor: 'editor',
	oversætter: 'translator',
	translator: 'translator',
};

// Generic genre/form terms that only say what kind of book it is
const DROPPED_TAGS = new Set([
	'antologier', // anthologies
	'børnebøger', // children's books
	'e-bøger',
	'electronic books',
	'festskrifter',
	'jubilæumsskrifter', // anniversary publications
	'lydbøger', // audiobooks
	'skolebøger', // school books
	'undervisningsmaterialer', // teaching materials
]);

// Literary form headings: Danish genres ("romaner", "historiske romaner",
// "dansk skønlitteratur") and their LCSH equivalents ("Danish fiction")
const FORM_HEADING = new RegExp(
	'^((\\S+ )?(\\S*romaner|\\S*noveller|\\S*fortællinger|\\S*digte|skønlitteratur|lyrik|eventyr|skuespil'
	+ '|krimi|thriller|gys|fantasy|science fiction|billedbøger|tegneserier)'
	+ '|(\\S+ )?(fiction|poetry|drama|literature|prose literature|essays|short stories)(, \\S+)*( \\(.+\\))?)$',
	'i'
);

// Subdivisions and headings that show a record is about literature
const CRITICISM_SUBDIVISIONS = /^(History and criticism|Themes, motives|Technique|Criticism, interpretation, etc|Criticism and interpretation|litteraturhistorie|litteraturanalyser|litteraturkritik)$/i;
const CRITICISM_HEADING = /^(litteraturhistorie|litteraturanalyse|litteraturkritik|litteraturvidenskab)$/i;

// Form headings and subdivisions that only say what kind of book it is:
// biographies, memoirs, interviews and translations
const FORM_SUBDIVISION = /^(Biography|Biographies|Biografier|Erindringer|Barndomserindringer|Selvbiografier|Interviews|Samtaler|Fiction|Juvenile fiction|Juvenile literature|Periodicals|Specimens|Translations|Translations into .+|Oversættelser( til .+)?)$/i;

// Uncontrolled terms (653) for a reading age ("for 9 år", "let at læse")
// or a period ("1900-1999"), the equivalents of $v and $y in 650
const AUDIENCE_OR_PERIOD = /^(for \d.*|for (begynderlæsere|højtlæsning|folkeskolen)|let at læse|\d{3,4}(-\d{2,4})?)$/i;

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Denmark: 978-87 (and 87 ISBN-10s)
	let isbn = ZU.cleanISBN(item.ISBN);
	return !!isbn && /^(978)?87/.test(isbn);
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
	let generalNotes = prepareRecord(record);

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	translator.setString(new XMLSerializer().serializeToString(record));
	translator.setHandler('itemDone', (_obj, item) => {
		item.creators = getCreators(record, item.itemType);
		// Several subject vocabularies repeat each other, often only differing in case
		let seen = new Set();
		item.tags = item.tags.filter((tag) => {
			let key = (tag.tag || tag).toLowerCase();
			if (DROPPED_TAGS.has(key) || seen.has(key)) return false;
			seen.add(key);
			return true;
		});
		// MARC.js reads the language only from 041
		let language = controlField(record, '008').substr(35, 3);
		if (!item.language && /^[a-z]{3}$/.test(language)) item.language = language;
		// Class numbers (Dewey, DK5, UDC) aren't shelf marks
		delete item.callNumber;
		if (item.place) item.place = item.place.replace(/^Kbh\.?$/, 'København');
		// A set: "2 bind" is no page count
		let volumes = subfields(record, '300', 'a').join().match(/^(\d+) (bind|bd)\b/);
		if (volumes) {
			item.numberOfVolumes = volumes[1];
			delete item.numPages;
		}
		if (item.seriesNumber) item.seriesNumber = item.seriesNumber.replace(/^(volume|vol\.|bind|bd\.|nr\.)\s*/i, '');
		// Records repeat the ISBN in several 020 fields
		let isbns = (item.ISBN || '').split(' ').map(value => ZU.cleanISBN(value) && ZU.toISBN13(value)).filter(Boolean);
		item.ISBN = [...new Set(isbns.length ? isbns : [isbn13])].join(' ');
		if (generalNotes.length) {
			item.notes.unshift({ note: generalNotes.map(note => `<p>${ZU.htmlSpecialChars(note)}</p>`).join('') });
		}
		item.libraryCatalog = 'Royal Danish Library';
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

// The merged catalogues give one book several records, besides records for
// a set or a book-and-CD kit that list the ISBN of each part, e-books and
// brief records. Prefer a record whose own (first) ISBN it is, then a print
// record, then a full record, then the record with the most fields.
function pickRecord(records, isbn13) {
	let best;
	let bestScore = -1;
	let ownMatch = false;
	let titles = new Set();
	for (let record of records) {
		let valid = fields(record, '020').flatMap(field => subfields(field, null, 'a')).map(value => ZU.cleanISBN(value) && ZU.toISBN13(value));
		let score = 0;
		if (valid[0] == isbn13) score += 16;
		else if (valid.includes(isbn13)) score += 8;
		else if (subfields(record, '020', 'z').map(value => ZU.cleanISBN(value) && ZU.toISBN13(value)).includes(isbn13)) score += 4;
		else continue;
		if (valid[0] == isbn13) ownMatch = true;
		titles.add(subfields(record, '245', 'a').join().replace(/[\s.,:;/]+$/, ''));
		if (isPrintBook(record)) score += 2;
		if (!isBrief(record)) score += 1;
		score = score * 1000 + [...record.getElementsByTagNameNS(MARC_NS, 'datafield')]
			.filter(field => /^[0-8]\d\d$/.test(field.getAttribute('tag'))).length;
		if (score > bestScore) {
			best = record;
			bestScore = score;
		}
	}
	// An ISBN for a boxed set, listed in the record of each book in it
	if (!ownMatch && titles.size > 1) return null;
	return best;
}

function isPrintBook(record) {
	// Leader/06: language material, not a sound recording, kit, etc.
	let leader = record.getElementsByTagNameNS(MARC_NS, 'leader')[0];
	if (leader && !'at'.includes(leader.textContent.charAt(6))) return false;
	return !controlField(record, '007').startsWith('c')
		&& !'os'.includes(controlField(record, '008').charAt(23) || 'x')
		&& !subfields(record, '338', 'b').includes('cr');
}

// Leader/17: minimal, partial, abbreviated or prepublication level
function isBrief(record) {
	let leader = record.getElementsByTagNameNS(MARC_NS, 'leader')[0];
	return !!leader && '3578K'.includes(leader.textContent.charAt(17));
}

// Returns the general notes (500), which MARC.js would run together into one
// paragraph, so they are added as one paragraph each instead
function prepareRecord(record) {
	let notes = [];
	for (let field of fields(record, '500')) {
		let note = subfields(field, null, 'a').join(' ').replace(/^[\s:;,]+/, '');
		// Skip printing notes from the danMARC2 conversion ("1. oplag, 1. oplag.")
		if (note && !/^(\d+\. oplag[\s,.]*)+$/.test(note)) notes.push(note);
		field.remove();
	}
	cleanSubjects(record);
	return notes;
}

function cleanSubjects(record) {
	let text = value => value.replace(/[\s.]+$/, '').trim();
	let subjects = [...record.getElementsByTagNameNS(MARC_NS, 'datafield')]
		.filter(field => field.getAttribute('tag').startsWith('6'));
	let hasCriticism = subjects.some(field => field.getAttribute('tag') == '650'
		&& subfields(field, null, 'a').some(value => CRITICISM_HEADING.test(text(value))));
	for (let field of subjects) {
		let tag = field.getAttribute('tag');
		let heading = text(subfields(field, null, 'a')[0] || '');
		if (!heading) continue;
		if (['650', '653', '655'].includes(tag)) {
			if (FORM_SUBDIVISION.test(heading) || tag == '653' && AUDIENCE_OR_PERIOD.test(heading)) {
				field.remove();
				continue;
			}
			if (FORM_HEADING.test(heading)) {
				let isCriticism = tag == '650' && (hasCriticism
					|| [...subfields(field, null, 'x'), ...subfields(field, null, 'v')]
						.some(value => CRITICISM_SUBDIVISIONS.test(text(value))));
				if (!isCriticism) {
					field.remove();
					continue;
				}
			}
		}
		// Drop form ($v) and chronological ($y) subdivisions and form-like $x.
		// The national bibliography's subject headings (dbcsh) put the genre
		// and reading age in $v ("romaner", "for 9 år").
		for (let subfield of [...field.getElementsByTagNameNS(MARC_NS, 'subfield')]) {
			let code = subfield.getAttribute('code');
			if (code == 'v' || code == 'y' || (code == 'x' && FORM_SUBDIVISION.test(text(subfield.textContent)))) {
				subfield.remove();
			}
		}
	}
}

// MARC.js ignores the relator terms and most of the codes here (illustrators
// and festschrift honorees become authors or editors) and lists a person
// entered in both 100 and 700 twice, so rebuild the creators. Records from the
// national bibliography add uncontrolled names (720) in direct order
// ("Paul Monrad").
function getCreators(record, itemType) {
	let validTypes = ZU.getCreatorsForType(itemType);
	let statements = subfields(record, '245', 'c').join(' ; ').split(/\s*;\s*/);
	let hasMainEntry = fields(record, '100').length || fields(record, '110').length;
	let entries = [];
	for (let tag of ['100', '110', '700', '710', '720']) {
		for (let field of fields(record, tag)) {
			// Name/title entries are related works
			if (subfields(field, null, 't').length) continue;
			let name = (subfields(field, null, 'a')[0] || '').replace(/[\s,.:;/]+$/, '').trim();
			if (!name) continue;
			let role = getRole(field, name, statements);
			if (role === false) continue;
			// The main entry is the author, whatever else they did
			if (tag[0] == '1' && !['editor', 'translator'].includes(role)) role = 'author';
			entries.push({ tag, field, name, role });
		}
	}
	// In an edited volume, the people coded as authors (or not coded) wrote chapters
	let isEdited = !hasMainEntry && entries.some(entry => entry.role == 'editor');

	let creators = [];
	let seen = new Set();
	for (let { tag, field, name, role } of entries) {
		let personal = tag != '110' && tag != '710';
		if (isEdited && personal && tag[0] == '7' && (!role || role == 'author')) continue;
		let creator;
		if (!personal) {
			let units = [name, ...subfields(field, null, 'b').map(b => b.replace(/[\s,.]+$/, ''))];
			creator = { lastName: units.join('. '), fieldMode: 1 };
		}
		else {
			creator = ZU.cleanAuthor(name, 'author', name.includes(','));
		}
		if (!role) {
			if (!personal) role = 'contributor';
			else if (tag == '700' && !hasMainEntry) role = 'editor';
			else if (tag == '720') role = 'contributor';
			else role = 'author';
		}
		if (!validTypes.includes(role)) role = 'contributor';
		creator.creatorType = role;

		let key = [creator.lastName, creator.firstName].join('\t');
		if (seen.has(key)) continue;
		seen.add(key);
		creators.push(creator);
	}
	// Illustrators, honorees, etc. after the authors, editors and translators
	return creators.filter(creator => creator.creatorType != 'contributor')
		.concat(creators.filter(creator => creator.creatorType == 'contributor'));
}

// Role from $4, then $e, then the statement of responsibility (245 $c),
// e.g. "på dansk ved Paul Monrad". Returns false for publishers.
function getRole(field, name, statements) {
	let codes = subfields(field, null, '4').map(code => code.toLowerCase().replace(/[\s.]+$/, ''));
	for (let code of codes) {
		if (code in RELATOR_CODES) return RELATOR_CODES[code];
	}
	if (codes.length) return 'contributor';
	let terms = subfields(field, null, 'e').map(term => term.toLowerCase().replace(/^[\s(]+|[\s.,;:)]+$/g, ''));
	if (terms.length) {
		for (let term of terms) {
			if (RELATOR_TERMS[term]) return RELATOR_TERMS[term];
		}
		return 'contributor';
	}
	let given = name.split(/[\s,]+/).filter(part => part.length > 2);
	let statement = statements.find(segment => given.every(part => segment.includes(part)))
		|| statements.find(segment => given.some(part => segment.includes(part)));
	return statement ? getRoleFromStatement(statement) : null;
}

function getRoleFromStatement(statement) {
	if (/oversat|oversættelse|overs\.|på dansk ved|translat/i.test(statement)) return 'translator';
	if (/redig|redakt|red\.|udgivet (af|ved)|udg\. (af|ved)|samlet (af|ved)|edit|compiled/i.test(statement)) return 'editor';
	if (/illustr|ill\.|tegn|foto|forord|efterord|efterskrift|indledning|introduc|forew/i.test(statement)) return 'contributor';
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
			"ISBN": "9788763545464"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Kildekunst: historiske & kulturhistoriske studier: festskrift til John T. Lauridsen",
				"creators": [
					{
						"firstName": "Sofie Lene",
						"lastName": "Bak",
						"creatorType": "editor"
					},
					{
						"firstName": "John T.",
						"lastName": "Lauridsen",
						"creatorType": "contributor"
					}
				],
				"date": "2016",
				"ISBN": "9788763545464",
				"language": "dan",
				"libraryCatalog": "Royal Danish Library",
				"numberOfVolumes": "2",
				"place": "København",
				"publisher": "Det Kongelige Bibliotek : i kommision hos Museum Tusculanum",
				"series": "Danish humanist texts and studies",
				"seriesNumber": "55",
				"shortTitle": "Kildekunst",
				"attachments": [],
				"tags": [],
				"notes": [
					{
						"note": "<p>John T. Lauridsen ; redaktør: Sofie Lene Bak ... [et al.].</p><p>Med resumér på engelsk.</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9788702291872"
		},
		"items": [
			{
				"itemType": "book",
				"title": "1984",
				"creators": [
					{
						"firstName": "George",
						"lastName": "Orwell",
						"creatorType": "author"
					},
					{
						"firstName": "Paul",
						"lastName": "Monrad",
						"creatorType": "translator"
					}
				],
				"date": "2019",
				"ISBN": "9788702291872",
				"abstractNote": "Fremtidsroman om tilværelsen under det fuldstændige diktatur, hvor det enkelte menneske er forvandlet til en viljeløs robot",
				"edition": "11. udgave",
				"language": "dan",
				"libraryCatalog": "Royal Danish Library",
				"numPages": "331",
				"place": "København",
				"publisher": "Gyldendal",
				"attachments": [],
				"tags": [
					{
						"tag": "overvågningssamfund"
					}
				],
				"notes": [
					{
						"note": "<p>Originaltitel: Nineteen-eighty-four</p><p>George Orwell pseudonym for: Eric Arthur Blair</p><p>Originaludgave: 1949</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "8700165360"
		},
		"items": [
			{
				"itemType": "book",
				"title": "\"Det er et bånd der taler\": analyser af sprog og krop i psykosen",
				"creators": [
					{
						"firstName": "Bent",
						"lastName": "Rosenbaum",
						"creatorType": "author"
					},
					{
						"firstName": "Harly",
						"lastName": "Sonne",
						"creatorType": "author"
					}
				],
				"date": "1994",
				"ISBN": "9788700165366",
				"abstractNote": "Ud fra interviews med skizofrene patienter samt breve, dagbøger o. lign. dokumenterer forfatterne, at det ud fra en semiotisk teori er muligt at etablere en samtalesituation med svært psykotiske syge",
				"edition": "Revideret udgave",
				"language": "dan",
				"libraryCatalog": "Royal Danish Library",
				"numPages": "164",
				"place": "København",
				"publisher": "Gyldendal",
				"shortTitle": "\"Det er et bånd der taler\"",
				"attachments": [],
				"tags": [
					{
						"tag": "Psychotic Disorders"
					},
					{
						"tag": "psykose"
					}
				],
				"notes": [
					{
						"note": "<p>Tidligere: 1. udgave. 1979. 171 sider. (Gyldendals sprogbibliotek).</p><p>Originalår: 1979.</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9788702239201"
		},
		"items": [
			{
				"itemType": "book",
				"title": "#MeToo",
				"creators": [
					{
						"firstName": "Helle",
						"lastName": "Hinge",
						"creatorType": "author"
					},
					{
						"firstName": "Eva",
						"lastName": "Wulff",
						"creatorType": "contributor"
					}
				],
				"date": "2019",
				"ISBN": "9788702239201",
				"abstractNote": "Historien om hvordan #MeToo-bevægelsen opstod i USA i 2017, og sidenhen spredte sig til hele verden. Med forklaring af begreber som krænkelse og sexchikane og eksempler på nutidige sager og den senere kritik af hashtagget",
				"language": "dan",
				"libraryCatalog": "Royal Danish Library",
				"numPages": "48",
				"place": "København",
				"publisher": "Gyldendal",
				"series": "De store fagbøger",
				"attachments": [],
				"tags": [
					{
						"tag": "krænkelse"
					},
					{
						"tag": "kvinder"
					},
					{
						"tag": "kvindesyn"
					},
					{
						"tag": "metoo-bevægelsen"
					},
					{
						"tag": "mænd"
					},
					{
						"tag": "seksuelle overgreb"
					},
					{
						"tag": "sexchikane"
					}
				],
				"notes": [
					{
						"note": "Indhold: Sådan startede #MeToo ; Hvad Tarana Burke hørte ; #MeToo i Hollywood ; Sagen om Harvey Weinstein ; Om krænkelser ; Drenge og mænd krænker mest ; Misbrug af magt ; Krænkende videoer ; Sexisme i hverdagen ; Musik og sexisme ; Skal vi spille musikken? ; Kritik af #MeToo ; Heksejagt ; Nye love efter #MeToo ; #MeToo i Danmark ; Arbejde, fritid og krænkelser ; Krænkelseskulturen ; Kvinden som sexobjekt ; Skyld ; En feministisk bølge ; Mærk grænsen"
					}
				],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
