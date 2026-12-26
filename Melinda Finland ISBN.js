{
	"translatorID": "07bac2f5-78a3-4668-8534-29d467cfa4ee",
	"label": "Melinda Finland ISBN",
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


// Melinda, the Finnish union catalogue run by the National Library of Finland.
// It includes the national bibliography Fennica.
const SRU_BASE = 'https://sru.api.melinda.kansalliskirjasto.fi/bib?version=1.1&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=10&query=';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';

// MARC relator codes that MARC.js maps to a creator type (pbl: skipped); others become contributors
const KNOWN_RELATORS = ['aut', 'edt', 'trl', 'ctb', 'cmp', 'pbl'];
// Codes for people who edit or compile a work
const EDITOR_RELATORS = ['com', 'edc', 'pbd', 'edt'];

// Editor keywords in the statement of responsibility (245 $c)
const EDITOR_STATEMENT = /toimitta(?:nut|neet|ja)|\btoim\.|toimitus|koon(?:nut|neet)|redig|\bred\.|sammanst|edited|\beds?\./i;

// Melinda gives RDA relator terms in $e in Finnish or Swedish, which MARC.js
// doesn't know. Other terms (kuvittaja, esipuheen kirjoittaja, ...) become contributors.
const RELATOR_TERMS = {
	kirjoittaja: 'aut',
	tekijä: 'aut',
	författare: 'aut',
	upphovsperson: 'aut',
	author: 'aut',
	toimittaja: 'edt',
	kokoaja: 'edt',
	redaktör: 'edt',
	sammanställare: 'edt',
	editor: 'edt',
	compiler: 'edt',
	kääntäjä: 'trl',
	suomentaja: 'trl',
	översättare: 'trl',
	translator: 'trl',
	säveltäjä: 'cmp',
	kompositör: 'cmp',
	tonsättare: 'cmp',
	composer: 'cmp',
	kustantaja: 'pbl',
	förlag: 'pbl',
	förläggare: 'pbl',
	publisher: 'pbl',
};

// Literary form headings (SLM/YSO in Finnish and Swedish, LCSH). On their own
// they only label the book as fiction, poetry, etc.; with a criticism
// subdivision (650 only) the book is about that literature.
const FORM_HEADING = /^(kaunokirjallisuus|romaanit|novellit|runot|runous|näytelmät|esseet|skönlitteratur|romaner|noveller|dikter|poesi|skådespel|essäer|((Finnish|Finland Swedish|Swedish|English|American|German|French|Russian) )?(fiction|poetry|literature|drama|essays|short stories)(, Modern)?( \(\w+\))?)$/i;

// Subdivisions that show a 650 literary heading is about the literature
const CRITICISM_SUBDIVISIONS = [
	'History and criticism',
	'Themes, motives',
	'Technique',
	'Criticism, interpretation, etc',
];

// Form-like topical subdivisions ($x)
const FORM_SUBDIVISION = /^(Biography|Fiction|Juvenile fiction|Juvenile literature|Periodicals|Specimens|Translations into .+)$/;

// Generic genre/form terms (SLM) that only say what kind of book it is
const DROPPED_TAGS = new Set([
	'artikkelikokoelmat',
	'e-kirjat',
	'klassikot',
	'käännökset',
	'artikelsamlingar',
	'e-böcker',
	'klassiker',
	'översättningar',
]);

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Finland: 951, 952, 978-951, 978-952
	let isbn = ZU.cleanISBN(item.ISBN);
	return !!isbn && /^(978)?95[12]/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	// The index only matches the form stored in the record, so ask for both
	let isbn13 = ZU.toISBN13(isbn);
	let isbn10 = toISBN10(isbn13);
	let query = `bath.isbn=${isbn13}`;
	if (isbn10) query += ` or bath.isbn=${isbn10}`;
	let xmlText = await requestText(SRU_BASE + encodeURIComponent(query));
	let doc = new DOMParser().parseFromString(xmlText.normalize('NFC'), 'application/xml');
	let record = pickRecord([...doc.getElementsByTagNameNS(MARC_NS, 'record')], isbn13);
	if (!record) return;
	let contributors = prepareRecord(record);
	let field008 = record.querySelector('controlfield[tag="008"]');
	let language = field008 && field008.textContent.substr(35, 3);
	let extent = getSubfields(record, '300', 'a')[0] || '';
	// MARC.js only looks for an OCLC number in the first 035
	let oclc = getSubfields(record, '035', 'a').find(value => value.startsWith('(OCoLC)'));
	// MARC.js joins all general notes (500) into one note
	let generalNotes = getSubfields(record, '500', 'a');
	let joinedNotes = generalNotes.map(note => note.replace(/^[\s.,/:;]+|[\s.,/:;]+$/g, '')).join(' ');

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
			let key = [creator.lastName, creator.firstName].join('\t');
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
		let seenTags = new Set();
		item.tags = item.tags.filter((tag) => {
			let key = (tag.tag || tag).toLowerCase();
			if (DROPPED_TAGS.has(key) || seenTags.has(key)) return false;
			seenTags.add(key);
			return true;
		});
		let merged = item.notes.findIndex(note => note.note == joinedNotes);
		if (generalNotes.length > 1 && merged != -1) {
			item.notes.splice(merged, 1, ...generalNotes.map(note => ({ note })));
		}
		if (!item.language && /^[a-z]{3}$/.test(language)) item.language = language;
		// MARC.js takes the first number in 300 $a, which can be a count of
		// volumes ("2 nidettä") or of unnumbered pages ("[4], 269 sivua")
		let volumes = extent.match(/^\s*(\d+)\s+(?:nide|nidettä|band|vol)/i);
		let pages = extent.match(/(\d+)(?:,\s*\[\d+\])?\s*(?:sivua|s\.|sidor|sid\.|pages|p\.)/);
		if (volumes) {
			item.numberOfVolumes = volumes[1];
			delete item.numPages;
		}
		else if (pages) {
			item.numPages = pages[1];
		}
		else if (/verkkoaineisto|onlineresurs|online resource/i.test(extent)) {
			delete item.numPages;
		}
		// Melinda's class numbers (UDC, YKL, LC, NLM) aren't shelf marks
		delete item.callNumber;
		if (oclc && !item.extra) item.extra = 'OCLC: ' + oclc.substring(7);
		item.libraryCatalog = 'Melinda';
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

// One ISBN can return several records: volumes that share the ISBN of the set,
// brief records from other libraries, and e-books. Prefer a print record with
// the ISBN in 020 $a, then a Fennica (national bibliography) record, then a
// full record, then the first.
function pickRecord(records, isbn13) {
	let best;
	let bestScore = -1;
	for (let record of records) {
		let score = 0;
		if (getSubfields(record, '020', 'a').some((value) => {
			let isbn = ZU.cleanISBN(value);
			return isbn && ZU.toISBN13(isbn) == isbn13;
		})) {
			score += 8;
		}
		if (!isElectronic(record)) score += 4;
		if (isFennica(record)) score += 2;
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

// Fennica records carry the authentication code "finb" in 042
function isFennica(record) {
	return getSubfields(record, '042', 'a').includes('finb');
}

// Leader/17: minimal, partial, abbreviated, or prepublication level
function isBrief(record) {
	let leader = record.querySelector('leader');
	return !!leader && '3578K'.includes(leader.textContent.charAt(17));
}

function prepareRecord(record) {
	// Name/title entries (700 $t) are related works, not creators
	for (let field of record.querySelectorAll('datafield[tag="700"], datafield[tag="710"]')) {
		if (field.querySelector('subfield[code="t"]')) field.remove();
	}
	// Records merged from several libraries can repeat the contents note in
	// slightly different versions; MARC.js would join them into one note
	let contents = [];
	for (let field of record.querySelectorAll('datafield[tag="505"]')) {
		let start = field.textContent.replace(/\s+/g, ' ').trim().substr(0, 50);
		if (contents.includes(start)) field.remove();
		else contents.push(start);
	}
	removeTranslatedSubjects(record);
	removeFormSubjects(record);
	return addRelators(record);
}

// Drop form ($v) and chronological ($y) subdivisions and form-like $x, and
// literary form headings, which only say what kind of book it is
function removeFormSubjects(record) {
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
		if (code == 'v' || code == 'y' || (code == 'x' && FORM_SUBDIVISION.test(text(subfield)))) {
			subfield.remove();
		}
	}
}

// Melinda gives every YSO (and SLM, Kaunokki) heading in Finnish and in
// Swedish. Keep the Swedish ones for Swedish books and the Finnish ones otherwise.
function removeTranslatedSubjects(record) {
	let field008 = record.querySelector('controlfield[tag="008"]');
	let preferred = field008 && field008.textContent.substr(35, 3) == 'swe' ? 'swe' : 'fin';
	let fields = [...record.querySelectorAll('datafield[tag^="6"]')];
	let getLanguage = (field) => {
		let source = field.querySelector('subfield[code="2"]');
		source = source ? source.textContent.trim() : '';
		if (/\/swe$|^(allars|bella)$/.test(source)) return 'swe';
		if (/\/fin$|^(ysa|kaunokki)$/.test(source)) return 'fin';
		return null;
	};
	let getURI = (field) => {
		let uri = field.querySelector('subfield[code="0"]');
		return uri && uri.textContent.trim();
	};
	let kept = fields.filter(field => getLanguage(field) == preferred);
	if (!kept.length) return;
	let keptURIs = new Set(kept.map(getURI).filter(Boolean));
	for (let field of fields) {
		let language = getLanguage(field);
		if (!language || language == preferred) continue;
		let uri = getURI(field);
		if (!uri || keptURIs.has(uri)) field.remove();
	}
}

// Give every 100/110/700/710 a relator code MARC.js understands, from the
// Finnish or Swedish term in $e or, for older records without terms, from the
// statement of responsibility ("suomentanut Kaarina Ripatti"). In an edited
// book without a main entry, the people coded "aut" or without a role wrote
// chapters, so drop them.
// Returns the names of everyone marked as a contributor.
function addRelators(record) {
	let statement = record.querySelector('datafield[tag="245"] > subfield[code="c"]');
	statement = statement ? statement.textContent : '';
	let segments = statement.split(/\s*;\s*/);
	let fields = [...record.querySelectorAll('datafield[tag="100"], datafield[tag="110"], datafield[tag="700"], datafield[tag="710"]')];
	let isCollection = !record.querySelector('datafield[tag="100"], datafield[tag="110"]');
	let pending = [];
	for (let field of fields) {
		let name = field.querySelector('subfield[code="a"]');
		if (!name) continue;
		let tag = field.getAttribute('tag');
		let relator = field.querySelector('subfield[code="4"]');
		let code;
		if (relator) {
			code = relator.textContent.trim();
			if (EDITOR_RELATORS.includes(code)) code = 'edt';
			else if (!KNOWN_RELATORS.includes(code)) code = 'ctb';
		}
		else {
			let terms = [...field.querySelectorAll('subfield[code="e"]')]
				.map(e => e.textContent.toLowerCase().replace(/[\s.,;:]+$/, '').trim());
			if (terms.length) {
				let codes = terms.map(term => RELATOR_TERMS[term]).filter(Boolean);
				// "kirjoittaja, toimittaja": in an edited book, an editor who
				// also wrote a chapter is an editor
				code = isCollection && tag.startsWith('7')
					? codes.find(c => c != 'aut') || codes[0]
					: codes[0];
				if (!code && tag.startsWith('7')) code = 'ctb';
			}
			else if (tag == '700') {
				let lastName = name.textContent.split(',')[0].trim();
				let segment = segments.find(s => s.includes(lastName));
				code = segment && getRelatorFromStatement(segment);
			}
			if (code) {
				relator = record.ownerDocument.createElementNS(MARC_NS, 'subfield');
				relator.setAttribute('code', '4');
				field.appendChild(relator);
			}
		}
		if (relator) relator.textContent = code;
		pending.push({ field, name, tag, code });
	}
	let hasEditor = pending.some(entry => entry.code == 'edt')
		|| EDITOR_STATEMENT.test(statement);
	let contributors = [];
	for (let { field, name, tag, code } of pending) {
		if (isCollection && hasEditor && tag == '700' && (!code || code == 'aut')) {
			field.remove();
			continue;
		}
		if (code != 'ctb') continue;
		if (tag.endsWith('10')) {
			contributors.push(name.textContent.replace(/[\s.,/:;]+$/, '').trim());
		}
		else {
			contributors.push(ZU.cleanAuthor(name.textContent, 'contributor', true).lastName);
		}
	}
	return contributors;
}

function getRelatorFromStatement(segment) {
	if (/suomen(?:tanut|taneet|nos)|\bsuom\.|kään(?:tänyt|täneet|nös)|övers/i.test(segment)) return 'trl';
	if (EDITOR_STATEMENT.test(segment)) return 'edt';
	if (/kuvit|esipuhe|johdanto|jälkisana|illustr|förord|inledning|efterord/i.test(segment)) return 'ctb';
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
			"ISBN": "9789524954648"
		},
		"items": [
			{
				"itemType": "book",
				"title": "1900-luvun saksalainen yhteiskuntateoria",
				"creators": [
					{
						"firstName": "Ilkka",
						"lastName": "Kauppinen",
						"creatorType": "editor"
					},
					{
						"firstName": "Miikka",
						"lastName": "Pyykkönen",
						"creatorType": "editor"
					},
					{
						"firstName": "Olli-Pekka",
						"lastName": "Moisio",
						"creatorType": "editor"
					}
				],
				"date": "2019",
				"ISBN": "9789524954648",
				"abstractNote": "Yhteiskuntateoriaa tarvitaan, jotta osaisimme arvioida ja tulkita, mitä ympärillämme tapahtuu, mitä tulevaisuudelta voidaan odottaa ja miten yhteiskunnalliseen todellisuuteen on mahdollista vaikuttaa. 1900-luvun saksalainen yhteiskuntateoria luotaa sitä, minkälaisin käsitteellisin välinein saksankieliset talous- ja yhteiskuntatieteilijät sekä filosofit ovat lähestyneet sosiaalista todellisuutta ja yksittäisen ihmisen paikkaa siinä. Tarkastelun kohteet vaihtelevat taloudesta totalitarismiin ja yksilön toiminnasta yhteiskunnallisiin rakenteisiin. Yhtenä kantavana teemana saksalaisessa ajattelussa on ollut pyrkimys yhdistää teoretisointi ja vallitsevien epäkohtien korjaaminen. Karl Marxin kapitalismikritiikistä Ulrich Beckin riskiyhteiskunnan analyysiin kulkee vaikuttava kaari saksalaista yhteiskuntateoriaa. Mukaan mahtuu niinkin erilaisia teoreetikoita kuin Max Weber, Joseph Schumpeter, Theodor Adorno, Hannah Arendt ja Jürgen Habermas - saksalaisen yhteiskunta-ajattelun pantheon on yhtä pitkä kuin nimekäskin",
				"language": "fin",
				"libraryCatalog": "Melinda",
				"numPages": "310",
				"place": "Helsinki",
				"publisher": "Gaudeamus",
				"attachments": [],
				"tags": [
					{
						"tag": "1900-luku"
					},
					{
						"tag": "Adorno, Theodor W"
					},
					{
						"tag": "Arendt, Hannah"
					},
					{
						"tag": "Beck, Ulrich"
					},
					{
						"tag": "Frankfurtin koulukunta"
					},
					{
						"tag": "Habermas, Jürgen"
					},
					{
						"tag": "Honneth, Axel"
					},
					{
						"tag": "Joas, Hans"
					},
					{
						"tag": "Luhmann, Niklas"
					},
					{
						"tag": "Saksa"
					},
					{
						"tag": "Schumpeter, Joseph"
					},
					{
						"tag": "Schutz, Alfred"
					},
					{
						"tag": "Simmel, Georg"
					},
					{
						"tag": "Weber, Max"
					},
					{
						"tag": "eksistentialismi"
					},
					{
						"tag": "elämismaailma"
					},
					{
						"tag": "historia"
					},
					{
						"tag": "julkisuus"
					},
					{
						"tag": "kapitalismi"
					},
					{
						"tag": "kriittinen teoria"
					},
					{
						"tag": "paradigmat"
					},
					{
						"tag": "politiikka"
					},
					{
						"tag": "rakenne (ominaisuudet)"
					},
					{
						"tag": "riskiyhteiskunta"
					},
					{
						"tag": "sosiaalinen konstruktivismi"
					},
					{
						"tag": "sosiaalinen käyttäytyminen"
					},
					{
						"tag": "sosiaalinen vuorovaikutus"
					},
					{
						"tag": "sosiaaliset suhteet"
					},
					{
						"tag": "sosiologia"
					},
					{
						"tag": "suhdetoiminta"
					},
					{
						"tag": "talousteoriat"
					},
					{
						"tag": "toiminta"
					},
					{
						"tag": "toimintateoria"
					},
					{
						"tag": "viestintä"
					},
					{
						"tag": "yhteiskunta"
					},
					{
						"tag": "yhteiskuntafilosofia"
					},
					{
						"tag": "yhteiskuntateoriat"
					}
				],
				"notes": [
					{
						"note": "Vertaisarvioitu."
					},
					{
						"note": "Lisäpainokset: 2019."
					},
					{
						"note": "Johdanto / Olli-Pekka Moisio, Ilkka Kauppinen & Miikka Pyykkönen -- 1. Modernin yhteiskuntaelämän taloudelliset ehdot -- Max Weber ja rationaalisen kapitalismin synty / Risto Heiskala -- Joseph A. Schumpeter : kapitalismi muutoksena / Petri Ruuskanen -- 2. Elämismaailma, suhteet ja yhteiskunta -- Elämismaailman rakenteita / Alfred Schütz -- johdanto Miikka Pyykkönen -- Georg Simmel : sosiaalinen ja yhteiskunta suhteina / Olli Pyyhtinen -- Hannah Arendt ja \"yhteiskunnan\" kritiikki / Ari-Elmeri Hyvönen & Mika Ojakangas -- 3. Frankfurtin koulukunta -- Yhteiskunta / Theodor W. Adorno -- johdanto Olli-Pekka Moisio -- Jürgen Habermasin yhteiskuntateoriat / Rauno Huttunen -- Axel Honneth : yhteiskunta, kritiikki, tunnustussuhteet / Arto Laitinen -- 4. Toimintaa systeemien ja epävarmuuksien asettamissa rajoissa -- Niklas Luhmann : yhteiskunta kommunikaationa / Mikko J. Virtanen -- Ulrich Beckin riskiyhteiskunta / Risto Eräsaari -- Hans Joas : yhteiskuntateorian ja toimintateorian synteesi / Erkki Kilpinen -- Lopuksi -- Yhteiskuntateoria nykymaailmassa / Ilkka Kauppinen, Miikka Pyykkönen & Olli-Pekka Moisio"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789523450097"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Värähtelevä maailma: langattoman viestinnän lyhyt historia",
				"creators": [
					{
						"firstName": "Petri",
						"lastName": "Launiainen",
						"creatorType": "author"
					}
				],
				"date": "2019",
				"ISBN": "9789523450097",
				"language": "fin",
				"libraryCatalog": "Melinda",
				"numPages": "344",
				"place": "Helsinki",
				"publisher": "Gaudeamus",
				"shortTitle": "Värähtelevä maailma",
				"attachments": [],
				"tags": [
					{
						"tag": "digitalisaatio"
					},
					{
						"tag": "historia"
					},
					{
						"tag": "langaton tekniikka"
					},
					{
						"tag": "langaton tiedonsiirto"
					},
					{
						"tag": "langaton viestintä"
					},
					{
						"tag": "lähetystekniikka"
					},
					{
						"tag": "matkapuhelinjärjestelmät"
					},
					{
						"tag": "radiotekniikka"
					},
					{
						"tag": "satelliittipaikannus"
					},
					{
						"tag": "teknologinen kehitys"
					},
					{
						"tag": "televisiotekniikka"
					},
					{
						"tag": "tiedonsiirto"
					},
					{
						"tag": "tietoliikenneverkot"
					},
					{
						"tag": "viestintätekniikka"
					},
					{
						"tag": "yhteiskunnalliset vaikutukset"
					},
					{
						"tag": "älytekniikka"
					}
				],
				"notes": [
					{
						"note": "1. Tsushiman meritaistelu -- 2. Ei tällä ole mitään käyttöä -- 3. Radio sodassa -- 4. Radion kulta-aika -- 5. Liikkuvan kuvan lumo -- 6. Taivaan valtatiet -- 7. Liikenneruuhka päiväntasaajan yllä -- 8. Räjähtävän kasvun vuodet -- 9. Amerikan raitilla -- 10. Netti taskuun -- 11. Ilmaa myytävänä -- 12. Kotoiset aallot -- 13. Kuka siellä? -- 14. Tulkoon valo"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9512639874"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Täti ja krokotiili",
				"creators": [
					{
						"firstName": "Merete",
						"lastName": "Mazzarella",
						"creatorType": "author"
					},
					{
						"firstName": "Kaarina",
						"lastName": "Sonck",
						"creatorType": "translator"
					}
				],
				"date": "1995",
				"ISBN": "9789512639878",
				"language": "fin",
				"libraryCatalog": "Melinda",
				"numPages": "280",
				"place": "Helsinki",
				"publisher": "Kirjayhtymä",
				"attachments": [],
				"tags": [
					{
						"tag": "Mazzarella, Merete"
					},
					{
						"tag": "Suomi"
					},
					{
						"tag": "elämänfilosofia"
					},
					{
						"tag": "elämänkaari"
					},
					{
						"tag": "elämäntaito"
					},
					{
						"tag": "henkilöhistoria"
					},
					{
						"tag": "keski-ikä"
					},
					{
						"tag": "kirjailijat"
					},
					{
						"tag": "kirjallisuudentutkimus"
					},
					{
						"tag": "kirjallisuus"
					},
					{
						"tag": "koti"
					},
					{
						"tag": "muistelmat"
					},
					{
						"tag": "naiset"
					},
					{
						"tag": "onni"
					},
					{
						"tag": "päiväkirjat"
					},
					{
						"tag": "sukulaiset"
					},
					{
						"tag": "suomenruotsalaiset"
					},
					{
						"tag": "suru"
					},
					{
						"tag": "yksinäisyys"
					},
					{
						"tag": "ystävyys"
					}
				],
				"notes": [
					{
						"note": "Alkuteos: Tanten och krokodilen."
					},
					{
						"note": "Lisäpainokset: 2.-4. p. 1995."
					},
					{
						"note": "Lisäpainokset: 2. p. 1995. - 3. p. 1995. - 4. p. 1995."
					},
					{
						"note": "Kaarina Ripatin myöhempi nimi Kaarina Sonck."
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789523450219"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Vihalla ja voimalla: poliittinen väkivalta Suomessa",
				"creators": [
					{
						"firstName": "Teemu",
						"lastName": "Tammikko",
						"creatorType": "author"
					}
				],
				"date": "2019",
				"ISBN": "9789523450219",
				"abstractNote": "Turun puukotukset, polttopulloiskut vastaanottokeskuksiin, vihanpurkaukset sosiaalisessa mediassa – väkivallalla ja sen uhalla yritetään vaikuttaa politiikkaan myös demokratian mallimaana pidetyssä Suomessa. Poliittinen väkivalta on monikasvoinen ja -muotoinen ilmiö: tekijät vaihtelevat yksittäisistä henkilöistä kansainvälisesti organisoituihin järjestöihin, ja se voi ilmetä niin lievinä uhkauksina kuin ihmisuhreja vaativina terrori-iskuinakin. Kokonaisuuden ja eri esiintymismuotojen hahmottaminen on välttämätöntä, jotta poliittista väkivaltaa voitaisiin ehkäistä. Vihalla ja voimalla seuraa ilmiön jälkiä selvittääkseen, millä tavoin se ilmenee nykypäivänä, ketkä sitä harjoittavat ja mitkä taustatekijät siihen vaikuttavat. Teoksessa punnitaan polttavan ajankohtaisia kysymyksiä, kuten vihapuheen kanavoitumista väkivallanteoiksi, hyvinvointivaltion rapautumisen yhteyttä ääriliikkeiden nousuun sekä median roolia kiristyvässä yhteiskunnallisessa ilmapiirissä. Onko mahdollista erotella toisistaan \"hyvä\" ja \"paha\" poliittinen väkivalta?",
				"language": "fin",
				"libraryCatalog": "Melinda",
				"numPages": "269",
				"place": "Helsinki",
				"publisher": "Gaudeamus",
				"shortTitle": "Vihalla ja voimalla",
				"attachments": [],
				"tags": [
					{
						"tag": "2010-luku"
					},
					{
						"tag": "Suomi"
					},
					{
						"tag": "edistäminen"
					},
					{
						"tag": "ideologiat"
					},
					{
						"tag": "islam"
					},
					{
						"tag": "muukalaisviha"
					},
					{
						"tag": "poliittinen kulttuuri"
					},
					{
						"tag": "poliittinen toiminta"
					},
					{
						"tag": "poliittinen väkivalta"
					},
					{
						"tag": "poliittisuus"
					},
					{
						"tag": "protestiliikkeet"
					},
					{
						"tag": "pyhä sota"
					},
					{
						"tag": "rikokset"
					},
					{
						"tag": "terrorismi"
					},
					{
						"tag": "torjunta"
					},
					{
						"tag": "turvallisuus"
					},
					{
						"tag": "turvallisuuspolitiikka"
					},
					{
						"tag": "uhat"
					},
					{
						"tag": "vastarintaliikkeet"
					},
					{
						"tag": "vihamielisyys"
					},
					{
						"tag": "väkivallan ehkäiseminen"
					},
					{
						"tag": "väkivallattomuus"
					},
					{
						"tag": "väkivalta"
					},
					{
						"tag": "ääriliikkeet"
					},
					{
						"tag": "äärioikeistolaisuus"
					}
				],
				"notes": [
					{
						"note": "Vertaisarvioitu"
					},
					{
						"note": "Johdanto -- Ääritoiminnan tasot ja toimijat -- Kirjan rakenne -- 1 Poliittinen väkivalta ja sen ilmenemismuodot -- Valta ja väkivalta -- Väkivallan poliittisuus -- Fyysinen, taloudellinen ja sosiaalinen väkivalta -- Poliittinen väkivalta tilastojen valossa -- 2 Väkivaltaisen toiminnan edellytykset -- Ideologiat ja identiteetit -- Valmius väkivaltaan -- Toveruuden merkitys -- 3 Poliittisen väkivallan käyttäjät -- Muukalaisvastaisuuden äärimuodot -- Pohjoismainen vastarintaliike -- Odinin soturit -- Vastamediat vihanlietsojina -- Protestiryhmittymät ja yksin toimivat aktivistit -- Jihadistinen ideologia ja sen toteuttajat -- Al-Qaida, Isis ja globaali jihadismi -- Järjestäytymättömät jihadistit -- Jihadistisen väkivallan tulevaisuus -- Anarkistit, antifasistit ja ympäristöaktivistit -- Koulusurmien kulttimaisuus -- 4 Yhteiskunnalliset taustatekijät -- Mahdollisuusrakenteet -- Poliittiset ja yhteiskunnalliset murrokset -- Muuttuva poliittinen kenttä -- Vaikutusvaltaiset liittolaiset -- 5 Poliittisen väkivallan vastainen toiminta -- Kyky ja halu puuttua ääriliikkeisiin -- Turvallisuusviranomaisten painopistealueet -- Ulkopoliittinen toiminta ja sota terrorismia vastaan -- Väkivaltaa ehkäisevä toiminta -- Torjuntakeinot -- Lopuksi"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9789523450721"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Johtaminen kompleksisessa maailmassa: viisautta pirullisten ongelmien kohtaamiseen",
				"creators": [
					{
						"firstName": "Pirkko",
						"lastName": "Vartiainen",
						"creatorType": "editor"
					},
					{
						"firstName": "Harri",
						"lastName": "Raisio",
						"creatorType": "editor"
					}
				],
				"date": "2020",
				"ISBN": "9789523450721",
				"abstractNote": "Ennakoimattomuus, suuret kokonaisuudet ja pirulliset ongelmat haastavat nykyjohtajat. Elämme kompleksisessa maailmassa, jossa asiat ja ilmiöt kietoutuvat ja vaikuttavat toisiinsa odottamattomin tavoin. Organisaatioissa kohdataan yhä useammin yllättäviä tilanteita, syiden ja seurausten välillä ei näy selvää jatkumoa ja toisinaan asioita tuntuu vain tapahtuvan. Tätä kuilua suunnittelun ja tapahtumisen välillä pyritään kaventamaan kompleksisuusajattelulla. Johtaminen kompleksisessa maailmassa sukeltaa kompleksisuusajattelun teoreettiseen perustaan ja tarjoaa suomalaiseen empiiriseen aineistoon tukeutuvia käytännön esimerkkejä sen soveltamisesta. Voiko työelämän kompleksisuutta hallita, vai pitäisikö siihen vain sopeutua? Kuinka kompleksisuusajattelua tulisi opettaa? Miten sosiaalinen media vaikuttaa johtamiseen? Teoksessa ääneen pääsevät myös tunnetut johtajat, jotka kertovat omia kokemuksiaan johtamisesta kaaoksen reunalla",
				"language": "fin",
				"libraryCatalog": "Melinda",
				"numPages": "334",
				"place": "Helsinki",
				"publisher": "Gaudeamus",
				"shortTitle": "Johtaminen kompleksisessa maailmassa",
				"attachments": [],
				"tags": [
					{
						"tag": "esihenkilöt"
					},
					{
						"tag": "esihenkilötyö"
					},
					{
						"tag": "johtajat"
					},
					{
						"tag": "johtajuus"
					},
					{
						"tag": "johtaminen"
					},
					{
						"tag": "kompleksisuus"
					},
					{
						"tag": "ongelmanratkaisu"
					},
					{
						"tag": "organisaatiot"
					},
					{
						"tag": "toimintaympäristö"
					},
					{
						"tag": "yritykset"
					}
				],
				"notes": [
					{
						"note": "Artikkelien kirjoittajat: Heli Ahonen ja 26 muuta."
					},
					{
						"note": "Vertaisarvioitu."
					},
					{
						"note": "Toimittajat myös kirjoittajia."
					},
					{
						"note": "Lisäpainokset: 2. painos 2020."
					},
					{
						"note": "Kompleksisuusajattelu - ymmärtämistä edistävä uusi lähestymistapa vai vanhaa viiniä uudessa pullossa? / Alisa Puustinen & Harri Jalonen -- Pirullisia ongelmia ja pirullisia pelejä – kuka pelaa ja millaista peliä? / Niklas Lundström & Antti Mäenpää -- Johtaminen ja kompleksisuus – kolmijaosta kokonaisvaikutukseen / Mikko Luoma & Juha Lindell -- Jännitteitä ja yhteiskehittelyä – kompleksisuus asiantuntijayhteisöjen johtamisen arjessa / Annastiina Mäki -- Kompleksisuusjohtajuus organisaation adaptiivisuuden mahdollistajana – tutkimuskohteena Opetushallitus / Harri Raisio, Alisa Puustinen & Pirkko Vartiainen -- Sitä saa, mitä tilaa? Kompleksisuuden kohtaaminen ja performatiivinen johtajuus sosiaalisessa mediassa / Harri Jalonen, Sanna Ketonen-Oksi, Jatta Pitkänen & Hanna Lehtimäki -- Kompleksisuuden opetus suomalaisissa korkeakouluissa / Mikko Luoma, Heidi Ahokallio-Leppälä & Pirkko Vartiainen -- Dialogi ja deliberaatio kompleksisuuden kimpussa / Mikko Rask & Lari Karreinen -- Antisipaatio – tulevaisuuden ja kompleksisuuden tuore liitto / Hanna-Kaisa Pernaa & Aleksi Neuvonen -- Henkilöstöjohtamisen dilemmat kompleksisessa organisaatiossa – esimerkkinä maakunta- ja sote-uudistus / Terttu Pakarinen & Seija Ollila -- Havahdu oppimaan alati kehkeytyvää – oppimisesta kompleksisessa työelämässä / Heli Ahonen, Liisa Virolainen & Susanna Gardemeister -- Koulutuksen kehittäminen kompleksisuuslasien läpi katsottuna / Olli-Pekka Heinonen -- Nokiasta Sitraan – kompleksisuus edellyttää uudenlaista johtajuutta / Mikko Kosonen -- Johtajana kaaoksen reunalla ravintola-alalla / Sari Saari -- Yhteistä näkyä vai omia polkuja – resonoiva johtaja kohtaa, osallistaa ja innostaa / Tero Kuorikoski -- Kompleksisuus yhteisvaikutuksena – havaintoja matkastani katastrofeista kompleksisuuteen / Tom Hanén -- Oppeja kompleksisuuskuilun kaventamiseen / Harri Raisio & Pirkko Vartiainen"
					}
				],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
