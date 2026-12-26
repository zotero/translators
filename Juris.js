{
	"translatorID": "bc2ec385-e60a-4899-96ae-d4f0d6574ad7",
	"label": "Juris",
	"creator": "Reto Mantz, Lukas Collier",
	"target": "^https?://(?:[^/]*[^a-z0-9])?juris[^/]*\\.(?:de|net)(?::\\d+)?/r3(?:[/?#]|$)",
	"minVersion": "3.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-21 22:39:47"
}

/*
***** BEGIN LICENSE BLOCK *****

	Juris Translator, Copyright © 2014 Reto Mantz
	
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


// For testing one has to first open starting page with user name, e.g.
// https://www.juris.de/jportal/?action=JLoginUser&username=UNI_MANNHEIM


// Array with the different - recognized - types
var mappingItemTypes = {
	MONOGRAPHIE: 'book',
	SAMMELWERK: 'book',
	AUFSATZ: 'journalArticle',
	KONGRESSBERICHT: 'conferencePaper',
	'KONGRESSVORTRAG, AUFSATZ': 'conferencePaper',
	URTEIL: 'case',
	'URT.': 'case',
	BESCHLUSS: 'case',
	'BESCHL.': 'case',
	'ERLEDIGTES ANHÄNGIGES VERFAHREN': 'case',
	GESETZ: 'statute',
	SONSTIGES: 'journalArticle'
};

// most information in Juris is saved in tables where the description of the data is of class TD30 => gather this data
var scrapeData = {};

function initData(doc) {
	var nodes = doc.getElementsByClassName('TD30');
	for (var i = 0; i < nodes.length; i++) {
		var label = ZU.trimInternal(nodes[i].textContent);
		label = label.substr(0, label.length - 1); // chop off ':', but .replace(/:$/, '') may be more reliable
		var value = nodes[i].nextElementSibling;
		if (label && value) {
			// drop zero-width spaces Juris inserts at line-break opportunities
			scrapeData[label] = ZU.trimInternal(value.textContent.replace(/[\u200B-\u200D\uFEFF]/g, ''));
		}
	}
	if (scrapeData.Norm) {
		scrapeData.Normen = scrapeData.Norm;
	}
}
	
// e.g. "juris - § 266 Funktionen der Verfassung | Handbuch | ..." for PDF-only documents
function titleFromPageTitle(doc) {
	var match = (doc.title || '').match(/^juris\s*-\s*([^|]+)/);
	return match ? ZU.trimInternal(match[1]) : null;
}

function yearFrom(text) {
	var match = (text || '').match(/\b(\d{4})\b/);
	return match ? match[1] : null;
}

// e.g. "6. Auflage 2026" -> "6", "Saarbrücken, 11. Auflage 2026" -> "11"
function editionNumber(text) {
	if (!text) return null;
	// do not read a date as an edition number
	if (/^\s*\d{1,2}\.\d{1,2}\.\d{4}\s*$/.test(text)) return null;
	var match = text.match(/(?:^|,\s*)(\d+)\s*\./);
	if (match) return match[1];
	// e.g. Staudinger "Neubearbeitung 2026"
	match = text.match(/Neubearbeitung\s+(\d{4})/i);
	if (match) return 'Neubearb. ' + match[1];
	match = text.match(/^\s*(\d+)\s*$/);
	return match ? match[1] : null;
}

function getCoins(doc) {
	var coins = ZU.xpathText(doc, '//span[@class="Z3988"]/@title');
	if (!coins) return null;
	var data = {};
	coins.split('&').forEach(function (pair) {
		var index = pair.indexOf('=');
		if (index === -1) return;
		var key, value;
		try {
			key = decodeURIComponent(pair.slice(0, index));
			// COinS uses application/x-www-form-urlencoded values
			value = decodeURIComponent(pair.slice(index + 1).replace(/\+/g, ' '));
		}
		catch (e) {
			key = pair.slice(0, index);
			value = pair.slice(index + 1).replace(/\+/g, ' ');
		}
		data[key] = value;
	});
	return data;
}

function isTitlePage(doc) {
	return /^(Titel|Titelseite)$/i.test(titleFromPageTitle(doc) || '');
}

function getTitlePageLines(doc) {
	var container = ZU.xpath(doc, '//div[contains(@class, "docLayoutText")]')[0];
	if (!container) return [];
	return ZU.xpath(container, './/p | .//h3 | .//h4 | .//h5')
		.map(function (node) {
			return ZU.trimInternal(node.textContent);
		})
		.filter(function (text) {
			return text && !/^(Titel|Titelseite)$/i.test(text);
		});
}

// e.g. "RA und FA für Bau- und Architektenrecht" -> "", "RA Dr. Klaus Müller" -> "Dr. Klaus Müller"
function stripRolePrefix(text) {
	var roleRe = /^(?:RA|RAin|RA'in|FA|FAin|Fachanwalt|Fachanwältin|Rechtsanwalt|Rechtsanwältin|Notar|Notarin|Syndikus|Syndika|Justiziar|Justiziarin|StB|Steuerberater|WP|Wirtschaftsprüfer|Richter|Richterin|Vorsitzender|Vorsitzende|Vors|VorsRi\w+|RiOLG|RiBGH|RiAG|RiLG|RiVG|RiFG|RiSG|RiArbG|RiVGH|RiOVG|a\.D|i\.R|ehem)\b\.?\s+/i;
	var stripped = ZU.trimInternal(text || '');
	while (roleRe.test(stripped)) {
		stripped = ZU.trimInternal(stripped.replace(roleRe, ''));
	}
	if (!stripped || /^(und|für|am|im|des)\b/i.test(stripped)
		|| /^(?:a\.D|i\.R|ehem|Vors|VorsRi\w+|RiOLG|RiBGH|RiAG|RiLG|RiVG|RiFG|RiSG|RiArbG|RiVGH|RiOVG)\.?$/i.test(stripped)) {
		return '';
	}
	return stripped;
}

var TITLE_TOKENS = /^(?:Prof|apl|Hon\.-Prof|Univ\.-Prof|Dr|em|h\.c|mult|iur|jur|utr|rer|pol|nat|med|dent|phil|Diplom-\w+|Dipl\.-.+|Univ|Mag|MMag|LL\.M|M\.C\.J|M\.A|B\.A|M\.Sc|B\.Sc|Ass|stud|cand|Rechtsreferendar(?:in)?|Referendar(?:in)?|Notarassessor|RA|RAin|StB|WP\/StB|\([^)]*\))\.?$/i;

function stripTitles(text) {
	var tokens = ZU.trimInternal(text).split(' ');
	while (tokens.length && TITLE_TOKENS.test(tokens[0])) {
		tokens.shift();
	}
	return tokens.join(' ');
}

// e.g. "Prof. em. Dr. Barbara Grunewald" -> "Barbara Grunewald"
function parseNameList(text) {
	return (text || '')
		.split(/\s*(?=\bProf\.)|,/)
		.map(function (part) {
			return stripTitles(part)
				.replace(/\s+M\.C\.J\..*$/, '')
				.replace(/\s+\([^)]*\)\s*$/, '');
		})
		.filter(Boolean);
}

function copyLookupFields(from, to) {
	['title', 'date', 'publisher', 'place', 'series', 'seriesNumber', 'volume', 'numberOfVolumes', 'numPages', 'language'].forEach(function (field) {
		if (from[field]) {
			to[field] = from[field];
		}
	});
	var edition = editionNumber(from.edition);
	if (edition) {
		// keep the edition numeric, also after the ISBN lookup
		to.edition = edition;
	}
	if (from.ISBN) {
		// keep the ISBN used for the lookup as well
		var isbns = ((to.ISBN || '') + ' ' + from.ISBN).split(/\s+/).map(function (isbn) {
			return ZU.cleanISBN(isbn);
		});
		to.ISBN = isbns.filter(function (isbn, index) {
			return isbn && isbns.indexOf(isbn) === index;
		}).join(' ');
	}
	if (!to.creators.length && from.creators && from.creators.length) {
		to.creators = from.creators;
	}
}

// Looks up the book metadata by ISBN (e.g. K10plus) and completes the item afterwards
function lookupBook(item, callback) {
	var finished = false;
	var queriedISBN = item.ISBN;
	function finish() {
		if (finished) return;
		finished = true;
		// the ISBN used for the lookup must always end up in the item
		if (!item.ISBN) {
			item.ISBN = queriedISBN;
		}
		callback();
	}
	
	var search = Zotero.loadTranslator("search");
	search.setHandler("translators", function (obj, translators) {
		search.setTranslator(translators);
		search.setHandler("itemDone", function (obj, lookupItem) {
			copyLookupFields(lookupItem, item);
		});
		search.setHandler("done", finish);
		search.setHandler("error", function (error) {
			Z.debug("ISBN lookup failed: " + error);
			finish();
		});
		search.translate();
	});
	search.setHandler("error", function (error) {
		Z.debug("ISBN lookup failed: " + error);
		finish();
	});
	search.setHandler("done", finish);
	search.setSearch({ ISBN: item.ISBN });
	search.getTranslators();
}

function detectWeb(doc, _url) {
	initData(doc);		// gather data
	
	if (isTitlePage(doc)) {
		// title pages describe the whole work
		return 'book';
	}
	
	var type = scrapeData.Beitragstyp || scrapeData.Dokumenttyp;
	if (type) {
		type = type.toUpperCase();
		if (mappingItemTypes[type]) {
			return mappingItemTypes[type];
		}
		else {
			Z.debug(type + " not yet suppported");
		}
	}
	if (scrapeData.Werk && scrapeData.Zitiervorschlag) {
		if (scrapeData.Zitiervorschlag.includes('Handbuch')) {
			return 'bookSection';
		}
		else {
			return 'encyclopediaArticle'; // for articles in commentary
		}
	}
	var coins = ZU.xpathText(doc, '//span[@class="Z3988"]/@title');
	if (coins) {
		if (coins.includes("rft.genre=article")) {
			return 'journalArticle';
		}
	}
	// Z.debug(scrapeData)
	Z.monitorDOMChanges(ZU.xpath(doc, '//div[@id="container"]/div')[0]);
	return false;
}

function addNote(originalNote, newNote) {
	if (originalNote.length === 0) {
		originalNote = "<h2>Additional Metadata</h2>" + newNote;
	}
	else {
		originalNote += newNote;
	}
	return originalNote;
}

function scrape(doc, url, itemType) {
	var item = new Zotero.Item(itemType);
	var coins = getCoins(doc) || {};
	
	// scrape authors
	var myAuthorsString = scrapeData.Autor;
	// example: "Michael Fricke, Martin Gerecke"
	if (myAuthorsString) {
		myAuthorsString.split(',').forEach(function (part) {
			part = stripRolePrefix(part);
			if (!part || /^ohne Autor$/i.test(part)) return;
			parseNameList(part).forEach(function (name) {
				item.creators.push(ZU.cleanAuthor(name, 'author', false));
			});
		});
	}
	
	var editorString = scrapeData.Herausgeber || scrapeData.Gesamtherausgeber;
	if (editorString) {
		editorString.split('/').forEach(function (part) {
			// drop role suffixes such as ", RA BGH"
			part = stripRolePrefix(ZU.trimInternal(part).split(',')[0]);
			if (!part) return;
			parseNameList(part).forEach(function (name) {
				item.creators.push(ZU.cleanAuthor(name, 'editor', false));
			});
		});
	}
	
	// scrape title
	item.title = ZU.xpathText(doc, "//div[@class='docLayoutTitel']/h3")
		|| ZU.xpathText(doc, "//div[contains(@class, 'docLayoutTitel')]//h3")
		|| ZU.xpathText(doc, "//div[contains(@class, 'docLayoutTitel')]//strong")
		|| ZU.xpathText(doc, "//div[contains(@class, 'docLayoutTitel')]")
		// commentaries, handbooks and textbooks have no docLayoutTitel
		|| ZU.xpathText(doc, "//div[contains(@class, 'para-t')]")
		|| ZU.xpathText(doc, "(//div[contains(@class, 'docLayoutText')]//h3[not(contains(@class, 'unsichtbar'))]"
			+ " | //div[contains(@class, 'docLayoutText')]//h4[not(contains(@class, 'unsichtbar'))])[1]")
		|| titleFromPageTitle(doc)
		|| ZU.xpathText(doc, "//div[contains(@class, 'docbar__title')]");
	
	// commentaries and handbooks only have Werkstand/Werksstand or Dokumentstand
	item.date = ZU.strToISO(scrapeData.Erscheinungsjahr || '')
		|| ZU.strToISO(scrapeData.Erscheinungsdatum || '')
		|| ZU.strToISO(scrapeData.Stand || '')
		|| yearFrom(scrapeData.Werkstand)
		|| yearFrom(scrapeData.Werksstand)
		|| yearFrom(scrapeData.Dokumentstand)
		|| yearFrom(scrapeData.Auflage);
	var edition = scrapeData.Ausgabe || scrapeData.Auflage || scrapeData.Werkstand || scrapeData.Werksstand;
	var editionNum = editionNumber(edition);
	if (editionNum) {
		item.edition = editionNum;
	}
	var isbn = scrapeData.Bestellnummer;
	if (isbn) {
		item.ISBN = isbn.replace('ISBN', '').trim();
	}
	var pub = scrapeData.Verlag;
	if (pub) {
		// e.g. de Gruyter, Berlin
		var pubLoc = pub.split(',');
		if (pubLoc.length === 2) {
			item.publisher = pubLoc[0];
			item.place = pubLoc[1];
		}
		else {
			item.publisher = pub;
		}
	}
	// commentaries and handbook entries only carry the publisher in the COinS metadata
	if ((itemType === 'encyclopediaArticle' || itemType === 'bookSection') && coins['rft.pub']) {
		var coinPub = coins['rft.pub'].split(',').map(ZU.trimInternal);
		if (!item.publisher) {
			item.publisher = coinPub[0];
		}
		if (!item.place && coinPub.length > 1) {
			item.place = coinPub.slice(1).join(', ');
		}
	}
	
	item.conferenceName = scrapeData.Kongress;
	
	item.publicLawNumber = scrapeData.FNA; // Fundstellennachweis A (?)
	item.code = scrapeData['Amtliche Abkürzung'];
	if (itemType === "statute" && scrapeData.Zitiervorschlag) {
		// e.g. "Zitiervorschlag": "§ 154 VwGO in der Fassung vom 20.12.2001"
		var m = scrapeData.Zitiervorschlag.match(/in der Fassung vom ([\d.]+)/);
		if (m) {
			item.dateEnacted = ZU.strToISO(m[1]);
		}
		m = scrapeData.Zitiervorschlag.match(/§ (.+?) /);
		if (m) {
			item.codeNumber = m[1];
		}
	}
	
	item.publicationTitle = ZU.xpathText(doc, '(//table//img[contains(@alt,"Abkürzung Fundstelle")]/@title)[1]')
		|| coins['rft.jtitle'] || coins['rft.title'] || scrapeData.Werk;
	// scrape src
	// example 1: "AfP 2014, 293-299"
	// example 2: "ZStW 125, 259-298 (2013)"
	var mySrcString = scrapeData.Fundstelle;
	var matchSrc;

	if (mySrcString) {
		// e.g. "jurisPR-BGHZivilR 2/2022 Anm. 5"
		var matchAnm = mySrcString.match(/^(.+?)\s+(\d+)\/(\d{4})\s+Anm\.\s*(\d+)$/);
		if (matchAnm) {
			item.journalAbbreviation = ZU.trimInternal(matchAnm[1]);
			item.issue = matchAnm[2] + '/' + matchAnm[3];
			item.pages = 'Anm. ' + matchAnm[4];
			if (!item.date) {
				item.date = matchAnm[3];
			}
		}
		// match example 1
		else if ((matchSrc = mySrcString.match(/^([^,]+)\s(\d{4})\s*,\s*(\d+(?:-\d+)?)\s*$/))) {
			item.journalAbbreviation = ZU.trimInternal(matchSrc[1]);
			item.date = matchSrc[2];
			item.pages = matchSrc[3];
		}
		// match example 2
		else if ((matchSrc = mySrcString.match(/^([^,]+)\s(\d+)\s*,\s*(\d+(?:-\d+)?)\s*\((\d{4})\)\s*$/))) {
			item.journalAbbreviation = ZU.trimInternal(matchSrc[1]);
			item.issue = matchSrc[2];
			item.pages = matchSrc[3];
			item.date = matchSrc[4];
		}
	}
	
	// e.g. an annotation in jurisPR: keep the annotated decision
	if (scrapeData['Anmerkung zu']) {
		item.extra = (item.extra ? item.extra + '\n' : '') + 'Anmerkung zu: ' + scrapeData['Anmerkung zu'];
	}
	
	finalize(doc, url, item);
}

function finalize(doc, url, item) {
	var note = "";
	
	// regulations cited in the database for the article
	var citedRegulations = scrapeData.Normen;
	if (citedRegulations) {
		note = addNote(note, "<h3>Normen</h3><p>" + ZU.trimInternal(citedRegulations) + "</p>");
	}
	var inofficialTitle = ZU.xpathText(doc, "//div[@class='docLayoutTitel']/div/dl/dd/p");
	if (inofficialTitle) 	{
		note = addNote(note, "<h3>Titel</h3><p>" + ZU.trimInternal(inofficialTitle) + "</p>");
	}
	// sources if available
	if (ZU.xpathText(doc, "//h3[.='Fundstellen']")) {
		var sources = ZU.xpathText(doc, "//td[@class='TableUnten']/div[2]/div[4]");
		if (sources) {
			note = addNote(note, "<h3>Fundstellen</h3><p>" + ZU.trimInternal(sources) + "</p>");
		}
	}
	
	if (note.length !== 0) {
		item.notes.push({ note: note });
	}
	
	// saving a snapshot is currently not working properly
	// item.attachments = [{
	//	title: "Snapshot",
	//	document: doc
	// }];
	
	// stable document link, e.g. https://www.juris.de/perma?d=NJRE001662341
	var perma = ZU.trimInternal(ZU.xpathText(doc, '//div[@id="juris-document-permalink"]/@data-href')
		|| ZU.xpathText(doc, '//span[contains(@class, "docLayoutPermalinkItemLink")]') || '');
	item.url = perma || url;
	
	var pdfLink = ZU.xpathText(doc, '//div[@id="juris-document-pdf"]/@data-href')
		|| ZU.xpathText(doc, '//a[contains(@class, "button--pdf")]/@href');
	if (pdfLink) {
		item.attachments.push({
			title: "Full Text PDF",
			url: pdfLink,
			mimeType: "application/pdf"
		});
	}

	item.complete();
}

function scrapeCase(doc, url) {
	var item = new Zotero.Item('case');
	
	// court
	item.court = scrapeData.Gericht;
	// if there is additional information about the body inside the court (starting with a number), disregard it
	// examples:	BGH 1. Zivilsenat, LG Köln 26. Zivilkammer
	var m = item.court.match(/^[A-Za-zÖöÄäÜüß ]+/);
	if (m) item.court = ZU.trimInternal(m[0]);

	// add jurisdiction to item.extra - in accordance with citeproc-js - for compatability with Zotero-MLZ
	item.extra = "";
	if (item.court.indexOf('EuG') === 0) {
		item.extra += "jurisdiction: europa.eu";
	}
	else {
		item.extra += "jurisdiction: de";
	}
	
	// date
	var myDateString = scrapeData.Entscheidungsdatum;
	if (myDateString) {
		item.dateDecided = myDateString.replace(/(\d\d?)\.\s*(\d\d?)\.\s*(\d\d\d\d)/, "$3-$2-$1");
	}
	
	// docketNumber
	item.docketNumber = scrapeData.Aktenzeichen;
	
	// reporter citation, e.g. "WM 2023, 1839-1843"
	var fundstelle = scrapeData.Fundstelle;
	var fundstelleMatch = fundstelle && fundstelle.match(/^(.+?)\s+(\d+)\s*,\s*(\d+)/);
	if (fundstelleMatch) {
		item.reporter = ZU.trimInternal(fundstelleMatch[1]);
		item.reporterVolume = fundstelleMatch[2];
		item.firstPage = fundstelleMatch[3];
	}
	
	// ECLI from the documentHeader table, e.g. "ECLI:DE:LGSTUTT:2026:1218.7O45.26.00"
	if (scrapeData.ECLI) {
		var ecliMatch = scrapeData.ECLI.match(/ECLI:\s*[A-Za-z]{2}:[^:\s]{1,7}:\d{4}:[^:\s]{1,25}/i);
		if (ecliMatch) {
			item.extra += '\n' + ecliMatch[0].replace(/\s+/g, '');
		}
	}
	
	// type of decision. Save this in item.extra according to citeproc-js
	var decisionType = scrapeData.Dokumenttyp;
	if (/(Beschluss)|Beschl\./i.test(decisionType)) {
		item.extra += "\ngenre: Beschl.";
	}
	else if (/(Urteil)|(Urt\.)/i.test(decisionType)) {
		item.extra += "\ngenre: Urt.";
	}
	
	// decisions prepared by juris itself have no printed source (Fundstelle);
	// the collapsible "Fundstellen" box is present on every page, so check whether it holds anything
	var fundstellenBox = ZU.xpath(doc, "//h3[normalize-space(.)='Fundstellen']");
	var hasFundstellen = false;
	if (fundstellenBox.length) {
		var fundstellenText = ZU.trimInternal(fundstellenBox[0].parentNode.textContent)
			.replace(/^Fundstellen\s*/i, '')
			.replace(/weitere Fundstellen\s*\.{3}/i, '');
		hasFundstellen = !!ZU.trimInternal(fundstellenText);
	}
	if (!scrapeData.Fundstelle && !hasFundstellen) {
		item.extra += "\narchive: juris";
	}
	if (fundstelle && !fundstelleMatch) {
		item.extra += "\nFundstelle: " + fundstelle;
	}
	
	// name of decision (caseName) if availabe
	// since the CSL stylesheet does not have a "caseName" property, but uses only "title" we have to use other field => item.history (=CSL.references)
	// also, item.caseName and item.title are identical in Zotero. Therefore, we should not use item.caseName at all
	
	var caseName = scrapeData.Entscheidungsname;
	item.title = item.court + ", " + myDateString + " - " + item.docketNumber;
	if (caseName) {
		item.shortTitle = caseName;
		item.title += " - " + caseName;
	}
	
	finalize(doc, url, item);
}


