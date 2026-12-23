{
	"translatorID": "7bd82b70-1ed7-4aaf-bea2-bcbe6429a3ee",
	"label": "National Library of Norway",
	"creator": "Dan Michael O. Heggø and Sebastian Karcher",
	"target": "^https?://(www\\.)?nb\\.no/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 98,
	"inRepository": true,
	"translatorType": 12,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-14 22:02:39"
}

/*
	***** BEGIN LICENSE BLOCK *****

	National Library of Norway Translator
	Copyright © 2016 Dan Michael O. Heggø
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

// Both halves use the National Library's own Alma catalogue (MARCXML over SRU).
// The nb.no item API tells us which catalogue record a page belongs to.
const SRU_URL = 'https://bibsys.alma.exlibrisgroup.com/view/sru/47BIBSYS_NB'
	+ '?version=1.2&operation=searchRetrieve&recordSchema=marcxml&query=';
const API_URL = 'https://api.nb.no/catalog/v1';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';

// New UI: /items/<URN or ID>; old UI: /nbsok/nb/<ID>
const ITEM_RE = /nb\.no\/(?:items|nbsok\/nb)\/([^#?;/]+)/;

function detectWeb(doc, url) {
	if (ITEM_RE.test(url)) {
		return 'book';
	}
	if (url.includes('/search?')) {
		if (getSearchResults(doc, true)) {
			return 'multiple';
		}
		// Results are loaded dynamically, and the page can switch between
		// search and item views without a reload
		Z.monitorDOMChanges(doc.body);
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	let items = {};
	let found = false;
	for (let link of doc.querySelectorAll('a[href*="/items/"]')) {
		let href = link.href;
		// The grid and list views put the title in different elements
		let title = ZU.trimInternal(
			(link.querySelector('.title') || link.querySelector('dd') || {}).textContent || ''
		);
		if (!ITEM_RE.test(href) || !title) continue;
		if (checkOnly) return true;
		found = true;
		items[href] = title;
	}
	return found ? items : false;
}

async function doWeb(doc, url) {
	if (detectWeb(doc, url) == 'multiple') {
		let items = await Zotero.selectItems(getSearchResults(doc, false));
		if (!items) return;
		for (let url of Object.keys(items)) {
			await scrape(url);
		}
	}
	else {
		await scrape(url);
	}
}

async function scrape(url) {
	let id = decodeURIComponent(url.match(ITEM_RE)[1]);
	let json = await requestJSON(`${API_URL}/items/${encodeURIComponent(id)}`);
	let metadata = json.metadata || {};
	let recordInfo = metadata.recordInfo || {};
	let urn = metadata.identifiers && metadata.identifiers.urn;
	let itemURL = urn ? 'https://urn.nb.no/' + urn : url.replace(/[?#].*/, '');

	// Books, maps, sound recordings etc. are catalogued in Alma. Newspapers,
	// broadcasts, pictures and manuscripts come from other systems.
	let record;
	if (recordInfo.identifierSource == 'nb.bibsys.no' && recordInfo.identifier) {
		record = (await fetchRecords('alma.mms_id=' + encodeURIComponent(recordInfo.identifier)))[0];
	}
	// Issues of periodicals are linked to the record for the whole periodical,
	// which lacks the issue number
	if (record && getLeader(record).charAt(7) != 's') {
		await translateRecord(record, (item) => {
			item.url = itemURL;
		});
	}
	else {
		await translateMODS(json, itemURL);
	}
}

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Norway: 978-82, or an ISBN-10 starting with 82
	let isbn = ZU.cleanISBN(item.ISBN);
	return /^(978)?82/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	let isbn13 = ZU.toISBN13(isbn);
	// The ISBN index also matches ISBNs of related editions, so keep the
	// record that has the ISBN in its own 020
	let record = (await fetchRecords('alma.isbn=' + isbn)).find(
		record => getFields(record, '020').some(
			field => getSubfields(field, 'a').some(a => ZU.cleanISBN(a) && ZU.toISBN13(ZU.cleanISBN(a)) == isbn13)
		)
	);
	if (record) {
		await translateRecord(record);
	}
}

