{
	"translatorID": "d2bc9802-0d13-403d-b327-757b14185245",
	"label": "National Library of Israel ISBN",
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


// The NLI catalog's Alma SRU, which needs no API key (unlike api.nli.org.il)
const SRU_BASE = 'https://nli.alma.exlibrisgroup.com/view/sru/972NNL_INST?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=10&query=';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';

// NLI gives relator terms in $e in the language of the record. MARC.js knows
// the English ones; map the Hebrew ones to codes. Other Hebrew terms
// (illustrator, author of introduction, etc.) become contributors.
const HEBREW_RELATORS = {
	מחבר: 'aut',
	מחברת: 'aut',
	עורך: 'edt',
	עורכת: 'edt',
	מהדיר: 'edt',
	מהדירה: 'edt',
	מלקט: 'edt',
	מלקטת: 'edt',
	מתרגם: 'trl',
	מתרגמת: 'trl',
};

// Literary form headings (from the headings in a sample of NLI records). On
// their own they only label the book as fiction, poetry, etc.; with a
// criticism subdivision (650 only) the book is about that literature.
const FORM_LANGUAGES = 'Hebrew|Israeli|American|English|French|German|Hungarian|Italian|Latin|Polish|Russian|Serbian';
const FORM_HEADING = new RegExp(
	`^((${FORM_LANGUAGES}) (fiction|poetry|literature|essays|prose literature)(, Modern)?( \\(\\w+\\))?`
	+ "|(Short stories|Children's stories|Children's literature|Prose poems|Songs|Jewish religious poetry), (Hebrew|Israeli)"
	+ '|(Autobiographical|Biographical|Epistolary|Romance) fiction'
	+ '|Fiction|Poetry|Literature|Short stories|Essays)$'
);

// Subdivisions that show a 650 literary heading is about the literature
const CRITICISM_SUBDIVISIONS = [
	'History and criticism',
	'Themes, motives',
	'Technique',
	'Criticism, interpretation, etc',
];

// Form-like $x subdivisions that only say what kind of book it is
const FORM_SUBDIVISION = /^(Biography|Fiction|Juvenile fiction|Juvenile literature|Periodicals|Specimens|Translations into .+)$/;

function detectSearch(item) {
	if (typeof item.ISBN !== 'string') return false;
	// Israel: 965, 978-965
	let isbn = ZU.cleanISBN(item.ISBN);
	return !!isbn && /^(978)?965/.test(isbn);
}

async function doSearch(item) {
	let isbn = ZU.cleanISBN(item.ISBN);
	if (!isbn) return;
	let isbn13 = ZU.toISBN13(isbn);
	let isbn10 = toISBN10(isbn13);
	let query = `alma.isbn=${isbn13}`;
	if (isbn10) query += ` or alma.isbn=${isbn10}`;
	let xmlText = await requestText(SRU_BASE + encodeURIComponent(query));
	let doc = new DOMParser().parseFromString(xmlText, 'application/xml');
	let record = pickRecord([...doc.getElementsByTagNameNS(MARC_NS, 'record')], isbn13);
	if (!record) return;
	prepareRecord(record);
	// MARC.js only looks for an OCLC number in the first 035, which at NLI is
	// usually the old Aleph number
	let oclc = getSubfields(record, '035', 'a').find(value => value.startsWith('(OCoLC)'));
	// MARC.js makes contributors (ctb) editors when a book has no author
	let contributors = [...record.querySelectorAll('datafield[tag="700"]')]
		.filter(field => getRelator(field) == 'ctb')
		.map(field => ZU.cleanAuthor(field.querySelector('subfield[code="a"]').textContent, 'contributor', true).lastName);

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('edd87d07-9194-42f8-b2ad-997c4c7deefd'); // MARCXML
	translator.setString(new XMLSerializer().serializeToString(record));
	translator.setHandler('itemDone', (_obj, item) => {
		let seen = new Set();
		item.creators = item.creators.filter((creator) => {
			if (creator.creatorType == 'editor' && contributors.includes(creator.lastName)) {
				creator.creatorType = 'contributor';
			}
			let key = [creator.lastName, creator.firstName].join('\t');
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
		if (oclc && !item.extra) item.extra = 'OCLC: ' + oclc.substring(7);
		// MARC.js drops the source in 520 $c ("-- $c Provided by publisher")
		if (item.abstractNote) item.abstractNote = item.abstractNote.replace(/\s*--\s*$/, '');
		// Keep NLI's own shelf marks (099 for media, else 090: "2018 A 10448");
		// 050, 080 and 084 are class numbers shared by many books
		let shelfMark = getSubfields(record, '099', 'a')[0] || getSubfields(record, '090', 'a')[0];
		if (shelfMark) item.callNumber = shelfMark;
		else delete item.callNumber;
		item.libraryCatalog = 'National Library of Israel';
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

// One ISBN can return several records: other printings or editions that
// reuse it, records that list it only as invalid (020 $z), e-books, and a few
// brief records. Prefer a full print record with the ISBN in 020 $a, then the
// first.
function pickRecord(records, isbn13) {
	let best;
	let bestScore = -1;
	for (let record of records) {
		let score = 0;
		if (getSubfields(record, '020', 'a').some((value) => {
			let isbn = ZU.cleanISBN(value);
			return isbn && ZU.toISBN13(isbn) == isbn13;
		})) {
			score += 4;
		}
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
	// NLI links volumes to their series with 773 fields that aren't for
	// display (first indicator 1). MARC.js would make a journal article of them.
	for (let field of record.querySelectorAll('datafield[tag="773"][ind1="1"]')) {
		field.remove();
	}
	// Name/title entries (700 $t) are related works, not creators
	for (let field of record.querySelectorAll('datafield[tag="700"], datafield[tag="710"]')) {
		if (field.querySelector('subfield[code="t"]')) field.remove();
	}
	for (let field of record.querySelectorAll('datafield[tag="100"], datafield[tag="700"]')) {
		let term = field.querySelector('subfield[code="e"]');
		if (!term || field.querySelector('subfield[code="4"]')) continue;
		term = term.textContent.replace(/[\s.,;:]+$/, '').trim();
		if (!/[\u0590-\u05FF]/.test(term)) continue;
		let code = record.ownerDocument.createElementNS(MARC_NS, 'subfield');
		code.setAttribute('code', '4');
		code.textContent = HEBREW_RELATORS[term] || 'ctb';
		field.appendChild(code);
	}
	// In an edited volume, the people coded as authors (or not coded) wrote chapters
	let roles = [...record.querySelectorAll('datafield[tag="700"]')].map(field => [field, getRelator(field)]);
	if (!record.querySelector('datafield[tag^="1"]') && roles.some(([, role]) => role == 'edt')) {
		for (let [field, role] of roles) {
			if (!role || role == 'aut') field.remove();
		}
	}
	let text = subfield => subfield.textContent.replace(/[\s.]+$/, '').trim();
	for (let field of record.querySelectorAll('datafield[tag="650"], datafield[tag="655"]')) {
		let heading = field.querySelector('subfield[code="a"]');
		if (!heading || !FORM_HEADING.test(text(heading))) continue;
		let isCriticism = field.getAttribute('tag') == '650'
			&& [...field.querySelectorAll('subfield[code="x"]')]
				.some(subfield => CRITICISM_SUBDIVISIONS.includes(text(subfield)));
		if (!isCriticism) field.remove();
	}
	// Drop form ($v) and chronological ($y) subdivisions and form-like $x
	for (let subfield of record.querySelectorAll('datafield[tag^="6"] > subfield[code="v"], datafield[tag^="6"] > subfield[code="y"], datafield[tag^="6"] > subfield[code="x"]')) {
		if (subfield.getAttribute('code') != 'x' || FORM_SUBDIVISION.test(text(subfield))) subfield.remove();
	}
}

// Relator code from $4, else from an English $e; '' if there is neither
function getRelator(field) {
	let code = field.querySelector('subfield[code="4"]');
	if (code) return code.textContent.trim();
	let term = field.querySelector('subfield[code="e"]');
	if (!term) return '';
	term = term.textContent.replace(/[\s.,;:]+$/, '').trim().toLowerCase();
	if (['author', 'joint author'].includes(term)) return 'aut';
	if (['editor', 'compiler', 'editor of compilation'].includes(term)) return 'edt';
	return term;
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
			"ISBN": "9789655407921"
		},
		"items": [
			{
				"itemType": "book",
				"title": "אליטות אסטרטגיות בישראל: חלוקת הכוח בחברה הישראלית",
				"creators": [
					{
						"firstName": "שגיא",
						"lastName": "אלבז",
						"creatorType": "author"
					},
					{
						"firstName": "ניוה",
						"lastName": "גולן-נדיר",
						"creatorType": "author"
					},
					{
						"firstName": "בני",
						"lastName": "מזרחי",
						"creatorType": "editor"
					}
				],
				"date": "2018",
				"ISBN": "9789655407921",
				"abstractNote": "\"אנו רגילים לחשוב שקבוצה גדולה גוברת על קבוצה הקטנה ממנה במאבק על כוח ועל שליטה, בתחרות על חלוקת משאבים ובהשפעה על הסדר הקיים. באופן דומה, אנו מסיקים כי הרוב חזק משמעותית מהמיעוט, וכי המפלגה השלטת במשטר דמוקרטי מבטאת את בחירת הרוב (היחסי) ואת העדפותיו. ואולם, במציאות הסוציו-פוליטית והכלכלית בישראל, הקבוצה הקטנה גוברת על הקבוצה הגדולה. כיצד זה קורה? איך קבוצה קטנה מצליחה לתמרן קבוצה גדולה, לשלוט בה, ואפילו לשכנע אותה כי היא משרתת את האינטרס של הרוב למרות הפגיעה בו? ספר זה מבקש להתמודד עם שאלות אלה ואחרות, תוך הצבת מראה ביקורתית על חלוקת הכוח והיחסים בחברה הישראלית. המחברים מבקשים להראות כיצד שלוש קבוצות כוח מרכזיות בחברה הישראלית – אליטה פוליטית, אליטה צבאית ואליטה כלכלית – מנצלות את כוחן כדי להנציח את הסדר הקיים כדבר טבעי והכרחי המשרת, כביכול, את כל החברה, אך בפועל פוגע בצרכים ובהעדפות שלה.\" -- מן המעטפת האחורית",
				"callNumber": "2018 A 10448",
				"extra": "OCLC: 1051023401",
				"language": "heb",
				"libraryCatalog": "National Library of Israel",
				"numPages": "193",
				"place": "ירושלים",
				"publisher": "כרמל",
				"shortTitle": "אליטות אסטרטגיות בישראל",
				"attachments": [],
				"tags": [
					{
						"tag": "Elite (Social sciences)"
					},
					{
						"tag": "Israel"
					},
					{
						"tag": "Israel"
					},
					{
						"tag": "Israel"
					},
					{
						"tag": "Israel"
					},
					{
						"tag": "Israel"
					},
					{
						"tag": "Israel"
					},
					{
						"tag": "Mass media"
					},
					{
						"tag": "Political aspects"
					},
					{
						"tag": "Politics and government"
					},
					{
						"tag": "Power (Social sciences)"
					},
					{
						"tag": "Social classes"
					},
					{
						"tag": "Social conditions"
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
			"ISBN": "9789654938464"
		},
		"items": [
			{
				"itemType": "book",
				"title": "Forgetting: an interdisciplinary conversation",
				"creators": [
					{
						"firstName": "C. Giovanni",
						"lastName": "Galizia",
						"creatorType": "editor"
					},
					{
						"firstName": "David Dean",
						"lastName": "Shulman",
						"creatorType": "editor"
					}
				],
				"date": "2015",
				"ISBN": "9789654938464",
				"callNumber": "2015 B 4157",
				"extra": "OCLC: 1005618758",
				"language": "eng",
				"libraryCatalog": "National Library of Israel",
				"numPages": "339",
				"place": "Jerusalem",
				"publisher": "Hebrew University Magnes Press",
				"series": "Martin Buber Society of Fellows Notebook Series",
				"shortTitle": "Forgetting",
				"attachments": [],
				"tags": [
					{
						"tag": "Memorialization"
					},
					{
						"tag": "Memory"
					},
					{
						"tag": "Memory (Philosophy)"
					},
					{
						"tag": "Psychological aspects"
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
			"ISBN": "9789654938327"
		},
		"items": [
			{
				"itemType": "book",
				"title": "The history of the Hebrew University of Jerusalem: who's who prior to statehood: founders, disigners, pioneers",
				"creators": [
					{
						"firstName": "Assaf",
						"lastName": "Selzer",
						"creatorType": "author"
					},
					{
						"firstName": "Jenni",
						"lastName": "Tsafrir",
						"creatorType": "translator"
					}
				],
				"date": "2015",
				"ISBN": "9789654938327",
				"abstractNote": "\"The four volume series of the History of the Hebrew University Project is devoted to the evolvement of the idea and of its implementation during the pre-state period. The previous three volumes expanded in a great number of scholarly articles on the complex stories which made up this history from a great variety of aspects - scientific and academic, political and organizational, economic and social. The present volume, the last part of the project, seeks to focus on the individuals, the personalities of the people who made the university become a reality; those who struggled for its foundation, and the pioneering scholars and scientists who laid the basis and shaped the Hebrew University. It opens a window for the wider public to become familiar with the story of the Hebrew University without the need to penetrate into the complexity of scientific and other issues dealt with in previous volumes.. \"",
				"callNumber": "2015 B 3558",
				"extra": "OCLC: 928129247",
				"language": "eng",
				"libraryCatalog": "National Library of Israel",
				"numPages": "508",
				"place": "Jerusalem",
				"publisher": "The Hebrew University Magnes Press",
				"shortTitle": "The history of the Hebrew University of Jerusalem",
				"attachments": [],
				"tags": [
					{
						"tag": "College teachers"
					},
					{
						"tag": "Education, Higher"
					},
					{
						"tag": "Hebrew University of Jerusalem"
					},
					{
						"tag": "History"
					},
					{
						"tag": "History"
					},
					{
						"tag": "Israel"
					},
					{
						"tag": "Israel"
					},
					{
						"tag": "Israel Jerusalem"
					},
					{
						"tag": "Israelis"
					},
					{
						"tag": "Universities and colleges"
					}
				],
				"notes": [
					{
						"note": "\"This volume is a translation of [vol. 4 of] the Hebrew edition ... [It also] includes a detailed table of contents as well as integrative indexes of all three volumes\" -- p. 10"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "search",
		"input": {
			"ISBN": "9651303794"
		},
		"items": [
			{
				"itemType": "book",
				"title": "האח החדש של איתמר",
				"creators": [
					{
						"firstName": "דויד",
						"lastName": "גרוסמן",
						"creatorType": "author"
					},
					{
						"firstName": "אורה",
						"lastName": "איל",
						"creatorType": "contributor"
					}
				],
				"date": "2012",
				"ISBN": "9789651303791",
				"callNumber": "2014 A 11989",
				"extra": "OCLC: 891825539",
				"language": "heb",
				"libraryCatalog": "National Library of Israel",
				"numPages": "22",
				"place": "תל-אביב",
				"publisher": "עם עובד",
				"series": "ספורי איתמר",
				"attachments": [],
				"tags": [
					{
						"tag": "Board books"
					},
					{
						"tag": "Brothers"
					},
					{
						"tag": "Families"
					},
					{
						"tag": "Jealousy"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