function scrapeBook(doc, url) {
	var item = new Zotero.Item('book');
	var coins = getCoins(doc) || {};
	var lines = getTitlePageLines(doc);
	var text = ZU.xpathText(doc, '//div[contains(@class, "docLayoutText")]') || '';
	var werk = scrapeData.Werk || '';
	
	// jurisPK puts its title in separate blocks
	var productTitle = ZU.xpathText(doc, '//div[contains(@class, "docLayoutText")]//div[contains(@class, "st_prodtitel")]');
	var workTitle = ZU.xpathText(doc, '//div[contains(@class, "docLayoutText")]//div[contains(@class, "st_werktitel")]');
	
	var editionIndex = lines.findIndex(function (line) {
		return /\bAuflage\b|\bNeubearbeitung\b/i.test(line);
	});
	var sectionIndex = lines.findIndex(function (line) {
		return /^(herausgegeben von|Redaktor|Herausgeber)$/i.test(line);
	});
	
	var title = '';
	if (productTitle) {
		title = ZU.trimInternal(productTitle + (workTitle ? ': ' + workTitle : ''));
	}
	if (!title) {
		var end = lines.length;
		if (editionIndex !== -1) end = editionIndex;
		if (sectionIndex !== -1) end = Math.min(end, sectionIndex);
		var vonIndex = lines.indexOf('von');
		if (vonIndex !== -1) end = Math.min(end, vonIndex);
		title = lines.slice(0, end).join(' ');
	}
	if (!title) {
		title = coins['rft.btitle'] || coins['rft.title'] || werk;
	}
	item.title = title;
	
	// prefer the online edition (jurisPK), otherwise the first ISBN on the title page
	var isbnMatch = text.match(/ISBN\s+online:\s*([\d-]{10,})/i) || text.match(/\b(97[89][\d-]{10,})\b/);
	if (isbnMatch) {
		item.ISBN = ZU.cleanISBN(isbnMatch[1]);
	}
	
	var creators = [];
	if (sectionIndex !== -1 && /^herausgegeben von$/i.test(lines[sectionIndex])) {
		var namesEnd = editionIndex !== -1 ? editionIndex : lines.length;
		for (var i = sectionIndex + 1; i < namesEnd; i++) {
			parseNameList(stripRolePrefix(lines[i])).forEach(function (name) {
				creators.push({ name: name, type: 'editor' });
			});
		}
	}
	var von = lines.indexOf('von');
	if (von !== -1 && lines[von + 1]) {
		parseNameList(stripRolePrefix(lines[von + 1])).forEach(function (name) {
			creators.push({ name: name, type: 'author' });
		});
	}
	var red = lines.findIndex(function (line) {
		return /^Redaktor$/i.test(line);
	});
	if (red !== -1 && lines[red + 1]) {
		parseNameList(stripRolePrefix(lines[red + 1])).forEach(function (name) {
			creators.push({ name: name, type: 'editor' });
		});
	}
	if (!creators.length) {
		var labels = ZU.xpath(doc, '//div[contains(@class, "docLayoutText")]//div[contains(@class, "st_ueber")]');
		for (var j = 0; j < labels.length; j++) {
			if (/^(Gesamtherausgeber|Bandherausgeber):/i.test(labels[j].textContent)) {
				var sibling = labels[j].nextElementSibling;
				if (sibling) {
					parseNameList(sibling.textContent).forEach(function (name) {
						creators.push({ name: name, type: 'editor' });
					});
				}
			}
		}
	}
	if (!creators.length && werk) {
		var werkMatch = werk.match(/^([^,/]+),\s*(.+)$/);
		if (werkMatch) {
			creators.push({ name: werkMatch[1], type: 'author' });
		}
	}
	creators.forEach(function (creator) {
		item.creators.push(ZU.cleanAuthor(creator.name, creator.type, false));
	});
	
	if (editionIndex !== -1) {
		var editionLine = lines[editionIndex];
		var yearMatch = editionLine.match(/\b(\d{4})\b/);
		if (!yearMatch && /^\d{4}$/.test(lines[editionIndex + 1] || '')) {
			yearMatch = [lines[editionIndex + 1]];
		}
		if (yearMatch) {
			item.date = yearMatch[0];
		}
		var editionNum = editionNumber(editionLine);
		if (editionNum) {
			item.edition = editionNum;
		}
	}
	if (!item.date) {
		item.date = yearFrom(coins['rft.date']) || yearFrom(coins['rft.edition'])
			|| yearFrom(scrapeData.Werkstand) || yearFrom(scrapeData.Werksstand) || yearFrom(scrapeData.Auflage);
	}
	if (!item.edition && coins['rft.edition']) {
		var coinEdition = editionNumber(coins['rft.edition']);
		if (coinEdition) {
			item.edition = coinEdition;
		}
	}
	
	if (coins['rft.pub']) {
		// e.g. "C.F. Müller GmbH, Heidelberg"
		var pub = coins['rft.pub'].split(',').map(ZU.trimInternal);
		item.publisher = pub[0];
		if (pub.length > 1) {
			item.place = pub.slice(1).join(', ');
		}
	}
	if (!item.place && coins['rft.place']) {
		item.place = coins['rft.place'];
	}
	// e.g. "Verlag Dr. Otto Schmidt Köln KG"
	var publisherLine = lines.find(function (line) {
		return /\bVerlag\b/.test(line);
	});
	if (publisherLine) {
		var pubParts = publisherLine.split(',').map(ZU.trimInternal);
		if (pubParts.length > 1) {
			if (!item.publisher) {
				item.publisher = pubParts[0];
			}
			if (!item.place) {
				item.place = pubParts[1];
			}
		}
		else {
			if (!item.place) {
				var placeMatch = publisherLine.match(/([^\s,]+)\s+KG\s*$/);
				if (placeMatch) {
					item.place = placeMatch[1];
				}
			}
			if (!item.publisher) {
				item.publisher = ZU.trimInternal(publisherLine.replace(/\s+[^\s,]+\s+KG\s*$/, '').replace(/\s+KG\s*$/, ''));
			}
		}
	}
	
	if (item.ISBN) {
		try {
			lookupBook(item, function () {
				finalize(doc, url, item);
			});
		}
		catch (e) {
			Z.debug("ISBN lookup failed: " + e);
			finalize(doc, url, item);
		}
	}
	else {
		finalize(doc, url, item);
	}
}