async function fetchRecords(query) {
	let text = await requestText(SRU_URL + query);
	let xml = new DOMParser().parseFromString(text, 'application/xml');
	return Array.from(xml.getElementsByTagNameNS(MARC_NS, 'record'));
}

function getLeader(record) {
	let leader = record.getElementsByTagNameNS(MARC_NS, 'leader')[0];
	return leader ? leader.textContent : '';
}

function getControlField(record, tag) {
	for (let field of record.getElementsByTagNameNS(MARC_NS, 'controlfield')) {
		if (field.getAttribute('tag') == tag) return field.textContent;
	}
	return '';
}

function getFields(record, tag) {
	return Array.from(record.getElementsByTagNameNS(MARC_NS, 'datafield'))
		.filter(field => field.getAttribute('tag') == tag);
}

function getSubfields(field, code) {
	return Array.from(field.getElementsByTagNameNS(MARC_NS, 'subfield'))
		.filter(subfield => subfield.getAttribute('code') == code)
		.map(subfield => subfield.textContent);
}

const LEADER_TYPES = {
	g: 'film',
	i: 'audioRecording',
	j: 'audioRecording',
	e: 'map',
	f: 'map',
	k: 'artwork',
};

async function translateRecord(record, callback) {
	prepareRecord(record);
	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	translator.setString(new XMLSerializer().serializeToString(record));
	translator.setHandler('itemDone', (_obj, item) => {
		// Records for e.g. single tracks or films link to the album or
		// series in 773, which makes MARC think they're articles
		let leaderType = LEADER_TYPES[getLeader(record).charAt(6)];
		if (leaderType) {
			item.itemType = leaderType;
		}
		if (item.itemType == 'audioRecording' || item.itemType == 'film') {
			// "1 lydfil", "1 DVD", etc.
			delete item.numPages;
		}

		fixCreators(item, record);
		fixTags(item, record);

		// MARC joins several publishers with a space
		for (let field of getFields(record, '260').concat(getFields(record, '264'))) {
			let publishers = getSubfields(field, 'b');
			if (publishers.length > 1 && item.publisher == marcClean(publishers.join(' '))) {
				item.publisher = publishers.map(cleanValue).join('; ');
			}
		}

		if (!item.language) {
			let language = getControlField(record, '008').substring(35, 38);
			if (/^[a-z]{3}$/.test(language)) {
				item.language = language;
			}
		}
		// 080/082 hold class numbers shared by many books, not shelf marks
		delete item.callNumber;
		if (callback) callback(item);
		// MARC.js puts the material designation from 245 $h ("Texto impreso") in medium
		if (item.itemType == 'book') delete item.medium;
		if (item.edition && isFirstEdition(item.edition)) delete item.edition;
		item.complete();
	});
	await translator.translate();
}

// Literary form headings (NTSF genres, "norsk skjønnlitteratur", LCSH). On
// their own they only label the book as fiction, poetry, etc.; the book is
// about the literature if it has a criticism heading or subdivision.
const FORM_HEADING = new RegExp(
	'^((\\S+ )?skjønnlitteratur(/.+)?|romaner|dikt|lyrikk|noveller|skuespill|krim|thrillere|spenning|feelgood|fantasy'
	+ '|eventyr|sagn|fabler|tegneserier|bildebøker|antologier|antologiar|\\S*fortellinger|\\S*romaner'
	+ '|(\\S+ )?(fiction|poetry|drama|literature|prose literature|essays|short stories)(, .+)?( \\(.+\\))?|novel|fiction)$',
	'i'
);

// Biography form headings
const BIOGRAPHY_HEADING = /^(selv)?biografier$/i;

// Headings and subdivisions that show a book is about literature
const CRITICISM = /^(litteraturhistorie|litteraturkritikk|litteraturvitenskap|litteraturanalyse|historie og kritikk|History and criticism|Themes, motives|Technique|Criticism, interpretation, etc)$/i;

