{
	"translatorID": "73599a3c-5593-4138-9e7a-a0e18c147fa0",
	"label": "Fornsvensk bibliografi och Svensk runbibliografi",
	"creator": "Patrik Granholm",
	"target": "^https://riksarkivet\\.x-ref\\.se/(view/[^/]+/)?SingleDoc\\?",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-17 13:06:39"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Patrik Granholm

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


// Fields mapped to item fields; everything else (except IGNORED) goes into a note
const MAPPED = ['ID', 'AU', 'ED', 'TR', 'TI', 'VT', 'YEAR', 'UPL', 'ING', 'SE', 'FOR', 'PUB', 'PAG', 'VOL', 'PUBF', 'URL', 'DOKTYP'];
const IGNORED = ['JO'];

function detectWeb(doc, url) {
	let main = doc.querySelector('#main');
	if (main) {
		Z.monitorDOMChanges(main);
	}
	if (getID(url) && field(doc, 'DOKTYP') && (field(doc, 'TI') || field(doc, 'VT'))) {
		return getType(doc);
	}
	return false;
}

function cell(doc, code) {
	return doc.querySelector(`tr[code="${code}"] > td:last-child`);
}

function field(doc, code) {
	let td = cell(doc, code);
	return td ? ZU.trimInternal(td.textContent) : '';
}

function getID(url) {
	return new URL(url).searchParams.get('docId');
}

// e.g. "Artikel/kapitel", "Handskrift;", "Avhandling; Utgåva"
function getPubType(doc) {
	return field(doc, 'PUB').split(';')[0].trim();
}

function getType(doc) {
	let pub = getPubType(doc);
	if (pub == 'Handskrift') return 'manuscript';
	if (pub == 'Avhandling' || pub == 'Universitetsuppsats') return 'thesis';
	if (field(doc, 'ING')) {
		return isJournal(doc) ? 'journalArticle' : 'bookSection';
	}
	return 'book';
}

// "Ingår i" is a journal when it starts with the series name, e.g. "Fornvännen ; 44 (1949)"
function isJournal(doc) {
	let series = field(doc, 'SE');
	return !!series && field(doc, 'ING').toLowerCase().startsWith(series.toLowerCase());
}

async function doWeb(doc, url) {
	await scrape(doc, url);
}

async function scrape(doc, url) {
	let item = new Zotero.Item(getType(doc));

	item.title = field(doc, 'TI') || field(doc, 'VT');
	item.title = item.title.replace(/ : /g, ': ').replace(/([^.A-Z])\.$/, '$1');

	for (let [code, type] of [['AU', 'author'], ['ED', 'editor'], ['TR', 'translator']]) {
		for (let name of names(doc, code)) {
			item.creators.push(cleanName(name, type));
		}
	}

	item.date = field(doc, 'YEAR').replace(/^\((.+)\)$/, '$1');
	item.edition = field(doc, 'UPL');

	let place = field(doc, 'FOR');
	if (place) {
		let [city, ...publisher] = place.replace(/\s*\([^)]*\)$/, '').split(' : ');
		item.place = city.match(/\[(.+)\]/)?.[1] || city;
		if (item.itemType == 'thesis') item.university = publisher.join(', ');
		else item.publisher = publisher.join(', ');
	}

	let series = field(doc, 'SE');
	let partOf = field(doc, 'ING');
	if (item.itemType == 'journalArticle') {
		item.publicationTitle = series;
		let volume = partOf.slice(series.length)
			.replace(/\(.*?\)|\b1[0-9]{3}(-\d+)?$/g, '')
			.replace(/^[\s;,.]+|\s+$/g, '');
		let volMatch = volume.match(/^(?:Bd\.?|Årg\.?|Vol\.?)?\s*(\d+(?::\d+)?)$/i);
		if (volMatch) item.volume = volMatch[1];
	}
	else {
		let seriesMatch = series.match(/^(.+?)\s*;\s*([^;]+)$/);
		item.series = seriesMatch ? seriesMatch[1] : series;
		item.seriesNumber = seriesMatch?.[2];
		if (partOf) {
			// The series is often appended to the book title
			let seriesStart = item.series ? partOf.indexOf(item.series) : -1;
			if (seriesStart > 0) {
				item.seriesNumber = item.seriesNumber
					|| partOf.slice(seriesStart).match(/;\s*([^;]+)$/)?.[1];
				partOf = partOf.slice(0, seriesStart);
			}
			let [bookTitle, responsibility] = partOf.split(' / ');
			item.bookTitle = bookTitle.replace(/ : /g, ': ').replace(/[\s.]+$/, '');
			// e.g. "/ ed.: Claes Gejrot, Sara Risberg & Mia Åkestam"
			let editors = responsibility?.match(/^(?:ed|red|utg)\.?[^:]*:\s*(.+?)\.?$/i)?.[1];
			if (editors && !item.creators.some(c => c.creatorType == 'editor')) {
				for (let name of editors.split(/,\s*|\s+(?:&|och|and|o\.)\s+/)) {
					item.creators.push(ZU.cleanAuthor(name, 'editor'));
				}
			}
		}
	}

	let pages = field(doc, 'PAG');
	if (['journalArticle', 'bookSection'].includes(item.itemType)) {
		// Skip page counts ("14 s.")
		item.pages = pages.match(/^(?:s\.\s*)?(\d+(?:\s*[-–]\s*\d+)?)\b(?!\s*(?:s|bl)\b)/)?.[1];
	}
	else if (!field(doc, 'VOL')) {
		item.numPages = pages.match(/(\d+)(?:,?\s*[[(]\d+[\])])?\s*(?:s|bl)\b/)?.[1];
	}
	item.numberOfVolumes = field(doc, 'VOL');

	if (item.itemType == 'thesis' || item.itemType == 'manuscript') {
		item.thesisType = item.manuscriptType = getPubType(doc);
	}
	if (item.itemType == 'manuscript') {
		// e.g. "Stockholm, Kungliga biblioteket, A 3"
		let [city, archive, ...shelfmark] = field(doc, 'HA').split(', ');
		if (shelfmark.length) {
			item.place = city;
			item.archive = archive;
			item.archiveLocation = shelfmark.join(', ');
		}
		else {
			item.archiveLocation = field(doc, 'HA');
		}
	}

	for (let a of doc.querySelectorAll('tr[code^="KLAS"] > td:last-child a')) {
		let tag = ZU.trimInternal(a.textContent).replace(/^\d\w*\s+(?=\D)/, '');
		if (tag) item.tags.push(tag);
	}
	if (field(doc, 'PUBF')) item.tags.push(field(doc, 'PUBF'));

	let rows = [...doc.querySelectorAll('tr[code]')].filter((tr) => {
		let code = tr.getAttribute('code');
		if (IGNORED.includes(code) || code.startsWith('KLAS')) return false;
		if (!MAPPED.includes(code)) return true;
		return code == 'VT' && item.itemType != 'manuscript' && field(doc, 'TI');
	}).filter(tr => ZU.trimInternal(tr.cells[1].textContent));
	if (item.itemType == 'manuscript') rows = rows.filter(tr => tr.getAttribute('code') != 'HA' || !item.archive);
	item.libraryCatalog = field(doc, 'DOKTYP').includes('runbibliografi')
		? 'Svensk runbibliografi'
		: 'Fornsvensk bibliografi';
	if (rows.length) {
		item.notes.push({
			note: `<h2>${item.libraryCatalog}</h2>\n`
				+ rows.map(tr => `<p><b>${cellHTML(tr.cells[0])}:</b> ${cellHTML(tr.cells[1])}</p>`).join('\n')
		});
	}

	let link = cell(doc, 'URL')?.querySelector('a')?.href;
	if (link) {
		item.attachments.push(/\.pdf$/i.test(link)
			? { url: link, title: 'Full Text PDF', mimeType: 'application/pdf' }
			: { url: link, title: 'Internetlänk', snapshot: false });
	}

	item.url = 'https://riksarkivet.x-ref.se/SingleDoc?docId=' + getID(url);
	item.complete();
}