function doWeb(doc, url) {
	var myType = detectWeb(doc, url);
	if (myType == 'book') {
		scrapeBook(doc, url);
	}
	else if (myType == 'case') {
		scrapeCase(doc, url);
	}
	else {
		scrape(doc, url, myType);
	}
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.juris.de/r3/search?query=DOKNR%3ASBLU000136614",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Der Schutz der äußeren Sicherheit Deutschlands durch das Strafrecht",
				"creators": [
					{
						"firstName": "Nina",
						"lastName": "Nestler",
						"creatorType": "author"
					}
				],
				"date": "2013",
				"issue": "125",
				"journalAbbreviation": "ZStW",
				"libraryCatalog": "Juris",
				"pages": "259-298",
				"publicationTitle": "Zeitschrift für die gesamte Strafrechtswissenschaft",
				"url": "https://www.juris.de/perma?d=NJLU000834733",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>KrWaffKontrG, AWG, StGB</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/search?query=DOKNR%3ASILU000241514",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Informantenschutz und Informantenhaftung",
				"creators": [
					{
						"firstName": "Michael",
						"lastName": "Fricke",
						"creatorType": "author"
					},
					{
						"firstName": "Martin",
						"lastName": "Gerecke",
						"creatorType": "author"
					}
				],
				"date": "2014",
				"journalAbbreviation": "AfP",
				"libraryCatalog": "Juris",
				"pages": "293-299",
				"publicationTitle": "Zeitschrift für das gesamte Medienrecht",
				"url": "https://www.juris.de/perma?d=NJLU000840798",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>Art 5 GG, Art 10 MRK, § 53 Abs 1 Nr 5 StPO, § 97 Abs 5 StPO, § 383 Abs 1 Nr 5 ZPO ... mehr</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/search?query=DOKNR%3AKORE316642014",
		"items": [
			{
				"itemType": "case",
				"caseName": "BGH, 15.05.2014 - I ZB 71/13 - Deus Ex",
				"creators": [],
				"dateDecided": "2014-05-15",
				"court": "BGH",
				"docketNumber": "I ZB 71/13",
				"extra": "jurisdiction: de\ngenre: Beschl.\narchive: juris",
				"shortTitle": "Deus Ex",
				"url": "https://www.juris.de/perma?d=NJRE001197493",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>§ 101 Abs 2 S 1 Nr 3 UrhG, § 101 Abs 9 S 1 UrhG, § 91 Abs 1 S 1 ZPO</p><h3>Titel</h3><p>Urheberrechtsverletzung im Internet: Erstattungsfähigkeit der Kosten des Verfahrens gegen einen Internet-Provider auf Auskunft über die Inhaber bestimmter IP-Adressen - Deus Ex</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/search?query=DOKNR%3AMWRE140003062",
		"items": [
			{
				"itemType": "case",
				"caseName": "VG Frankfurt, 04.11.2014 - 6 L 544/14.A, 6 L 544/14.A (PKH)",
				"creators": [],
				"dateDecided": "2014-11-04",
				"court": "VG Frankfurt",
				"docketNumber": "6 L 544/14.A, 6 L 544/14.A (PKH)",
				"extra": "jurisdiction: de\nECLI:DE:VGFRANK:2014:1104.6L544.14.A.0A\ngenre: Beschl.\narchive: juris",
				"url": "https://www.juris.de/perma?d=NJRE001199792",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>§ 71a Abs 1 AsylVfG 1992</p><h3>Titel</h3><p>Behandlung eines Asylantrages als Folgeantrag, der nach Ablehnung eines in einem EU-Mitgliedstaat (hier: Ungarn) gestellten Asylantrages abgelehnt worden war</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/search?query=DOKNR%3AJURE140017979",
		"items": [
			{
				"itemType": "case",
				"caseName": "LG Köln, 22.10.2014 - 26 O 142/13",
				"creators": [],
				"dateDecided": "2014-10-22",
				"court": "LG Köln",
				"docketNumber": "26 O 142/13",
				"extra": "jurisdiction: de\ngenre: Urt.\narchive: juris",
				"url": "https://www.juris.de/perma?d=NJRE001199892",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>§ 143 Abs 1 S 1 InsO, § 133 InsO</p><h3>Titel</h3><p>Anspruch des Insolvenzverwalters auf Rückgewähr der Leistungen nach Insolvenzanfechtung</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/search?query=DOKNR%3AKORE310852014",
		"items": [
			{
				"itemType": "case",
				"caseName": "BGH, 08.01.2014 - I ZR 169/12 - BearShare",
				"creators": [],
				"dateDecided": "2014-01-08",
				"court": "BGH",
				"docketNumber": "I ZR 169/12",
				"extra": "jurisdiction: de\ngenre: Urt.\narchive: juris",
				"shortTitle": "BearShare",
				"url": "https://www.juris.de/perma?d=NJRE001184150",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>§ 97 Abs 1 S 1 UrhG</p><h3>Titel</h3><p>Urheberrechtsverletzung durch Teilnahme an einer Internet-Musiktauschbörse; Haftung des Internetanschlussinhabers für Rechtsverletzungen volljähriger Familienangehöriger; tatsächliche Vermutung für eine Täterschaft des Anschlussinhabers und Umfang dessen sekundärer Darlegungslast - BearShare</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/search?query=DOKNR%3AKORE570922014",
		"items": [
			{
				"itemType": "case",
				"caseName": "EuGH, 27.03.2014 - C-314/12",
				"creators": [],
				"dateDecided": "2014-03-27",
				"court": "EuGH",
				"docketNumber": "C-314/12",
				"extra": "jurisdiction: europa.eu\ngenre: Urt.\narchive: juris",
				"url": "https://www.juris.de/perma?d=NJRE001178186",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>EGRL 29/2001 Art 3 Abs 2, EGRL 29/2001 Art 5 Abs 1, EGRL 29/2001 Art 5 Abs 2 Buchst b, EGRL 29/2001 Art 8 Abs 2, EGRL 29/2001 Art 8 Abs 3 ... mehr</p><h3>Titel</h3><p>Auslegung der Urheberrechtsrichtlinie auf Vorabentscheidungsersuchen eines österreichischen Gerichts: Gerichtliche Anordnung einer unbestimmten Website-Zugangssperrung gegenüber einem Anbieter von Internetzugangsdiensten wegen Urheberrechtsverletzungen</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/document/sps-OVS-K-ERMAN-T0000",
		"items": [
			{
				"itemType": "book",
				"title": "Erman Bürgerliches Gesetzbuch Kommentar mit Nebengesetzen (AGG, BVersTG, EGBGB, ErbbauRG, ProdhaftG, VBVG, VersAusglG, WEG - teils in Auszügen) und Internationalem Privatrecht",
				"creators": [
					{
						"firstName": "Harm Peter",
						"lastName": "Westermann",
						"creatorType": "editor"
					},
					{
						"firstName": "Barbara",
						"lastName": "Grunewald",
						"creatorType": "editor"
					},
					{
						"firstName": "Jan",
						"lastName": "Lieder",
						"creatorType": "editor"
					}
				],
				"date": "2027",
				"edition": "18",
				"libraryCatalog": "Juris",
				"place": "Köln",
				"publisher": "Verlag Dr. Otto Schmidt",
				"url": "https://www.juris.de/perma?d=sps-OVS-K-ERMAN-T0000",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/document/samson-sdg323STAUD2026BGB0249-0254TITELSEITE",
		"items": [
			{
				"itemType": "book",
				"title": "J. von Staudingers Kommentar zum Bürgerlichen Gesetzbuch mit Einführungsgesetz und Nebengesetzen Buch 2 Recht der Schuldverhältnisse §§ 249-254 (Schadensersatzrecht)",
				"creators": [
					{
						"firstName": "Clemens",
						"lastName": "Höpfner",
						"creatorType": "author"
					},
					{
						"firstName": "Carsten",
						"lastName": "Herresthal",
						"creatorType": "editor"
					}
				],
				"date": "2026",
				"edition": "Neubearb. 2026",
				"libraryCatalog": "Juris",
				"place": "Berlin",
				"publisher": "Otto Schmidt / De Gruyter Verlag OHG",
				"url": "https://www.juris.de/perma?d=samson-sdg323STAUD2026BGB0249-0254TITELSEITE",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/document/jpr-NLBG000001122",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Zulässigkeit eines digitalen Vertragsdokumenten-Generators: Kein Verstoß gegen RDG",
				"creators": [
					{
						"firstName": "Hans Christian",
						"lastName": "Schwenker",
						"creatorType": "author"
					},
					{
						"firstName": "Herbert",
						"lastName": "Geisler",
						"creatorType": "editor"
					}
				],
				"date": "2022-01-28",
				"extra": "Anmerkung zu: BGH 1. Zivilsenat, Urteil vom 09.09.2021 - I ZR 113/20",
				"issue": "2/2022",
				"journalAbbreviation": "jurisPR-BGHZivilR",
				"libraryCatalog": "Juris",
				"pages": "Anm. 5",
				"publicationTitle": "jurisPR-BGHZivilR",
				"url": "https://www.juris.de/perma?d=jpr-NLBG000001122",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>§ 1 RDG, § 3 RDG, § 2 RDG, § 5 RDG</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/document/jzs-WuM-2026-11-001-649",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Bitte recht freundlich",
				"creators": [
					{
						"firstName": "David",
						"lastName": "Lang",
						"creatorType": "author"
					}
				],
				"date": "2026",
				"journalAbbreviation": "WuM",
				"libraryCatalog": "Juris",
				"pages": "649-657",
				"publicationTitle": "Wohnungswirtschaft & Mietrecht",
				"url": "https://www.juris.de/perma?d=jzs-WuM-2026-11-001-649",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/document/jzs-WM-2023-39-005-1839",
		"items": [
			{
				"itemType": "case",
				"caseName": "BGH, 20.07.2023 - III ZR 267/20",
				"creators": [],
				"dateDecided": "2023-07-20",
				"court": "BGH",
				"docketNumber": "III ZR 267/20",
				"extra": "jurisdiction: de\ngenre: Urt.",
				"firstPage": "1839",
				"reporter": "WM",
				"reporterVolume": "2023",
				"url": "https://www.juris.de/perma?d=jzs-WM-2023-39-005-1839",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>§ 826 BGB, § 823 BGB, § 6 EG-FGV, § 27 EG-FGV, Verordnung (EG) Nr. 715/2007 Art. 5</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/document/jpr-NLBG000014026",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Zwangsmaßnahmen des Jugendamtes: Amtspflichten, Verschulden der Mitarbeiter, rechtmäßiges Alternativverhalten, zumutbarer Primärrechtsschutz",
				"creators": [
					{
						"firstName": "Peter",
						"lastName": "Itzel",
						"creatorType": "author"
					},
					{
						"firstName": "Markus",
						"lastName": "Würdinger",
						"creatorType": "editor"
					}
				],
				"date": "2026-11-27",
				"extra": "Anmerkung zu: BGH 3. Zivilsenat, Urteil vom 08.10.2026 - III ZR 34/25",
				"issue": "24/2026",
				"journalAbbreviation": "jurisPR-BGHZivilR",
				"libraryCatalog": "Juris",
				"pages": "Anm. 2",
				"publicationTitle": "jurisPR-BGHZivilR",
				"url": "https://www.juris.de/perma?d=jpr-NLBG000014026",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Normen</h3><p>§ 42 SGB 8, § 8a SGB 8, § 839 BGB</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/document/sps-OVS-K-ERMAN-D0776.0021",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "§ 433 Vertragstypische Pflichten beim Kaufvertrag",
				"creators": [
					{
						"firstName": "",
						"lastName": "Grunewald",
						"creatorType": "author"
					}
				],
				"date": "2026",
				"edition": "18",
				"encyclopediaTitle": "Erman, BGB, Kommentar mit Nebengesetzen (AGG, BeurkG, BVersTG, EGBGB, ErbbauRG, ProdhaftG, VBVG, VersAusglG, WEG und Internationalem Recht)",
				"libraryCatalog": "Juris",
				"publisher": "Verlag Dr. Otto Schmidt",
				"url": "https://www.juris.de/perma?d=sps-OVS-K-ERMAN-D0776.0021",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.juris.de/r3/document/samson-CFMHBDSR6D0020030903",
		"items": [
			{
				"itemType": "bookSection",
				"title": "Europäisierung des Strafrechts",
				"creators": [
					{
						"firstName": "",
						"lastName": "Esser",
						"creatorType": "author"
					},
					{
						"firstName": "",
						"lastName": "Hilgendorf",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Kudlich",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Valerius",
						"creatorType": "editor"
					}
				],
				"date": "2022",
				"edition": "1",
				"bookTitle": "Hilgendorf/Kudlich/Valerius, Handbuch des Strafrechts",
				"libraryCatalog": "Juris",
				"place": "Heidelberg",
				"publisher": "C.F. Müller GmbH",
				"url": "https://www.juris.de/perma?d=samson-CFMHBDSR6D0020030903",
				"attachments": [
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	}
]
/** END TEST CASES **/