// Form-like $x subdivisions that only say what kind of book it is
const FORM_SUBDIVISION = /^((selv)?biografier|antologier|antologiar|oversettelser.*|Biography|Fiction|Juvenile fiction|Juvenile literature|Periodicals|Specimens|Translations into .+)$/i;

// Drop chapter authors from edited volumes (see getRole), and form ($v),
// chronological ($y, 648) subdivisions, form-like $x, biography and literary
// form headings from the subjects. Uncontrolled keywords (653) stay.
function prepareRecord(record) {
	let hasMainEntry = ['100', '110', '111', '130'].some(tag => getFields(record, tag).length);
	let people = getFields(record, '700').filter(field => !getSubfields(field, 't').length);
	if (!hasMainEntry && people.some(field => getRole(field) == 'editor')) {
		for (let field of people) {
			let role = getRole(field);
			if (!role || role == 'author') field.remove();
		}
	}

	let text = value => value.replace(/[\s.]+$/, '').trim();
	let subjects = Array.from(record.getElementsByTagNameNS(MARC_NS, 'datafield'))
		.filter(field => field.getAttribute('tag').startsWith('6') && field.getAttribute('tag') != '653');
	let isCriticism = subjects.some(field => getSubfields(field, 'a').concat(getSubfields(field, 'x'))
		.some(value => CRITICISM.test(text(value))));
	for (let field of subjects) {
		let tag = field.getAttribute('tag');
		let heading = text(getSubfields(field, 'a')[0] || '');
		if (tag == '648'
				|| tag == '655' && (FORM_HEADING.test(heading) || BIOGRAPHY_HEADING.test(heading))
				|| tag == '650' && !isCriticism && FORM_HEADING.test(heading)) {
			field.remove();
			continue;
		}
		for (let subfield of Array.from(field.getElementsByTagNameNS(MARC_NS, 'subfield'))) {
			let code = subfield.getAttribute('code');
			if (code == 'v' || code == 'y' || code == 'x' && FORM_SUBDIVISION.test(text(subfield.textContent))) {
				subfield.remove();
			}
		}
	}
}

// 'editor', 'author', '' for no role, or 'other'. Editors of a collection are
// sometimes also coded as authors.
function getRole(field) {
	let relators = getSubfields(field, '4').map(relator => relator.trim());
	let terms = getSubfields(field, 'e').map(term => term.toLowerCase().replace(/[\s.,;:]+$/, ''));
	let roles = terms.map(term => RELATOR_TERMS[term]).concat(relators.map(relator => ({ aut: 'author', edt: 'editor' })[relator]));
	if (roles.includes('editor')) return 'editor';
	if (!relators.length && !terms.length) return '';
	return roles.every(role => role == 'author') ? 'author' : 'other';
}

// Relator codes MARC understands. It makes everyone else (narrators,
// illustrators, etc.) an author or editor.
const MARC_RELATORS = new Set(['act', 'asn', 'aut', 'cmp', 'cre', 'ctb', 'drt', 'edt', 'pbl', 'prf', 'pro', 'pub', 'trl']);

// Norwegian relator terms in $e
const RELATOR_TERMS = {
	forfatter: 'author',
	red: 'editor',
	redaktør: 'editor',
	oversetter: 'translator',
	overs: 'translator',
	komponist: 'composer',
	regissør: 'director',
	regi: 'director',
	produsent: 'producer',
	utøver: 'performer',
};

// Creator types that are only valid for some item types
const ROLE_ITEM_TYPES = {
	composer: ['audioRecording'],
	director: ['film'],
	producer: ['film'],
	performer: ['audioRecording'],
};