// Cell content as escaped text, with line breaks turned into semicolons
// (entries sometimes already end in " ;")
function cellHTML(td) {
	return ZU.trimInternal(td.innerHTML.replace(/<br\s*\/?>/g, ' ; ').replace(/<[^>]+>/g, ''))
		.replace(/\s*;(?:\s*;)+/g, ' ;')
		.replace(/\s*;$/, '');
}

// Names are linked individually, or listed as "A, B ; C, D" or "A, B o. C, D"
function names(doc, code) {
	let td = cell(doc, code);
	if (!td) return [];
	let links = td.querySelectorAll('a');
	let list = links.length
		? [...links].map(a => a.textContent)
		: td.textContent.split(/\s*;\s*|\s+o\.\s+/);
	return list.map(name => ZU.trimInternal(name)).filter(Boolean);
}

function cleanName(name, creatorType) {
	// "Wollin, Lars"; names without a comma are medieval names ("Olaus Magnus Gothus"),
	// corporate bodies, or abbreviated ("A. Erdmann")
	name = name.replace(/\s*\([^)]*\)$/, '');
	if (name.includes(',')) {
		let creator = ZU.cleanAuthor(name, creatorType, true);
		if (creator.lastName == creator.lastName.toUpperCase()) {
			creator.lastName = ZU.capitalizeName(creator.lastName.toLowerCase());
		}
		return creator;
	}
	if (/^(\p{Lu}\.\s*)+\p{Lu}\p{Ll}+$/u.test(name)) {
		return ZU.cleanAuthor(name, creatorType);
	}
	return { lastName: name, creatorType, fieldMode: 1 };
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://riksarkivet.x-ref.se/view/runbib/SingleDoc?docId=22964",
		"items": [
			{
				"itemType": "bookSection",
				"title": "Drömmen om Runverket: Johannes Bureus och den äldsta runologin",
				"creators": [
					{
						"firstName": "Lars",
						"lastName": "Wollin",
						"creatorType": "author"
					}
				],
				"date": "1992",
				"bookTitle": "Blandade runstudier. 1",
				"libraryCatalog": "Svensk runbibliografi",
				"pages": "173-201",
				"place": "Uppsala",
				"publisher": "Institutionen för nordiska språk",
				"series": "Runrön",
				"seriesNumber": "6",
				"shortTitle": "Drömmen om Runverket",
				"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=22964",
				"attachments": [],
				"tags": [
					{
						"tag": "Forskningshistoria"
					},
					{
						"tag": "Uppland"
					},
					{
						"tag": "Vikingatid (750/800-1100)"
					}
				],
				"notes": [
					{
						"note": "<h2>Svensk runbibliografi</h2>\n<p><b>Runsignum:</b> U 311 ; U 1087 ; U 948 ; U 879 ; U 991 ; U 165 ; U 135 ; U 141 ; U 143</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://riksarkivet.x-ref.se/view/runbib/SingleDoc?docId=18000",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Kareby-fontens runeindskrift",
				"creators": [
					{
						"firstName": "Anders",
						"lastName": "Bæksted",
						"creatorType": "author"
					}
				],
				"date": "1949",
				"libraryCatalog": "Svensk runbibliografi",
				"pages": "49-53",
				"publicationTitle": "Fornvännen",
				"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=18000",
				"volume": "44",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [
					{
						"tag": "Bohuslän"
					},
					{
						"tag": "Kyrkobyggnaden och kyrkliga inventarier"
					},
					{
						"tag": "Lönnrunor och chiffer"
					},
					{
						"tag": "Medeltid (1100-1526)"
					}
				],
				"notes": [
					{
						"note": "<h2>Svensk runbibliografi</h2>\n<p><b>Runsignum:</b> Bo NIYR;2</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=15000",
		"items": [
			{
				"itemType": "bookSection",
				"title": "The earliest image of the future saint Birgitta",
				"creators": [
					{
						"firstName": "Jan",
						"lastName": "Svanberg",
						"creatorType": "author"
					},
					{
						"firstName": "Claes",
						"lastName": "Gejrot",
						"creatorType": "editor"
					},
					{
						"firstName": "Sara",
						"lastName": "Risberg",
						"creatorType": "editor"
					},
					{
						"firstName": "Mia",
						"lastName": "Åkestam",
						"creatorType": "editor"
					}
				],
				"date": "2010",
				"bookTitle": "Saint Birgitta, Syon and Vadstena: papers from a symposium in Stockholm 4-6 october 2007",
				"libraryCatalog": "Fornsvensk bibliografi",
				"pages": "255-267",
				"series": "Konferenser / Kungl. Vitterhets historie och antikvitets akademien",
				"seriesNumber": "73",
				"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=15000",
				"attachments": [],
				"tags": [
					{
						"tag": "Historia>Kulturhistoria>Konst o. arkitektur"
					},
					{
						"tag": "S. Birgitta (Birgersdotter)"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://riksarkivet.x-ref.se/view/hand/SingleDoc?docId=8731",
		"items": [
			{
				"itemType": "manuscript",
				"title": "Bonaventuras betraktelser över Kristus levnad: delar av",
				"creators": [],
				"archive": "Kungliga biblioteket",
				"archiveLocation": "A 3",
				"libraryCatalog": "Fornsvensk bibliografi",
				"manuscriptType": "Handskrift",
				"place": "Stockholm",
				"shortTitle": "Bonaventuras betraktelser över Kristus levnad",
				"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=8731",
				"attachments": [],
				"tags": [
					{
						"tag": "Litt.txt>Pros.>Uppbygg, homil, uppenb. o bön>Ensk. skrif."
					}
				],
				"notes": [
					{
						"note": "<h2>Fornsvensk bibliografi</h2>\n<p><b>Kommentar:</b> Kap. 66 början.</p>\n<p><b>Siglum:</b> B</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://riksarkivet.x-ref.se/view/runbib/SingleDoc?docId=17752",
		"items": [
			{
				"itemType": "thesis",
				"title": "Runnordiska Sturla-namn: mansnamn på -a i vikinga- och medeltidens nordiska runinskrifter",
				"creators": [
					{
						"firstName": "Stefan",
						"lastName": "Jacobsson",
						"creatorType": "author"
					}
				],
				"date": "2004",
				"libraryCatalog": "Svensk runbibliografi",
				"place": "Uppsala",
				"shortTitle": "Runnordiska Sturla-namn",
				"thesisType": "Universitetsuppsats",
				"university": "Uppsala universitet, Institutionen för nordiska språk",
				"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=17752",
				"attachments": [],
				"tags": [
					{
						"tag": "Brittiska öarna och Irland"
					},
					{
						"tag": "Danmark"
					},
					{
						"tag": "Ljud- och formlära"
					},
					{
						"tag": "Medeltid (1100-1526)"
					},
					{
						"tag": "Norge"
					},
					{
						"tag": "Personnamn"
					},
					{
						"tag": "Sverige, allmänt"
					},
					{
						"tag": "Vikingatid (750/800-1100)"
					}
				],
				"notes": [
					{
						"note": "<h2>Svensk runbibliografi</h2>\n<p><b>Kommentar:</b> (Duplikat)</p>\n<p><b>Runsignum:</b> Or Barnes7 ; Sc 2 ; DR 2 ; DR 4 ; DR 14 ; DR 26 ; DR 29 ; DR 30 ; DR 34 ; DR 63 ; DR 83 ; DR 91 ; DR 97 ; DR 124 ; DR 125 ; DR 154 ; DR 218 ; DR 229 ; DR 234 ; DR 269 ; DR 280 ; DR 296 ; DR 324 ; DR 339 ; DR 380 ; DR 397 ; DR M25 ; DR M28 ; DR M66 ; DR M69 ; DR M74 ; DR M80 ; DR M81 ; DR M116 ; G 2 ; G 22 ; G 35 ; G 55 ; G 64 ; G 70 ; G 102 ; G 106 ; G 111 ; G 112 ; G 116 ; G 124 ; G 126 ; G 136 ; G 170 ; G 195 ; G 216 ; G 306 ; G 309 ; G 363 ; Gs 9 ; Gs 19 ; M 9 ; N 63 ; N 230 ; N 649 ; N A163 ; N B434 ; N B448 ; Sm 19 ; Sm 62 ; Sm 71 ; Sm 80 ; Sm 110 ; Sm 150 ; Sö 3 ; Sö 13 ; Sö 33 ; Sö 49 ; Sö 53 ; Sö 76 ; Sö 92 ; Sö 136 ; Sö 173 ; Sö 183 ; Sö 205 ; Sö 227 ; Sö 304 ; Sö 374 ; U 79 ; U 174 ; U 189 ; U 202 ; U 253 ; U 295 ; U 335 ; U 350 ; U 361 ; U 412 ; U 429 ; U 476 ; U 539 ; U 574 ; U 616 ; U 661 ; U 676 ; U 692 ; U 761 ; U 773 ; U 816 ; U 908 ; U 948 ; U 955 ; U 961 ; U 1010 ; U 1083 ; U 1104 ; U 1148 ; U THS10;58 ; Vg 11 ; Vg 13 ; Vg 77 ; Vg 107 ; Vg 133 ; Vg 139 ; Vg 149 ; Vg 159 ; Vg 161 ; Vg 182 ; Vg 183 ; Öl 3 ; Öl Fv1911;274B ; Ög 22 ; Ög 46 ; Ög 68 ; Ög 91 ; Ög 127 ; Ög 191 ; Ög 229 ; Öl Köping34</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=8000",
		"items": [
			{
				"itemType": "book",
				"title": "Svenskan i tusen år",
				"creators": [
					{
						"firstName": "Lena",
						"lastName": "Moberg (Witt)",
						"creatorType": "editor"
					},
					{
						"firstName": "Margareta",
						"lastName": "Westman",
						"creatorType": "editor"
					}
				],
				"date": "2001",
				"edition": "Ny utg.",
				"libraryCatalog": "Fornsvensk bibliografi",
				"numPages": "193",
				"place": "Stockholm",
				"publisher": "Norstedt, ePan",
				"series": "Skrifter utgivna av Svenska språknämnden",
				"seriesNumber": "81",
				"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=8000",
				"attachments": [],
				"tags": [
					{
						"tag": "Språkvetenskap>Inledande o. språkhistoria"
					}
				],
				"notes": [
					{
						"note": "<h2>Fornsvensk bibliografi</h2>\n<p><b>Namnform i publikationen:</b> Moberg, Lena o. Westman, Margareta</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://riksarkivet.x-ref.se/view/litth/SingleDoc?docId=50",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "[Report on] Swedish [works on Northern philology. Transl. into Engl. by A. Erdmann. Lond. 1878]",
				"creators": [
					{
						"firstName": "Fredrik August",
						"lastName": "Tamm",
						"creatorType": "author"
					},
					{
						"firstName": "A.",
						"lastName": "Erdmann",
						"creatorType": "translator"
					}
				],
				"date": "1877-1878",
				"libraryCatalog": "Fornsvensk bibliografi",
				"publicationTitle": "Transactions of the Philological society",
				"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=50",
				"attachments": [],
				"tags": [
					{
						"tag": "Bibliogr.>Allm."
					}
				],
				"notes": [
					{
						"note": "<h2>Fornsvensk bibliografi</h2>\n<p><b>Namnform i publikationen:</b> Tamm, F. A. o. A. Erdmann</p>\n<p><b>Nummer i G &amp; C:</b> B54</p>\n<p><b>G &amp; C-kommentar:</b> 8:o ; (Särtr.)</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=29382",
		"items": [
			{
				"itemType": "book",
				"title": "Det humanistiska bibelverket: Kring den nordiska reformationens bibelöversättning",
				"creators": [
					{
						"firstName": "Lars",
						"lastName": "Wollin",
						"creatorType": "author"
					}
				],
				"date": "2024",
				"libraryCatalog": "Fornsvensk bibliografi",
				"numPages": "401",
				"place": "Uppsala: Svenska fornskriftsällskapet",
				"series": "Samlingar utgivna av Svenska fornskriftsällskapet. Serie. 1. Svenska skrifter",
				"seriesNumber": "105",
				"shortTitle": "Det humanistiska bibelverket",
				"url": "https://riksarkivet.x-ref.se/SingleDoc?docId=29382",
				"attachments": [
					{
						"title": "Internetlänk",
						"snapshot": false
					}
				],
				"tags": [
					{
						"tag": "Historia>Kulturhistoria>Idé- o. lärdom"
					},
					{
						"tag": "Kyrkohistoria>Allmänt"
					},
					{
						"tag": "Kyrkohistoria>Religionsskifte>Reformationen"
					},
					{
						"tag": "Litteraturhistoria>Författarattr."
					},
					{
						"tag": "Litteraturhistoria>Litteraturhistoria"
					},
					{
						"tag": "Språkvetenskap>Inledande o. språkhistoria"
					},
					{
						"tag": "Språkvetenskap>Ord o. text>Text"
					},
					{
						"tag": "Språkvetenskap>Språk o. kultur"
					},
					{
						"tag": "Språkvetenskap>Översättning"
					}
				],
				"notes": [
					{
						"note": "<h2>Fornsvensk bibliografi</h2>\n<p><b>Verktitel:</b> Bibeln</p>\n<p><b>Handskrift:</b> Stockholm, Kungliga biblioteket, A 1 ; Stockholm, Riksarkivet, Riksarkivets Codices, serie A (Kopieböcker från medeltiden), A 7</p>"
					}
				],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