function fixCreators(item, record) {
	let nameKey = (lastName, firstName) => [lastName, firstName || ''].join('\t').toLowerCase();
	let named = new Set();
	let titleOnly = new Set();
	let roles = {};
	for (let tag of ['100', '110', '700', '710']) {
		for (let field of getFields(record, tag)) {
			let name = getSubfields(field, 'a')[0];
			if (!name) continue;
			let key;
			if (tag.endsWith('10')) {
				key = nameKey(cleanValue(name));
			}
			else {
				let creator = ZU.cleanAuthor(name, 'author', true);
				key = nameKey(creator.lastName, creator.firstName);
			}
			// Name/title entries (e.g. "Translation of: <author>. <title>")
			// refer to other works, not to people who worked on this one
			if (getSubfields(field, 't').length) {
				titleOnly.add(key);
				continue;
			}
			named.add(key);
			let relators = getSubfields(field, '4');
			let terms = getSubfields(field, 'e').map(term => term.toLowerCase().replace(/[\s.,;:]+$/, ''));
			let role = terms.map(term => RELATOR_TERMS[term]).find(Boolean);
			if (role) {
				roles[key] = role;
			}
			else if (relators.length ? !relators.some(relator => MARC_RELATORS.has(relator)) : terms.length) {
				roles[key] = 'contributor';
			}
		}
	}

	// Names can also appear several times (e.g. 100 and 800)
	let seen = new Set();
	item.creators = item.creators.filter((creator) => {
		let key = nameKey(creator.lastName, creator.firstName);
		if (seen.has(key) || titleOnly.has(key) && !named.has(key)) return false;
		seen.add(key);
		let role = roles[key];
		if (role == 'performer' && item.itemType == 'film') {
			role = 'castMember';
		}
		else if (ROLE_ITEM_TYPES[role] && !ROLE_ITEM_TYPES[role].includes(item.itemType)) {
			role = 'contributor';
		}
		if (role) {
			creator.creatorType = role;
		}
		return true;
	});
}

function fixTags(item, record) {
	// NB puts all uncontrolled keywords in one 653, which MARC joins into one tag
	for (let field of getFields(record, '653')) {
		let keywords = getSubfields(field, 'a').map(cleanValue).filter(Boolean);
		if (keywords.length < 2) continue;
		let joined = marcClean(keywords.join(' '));
		item.tags = item.tags.filter(tag => (tag.tag || tag) != joined);
		item.tags.push(...keywords);
	}
	// The same subject often comes from several vocabularies
	let seen = new Set();
	item.tags = item.tags.filter((tag) => {
		let key = (tag.tag || tag).toLowerCase();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

// Same as clean() in MARC.js, to recognise values it has produced
function marcClean(value) {
	value = value.replace(/^[\s.,/:;]+|[\s.,/:;]+$/g, '').replace(/ +/g, ' ');
	return /^\[.*\]$|^\(.*\)$/.test(value) ? value.slice(1, -1) : value;
}

function cleanValue(value) {
	return ZU.trimInternal(value).replace(/^[\s.,/:;]+|[\s,/:;]+$/g, '');
}

// Fallback for material that isn't in Alma
async function translateMODS(json, itemURL) {
	let metadata = json.metadata || {};
	let mods = await requestText(`${API_URL}/metadata/${encodeURIComponent(json.id)}/mods`);
	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('0e2235e7-babf-413c-9acf-f27cce5f059c'); // MODS
	translator.setString(mods);
	translator.setHandler('itemDone', (_obj, item) => {
		for (let key of Object.keys(item)) {
			if (typeof item[key] == 'string') {
				item[key] = item[key].replace(/^\[|\]$/g, '');
			}
		}
		let note = item.notes.map(note => note.note)
			.join('.\n')
			.replace(/<\/?p>/g, '')
			.replace(/&nbsp;/g, ' ')
			.replace(/ +/g, ' ');
		item.notes = note ? [{ note }] : [];
		item.date = ZU.strToISO(item.date);
		delete item.archiveLocation;
		delete item.callNumber;
		delete item.accessDate;
		item.tags = [];

		let extent = metadata.physicalDescription && metadata.physicalDescription.extent;
		if (extent) {
			let pages = extractNumPages(extent);
			if (pages) item.numPages = pages;
		}
		if (metadata.series && metadata.series.length) {
			item.series = metadata.series[0];
		}
		item.url = itemURL;
		// MARC.js puts the material designation from 245 $h ("Texto impreso") in medium
		if (item.itemType == 'book') delete item.medium;
		if (item.edition && isFirstEdition(item.edition)) delete item.edition;
		item.complete();
	});
	await translator.translate();
}

function extractNumPages(str) {
	// Borrowed from Library Catalog (PICA). See #756
	// f., p., and S. are "pages" in various languages
	let numPagesRE = /\[?\b([ivxlcdm\d]+(?:[ ,-]+[ivxlcdm\d]+)*(?:[ ,-]*[,-])?)(?: *\])?\s+[fps]\b/ig;
	let numPages = [];
	let m;
	while ((m = numPagesRE.exec(str))) {
		numPages.push(m[1].trim().replace(/[ ,-]+/g, '+').toLowerCase());
	}
	return numPages.join('; ');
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
		"type": "web",
		"url": "https://www.nb.no/items/URN:NBN:no-nb_digibok_2013022624011",
		"items": [
			{
				"itemType": "book",
				"title": "Memoirs of Lewis Holberg",
				"creators": [
					{
						"firstName": "Ludvig",
						"lastName": "Holberg",
						"creatorType": "author"
					}
				],
				"date": "1827",
				"language": "eng",
				"libraryCatalog": "National Library of Norway",
				"numPages": "289",
				"place": "London",
				"publisher": "Hunt and Clarke",
				"series": "Autobiography : a collection of the most instructive and amusing lives ever published",
				"seriesNumber": "vol. 12",
				"url": "https://urn.nb.no/URN:NBN:no-nb_digibok_2013022624011",
				"attachments": [],
				"tags": [
					{
						"tag": "Holberg, Ludvig"
					}
				],
				"notes": [
					{
						"note": "Formatangivelse etter Ehrenchron-Müller, b. 10, s. 125"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.nb.no/items/URN:NBN:no-nb_digibok_2008030304011",
		"items": [
			{
				"itemType": "book",
				"title": "Mat frå gard og grend: om mat og matkultur i Lesja og Gudbrandsdalen gjennom 100år",
				"creators": [
					{
						"firstName": "Bjørg",
						"lastName": "Nordset",
						"creatorType": "editor"
					},
					{
						"lastName": "Lesja bondekvinnelag",
						"creatorType": "editor",
						"fieldMode": 1
					}
				],
				"date": "1995",
				"ISBN": "9788291375052",
				"language": "nob",
				"libraryCatalog": "National Library of Norway",
				"numPages": "176",
				"place": "Lesja",
				"publisher": "Snøhetta forl.; Bondekvinnelaget",
				"shortTitle": "Mat frå gard og grend",
				"url": "https://urn.nb.no/URN:NBN:no-nb_digibok_2008030304011",
				"attachments": [],
				"tags": [
					{
						"tag": "Foods"
					},
					{
						"tag": "Gudbrandsdalen"
					},
					{
						"tag": "History"
					},
					{
						"tag": "Kokebøker"
					},
					{
						"tag": "Lesja"
					},
					{
						"tag": "Mattradisjoner"
					},
					{
						"tag": "Merkedager"
					},
					{
						"tag": "Preservation"
					},
					{
						"tag": "Religiøse fester"
					},
					{
						"tag": "baking"
					},
					{
						"tag": "barsel"
					},
					{
						"tag": "begravelser"
					},
					{
						"tag": "blodmat"
					},
					{
						"tag": "bryllup"
					},
					{
						"tag": "brød"
					},
					{
						"tag": "desserter"
					},
					{
						"tag": "fisk"
					},
					{
						"tag": "flatbrød"
					},
					{
						"tag": "graut"
					},
					{
						"tag": "gravøl"
					},
					{
						"tag": "grøt"
					},
					{
						"tag": "høytider"
					},
					{
						"tag": "innmat"
					},
					{
						"tag": "julebakst"
					},
					{
						"tag": "julemat"
					},
					{
						"tag": "kinning"
					},
					{
						"tag": "korn"
					},
					{
						"tag": "lefser"
					},
					{
						"tag": "matlaging"
					},
					{
						"tag": "melkemat"
					},
					{
						"tag": "norge"
					},
					{
						"tag": "oppskrifter"
					},
					{
						"tag": "sending"
					},
					{
						"tag": "setermat"
					},
					{
						"tag": "slakting"
					},
					{
						"tag": "stomp"
					},
					{
						"tag": "takkebakst"
					},
					{
						"tag": "tradisjoner"
					},
					{
						"tag": "tradisjonsmat"
					},
					{
						"tag": "tresking"
					},
					{
						"tag": "vilt"
					},
					{
						"tag": "ysting"
					}
				],
				"notes": [
					{
						"note": "Opplagshistorikk: 2. oppl. 1995; 3. oppl. 2001"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9788215053059"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Fortellinger om bærekraftig utvikling: perspektiver for norskfaget",
				"creators": [
					{
						"firstName": "Marcus",
						"lastName": "Axelsson",
						"creatorType": "editor"
					},
					{
						"firstName": "Barbro Bredesen",
						"lastName": "Opset",
						"creatorType": "editor"
					}
				],
				"date": "2021",
				"ISBN": "9788215053059",
				"abstractNote": "I denne boken utforsker litteraturforskere, språkforskere og norskdidaktikere bærekraftig utvikling, som er et av de gjennomgående temaene i læreplanene i Kunnskapsløftet 2020. Med bidrag fra forskere, undervisere og lærere på forskjellige nivåer innen lærerutdanningene, gir boken både overordnede perspektiver og et mangfold av eksempler på hvordan man gjennom analysearbeid kan finne frem til og ta i bruk skjønnlitterære tekster i arbeidet med bærekraftig utvikling. Målet med boken er å løfte frem perspektiver som er interessevekkende og inspirerende i sammenheng med undervisning på alle skolens trinn, for forskere innen litteraturvitenskap og lærerutdanningene, lærerstudenter og studenter innen litteraturvitenskap, og ikke minst for praktiserende lærere og andre som er interessert i bærekraftig utvikling. Antologien gjør nedslag i samtidslitteratur, litteraturhistoriske tekster, barne- og ungdomslitteratur, filosofiske tekster og sakprosa. Noen av kapitlene vektlegger overgripende teoretiske refleksjoner, andre viser eksempler gjennom en tekstnær analytisk innstilling, og andre løfter frem konkrete didaktiske spørsmål",
				"language": "nob",
				"libraryCatalog": "National Library of Norway",
				"numPages": "192",
				"place": "Oslo",
				"publisher": "Universitetsforlaget",
				"shortTitle": "Fortellinger om bærekraftig utvikling",
				"attachments": [],
				"tags": [
					{
						"tag": "Berekraftig utvikling"
					},
					{
						"tag": "Bærekraftig utvikling"
					},
					{
						"tag": "Humanøkologi"
					},
					{
						"tag": "Norsk språk"
					},
					{
						"tag": "Undervisning"
					},
					{
						"tag": "Utdanning"
					},
					{
						"tag": "grunnskoleutdanning"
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
			"ISBN": "9788252196177"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Det andre namnet: roman",
				"creators": [
					{
						"firstName": "Jon",
						"lastName": "Fosse",
						"creatorType": "author"
					}
				],
				"date": "2019",
				"ISBN": "9788252196177",
				"abstractNote": "Første bok i storverk frå Jon Fosse. Kunstmålaren Asle bur åleine på Dylgja nord for Bjørgvin. Han har stort sett berre kontakt med grannen Åsleik, ungkar og fiskarbonde. I Bjørgvin bur ein annan Asle, også han er kunstmålar. Dei to Aslane er venner og på eit vis dobbeltgjengarar, to versjonar av det same livet. Medan eg-forteljaren førebur juleutstilling på Galleri Beyer i Bjørgvin, finn han vennen Asle liggjande i snøen. Han har kollapsa av alkoholmisbruk og blir lagd inn på sjukehus. Asle uroar seg for vennen som er innlagd, han tek seg av hunden hans og køyrer fram og tilbake til Bjørgvin på snølagde vegar. Det er adventstid. Kvart år reiser Åsleik med sjarken for å feire jul med søstera si. Asle blir alltid invitert med, men takkar alltid nei. Denne jula vil Asle for første gong bli med på julefeiring hos søstera. Livet til dei to Aslane blir fortalt både gjennom tilbakeblikk og gjennom ei notidshistorie. I dette første bandet av Septologien handlar tilbakeblikka om barndommen. Det handlar om Asle og søstera, fjorden og alle farar, men også om ein nabogut som blei borte på sjøen. «Septologien» er ei suggererande og storslått forteljing om kva kunst er, om Gud, alkoholisme, vennskap og tida som går. Det handlar om døden, men også om kva det vil seie å vere i livet, om varmen frå ein hund, gleda ved bilkøyring i snø og kor godt det kan smake med egg og flesk",
				"language": "nno",
				"libraryCatalog": "National Library of Norway",
				"numPages": "513",
				"place": "Oslo",
				"publisher": "Samlaget",
				"series": "Septologien",
				"seriesNumber": "1-2",
				"shortTitle": "Det andre namnet",
				"attachments": [],
				"tags": [
					{
						"tag": "Alkoholmisbruk"
					},
					{
						"tag": "Hordaland"
					},
					{
						"tag": "Kunstnarar"
					},
					{
						"tag": "Kunstnere"
					},
					{
						"tag": "norsk skjønnlitteratur"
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
			"ISBN": "8252128505"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Ut fjorden: ein antologi frå Møre og Romsdal forfattarlag",
				"creators": [
					{
						"firstName": "Astor",
						"lastName": "Furseth",
						"creatorType": "editor"
					},
					{
						"firstName": "Ivar",
						"lastName": "Grimstad",
						"creatorType": "editor"
					},
					{
						"firstName": "Ellinor",
						"lastName": "Lervik",
						"creatorType": "editor"
					},
					{
						"firstName": "Kåre B.",
						"lastName": "Huse",
						"creatorType": "contributor"
					},
					{
						"firstName": "Paul",
						"lastName": "Gåsøy",
						"creatorType": "contributor"
					},
					{
						"firstName": "Astri Eidseth",
						"lastName": "Rygh",
						"creatorType": "contributor"
					}
				],
				"date": "1986",
				"ISBN": "9788252128505",
				"language": "nno",
				"libraryCatalog": "National Library of Norway",
				"numPages": "103",
				"place": "Oslo",
				"publisher": "Samlaget",
				"shortTitle": "Ut fjorden",
				"attachments": [],
				"tags": [
					{
						"tag": "antologiar"
					},
					{
						"tag": "skjønnlitteratur"
					},
					{
						"tag": "skjønnlitteratur/voksen"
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
			"ISBN": "9788205624061"
		},
		"items": [
			{
				"itemType": "audioRecording",
				"title": "Antikvitetsjegeren og mordet på slottet",
				"creators": [
					{
						"firstName": "C. L.",
						"lastName": "Miller",
						"creatorType": "author"
					},
					{
						"firstName": "Einar",
						"lastName": "Blomgren",
						"creatorType": "translator"
					},
					{
						"firstName": "Turid",
						"lastName": "Gunnes",
						"creatorType": "contributor"
					}
				],
				"date": "2026",
				"ISBN": "9788205624061",
				"label": "Gyldendal",
				"language": "nob",
				"libraryCatalog": "National Library of Norway",
				"place": "Oslo",
				"attachments": [],
				"tags": [
					{
						"tag": "Antikviteter"
					},
					{
						"tag": "England"
					}
				],
				"notes": [
					{
						"note": "En skatt verdt å drepe for? Da Freya Lockwood og tante Carole reiser til et avsidesliggende slott i det skotske høylandet for å spore opp stjålet kunst, regner de med å møte løgner, bedrag og skjulte skatter. Det de ikke forventer, er at en av deres egne skal bli borte. Bella, venninnen til Freya, forsvinner plutselig sporløst blant snødekte fjell, mørke skoger og gamle ruiner. Ingen vet hvor hun er. Ingen vet om hun fortsatt er i live. Da en skotsk lord kort tid senere blir funnet myrdet, tar saken en enda mørkere vending. Et sensasjonelt funn av flere hundre år gammelt sølvtøy knyttes til drapet, og Bella blir utpekt som hovedmistenkt. Men Freya nekter å tro at venninnen er skyldig. Mens en snøstorm kutter slottet av fra omverdenen, avdekker Freya og tante Carole et nett av hemmeligheter, grådighet og svik som strekker seg langt tilbake i tid. Noen er villige til å drepe for det som skjuler seg i slottets fortid – og de er ikke ferdige ennå. Nå haster det å finne Bella før den virkelige morderen slår til igjen Innførsel i Nasjonalbibliografien: ELYD"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9788205617568"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Aleksander den store",
				"creators": [
					{
						"firstName": "Flavius",
						"lastName": "Arrianus",
						"creatorType": "author"
					},
					{
						"firstName": "Bente",
						"lastName": "Lassen",
						"creatorType": "translator"
					}
				],
				"date": "2026",
				"ISBN": "9788205617568",
				"abstractNote": "Aleksander den store er den norske tittelen på et av de viktigste antikke verkene om den sagnomsuste herskeren, hvis død 323 f.Kr. markerer overgangen til en ny æra: hellenismen. Da Alexander den store døde i en alder av trettito år, hadde han underlagt seg så å si hele den kjente verden. Så ble han da også det store forbildet for herskere som Julius Caesar og Augustus i tiden som fulgte. Det fantes allerede flere verk om Aleksander den store da den stoiske filosofen og forfatteren Arrian (ca. 86-160 e.Kr.) skrev sin versjon, som er én av Aleksander-biografiene som er bevart i sin helhet. Mens andre utbroderer legendariske aspekter, fokuserer Arrian på herskerens militære karriere i en stil og tone som for mange har fått hans verk til å framstå som både historisk korrekt og sympatisk innstilt til hovedpersonen. Verket representerer verket en unik kilde til en av de mest fascinerende skikkelsene fra den gresk-romerske antikken",
				"language": "nob",
				"libraryCatalog": "National Library of Norway",
				"numPages": "309",
				"place": "Oslo",
				"publisher": "Gyldendal",
				"series": "Kanon : antikkens litteratur på norsk",
				"attachments": [],
				"tags": [
					{
						"tag": "Aleksander"
					}
				],
				"notes": [
					{
						"note": "Skrevet av Arrianos i 160- årene etter Kristus"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.nb.no/search?q=fosse%20septologien",
		"defer": true,
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.nb.no/items/0001630fa7bff72d8e52da8e45c3aa34",
		"detectedItemType": "book",
		"items": [
			{
				"itemType": "film",
				"title": "Dataspor",
				"creators": [
					{
						"lastName": "Malte",
						"creatorType": "castMember"
					},
					{
						"lastName": "Martin",
						"creatorType": "castMember"
					},
					{
						"lastName": "Bengtsson",
						"creatorType": "castMember"
					},
					{
						"lastName": "Ankan",
						"creatorType": "castMember"
					},
					{
						"lastName": "Måsen",
						"creatorType": "castMember"
					},
					{
						"firstName": "Sten",
						"lastName": "Hårdbåge",
						"creatorType": "producer"
					},
					{
						"lastName": "Malte X (musikkgruppe)",
						"creatorType": "castMember",
						"fieldMode": 1
					}
				],
				"date": "2002",
				"language": "swe",
				"libraryCatalog": "National Library of Norway",
				"url": "https://www.nb.no/items/0001630fa7bff72d8e52da8e45c3aa34",
				"videoRecordingFormat": "videoopptak",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.nb.no/items/URN:NBN:no-nb_digavis_salten_null_null_19521105_43_45_1",
		"detectedItemType": "book",
		"items": [
			{
				"itemType": "document",
				"title": "Salten 1952.11.05",
				"creators": [],
				"date": "1952-11-05",
				"language": "nob",
				"libraryCatalog": "National Library of Norway",
				"place": "Norge;Nordland;;Fauske;;;;",
				"url": "https://urn.nb.no/URN:NBN:no-nb_digavis_salten_null_null_19521105_43_45_1",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
