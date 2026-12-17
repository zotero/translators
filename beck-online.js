{
	"translatorID": "e8544423-1515-4daf-bb5d-3202bf422b58",
	"label": "beck-online",
	"creator": "Philipp Zumstein, Lukas Collier",
	"target": "^https?://beck[-.]online\\.beck\\.de/",
	"minVersion": "3.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-10 17:54:43"
}


/*
	***** BEGIN LICENSE BLOCK *****

	beck-online Translator, Copyright © 2014 Philipp Zumstein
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


var mappingClassNameToItemType = {
	ZAUFSATZ: 'journalArticle',
	ZRSPR: 'case', // Rechtssprechung
	ZRSPRAKT: 'case',
	BECKRS: 'case',
	ZENTB: 'journalArticle', // Entscheidungsbesprechung
	ZBUCHB: 'journalArticle', // Buchbesprechung
	ZSONST: 'journalArticle', // Sonstiges, z.B. Vorwort,
	LSK: 'journalArticle', // Artikel in Leitsatzkartei
	ZINHALTVERZ: 'multiple', // Inhaltsverzeichnis
	KOMMENTAR: 'encyclopediaArticle',
	ALTEVERSION: 'encyclopediaArticle',
	'ALTEVERSION KOMMENTAR': 'encyclopediaArticle',
	HANDBUCH: 'encyclopediaArticle',
	BUCH: 'book',
	// ? 'FESTSCHRIFT' : 'bookSection'
};

// build a regular expression for author cleanup in authorRemoveTitlesEtc()
var authorTitlesEtc = ['\\/',
	'Dr\\.',
	'Univ\\.-',
	'\\b[ji]ur\\.',
	'\\bh\\. c\\.',
	'Prof\\.',
	'Professor(?:in)?',
	'\\bwiss\\.',
	'Mitarbeiter(?:in)?',
	'RA,?',
	'PD',
	'FAArbR',
	'Fachanwalt für Insolvenzrecht',
	'Rechtsanw[aä]lt(?:e|in)?',
	'Richter am (?:AG|LG|OLG|BGH)',
	'\\bRi(?:AG|LG|OLG|BGH|VG|OVG|BSG|BFH|ArbG|SG|FG)\\b',
	'\\bhabil\\.',
	'\\bzur Fussnote',
	'LL\\.\\s?M\\.(?: \\(UCLA\\))?',
	'^Von',
	"\\*"];
var authorRegEx = new RegExp(authorTitlesEtc.join('|'), 'g');


// the "Gesamte Vorschrift" link or norm classes mark a law (Gesetz)
function isStatute(doc) {
	var link = doc.getElementById("dokgesamtansichtlink");
	if (link && link.textContent.includes("Gesamte Vorschrift")) {
		return true;
	}
	var dok = doc.getElementById("dokument");
	if (dok && dok.className && /\b(gesparagr|gesetz|neurlex)\b/i.test(dok.className)) {
		return true;
	}
	var dokcontent = doc.getElementById("dokcontent");
	if (dokcontent) {
		var filename = dokcontent.getAttribute("data-filename") || "";
		// newer acts live under "ges_neurlex" (ges_neurlex/32017/eu_vo_...)
		if (/(?:%2F|[\\/])ges[a-z_]*(?:%2F|[\\/])/i.test(filename)) {
			return true;
		}
	}
	return false;
}

// the Beck'sche Leitsatz-Kartei is served under "ents/lsk" but with the class
// of a court decision; only article records carry the metadata box, records
// on decisions are left to the case scraper
function isLSK(doc, url) {
	return /bibdata(?:%2F|[\\/])ents(?:%2F|[\\/])lsk(?:%2F|[\\/])/i.test(url || "")
		&& !!doc.querySelector('.beckrsbox .title');
}

// "Gesamte Vorschrift": the whole act rather than a single provision
function isGesamtversion(doc) {
	if (doc.getElementById('gesamtversion')) {
		return true;
	}
	var dokcontent = doc.getElementById('dokcontent');
	var filename = (dokcontent && dokcontent.getAttribute('data-filename')) || '';
	return /gesamtversionen/i.test(filename);
}

function detectWeb(doc, url) {
	var dokument = doc.getElementById("dokument");
	if (!dokument) {
		if (isStatute(doc)) {
			return "statute";
		}
		return getSearchResults(doc, true) ? "multiple" : false;
	}

	// LSK records are served with the class of a court decision; scrape()
	// recognises them by their path, so detection has to do the same
	if (isLSK(doc, url)) {
		return "journalArticle";
	}

	var type = mappingClassNameToItemType[dokument.className.toUpperCase()];
	// Z.debug(dokument.className.toUpperCase());
	if (type == 'multiple') {
		return getSearchResults(doc, true) ? "multiple" : false;
	}
	
	if (!type && isStatute(doc)) {
		return "statute";
	}
	
	return type;
}

function getSearchResults(doc, checkOnly) {
	var items = {}, found = false,
		rows = ZU.xpath(doc, '//div[@class="inh"]//span[@class="inhdok"]//a | //div[@class="autotoc"]//a | //div[@id="trefferliste"]//a[@class="sndline"]');

	for (var i = 0; i < rows.length; i++) {
		// rows[i] contains an invisible span with some text, which we have to exclude, e.g.
		//   <span class="unsichtbar">BKR Jahr 2014 Seite </span>
		//   Dr. iur. habil. Christian Hofmann: Haftung im Zahlungsverkehr
		var title = ZU.trimInternal(ZU.xpathText(rows[i], './text()[1]'));
		var link = rows[i].href;
		if (!link || !title) continue;
		
		if (checkOnly) return true;
		found = true;
		
		items[link] = title;
	}
	
	return found ? items : false;
}

function doWeb(doc, url) {
	if (detectWeb(doc, url) == "multiple") {
		Zotero.selectItems(getSearchResults(doc), function (items) {
			if (!items) {
				return;
			}
			var articles = [];
			for (var i in items) {
				articles.push(i);
			}
			ZU.processDocuments(articles, scrape);
		});
	}
	else {
		scrape(doc, url);
	}
}

function authorRemoveTitlesEtc(authorStr) {
	// example 1: Dr. iur. Carsten Peter
	// example 2: Rechtsanwälte Christoph Abbott
	// example 3: Professor Dr. Klaus Messer
	return ZU.trimInternal(ZU.trimInternal(authorStr).replace(authorRegEx, ""));
}

// title page entries end with the degrees, e.g. "Jürgen Kühling, LL. M."
function cleanBookName(name) {
	return authorRemoveTitlesEtc(ZU.trimInternal(name))
		// e.g. "Alexander Dix, (Lond.)"
		.replace(/[\s,;:]+$/, '')
		.replace(/,\s*\([^)]*\)$/, '');
}

// whether an item already has a creator with this name
function hasCreator(item, name) {
	var parts = name.split(' ');
	var lastName = parts.pop().toLowerCase();
	var firstName = parts.join(' ').toLowerCase();
	for (let creator of item.creators) {
		if ((creator.lastName || '').toLowerCase() == lastName
			&& (creator.firstName || '').toLowerCase() == firstName) {
			return true;
		}
	}
	return false;
}

// The header table prefixes the title with the author's surname(s), e.g.
// "Bruns: Kündigungsbeschränkung ...". Remove that prefix only if every
// surname matches a scraped creator.
function removeAuthorPrefixFromTitle(title, creators) {
	var match = title.match(/^([^:]+):\s*(.+)$/);
	if (!match) return title;
	var surnames = match[1].split("/");
	for (let i = 0; i < surnames.length; i++) {
		var surname = ZU.trimInternal(surnames[i]);
		var isAuthor = false;
		for (let j = 0; j < creators.length; j++) {
			if (creators[j].lastName && ZU.trimInternal(creators[j].lastName) === surname) {
				isAuthor = true;
				break;
			}
		}
		if (!isAuthor) {
			return title;
		}
	}
	return ZU.trimInternal(match[2]);
}

// Editors in the citation line are prefixed with a label ("Hrsg.",
// "Hrsg:", "GesamtHrsg:"); the label is not part of any name
function addEditors(item, editorString) {
	var editors = editorString.split("/");
	for (let i = 0; i < editors.length; i++) {
		var editor = ZU.trimInternal(editors[i])
			.replace(/^(?:Gesamt\s*)?Hrsg\.?\s*:?\s*(?:v\.|von)?\s*/i, "");
		if (!editor || /^(?:Gesamt\s*)?(?:Hrsg|Hg)\.?$/i.test(editor)) {
			continue;
		}
		var creator = ZU.cleanAuthor(editor, 'editor', false);
		if (creator && creator.lastName) {
			item.creators.push(creator);
		}
	}
}

function scrapeKommentar(doc, url) {
	var item = new Zotero.Item("encyclopediaArticle");
	
	item.title = ZU.xpathText(doc, '//div[@class="dk2"]//span[@class="ueber"]');
	
	var authorText = ZU.xpathText(doc, '//div[@class="dk2"]//span[@class="autor"]');
	if (authorText) {
		var authors = authorText.split("/");
		for (let i = 0; i < authors.length; i++) {
			item.creators.push(ZU.cleanAuthor(authors[i], 'author', false));
		}
	}
	
	// e.g. a) Beck'scher Online-Kommentar BGB, Bamberger/Roth
	// e.g. b) Langenbucher/Bliesener/Spindler, Bankrechts-Kommentar
	// e.g. c) Scherer, Münchener Anwaltshandbuch Erbrecht
	var citationFirst = ZU.xpathText(doc, '//div[@class="dk2"]//span[@class="citation"]/text()[following-sibling::br and not(preceding-sibling::br)]', null, ' ') || '';// e.g. Beck'scher Online-Kommentar BGB, Bamberger/Roth
	var pos = citationFirst.lastIndexOf(",");
	if (pos > 0) {
		item.publicationTitle = ZU.trimInternal(citationFirst.substr(0, pos));
		var editorString = citationFirst.substr(pos + 1);
		
		if ((!editorString.includes("/") && item.publicationTitle.includes("/"))
			|| editorString.toLowerCase().includes("handbuch")
			|| editorString.toLowerCase().includes("kommentar")
		) {
			var temp = item.publicationTitle;
			item.publicationTitle = ZU.trimInternal(editorString);
			editorString = temp;
		}
		editorString = editorString.replace(/, /g, '');
		
		addEditors(item, editorString);
	}
	else {
		// e.g. Münchener Kommentar zum BGB
		// from https://beck-online.beck.de/?vpath=bibdata%2fkomm%2fmuekobgb_7_band2%2fbgb%2fcont%2fmuekobgb.bgb.p305.htm
		item.publicationTitle = ZU.trimInternal(citationFirst);
	}
	
	var editionText = ZU.xpathText(doc, '//div[@class="dk2"]//span[@class="citation"]/text()[preceding-sibling::br]');
	if (editionText) {
		// e.g. "GesamtHrsg: Gsell/Krüger/Lorenz/Reymann Hrsg: Brückner Stand:" -
		// the GesamtHrsg names are the encyclopedia's editors, the volume
		// editor (Hrsg) is ignored and there is no edition
		var gesamtHrsg = editionText.match(/Gesamt\s*Hrsg\.?\s*:?\s*(.+?)(?=\s+(?:Gesamt\s*)?Hrsg\.?\s*:?|\s+Stand\b|$)/i);
		if (gesamtHrsg) {
			addEditors(item, gesamtHrsg[1]);
		}
		// "Stand: 01.02.2016" is a date, not an edition
		else if (!/^\D*\d{1,2}\.\d{1,2}\.\d{4}/.test(editionText)) {
			var editionNumber = editionText.match(/\d+/);
			item.edition = editionNumber ? editionNumber[0] : editionText;
		}
	}
	item.date = ZU.xpathText(doc, '//div[@class="dk2"]//span[@class="stand"]');
	if (!item.date && editionText && editionText.match(/\d{4}$/)) {
		item.date = editionText.match(/\d{4}$/)[0];
	}

	finalize(doc, url, item);
}


// scrape documents that are only in the beck-online "Leitsatz-Kartei", i.e.
// where only information about the article, not the article itself is in beck-online
function scrapeLSK(doc, url) {
	var item = new Zotero.Item(mappingClassNameToItemType.LSK);
	
	// the records are served with the class of a court decision; author, title
	// and source are listed in a metadata box ("Titel:", "Autoren:",
	// "Fundstellen:")
	item.title = cleanNodeText(doc.querySelector('.beckrsbox .title p'));
	
	var authorNodes = doc.querySelectorAll('.beckrsbox .authorline p');
	for (let node of authorNodes) {
		var author = authorRemoveTitlesEtc(ZU.trimInternal(node.textContent));
		if (author) {
			item.creators.push(ZU.cleanAuthor(author, 'author', false));
		}
	}
	
	// src => journalTitle, date and pages
	// example 1: "Ganzhorn, CR 2014, 492"
	// example 2: "Beale, ZStrW Bd. 126, 27"
	// example 3: "EuZW-Sonderausgabe 1/2020 2026, 14"
	var src = cleanNodeText(doc.querySelector('.beckrsbox .fundstelle span.zit'));
	var m = src.match(/([^,]+?)(\b\d{4})?,\s*(\d+)$/);
	if (m) {
		item.pages = m[3];
		if (m[2]) item.date = m[2];
		item.publicationTitle = ZU.trimInternal(m[1]);
		item.journalAbbreviation = item.publicationTitle;
		
		// if src is like example 3, then extract the volume
		var tmp = item.publicationTitle.match(/(^[A-Za-z]+) Bd\. (\d+)/);
		if (tmp) {
			item.publicationTitle = tmp[1];
			item.journalAbbreviation = item.publicationTitle;
			item.volume = tmp[2];
		}
	}

	finalize(doc, url, item);
}


function scrapeBook(doc, url) {
	var item = new Zotero.Item("book");
	item.title = text(doc, '#titelseitetext .tptitle');
	item.shortTitle = attr(doc, '.bf_selected span[title]', 'title');
	var creatorType = "author";
	var contributorsAreNext = false;
	var contributors;
	var spaces = doc.querySelectorAll('#titelseitetext .tpspace');
	for (let space of spaces) {
		// older title pages have no .tptitle; keep the title empty so that
		// scrapeOldTitlePage() runs below
		if (item.title && space.textContent.includes("Kommentar")) {
			item.title += ": Kommentar";
		}
		if (space.textContent.includes("Herausgegeben")) {
			creatorType = "editor";
		}
		// e.g. "4. Auflage 2024"
		if (space.textContent.includes("Auflage")) {
			let parts = space.textContent.split("Auflage");
			// e.g. "2. erweiterte und aktualisierte Auflage 2013"
			let editionNumber = parts[0].match(/\d+/);
			item.edition = editionNumber ? editionNumber[0] : parts[0].trim();
			item.date = ZU.trimInternal(parts[1]);
		}
		
		if (contributorsAreNext) {
			contributors = space.textContent.split("; ");
			contributorsAreNext = false;
		}
		if (space.textContent.includes("Bearbeitet")) {
			contributorsAreNext = true;
		}
	}
	var creators = doc.querySelectorAll('#titelseitetext .tpauthor');
	for (let creator of creators) {
		var creatorName = cleanBookName(creator.textContent);
		if (creatorName) {
			item.creators.push(ZU.cleanAuthor(creatorName, creatorType));
		}
	}
	if (contributors) {
		for (let contributor of contributors) {
			var contributorName = cleanBookName(contributor);
			// The editors are listed again as contributors; the list is only
			// needed to complete names that appear as surname only, so drop
			// the duplicate
			if (!contributorName || hasCreator(item, contributorName)) {
				continue;
			}
			item.creators.push(ZU.cleanAuthor(contributorName, "contributor"));
		}
	}
	
	// the imprint holds "ISBN 978 3 406 80263 8"
	var isbn = text(doc, '#titelseitetext .__beck_titelei_impressum_isbn');
	item.ISBN = (isbn || '').replace(/^ISBN\s*/i, '').replace(/[\s-]/g, '') || null;
	
	// the copyright line is one of several imprint paragraphs
	var rights = null;
	var imprint = doc.querySelectorAll('#titelseitetext .__beck_titelei_impressum_p');
	for (let node of imprint) {
		var imprintLine = ZU.trimInternal(node.textContent);
		if (imprintLine.startsWith('©')) {
			rights = imprintLine;
			break;
		}
	}
	item.rights = rights;
	if (item.rights && item.rights.includes("Beck")) {
		item.publisher = "Verlag C. H. Beck";
		item.place = "München";
	}
	
	// older books still print the title page as plain paragraphs
	if (!item.title) {
		scrapeOldTitlePage(doc, item);
	}
	
	finalize(doc, url, item);
}

// Title pages of older books have neither .tptitle nor .tpspace, only a run of
// paragraphs, e.g. "Werner Bachmeier | Autokauf | Rechtshandbuch Autokauf |
// Neu- und Gebrauchtwagen ... | von | Werner Bachmeier | ... 2. erweiterte und
// aktualisierte Auflage | Verlag C.H.Beck München 2013 | ISBN 978 3 406 64803 8"
function scrapeOldTitlePage(doc, item) {
	var titelei = doc.getElementById('titelseitetext');
	if (!titelei) return;
	
	var paragraphs = [];
	var nodes = titelei.querySelectorAll('p');
	for (let node of nodes) {
		var value = ZU.trimInternal(node.textContent);
		if (value) {
			paragraphs.push({ text: value, bold: !!node.querySelector('em.bold_on') });
		}
	}
	
	// the bold lines hold the title, the subtitle, the author and the imprint
	var bold = [];
	for (let paragraph of paragraphs) {
		if (paragraph.bold) bold.push(paragraph.text);
	}
	item.title = bold[0] || (paragraphs[0] && paragraphs[0].text);
	
	for (let paragraph of paragraphs) {
		var match;
		if (!item.edition && (match = paragraph.text.match(/(\d+)\.\s*(?:erweiterte|aktualisierte|überarbeitete|neubearbeitete)?[^.]*\bAuflage/i))) {
			item.edition = match[1];
		}
		if (!item.ISBN && (match = paragraph.text.match(/\bISBN[^\d]*([\d][\d\s-]{9,})/i))) {
			item.ISBN = match[1].replace(/[\s-]/g, '');
		}
		if (!item.rights && paragraph.text.startsWith('©')) {
			item.rights = paragraph.text;
		}
	}
	
	// the author follows the "von" line
	for (let i = 0; i < paragraphs.length; i++) {
		if (!/^von$/i.test(paragraphs[i].text)) continue;
		for (let j = i + 1; j < paragraphs.length; j++) {
			if (!paragraphs[j].bold) continue;
			item.creators.push(ZU.cleanAuthor(authorRemoveTitlesEtc(paragraphs[j].text), 'author'));
			break;
		}
		break;
	}
	
	for (let line of bold) {
		if (!/C\.\s?H\.\s?Beck/i.test(line)) continue;
		item.publisher = "Verlag C. H. Beck";
		if (/München/.test(line)) item.place = "München";
		var year = line.match(/\b(?:19|20)\d{2}\b/);
		if (year) item.date = year[0];
		break;
	}
}

function addNote(originalNote, newNote) {
	if (originalNote.length == 0) {
		originalNote = "<h2>Additional Metadata</h2>" + newNote;
	}
	else {
		originalNote += newNote;
	}
	return originalNote;
}

// ECLI of the decision itself, e.g. "ECLI:DE:BGH:2014:150514XBZB7113.0"
function findEcli(scope) {
	return scope && scope.textContent.match(/ECLI:\s*[A-Za-z]{2}:[^:\s]{1,7}:\d{4}:[^:\s]{1,25}/i);
}

function scrapeCase(doc, url) {
	var documentClassName = doc.getElementById("dokument").className.toUpperCase();
	
	var item = new Zotero.Item('case');
	var note = "";
		
	// case name
	// in some cases, the caseName is in a separate <span>
	var caseName = ZU.xpathText(doc, '//div[@class="titel sbin4"]/h1/span');
	// if not, we have to extract it from the title
	if (!caseName) {
		var caseDescription = ZU.xpathText(doc, '//div[contains(@class, "titel")]/h1');
		if (caseDescription) {
			// take everything after the last slash
			var tmp = caseDescription.split(/\s[-–]\s/);
			caseName = tmp[tmp.length - 1];
			// sometimes the caseName is enclosed in („”)
			tmp = caseDescription.match(/\(„([^”)]+)”\)/);
			if (tmp) {
				caseName = ZU.trimInternal(tmp[1]);
			}
			if (caseDescription != caseName) {
				// save the former title (which is mostly a description of the case by the journal it is published in) in the notes
				note = addNote(note, "<h3>Beschreibung</h3><p>" + ZU.trimInternal(caseDescription) + "</p>");
			}
		}
		if (caseName) {
			// e.g. NJW 1991, 1471: the heading ends with a footnote marker
			item.shortTitle = caseName.replace(/\s*zur Fussnote[\s\S]*$/, '')
				.trim()
				.replace(/^\*|\*$/, '')
				.trim();
		}
	}
	
	var courtLine = ZU.xpath(doc, '//div[contains(@class, "gerzeile")]/p')[0];
	var alternativeLine = "";
	var alternativeData = [];
	if (courtLine) {
		item.court = ZU.xpathText(courtLine, './span[@class="gericht"] | ./span[@class="GERICHT"]');
	}
	else {
		// Some decisions have no court line, only a single line such as
		// "OLG Köln: Beschluss vom 23.03.2012 - 6 U 67/11". That is rare, so
		// no test case covers this branch.
		alternativeLine = ZU.xpathText(doc, '//span[@class="entscheidung"]') || '';
		// example: OLG Köln: Beschluss vom 23.03.2012 - 6 U 67/11
		alternativeData = alternativeLine.match(/^([A-Za-zÖöÄäÜüß ]+): \b(.*?Urteil|.*?Urt\.|.*?Beschluss|.*?Beschl\.) vom (\d\d?\.\s*\d\d?\.\s*\d\d\d\d) - ([\w\s/]*)/i) || [];
		item.court = alternativeData[1] ? ZU.trimInternal(alternativeData[1]) : '';
	}
	
	// add jurisdiction to item.extra - in accordance with citeproc-js - for compatability with Zotero-MLZ
	item.extra = "";
	if (!item.court) {
		item.court = "";
	}
	if (item.court.indexOf('EuG') == 0) {
		item.extra += "Jurisdiction: europa.eu";
	}
	else {
		item.extra += "Jurisdiction: de";
	}
	
	var decisionDateStr = ZU.xpathText(doc, '(//span[@class="edat"] | //span[@class="EDAT"] | //span[@class="datum"])[1]');
	if (decisionDateStr === null) {
		decisionDateStr = alternativeData[3];
	}
	// e.g. 24. 9. 2001 or 24-9-1990
	item.dateDecided = (decisionDateStr || "").replace(/(\d\d?)[.-]\s*(\d\d?)[.-]\s*(\d\d\d\d)/, "$3-$2-$1");
	
	item.docketNumber = ZU.xpathText(doc, '(//span[@class="az"])[1]');
	if (item.docketNumber === null) {
		item.docketNumber = alternativeData[4];
	}
	
	// ECLI from the metadata box, e.g. "ECLI:DE:BGH:2014:150514XBZB7113.0";
	// the text itself may cite other decisions by their ECLI, so the body is
	// not searched. Some pages only carry the ECLI in the footer block.
	var ecliMatch = findEcli(doc.querySelector('.beckrsbox')) || findEcli(doc.querySelector('.ecliBottom'));
	if (ecliMatch) {
		item.extra += '\n' + ecliMatch[0].replace(/\s+/g, '');
	}
	
	if (item.court && decisionDateStr && item.docketNumber) {
		item.title = item.court + ", " + decisionDateStr + " - " + item.docketNumber;
	}
	else {
		item.title = [item.court, decisionDateStr, item.docketNumber].filter(Boolean).join(", ");
	}
	if (item.shortTitle) {
		item.title = item.title ? item.title + " - " + item.shortTitle : item.shortTitle;
	}
	
	var decisionType;
	if (courtLine) {
		item.history = ZU.xpathText(courtLine, './span[@class="vorinst"]');
	
		// type of decision. Save this in item.extra according to citeproc-js
		decisionType = ZU.xpathText(courtLine, './span[@class="etyp"]');
	}
	
	if (!decisionType) {
		decisionType = alternativeData[2];
	}
	
	if (decisionType) {
		if (/Beschluss|Beschl\./i.test(decisionType)) {
			item.extra += "\nGenre: Beschl.";
		}
		else if (/Urteil|(Urt\.)/i.test(decisionType)) {
			item.extra += "\nGenre: Urt.";
		}
	}
	
	// code to scrape the BeckRS source, if available
	// example: BeckRS 2013, 06445
	var beckRSline = ZU.xpathText(doc, '//span[@class="fundstelle"]');
	var beckRSsrc = beckRSline && beckRSline.match(/^([^,]+)\s(\d{4})\s*,\s*(\d+)/);
	if (!beckRSsrc) {
		// fall back to the citation in the URL,
		// e.g. vpath=bibdata/ents/beckrs/2022/cont/beckrs.2022.3546.htm
		var beckRSurl = url.match(/ents(?:%2F|\/)beckrs(?:%2F|\/)\d{4}(?:%2F|\/)cont(?:%2F|\/)beckrs\.(\d{4})\.(\d+)\.htm/i);
		if (beckRSurl) {
			beckRSsrc = ["BeckRS " + beckRSurl[1] + ", " + beckRSurl[2], "BeckRS", beckRSurl[1], beckRSurl[2]];
		}
	}
	if (beckRSsrc) {
		item.reporter = beckRSsrc[1];
		item.reporterVolume = beckRSsrc[2];
		item.firstPage = beckRSsrc[3];
	}
	else if (beckRSline) {
		// Fundstelle that we could not parse -- keep it in the notes
		note = addNote(note, "<h3>Fundstelle</h3><p>" + ZU.trimInternal(beckRSline) + "</p>");
	}

	var otherCitationsText = ZU.xpathText(doc, '//div[@id="parallelfundstellenNachDokument"]');
	if (otherCitationsText) {
		note = addNote(note, "<h3>Parallelfundstellen</h3><p>" + otherCitationsText.replace(/\n/g, "").replace(/\s+/g, ' ').trim() + "</p>");
	}
	var basedOnRegulations = ZU.xpathText(doc, '//div[contains(@class,"normenk")]');
	if (basedOnRegulations) {
		note = addNote(note, "<h3>Normen</h3><p>" + ZU.trimInternal(basedOnRegulations) + "</p>");
	}
	
	item.abstractNote = ZU.xpathText(doc, '//div[@class="abstract" or @class="leitsatz"]');
	if (item.abstractNote) {
		item.abstractNote = item.abstractNote.replace(/\n\s*\n/g, "\n");
	}

	// there is additional information if the case is published in a journal
	if (documentClassName == 'ZRSPR') {
		// short title of publication, publication year
		item.reporter = ZU.xpathText(doc, '//div[@id="toccontent"]/ul/li/a[2]');
		item.reporterVolume = ZU.xpathText(doc, '//div[@id="toccontent"]/ul/li/ul/li/a[2]');
		// long title of publication
		var publicationTitle = ZU.xpathText(doc, '//li[@class="breadcurmbelemenfirst"]');
		if (publicationTitle) {
			note = addNote(note, "<h3>Zeitschrift Titel</h3><p>" + ZU.trimInternal(publicationTitle) + "</p>");
		}

		item.pages = citationPages(doc);
	}
	
	if (note.length != 0) {
		item.notes.push({ note: note });
	}
	
	finalize(doc, url, item);
}


function scrape(doc, url) {
	var dokument = doc.getElementById("dokument");
	if (!dokument) {
		throw new Error("Could not find element with ID 'dokument'. "
		+ "Probably attempting to scrape multiples with no access.");
	}
	var documentClassName = dokument.className.toUpperCase();

	// use different scraping function for documents in LSK
	if (documentClassName == 'LSK' || isLSK(doc, url)) {
		scrapeLSK(doc, url);
		return;
	}
	if (documentClassName == 'BUCH') {
		scrapeBook(doc, url);
		return;
	}
	if (mappingClassNameToItemType[documentClassName] == 'case') {
		scrapeCase(doc, url);
		return;
	}
	if (mappingClassNameToItemType[documentClassName] == 'encyclopediaArticle') {
		scrapeKommentar(doc, url);
		return;
	}
	if (!mappingClassNameToItemType[documentClassName] && isStatute(doc)) {
		scrapeStatute(doc, url);
		return;
	}

	var item;
	if (mappingClassNameToItemType[documentClassName]) {
		item = new Zotero.Item(mappingClassNameToItemType[documentClassName]);
	}
	
	// Prefer the document's own heading. Beck auto-links § citations there,
	// which splits the heading, so use the header table in that case; it
	// prefixes the title with the author's surname (e.g. "Bruns: ...").
	var titleNode = ZU.xpath(doc, '//*[@id="dokcontent"]//div[@class="titel"]/h1')[0]
		|| ZU.xpath(doc, '//*[@id="dokcontent"]//h1')[0]
		|| ZU.xpath(doc, '//div[@class="titel"]')[0];
	var titleIsFromHeaderTable = false;
	if (!titleNode || titleNode.querySelector('a')) {
		var tableTitleNode = ZU.xpath(doc, '//div[@class="dk2"]//span[@class="titel"]')[0];
		if (tableTitleNode) {
			titleNode = tableTitleNode;
			titleIsFromHeaderTable = true;
		}
	}
	item.title = cleanNodeText(titleNode);
	
	// in some cases (e.g. NJW 2007, 3313) the title contains an asterisk with a footnote that is imported into the title
	// therefore, this part should be removed from the title
	var indexOfAdditionalText = item.title.indexOf("zur Fussnote");
	if (indexOfAdditionalText != -1) {
		item.title = item.title.substr(0, indexOfAdditionalText);
	}
	
	var authorNode = ZU.xpath(doc, '//div[@class="autor"]');
	for (var i = 0; i < authorNode.length; i++) {
		// normally several authors are under the same authorNode
		// and they occur in pairs with first and last names
		
		var authorFirstNames = ZU.xpath(authorNode[i], './/span[@class="vname"]');
		var authorLastNames = ZU.xpath(authorNode[i], './/span[@class="nname"]');
		for (let j = 0; j < authorFirstNames.length; j++) {
			item.creators.push({
				lastName: authorLastNames[j].textContent,
				firstName: authorFirstNames[j].textContent,
				creatorType: "author"
			});
		}
	}
	
	if (item.creators.length == 0) {
		authorNode = ZU.xpath(doc, '//div[@class="autor"]/p | //p[@class="authorline"]/text() | //div[@class="authorline"]/p/text()');
		for (let j = 0; j < authorNode.length; j++) {
			// first we delete some prefixes
			var authorString = authorRemoveTitlesEtc(authorNode[j].textContent);
			// authors can be seperated by "und" and "," if there are 3 or more authors
			// a comma can also mark the beginning of suffixes, which we want to delete
			// therefore we have to distinguish these two cases in the following
			var posUnd = authorString.indexOf("und");
			var posComma = authorString.indexOf(",");
			if (posUnd > posComma) {
				posComma = authorString.indexOf(",", posUnd);
			}
			if (posComma > 0) {
				authorString = authorString.substr(0, posComma);
			}
			
			var authorArray = authorString.split(/und|,/);
			for (var k = 0; k < authorArray.length; k++) {
				authorString = ZU.trimInternal(authorRemoveTitlesEtc(authorArray[k]));
				item.creators.push(ZU.cleanAuthor(authorString, "author"));
			}
		}
	}
	
	if (titleIsFromHeaderTable) {
		item.title = removeAuthorPrefixFromTitle(item.title, item.creators);
	}
	
	item.publicationTitle = ZU.xpathText(doc, '//li[@class="breadcurmbelemenfirst"]');
	item.journalAbbreviation = ZU.xpathText(doc, '//div[@id="toccontent"]/ul/li/a[2]');
	
	item.date = ZU.xpathText(doc, '//div[@id="toccontent"]/ul/li/ul/li/a[2]');
	
	// e.g. Heft 6 (Seite 141-162)
	var issueText = ZU.xpathText(doc, '//div[@id="toccontent"]/ul/li/ul/li/ul/li/a[2]');

	if (issueText) {
		item.issue = issueText.replace(/\([^)]*\)/, "");
		if (/\d+/.test(item.issue)) {
			item.issue = item.issue.match(/\d+/)[0];
		}
	}
	
	item.pages = citationPages(doc);
	
	item.abstractNote = ZU.xpathText(doc, '//div[@class="abstract"]') || ZU.xpathText(doc, '//div[@class="leitsatz"]');
	if (item.abstractNote) {
		item.abstractNote = item.abstractNote.replace(/\n\s*\n/g, "\n");
	}

	if (documentClassName == "ZBUCHB") {
		item.extra = ZU.xpathText(doc, '//div[@class="biblio"]');
	}
	
	finalize(doc, url, item);
}

// first page from the citation (e.g. "ArbrAktuell 2014, 150"), last page from
// the last page marker
function citationPages(doc) {
	var shortCitation = ZU.xpathText(doc, '//div[@class="dk2"]//span[@class="citation"]') || '';
	var pagesStart = ZU.trimInternal(shortCitation.substr(shortCitation.lastIndexOf(",") + 1));
	var pagesEnd = ZU.xpathText(doc, '(//span[@class="pg"])[last()]');
	return pagesStart && pagesEnd ? pagesStart + "-" + pagesEnd : pagesStart;
}

function cleanNodeText(node) {
	if (!node) return "";
	var clone = node.cloneNode(true);
	var toRemove = clone.querySelectorAll('.unsichtbar, .comment, .footnoteAnchor, .parnrdpk, sup, script, style');
	for (var i = 0; i < toRemove.length; i++) {
		toRemove[i].remove();
	}
	return ZU.trimInternal(clone.textContent);
}

function parseGermanDate(str) {
	if (!str || /ausgewertet bis|Verk[üu]ndungsblatt ausgewertet|Auswertungsstand/i.test(str)) {
		return null;
	}
	var monthMap = {
		januar: "01", jan: "01",
		februar: "02", feb: "02",
		märz: "03", maerz: "03", mrz: "03", mär: "03",
		april: "04", apr: "04",
		mai: "05",
		juni: "06", jun: "06",
		juli: "07", jul: "07",
		august: "08", aug: "08",
		september: "09", sep: "09", sept: "09",
		oktober: "10", okt: "10",
		november: "11", nov: "11",
		dezember: "12", dez: "12"
	};

	// 1. Date with "vom" or "v." (e.g. "... vom 14. September 2022 ...")
	var mVom = str.match(/\b(?:vom|v\.)\s+(\d{1,2})\.\s*([A-Za-zäöüÄÖÜß]+)\.?\s*(\d{4})\b/i);
	if (mVom) {
		var mStrVom = mVom[2].toLowerCase();
		if (monthMap[mStrVom]) {
			var dayVom = mVom[1].length === 1 ? "0" + mVom[1] : mVom[1];
			return dayVom + "." + monthMap[mStrVom] + "." + mVom[3];
		}
	}

	var mVomNum = str.match(/\b(?:vom|v\.)\s+(\d{1,2})\.(\d{1,2})\.(\d{4})\b/);
	if (mVomNum) {
		var dV = mVomNum[1].length === 1 ? "0" + mVomNum[1] : mVomNum[1];
		var mV = mVomNum[2].length === 1 ? "0" + mVomNum[2] : mVomNum[2];
		return dV + "." + mV + "." + mVomNum[3];
	}

	// 2. General date with month name (e.g. "20. Mai 2014")
	var mWord = str.match(/(\d{1,2})\.\s*([A-Za-zäöüÄÖÜß]+)\.?\s*(\d{4})/i);
	if (mWord) {
		var mStr = mWord[2].toLowerCase();
		if (monthMap[mStr]) {
			var day = mWord[1].length === 1 ? "0" + mWord[1] : mWord[1];
			return day + "." + monthMap[mStr] + "." + mWord[3];
		}
	}

	// 3. General numeric date (e.g. "01.01.2002")
	var mNum = str.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
	if (mNum) {
		var d = mNum[1].length === 1 ? "0" + mNum[1] : mNum[1];
		var m = mNum[2].length === 1 ? "0" + mNum[2] : mNum[2];
		return d + "." + m + "." + mNum[3];
	}

	return null;
}

// laws (Gesetze)
function scrapeStatute(doc, url) {
	var item = new Zotero.Item("statute");

	// 1. Name des Erlasses (nameOfAct) and Kurztitel (shortTitle)
	var h1TitleElem = doc.querySelector('h1.title');
	var ltitleElem = doc.querySelector('h1.title .ltitle') || doc.querySelector('.ltitle');
	var regabbrevElem = doc.querySelector('h1.title .regabbrev') || doc.querySelector('.regabbrev');
	var stitleElem = doc.querySelector('h1.title .stitle') || doc.querySelector('.stitle');

	var ltitle = ltitleElem ? cleanNodeText(ltitleElem) : null;
	var regabbrev = regabbrevElem ? cleanNodeText(regabbrevElem) : null;
	var stitle = stitleElem ? cleanNodeText(stitleElem) : null;

	// If no explicit .ltitle, check h1.title directly
	if (!ltitle && h1TitleElem) {
		var clone = h1TitleElem.cloneNode(true);
		for (let regChild of clone.querySelectorAll('.regabbrev, .stitle')) {
			regChild.remove();
		}
		ltitle = cleanNodeText(clone);
	}

	var nameOfAct = ltitle;
	// The parenthetical after the long title is the short form: "AGG" in
	// .regabbrev, "Datenschutz-Grundverordnung" in .stitle when the official
	// number of an EU regulation is already part of the long title. Laws that
	// have both list the long name first, then the abbreviation in .regabbrev
	// ("Konsumcannabisgesetz – KCanG"), so the abbreviation wins.
	var shortTitle = regabbrev || stitle;
	if (shortTitle) {
		shortTitle = shortTitle.replace(/^\[\s*|\s*\]$/g, "").trim();
	}

	// Norm table in the document header: .dk2table on document views,
	// .dk2 on Gesamtversionen. Column 1 is the Normabkürzung, column 2 the Normtitel
	var normTable = doc.querySelector('.dk2table table') || doc.querySelector('.dk2 table');
	var abkElem = normTable && (normTable.querySelector('tr:not(.bf_desc) td:nth-child(1) span.abk')
		|| normTable.querySelector('tr:not(.bf_desc) td:nth-child(1)'));
	var gesElem = normTable && (normTable.querySelector('tr:not(.bf_desc) td:nth-child(2) span.ges')
		|| normTable.querySelector('tr:not(.bf_desc) td:nth-child(2)'));

	var abk = abkElem ? cleanNodeText(abkElem) : null;
	var ges = gesElem ? cleanNodeText(gesElem) : null;

	if (!shortTitle && abk) {
		shortTitle = abk.replace(/^\[\s*|\s*\]$/g, "").trim();
	}

	if (!nameOfAct && ges) {
		nameOfAct = ges.replace(/^\[\s*|\s*\]$/g, "").trim();
	}

	if (!nameOfAct) {
		var titleNode = doc.querySelector('title');
		if (titleNode && titleNode.textContent) {
			nameOfAct = ZU.trimInternal(titleNode.textContent.replace(/\s*-\s*beck-online.*$/i, ""));
		}
	}

	if (nameOfAct) {
		item.title = nameOfAct;
	}
	if (shortTitle) {
		item.shortTitle = shortTitle;
	}

	// 2. Section (e.g. § 433, § 13, Art. 5)
	// A Gesamtversion covers the whole act, so there is no single provision
	var sectionCandidate = null;
	if (!isGesamtversion(doc)) {
		var paragrHeading = doc.querySelector('h2.paragr .paragr')
			|| doc.querySelector('h2.paragr');
		if (paragrHeading && paragrHeading.textContent) {
			sectionCandidate = cleanNodeText(paragrHeading);
		}
		if (!sectionCandidate) {
			var parnrElem = doc.querySelector('span.parnr');
			if (parnrElem && parnrElem.textContent) {
				sectionCandidate = cleanNodeText(parnrElem);
			}
		}
	}
	if (sectionCandidate) {
		var mPar = sectionCandidate.match(/(?:§+|Art(?:ikel)?\.?)\s*\d+\s*[a-z]?\b/i);
		if (mPar) {
			item.section = ZU.trimInternal(mPar[0]);
		}
		else {
			item.section = ZU.trimInternal(sectionCandidate.replace(/^[:,\s]+|[:,\s]+$/g, ""));
		}
	}

	// 3. Datum des Inkrafttretens / Date Enacted
	var signdateElem = doc.querySelector('h3.signdate');
	var dateEnacted = null;
	if (signdateElem && signdateElem.textContent) {
		dateEnacted = parseGermanDate(cleanNodeText(signdateElem));
	}

	// If no signdate, check h1.title (e.g. EU regulations: "... vom 14. September 2022 über ...")
	if (!dateEnacted && h1TitleElem && h1TitleElem.textContent) {
		dateEnacted = parseGermanDate(cleanNodeText(h1TitleElem));
	}

	if (!dateEnacted) {
		var titleElem = doc.querySelector('title');
		if (titleElem && titleElem.textContent) {
			dateEnacted = parseGermanDate(cleanNodeText(titleElem));
		}
	}

	// No dateEnacted fallback on span.ikdate ("Text gilt seit 01.01.2002"):
	// that is the entry into force of the current version, not the date of
	// enactment. Citation practice uses the promulgation date ("Vom ..."),
	// so leave the field empty when only the entry into force is known.
	if (dateEnacted) {
		item.dateEnacted = dateEnacted;
	}

	// 4. Fundstelle / pubref; older "neurlex" pages have an unclassed <h4>
	var pubrefElems = doc.querySelectorAll('h4.pubref, #dokcontent > h4');
	var pubrefTarget = null;
	for (var i = 0; i < pubrefElems.length; i++) {
		var pText = cleanNodeText(pubrefElems[i]);
		if (/(?:BGBl|RGBl|BAnz|BStBl|GVBl|GBl|GV\.\s*NRW|BayGVBl|Nds\.\s*GVBl|BWGBl|ABl|BBl|\bAS\b|LGBl|S\.\s*\d+)/i.test(pText)) {
			pubrefTarget = pText;
			break;
		}
	}
	if (!pubrefTarget && pubrefElems.length > 0) {
		pubrefTarget = cleanNodeText(pubrefElems[0]);
	}

	if (pubrefTarget) {
		var firstPub = pubrefTarget.split(';')[0].trim();
		firstPub = firstPub.replace(/^\s*\(|\)\s*$/g, '').trim();

		var code = null;
		var codeNumber = null;
		var pages = null;
		var pubYear = null;
		var publicLawNumber = null;
		var codeIsGuess = false;

		var rest = firstPub;

		// HGB and other imperial laws spell out the organ ("Reichsgesetzbl."),
		// the citation abbreviates it as RGBl.
		rest = rest.replace(/^Reichs-?Gesetzbl\.?/i, 'RGBl.');

		// BGBl / RGBl / BStBl
		var mBgbl = rest.match(/^(BGBl|RGBl|BStBl)\.?(?:\s*(\d{4}))?\s*(?:(Teil\s*I{1,3}|I{1,3}))?/i);
		if (mBgbl && (mBgbl[1] || mBgbl[3])) {
			var gBase = mBgbl[1].toUpperCase();
			if (gBase === 'BGBL') {
				gBase = 'BGBl.';
			}
			else if (gBase === 'RGBL') {
				gBase = 'RGBl.';
			}
			else if (gBase === 'BSTBL') {
				gBase = 'BStBl.';
			}
			if (mBgbl[2]) {
				pubYear = mBgbl[2];
			}
			var part = mBgbl[3];
			code = part ? (gBase + " " + part.toUpperCase()) : gBase;
			rest = rest.substring(mBgbl[0].length).trim();
		}
		else {
			var mBanz = rest.match(/^(eBAnz\.?|BAnz\.?\s*AT|BAnz\.?)/i);
			if (mBanz) {
				var banzName = mBanz[1].trim();
				if (/AT/i.test(banzName)) {
					code = 'BAnz. AT';
				}
				else if (/^ebanz/i.test(banzName)) {
					code = 'eBAnz';
				}
				else {
					code = 'BAnz.';
				}
				rest = rest.substring(mBanz[0].length).trim();
			}
			else {
				var mAbl = rest.match(/^(ABl\.?\s*(?:EG\s*|EU\s*)?([LCS]))/i);
				if (mAbl) {
					code = 'ABl. ' + mAbl[2].toUpperCase();
					rest = rest.substring(mAbl[0].length).trim();
					// issue number of the Official Journal, e.g. "ABl. L 119 vom 4.5.2016, S. 1"
					var mAblIssue = rest.match(/^(\d+)\b/);
					if (mAblIssue) {
						codeNumber = mAblIssue[1];
						rest = rest.substring(mAblIssue[0].length).trim();
					}
				}
				else {
					var mOther = rest.match(/^(BayGVBl\.?|Nds\.\s*GVBl\.?|GV\.\s*NRW\.?|BWGBl\.?|GBl\.\s*BW|BBl\.?|AS|LGBl\.?(?:\s*[A-ZÄÖÜa-zäöü.-]+)?|[A-Za-zÄÖÜäöü.]*(?:GVBl|GBl)\.?(?:\s*[A-ZÄÖÜa-zäöü.-]+)?)/i);
					if (mOther) {
						code = mOther[1].trim().replace(/\s+(?:Nr\.?|vom)$/i, '');
						rest = rest.substring(mOther[0].length).trim();
					}
					else {
						var mFb = rest.match(/^([^0-9,;]+)/);
						if (mFb) {
							code = mFb[1].trim();
							codeIsGuess = true;
							rest = rest.substring(mFb[0].length).trim();
						}
					}
				}
			}
		}

		if (code) {
			code = code.replace(/[,;]+$/, '').trim();
			item.code = code;
		}

		rest = rest.replace(/^,\s*/, '');
		var mPage = rest.match(/(?:S\.|Seite)\s*(\d+(?:\s*[-–]\s*\d+)?)/i);
		if (mPage) {
			pages = mPage[1].replace(/\s+/g, "");
			var before = rest.substring(0, mPage.index).trim();
			before = before.replace(/,\s*$/, "").trim();
			if (before) {
				if (/^\d{4}$/.test(before)) {
					pubYear = before;
				}
				else if (/^(?:Nr\.?\s*)?[0-9]+(?:[-/][0-9]+)?$/i.test(before)) {
					codeNumber = before.replace(/^Nr\.?\s*/i, "");
				}
			}
		}
		else {
			var mPageComma = rest.match(/(?:^|,\s*|\s+)(\d{4})?,\s*(\d+(?:\s*[-–]\s*\d+)?)/);
			if (mPageComma) {
				if (mPageComma[1]) {
					pubYear = mPageComma[1];
				}
				pages = mPageComma[2].replace(/\s+/g, '');
			}
			else {
				var mNr = rest.match(/Nr\.?\s*([^\s,;]+)/i);
				if (mNr) {
					publicLawNumber = mNr[1];
				}
				// no "any number is the page" fallback: it turned "BGBl. 2024 I
				// Nr. 109" and dates such as "BAnz AT 12.01.2020" into pages
				var mTwo = rest.match(/(\d{4})\s+(\d+)/);
				if (mTwo) {
					pubYear = mTwo[1];
					pages = mTwo[2];
				}
				// a bare number after the gazette is its page, e.g. "BGBl. I 1897"
				else if (/^\d+$/.test(rest)) {
					pages = rest;
				}
			}
		}

		if (pages) {
			item.pages = pages;
		}
		// a code from the catch-all pattern is only trusted next to a page,
		// otherwise it is mostly prose such as "Neugefasst durch Bek. v."
		else if (codeIsGuess) {
			delete item.code;
		}
		if (codeNumber) {
			item.codeNumber = codeNumber;
		}
		if (publicLawNumber) {
			item.publicLawNumber = publicLawNumber;
		}
		if (pubYear && !item.dateEnacted) {
			item.dateEnacted = pubYear;
		}
	}

	finalize(doc, url, item);
}

// build the URLs of the export buttons of the Druck- und Export-Manager:
// a GET form whose hidden inputs carry the document path (vpath); the
// submit button contributes exportFormat, and the checked "options"
// checkboxes are submitted after it. without them the server returns
// the ordinary document view instead of the export
function buildExportUrls(doc, url) {
	var htmlButton = doc.getElementById('htmlExportButton');
	var pdfButton = doc.getElementById('pdfExportButton');
	var anchor = (htmlButton && htmlButton.getAttribute('formaction')) ? htmlButton : pdfButton;
	if (!anchor || !anchor.form || !anchor.getAttribute('formaction')) {
		return null;
	}
	var origin = url.match(/^https?:\/\/[^/]+/);
	if (!origin) {
		return null;
	}
	var parts = [];
	var inputs = anchor.form.querySelectorAll('input[type="hidden"]');
	for (var i = 0; i < inputs.length; i++) {
		var value = inputs[i].value;
		// the site's JS only fills the timezone when the form is submitted
		if (inputs[i].name == 'timezone' && !value) {
			try {
				value = Intl.DateTimeFormat().resolvedOptions().timeZone;
			}
			catch (e) {}
		}
		parts.push(encodeURIComponent(inputs[i].name) + '=' + encodeURIComponent(value || ''));
	}
	var base = origin[0] + anchor.getAttribute('formaction') + '?' + parts.join('&');
	var options = '';
	var checked = anchor.form.querySelectorAll('input[type="checkbox"][name="options"]:checked');
	for (var j = 0; j < checked.length; j++) {
		options += '&options=' + encodeURIComponent(checked[j].value);
	}
	return {
		html: htmlButton ? base + '&exportFormat=html' + options : null,
		pdf: pdfButton ? base + '&exportFormat=pdf' + options : null
	};
}

function finalize(doc, url, item) {
	item.attachments = [];
	
	var perma = attr(doc, '.doc-link > a', 'href');
	if (perma) {
		// not clear that this case ever comes up - permalinks appear always
		// to be relative now. but just in case it's absolute, we want to strip
		// the domain off and add the known beck-online domain back manually to
		// avoid dot-dash proxy-to-proper confusion
		// (beck-online-beck-de.proxy.university.edu being converted to
		// beck.online.beck.de instead of beck-online.beck.de)
		let pathRe = /^https?:\/\/[^/]+(\/.*)$/;
		if (pathRe.test(perma)) {
			perma = perma.match(pathRe)[1];
		}
		
		if (perma.startsWith('/')) {
			perma = 'https://beck-online.beck.de' + perma;
		}
		
		item.url = perma;
	}
	else {
		item.url = url;
	}
	
	var urls = buildExportUrls(doc, url);
	// the connector discards translator text/html attachments and captures the
	// live page via SingleFile instead, which includes the site header. but
	// attachments without a mimeType are downloaded as-is and accepted with
	// whatever content type the server returns, so push the site's own HTML
	// export undeclared - it is saved as a text/html snapshot
	if (urls && urls.html) {
		item.attachments.push({
			title: "HTML",
			url: urls.html
		});
	}
	if (urls && urls.pdf) {
		item.attachments.push({
			title: "Full Text PDF",
			url: urls.pdf,
			mimeType: "application/pdf"
		});
	}
	
	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://beck-online.beck.de/default.aspx?vpath=bibdata%2Fzeits%2FDNOTZ-SONDERH%2F2012%2Fcont%2FDNOTZ-SONDERH.2012.88.1.htm",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Best practice – Grundstrukturen des kontinentaleuropäischen Gesellschaftsrechts",
				"creators": [
					{
						"lastName": "Roth",
						"firstName": "Günter H.",
						"creatorType": "author"
					}
				],
				"date": "2012",
				"issue": "1",
				"journalAbbreviation": "DNotZ-Sonderheft",
				"libraryCatalog": "beck-online",
				"pages": "88-95",
				"publicationTitle": "Sonderheft der Deutschen Notar-Zeitschrift",
				"url": "https://beck-online.beck.de/default.aspx?vpath=bibdata%2Fzeits%2FDNOTZ-SONDERH%2F2012%2Fcont%2FDNOTZ-SONDERH.2012.88.1.htm",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/?vpath=bibdata%2fzeits%2fbkr%2f2001%2fcont%2fbkr.2001.99.1.htm",
		"items": [
			{
				"itemType": "case",
				"caseName": "LG Augsburg, 24. 9. 2001 - 3 O 4995/00 - Infomatec",
				"creators": [],
				"dateDecided": "2001-9-24",
				"abstractNote": "Leitsätze der Redaktion:\n    1. Ad-hoc-Mitteilungen richten sich nicht nur an ein bilanz- und fachkundiges Publikum, sondern an alle tatsächlichen oder potenziellen Anleger und Aktionäre.\n    2. \n    § BOERSG § 88 Abs. BOERSG § 88 Absatz 1 Nr. 1 BörsG dient neben dem Schutz der Allgemeinheit gerade auch dazu, das Vermögen des einzelnen Kapitalanlegers vor möglichen Schäden durch eine unredliche Beeinflussung der Preisbildung an Börsen und Märkten zu schützen.",
				"court": "LG Augsburg",
				"docketNumber": "3 O 4995/00",
				"extra": "Jurisdiction: de\nGenre: Urt.",
				"firstPage": "99-101",
				"reporter": "BKR",
				"reporterVolume": "2001",
				"shortTitle": "Infomatec",
				"url": "https://beck-online.beck.de/?vpath=bibdata%2fzeits%2fbkr%2f2001%2fcont%2fbkr.2001.99.1.htm",
				"attachments": [
					{
						"title": "HTML"
					},
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Beschreibung</h3><p>Schadensersatz wegen fehlerhafter Ad-hoc-Mitteilungen („Infomatec”)</p><h3>Parallelfundstellen</h3><p>Parallelfundstellen: Entscheidungen:NJW-RR 2001, 1705 ◊NJOZ 2001, 1878 ◊NZG 2002, 429 ◊WM 2001 Heft 41, 1944 ◊BeckRS 2001, 8036 ◊NJW-RR 2003, 216 (Ls.) ◊FHZivR 48 Nr. 6053 (Ls.) ◊FHZivR 47 Nr. 2816 (Ls.) ◊FHZivR 47 Nr. 6449 (Ls.) ◊FHZivR 48 Nr. 2514 (Ls.) ◊LSK 2001, 520032 (Ls.) Entscheidungsbesprechung:WuB I G 7. - 8.01 Weitere Fundstellen:DB 2001, 2334 ◊WuB 2001, 1269 (m. Anm. Professor Dr. Frank A. Schäfer) ◊ZIP 2001, 1881</p><h3>Normen</h3><p>§ WPHG § 15 WpHG; § BOERSG § 88 BörsG; §§ BGB § 823, BGB § 826 BGB</p><h3>Zeitschrift Titel</h3><p>Zeitschrift für Bank- und Kapitalmarktrecht</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://beck-online.beck.de/?vpath=bibdata%2fzeits%2fnjw%2f2014%2fcont%2fnjw.2014.898.1.htm",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Die Entwicklung des Energierechts im Jahr 2013",
				"creators": [
					{
						"firstName": "Boris",
						"lastName": "Scholtka",
						"creatorType": "author"
					},
					{
						"firstName": "Antje",
						"lastName": "Baumbach",
						"creatorType": "author"
					},
					{
						"firstName": "Marike",
						"lastName": "Pietrowicz",
						"creatorType": "author"
					}
				],
				"date": "2014",
				"abstractNote": "Der Bericht knüpft an die bisher in dieser Reihe erschienenen Beiträge zur Entwicklung des Energierechts (zuletzt NJW2013, NJW Jahr 2013 Seite 2724) an und zeigt die Schwerpunkte energierechtlicher Entwicklungen in Gesetzgebung und Rechtsanwendung im Jahr 2013 auf.",
				"issue": "13",
				"journalAbbreviation": "NJW",
				"libraryCatalog": "beck-online",
				"pages": "898-903",
				"publicationTitle": "Neue Juristische Wochenschrift",
				"url": "https://beck-online.beck.de/?vpath=bibdata%2fzeits%2fnjw%2f2014%2fcont%2fnjw.2014.898.1.htm",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/?vpath=bibdata%2fzeits%2fGRUR%2f2003%2fcont%2fGRUR%2e2003%2eH09%2eNAMEINHALTSVERZEICHNIS%2ehtm",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://beck-online.beck.de/?vpath=bibdata%2fzeits%2fnjw%2f2014%2fcont%2fnjw.2014.3329.1.htm",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Zumutbarkeit von Beweiserhebungen und Wohnungsbetroffenheit im Zivilprozess",
				"creators": [
					{
						"firstName": "Christoph",
						"lastName": "Basler",
						"creatorType": "author"
					},
					{
						"firstName": "Klaus",
						"lastName": "Meßerschmidt",
						"creatorType": "author"
					}
				],
				"date": "2014",
				"abstractNote": "Die Durchführung von Beweisverfahren ist mit Duldungs- und Mitwirkungspflichten von Beweisgegnern und Dritten verbunden, die nur über begrenzte Weigerungsrechte verfügen. Einen Sonderfall bildet der bei „Wohnungsbetroffenheit“ eingreifende letzte Halbsatz des § ZPO § 144 ZPO § 144 Absatz I 3 ZPO. Dessen Voraussetzungen und Reichweite bedürfen der Klärung. Ferner gibt die neuere Rechtsprechung Anlass zu untersuchen, inwieweit auch der Eigentumsschutz einer Beweisaufnahme entgegenstehen kann.",
				"issue": "46",
				"journalAbbreviation": "NJW",
				"libraryCatalog": "beck-online",
				"pages": "3329-3334",
				"publicationTitle": "Neue Juristische Wochenschrift",
				"url": "https://beck-online.beck.de/?vpath=bibdata%2fzeits%2fnjw%2f2014%2fcont%2fnjw.2014.3329.1.htm",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Default.aspx?vpath=bibdata%2fzeits%2fGRUR%2f2014%2fcont%2fGRUR.2014.431.1.htm",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Kennzeichen- und lauterkeitsrechtlicher Schutz für Apps",
				"creators": [
					{
						"firstName": "Stephanie",
						"lastName": "Zöllner",
						"creatorType": "author"
					},
					{
						"firstName": "Philipp",
						"lastName": "Lehmann",
						"creatorType": "author"
					}
				],
				"date": "2014",
				"abstractNote": "Auf Grund der rasanten Entwicklung und der zunehmenden wirtschaftlichen Bedeutung von Apps kommen in diesem Zusammenhang immer neue rechtliche Probleme auf. Von den urheberrechtlichen Fragen bei der Entwicklung, über die vertragsrechtlichen Probleme beim Verkauf, bis hin zu Fragen der gewerblichen Schutzrechte haben sich Apps zu einem eigenen rechtlichen Themenfeld entwickelt. Insbesondere im Bereich des Kennzeichen- und Lauterkeitsrechts werden Rechtsprechung und Praxis vor neue Herausforderungen gestellt. Dieser Beitrag erörtert anhand von zwei Beispielsfällen die Frage nach den kennzeichen- und lauterkeitsrechtlichen Schutzmöglichkeiten von Apps, insbesondere der Übertragbarkeit bereits etablierter Grundsätze. Gleichzeitig werden die diesbezüglichen Besonderheiten herausgearbeitet.",
				"issue": "5",
				"journalAbbreviation": "GRUR",
				"libraryCatalog": "beck-online",
				"pages": "431-436",
				"publicationTitle": "Gewerblicher Rechtsschutz und Urheberrecht",
				"url": "https://beck-online.beck.de/Default.aspx?vpath=bibdata%2fzeits%2fGRUR%2f2014%2fcont%2fGRUR.2014.431.1.htm",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/?vpath=bibdata%2fzeits%2fdstr%2f2014%2fcont%2fdstr.2014.2261.1.htm",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Der Regierungsentwurf eines Gesetzes zur Änderung der Abgaben- ordnung und des Einführungsgesetzes zur Abgabenordnung",
				"creators": [
					{
						"firstName": "Wolfgang",
						"lastName": "Joecks",
						"creatorType": "author"
					}
				],
				"date": "2014",
				"abstractNote": "Nachdem die Selbstanzeige nach § AO § 371 AO bereits im Frühjahr 2011 nur knapp einer Abschaffung entging und (lediglich) verschärft wurde, plant der Gesetzgeber nun eine weitere Einschränkung. Dabei unterscheiden sich der Referentenentwurf vom 27.8.2014 und der Regierungsentwurf vom 26.9.2014 scheinbar kaum; Details legen aber die Vermutung nahe, dass dort noch einmal jemand „gebremst“ hat. zur Fussnote 1",
				"issue": "46",
				"journalAbbreviation": "DStR",
				"libraryCatalog": "beck-online",
				"pages": "2261-2267",
				"publicationTitle": "Deutsches Steuerrecht",
				"url": "https://beck-online.beck.de/?vpath=bibdata%2fzeits%2fdstr%2f2014%2fcont%2fdstr.2014.2261.1.htm",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fents%2Flsk%2F2025%2Flsk.2025.29810383.htm&pos=1",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Grundsätzliches und Spezielles zu Sanktionen der EU",
				"creators": [
					{
						"firstName": "Marcus",
						"lastName": "Klamert",
						"creatorType": "author"
					},
					{
						"firstName": "Stefan",
						"lastName": "Bucher",
						"creatorType": "author"
					}
				],
				"date": "2026",
				"journalAbbreviation": "EuZW-Sonderausgabe 1/2020",
				"libraryCatalog": "beck-online",
				"pages": "14",
				"publicationTitle": "EuZW-Sonderausgabe 1/2020",
				"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fents%2Flsk%2F2025%2Flsk.2025.29810383.htm&pos=1",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fents%2Fbeckrs%2F2012%2Fcont%2Fbeckrs.2012.09546.htm&anchor=Y-300-Z-BECKRS-B-2012-N-09546",
		"items": [
			{
				"itemType": "case",
				"caseName": "OLG Köln, 23.03.2012 - 6 U 67/11",
				"creators": [],
				"dateDecided": "2012-03-23",
				"abstractNote": "Amtliche Leitsätze:\n              1.Die Eltern eines 13-jährigen Sohnes, dem sie einen PC mit Internetanschluss überlassen haben, können ihrer aus § BGB § 832BGB § 832 Absatz I BGB resultierenden Aufsichtspflicht zur Verhinderung der Teilnahme des Kindes an illegalen sog. Tauschbörsen durch die Installation einer Firewall und eines Passwortes sowie monatliche stichprobenmäßige Kontrollen genügen. Diese Kontrollen sind aber nicht hinreichend durchgeführt worden, wenn die Eltern über Monate das trotz der installierten Schutzmaßnahmen erfolgte Herunterladen zweier Filesharingprogramme nicht entdecken, für die Ikons auf dem Desktop sichtbar waren.\n              2.Die Höhe des dem Rechteinhaber durch die Teilnahme an einer sog. Tauschbörse entstandenen, im Wege der Lizenzanalogie berechneten Schadens ist mangels besser geeigneter Grundlagen an dem GEMA Tarif zu orientieren, der dem zu beurteilenden Sachverhalt am nächsten kommt. Das ist nicht der Tarif VR W 1, sondern der (frühere) Tarif VR-OD 5. Es sind weiter alle in Betracht kommenden Umstände wie die Länge des Zeitraumes, in dem der Titel in die \"Tauschbörse\" eingestellt war, und die Höhe des Lizenzbetrages zu berücksichtigen, der für vergleichbare Titel nach Lizenzierung gezahlt wird. Sind gängige Titel über Monate durch die Tauschbörse öffentlich zugänglichgemacht worden, so kann ein Betrag von 200 € für jeden Titel geschuldet sein.",
				"court": "OLG Köln",
				"docketNumber": "6 U 67/11",
				"extra": "Jurisdiction: de\nECLI:DE:OLGK:2012:0323.6U67.11.00\nGenre: Urt.",
				"firstPage": "09546",
				"reporter": "BeckRS",
				"reporterVolume": "2012",
				"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fents%2Fbeckrs%2F2012%2Fcont%2Fbeckrs.2012.09546.htm&anchor=Y-300-Z-BECKRS-B-2012-N-09546",
				"attachments": [
					{
						"title": "HTML"
					},
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Parallelfundstellen</h3><p>Parallelfundstellen: Entscheidungen:MMR 2012, 387 (m. Anm. Hoffmann) ◊NJOZ 2013, 365 ◊ZUM 2012, 697 ◊LSK 2012, 250148 (Ls.) Entscheidungsbesprechung:GRUR-Prax 2012, 238 (Dr. Christian Dietrich) Weitere Fundstellen:CR 2012, 397 ◊K & R 2012, 437 (Ls.) ◊MD 2012, 621 ◊WRP 2012, 1007</p><h3>Normen</h3><p>Normenketten: BGB § BGB § 683 S. 1, § BGB § 670, § BGB § 832 Abs. BGB § 832 Absatz 1 UrhG § URHG § 19a, § URHG § 97 Abs. URHG § 97 Absatz 2</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://beck-online.beck.de/default.aspx?vpath=bibdata%2Fzeits%2Fgrur%2F2014%2Fcont%2Fgrur.2014.468.1.htm",
		"items": [
			{
				"itemType": "case",
				"caseName": "EuGH, 27.3.2014 - C-314/12 - UPC Telekabel/Constantin Film ua [kino.to]",
				"creators": [],
				"dateDecided": "2014-3-27",
				"court": "EuGH",
				"docketNumber": "C-314/12",
				"extra": "Jurisdiction: europa.eu\nGenre: Urt.",
				"firstPage": "468-473",
				"reporter": "GRUR",
				"reporterVolume": "2014",
				"shortTitle": "UPC Telekabel/Constantin Film ua [kino.to]",
				"url": "https://beck-online.beck.de/default.aspx?vpath=bibdata%2Fzeits%2Fgrur%2F2014%2Fcont%2Fgrur.2014.468.1.htm",
				"attachments": [
					{
						"title": "HTML"
					},
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Beschreibung</h3><p>EU-konforme unbestimmte Sperrverfügung gegen Internetprovider - UPC Telekabel/Constantin Film ua [kino.to]</p><h3>Parallelfundstellen</h3><p>Parallelfundstellen: Entscheidungen:EuZW 2014, 388 (m. Anm. Karl) ◊NJW 2014, 1577 ◊ZUM 2014, 494 ◊MMR 2014, 397 (m. Anm. Roth) ◊GRUR Int. 2014, 469 ◊BeckRS 2014, 80615 ◊BeckEuRS 2014, 417030 ◊LSK 2014, 160153 (Ls.) Entscheidungsbesprechung:GRUR-Prax 2014, 157 (Dr. Stefan Maaßen) Weitere Fundstellen:CELEX 62012CJ0314 ◊EuGRZ 2014, 301 ◊K & R 2014, 329 (m. Anm. Simon Assion) ◊MittdtPatA 2014, 335 (Ls.) ◊WRP 2014, 540</p><h3>Normen</h3><p>AEUV Art. AEUV Artikel 267; Richtlinie 2001/29/EG Art. EWG_RL_2001_29 Artikel 3 EWG_RL_2001_29 Artikel 3 Absatz II, EWG_RL_2001_29 Artikel 8 EWG_RL_2001_29 Artikel 8 Absatz III</p><h3>Zeitschrift Titel</h3><p>Gewerblicher Rechtsschutz und Urheberrecht</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://beck-online.beck.de/?vpath=bibdata/zeits/njw/1991/cont/njw.1991.1471.1.htm&pos=4&lasthit=true",
		"items": [
			{
				"itemType": "case",
				"caseName": "BVerfG, 27-11-1990 - 1 BvR 402/87 - Indizierung eines pornographischen Romans (\"Josefine Mutzenbacher\")",
				"creators": [],
				"dateDecided": "1990-11-27",
				"abstractNote": "1. Ein pornographischer Roman kann Kunst i. S. von Art. GG Artikel 5 GG Artikel 5 Absatz III 1 GG sein.\n    2. Die Indizierung einer als Kunstwerk anzusehenden Schrift setzt auch dann eine Abwägung mit der Kunstfreiheit voraus, wenn die Schrift offensichtlich geeignet ist, Kinder oder Jugendliche sittlich schwer zu gefährden (§ 6 Nr. 3 des Gesetzes über die Verbreitung jugendgefährdender Schriften - GjS).\n    3. Die Vorschrift des § 9 II GjS ist verfassungsrechtlich unzulänglich, weil die Auswahl der Beisitzer für die Bundesprüfstelle nicht ausreichend geregelt ist.",
				"court": "BVerfG",
				"docketNumber": "1 BvR 402/87",
				"extra": "Jurisdiction: de",
				"firstPage": "1471-1475",
				"reporter": "NJW",
				"reporterVolume": "1991",
				"shortTitle": "Indizierung eines pornographischen Romans (\"Josefine Mutzenbacher\")",
				"url": "https://beck-online.beck.de/?vpath=bibdata/zeits/njw/1991/cont/njw.1991.1471.1.htm&pos=4&lasthit=true",
				"attachments": [
					{
						"title": "HTML"
					},
					{
						"title": "Full Text PDF",
						"mimeType": "application/pdf"
					}
				],
				"tags": [],
				"notes": [
					{
						"note": "<h2>Additional Metadata</h2><h3>Parallelfundstellen</h3><p>Parallelfundstellen: Entscheidungen:BVerfGE Band 83, 130 ◊NStZ 1991, 188 ◊BeckRS 1990, 3455 ◊NVwZ 1991, 663 (Ls.) ◊LSK 1991, 230089 (Ls.) ◊FHOeffR 42 Nr. 13711 (Ls.) ◊FHOeffR 42 Nr. 6327 (Ls.) ◊FHOeffR 42 Nr. 7072 (Ls.) ◊FHOeffR 42 Nr. 13713 (Ls.) Weitere Fundstellen:AfP 1991, 379 ◊AfP 1991, 384 ◊Bespr.: , JZ 1991, 470 ◊BVerfGE 83, 130 ◊DVBl 1991, 261 ◊EuGRZ 1991, 33 ◊JA 1991, 371 ◊JZ 1991, 465 ◊ZUM 1991, 310</p><h3>Normen</h3><p>GG Art. GG Artikel 1 GG Artikel 1 Absatz I, GG Artikel 2 GG Artikel 2 Absatz I, GG Artikel 5 GG Artikel 5 Absatz III 1, GG Artikel 6 GG Artikel 6 Absatz II, GG Artikel 19 GG Artikel 19 Absatz I 2, GG Artikel 19 Absatz IV, GG Artikel 20 GG Artikel 20 Absatz III, GG Artikel 103 GG Artikel 103 Absatz I; GjS §§ 1, 6, 9 II</p><h3>Zeitschrift Titel</h3><p>Neue Juristische Wochenschrift</p>"
					}
				],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://beck-online.beck.de/?vpath=bibdata/komm/beckok_38_BandBGB/BGB/cont/beckok.BGB.p489.htm",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "BGB § 489 Ordentliches Kündigungsrecht des Darlehensnehmers",
				"creators": [
					{
						"firstName": "",
						"lastName": "Rohe",
						"creatorType": "author"
					},
					{
						"firstName": "",
						"lastName": "Bamberger",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Roth",
						"creatorType": "editor"
					}
				],
				"date": "01.02.2016",
				"edition": "38",
				"encyclopediaTitle": "Beck'scher Online-Kommentar BGB",
				"libraryCatalog": "beck-online",
				"url": "https://beck-online.beck.de/?vpath=bibdata/komm/beckok_38_BandBGB/BGB/cont/beckok.BGB.p489.htm",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fkomm%2Fbeckokarbr_82%2Fbgb%2Fcont%2Fbeckokarbr.bgb.p611a.htm&pos=1&lasthit=True",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "BGB § 611a Arbeitsvertrag",
				"creators": [
					{
						"firstName": "",
						"lastName": "Joussen",
						"creatorType": "author"
					},
					{
						"firstName": "",
						"lastName": "Rolfs",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Giesen",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Meßling",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Udsching",
						"creatorType": "editor"
					}
				],
				"date": "01.12.2026",
				"edition": "82",
				"encyclopediaTitle": "BeckOK Arbeitsrecht",
				"libraryCatalog": "beck-online",
				"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fkomm%2Fbeckokarbr_82%2Fbgb%2Fcont%2Fbeckokarbr.bgb.p611a.htm&pos=1&lasthit=True",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Bcid/Y-400-W-BECKOGK-G-BGB-P-442-Gl-A-III-2",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "BGB § 442 Kenntnis des Käufers",
				"creators": [
					{
						"firstName": "",
						"lastName": "Stöber",
						"creatorType": "author"
					},
					{
						"firstName": "",
						"lastName": "Gsell",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Krüger",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Lorenz",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Reymann",
						"creatorType": "editor"
					}
				],
				"date": "01.02.2026",
				"encyclopediaTitle": "beck-online.GROSSKOMMENTAR",
				"libraryCatalog": "beck-online",
				"url": "https://beck-online.beck.de/Bcid/Y-400-W-BECKOGK-G-BGB-P-442-Gl-A-III-2",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/?vpath=bibdata%2fkomm%2fdaulankobgb_2%2fbgb%2fcont%2fdaulankobgb.bgb.p489.htm",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "BGB § 489 Ordentliches Kündigungsrecht des Darlehensnehmers",
				"creators": [
					{
						"firstName": "Gerd",
						"lastName": "Krämer",
						"creatorType": "author"
					},
					{
						"firstName": "Miriam",
						"lastName": "Müller",
						"creatorType": "author"
					},
					{
						"firstName": "",
						"lastName": "Dauner-Lieb",
						"creatorType": "editor"
					},
					{
						"firstName": "",
						"lastName": "Langen",
						"creatorType": "editor"
					}
				],
				"date": "2012",
				"edition": "2",
				"encyclopediaTitle": "BGB | Schuldrecht",
				"libraryCatalog": "beck-online",
				"url": "https://beck-online.beck.de/?vpath=bibdata%2fkomm%2fdaulankobgb_2%2fbgb%2fcont%2fdaulankobgb.bgb.p489.htm",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/?vpath=bibdata%2Fkomm%2FScheAnwHdb_6%2Fcont%2FScheAnwHdb%2Eglsect6%2EglII%2Ehtm",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "§ 6 Auslegung letztwilliger Verfügungen",
				"creators": [
					{
						"firstName": "",
						"lastName": "Opris",
						"creatorType": "author"
					},
					{
						"firstName": "",
						"lastName": "Scherer",
						"creatorType": "editor"
					}
				],
				"date": "2024",
				"edition": "6",
				"encyclopediaTitle": "Münchener Anwaltshandbuch Erbrecht",
				"libraryCatalog": "beck-online",
				"url": "https://beck-online.beck.de/?vpath=bibdata%2Fkomm%2FScheAnwHdb_6%2Fcont%2FScheAnwHdb%2Eglsect6%2EglII%2Ehtm",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/?vpath=bibdata/komm/BachmeierHdbAk_2/cont/BachmeierHdbAk%2Ehtm",
		"items": [
			{
				"itemType": "book",
				"title": "Rechtshandbuch Autokauf",
				"creators": [
					{
						"firstName": "Werner",
						"lastName": "Bachmeier",
						"creatorType": "author"
					}
				],
				"date": "2013",
				"ISBN": "9783406648038",
				"edition": "2",
				"libraryCatalog": "beck-online",
				"place": "München",
				"publisher": "Verlag C. H. Beck",
				"rights": "© 2013 Verlag C. H. Beck oHG",
				"url": "https://beck-online.beck.de/?vpath=bibdata/komm/BachmeierHdbAk_2/cont/BachmeierHdbAk%2Ehtm",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://beck-online.beck.de/?vpath=bibdata%2Fkomm%2FKueBuchnerKoDSGVO_4%2Fcont%2FKueBuchnerKoDSGVO%2Ehtm",
		"items": [
			{
				"itemType": "book",
				"title": "Datenschutz-Grundverordnung/BDSG: Kommentar",
				"creators": [
					{
						"firstName": "Jürgen",
						"lastName": "Kühling",
						"creatorType": "editor"
					},
					{
						"firstName": "Benedikt",
						"lastName": "Buchner",
						"creatorType": "editor"
					},
					{
						"firstName": "Matthias",
						"lastName": "Bäcker",
						"creatorType": "contributor"
					},
					{
						"firstName": "Mirko",
						"lastName": "Bange",
						"creatorType": "contributor"
					},
					{
						"firstName": "Matthias",
						"lastName": "Bergt",
						"creatorType": "contributor"
					},
					{
						"firstName": "Franziska",
						"lastName": "Boehm",
						"creatorType": "contributor"
					},
					{
						"firstName": "Johannes",
						"lastName": "Caspar",
						"creatorType": "contributor"
					},
					{
						"firstName": "Alexander",
						"lastName": "Dix",
						"creatorType": "contributor"
					},
					{
						"firstName": "Sebastian",
						"lastName": "Golla",
						"creatorType": "contributor"
					},
					{
						"firstName": "Jürgen",
						"lastName": "Hartung",
						"creatorType": "contributor"
					},
					{
						"firstName": "Nina Elisabeth",
						"lastName": "Herbort",
						"creatorType": "contributor"
					},
					{
						"firstName": "Tobias",
						"lastName": "Herbst",
						"creatorType": "contributor"
					},
					{
						"firstName": "Silke",
						"lastName": "Jandt",
						"creatorType": "contributor"
					},
					{
						"firstName": "Manuel",
						"lastName": "Klar",
						"creatorType": "contributor"
					},
					{
						"firstName": "Frank",
						"lastName": "Maschmann",
						"creatorType": "contributor"
					},
					{
						"firstName": "Paulina Jo",
						"lastName": "Pesch",
						"creatorType": "contributor"
					},
					{
						"firstName": "Thomas",
						"lastName": "Petri",
						"creatorType": "contributor"
					},
					{
						"firstName": "Johannes",
						"lastName": "Raab",
						"creatorType": "contributor"
					},
					{
						"firstName": "Florian",
						"lastName": "Sackmann",
						"creatorType": "contributor"
					},
					{
						"firstName": "Christian",
						"lastName": "Schröder",
						"creatorType": "contributor"
					},
					{
						"firstName": "Simon",
						"lastName": "Schwichtenberg",
						"creatorType": "contributor"
					},
					{
						"firstName": "Marie-Theres",
						"lastName": "Tinnefeld",
						"creatorType": "contributor"
					},
					{
						"firstName": "Thilo",
						"lastName": "Weichert",
						"creatorType": "contributor"
					}
				],
				"date": "2024",
				"ISBN": "9783406802638",
				"edition": "4",
				"libraryCatalog": "beck-online",
				"place": "München",
				"publisher": "Verlag C. H. Beck",
				"rights": "© 2024 Verlag C.H.Beck oHG",
				"shortTitle": "Kühling/Buchner, DS-GVO BDSG",
				"url": "https://beck-online.beck.de/?vpath=bibdata%2Fkomm%2FKueBuchnerKoDSGVO_4%2Fcont%2FKueBuchnerKoDSGVO%2Ehtm",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fzeits%2Fnvwz%2F2023%2Fcont%2Fnvwz.2023.1634.1.htm&pos=4&hlwords=on",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Der neue § 2 EEG in der verwaltungsgerichtlichen Rechtsprechung",
				"creators": [
					{
						"firstName": "Thomas",
						"lastName": "Lingemann",
						"creatorType": "author"
					}
				],
				"date": "2023",
				"issue": "21",
				"journalAbbreviation": "NVwZ",
				"libraryCatalog": "beck-online",
				"pages": "1634-1637",
				"publicationTitle": "Neue Zeitschrift für Verwaltungsrecht",
				"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fzeits%2Fnvwz%2F2023%2Fcont%2Fnvwz.2023.1634.1.htm&pos=4&hlwords=on",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fges%2Fbgb%2Fcont%2Fbgb.p433.htm&anchor=Y-100-G-BGB-P-433&jumpType=Jump&jumpWords=433%2Bbgb&readable=Suche%2Bnach%2BNorm%253a%2B433%2Bbgb",
		"items": [
			{
				"itemType": "statute",
				"nameOfAct": "Bürgerliches Gesetzbuch",
				"creators": [],
				"section": "§ 433",
				"shortTitle": "BGB",
				"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fges%2Fbgb%2Fcont%2Fbgb.p433.htm&anchor=Y-100-G-BGB-P-433&jumpType=Jump&jumpWords=433%2Bbgb&readable=Suche%2Bnach%2BNorm%253a%2B433%2Bbgb",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fges%2Fewg_dsgvo%2Fcont%2Fewg_dsgvo.a6.htm&anchor=Y-100-G-EWG_DSGVO-A-6&jumpType=Jump&jumpWords=6%2Bdsgvo&readable=Suche%2Bnach%2BNorm%253a%2B6%2Bdsgvo",
		"items": [
			{
				"itemType": "statute",
				"nameOfAct": "Datenschutz-Grundverordnung",
				"creators": [],
				"section": "Artikel 6",
				"shortTitle": "VO (EU) 2016/679",
				"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fges%2Fewg_dsgvo%2Fcont%2Fewg_dsgvo.a6.htm&anchor=Y-100-G-EWG_DSGVO-A-6&jumpType=Jump&jumpWords=6%2Bdsgvo&readable=Suche%2Bnach%2BNorm%253a%2B6%2Bdsgvo",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fewg_dsgvo%2Fcont%2Fewg_dsgvo.a6.htm&isAktuellGueltigeGesamtversion=True#lawanchor_ewg_dsgvo.a6",
		"items": [
			{
				"itemType": "statute",
				"nameOfAct": "Verordnung (EU) 2016/679 des Europäischen Parlaments und des Rates vom 27. April 2016 zum Schutz natürlicher Personen bei der Verarbeitung personenbezogener Daten, zum freien Datenverkehr und zur Aufhebung der Richtlinie 95/46/EG",
				"creators": [],
				"dateEnacted": "27.04.2016",
				"code": "ABl. L",
				"codeNumber": "119",
				"pages": "1",
				"shortTitle": "Datenschutz-Grundverordnung",
				"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fewg_dsgvo%2Fcont%2Fewg_dsgvo.a6.htm&isAktuellGueltigeGesamtversion=True#lawanchor_ewg_dsgvo.a6",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fagg%2Fcont%2Fagg.inh.htm&isAktuellGueltigeGesamtversion=True#lawanchor_agg.inh",
		"items": [
			{
				"itemType": "statute",
				"nameOfAct": "Allgemeines Gleichbehandlungsgesetz",
				"creators": [],
				"dateEnacted": "14.08.2006",
				"code": "BGBl. I",
				"pages": "1897",
				"shortTitle": "AGG",
				"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fagg%2Fcont%2Fagg.inh.htm&isAktuellGueltigeGesamtversion=True#lawanchor_agg.inh",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fstsog%2Fcont%2Fstsog.inh.htm&isAktuellGueltigeGesamtversion=True#lawanchor_stsog.inh",
		"items": [
			{
				"itemType": "statute",
				"nameOfAct": "Gesetz über die öffentliche Sicherheit und Ordnung des Landes Sachsen-Anhalt",
				"creators": [],
				"dateEnacted": "20.05.2014",
				"code": "GVBl. LSA",
				"pages": "182",
				"shortTitle": "SOG LSA",
				"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fstsog%2Fcont%2Fstsog.inh.htm&isAktuellGueltigeGesamtversion=True#lawanchor_stsog.inh",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fkcang%2Fcont%2Fkcang.inh.htm&isAktuellGueltigeGesamtversion=True#lawanchor_kcang",
		"items": [
			{
				"itemType": "statute",
				"nameOfAct": "Gesetz zum Umgang mit Konsumcannabis",
				"creators": [],
				"dateEnacted": "27.03.2024",
				"code": "BGBl. I",
				"codeNumber": "109",
				"pages": "2",
				"shortTitle": "KCanG",
				"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fkcang%2Fcont%2Fkcang.inh.htm&isAktuellGueltigeGesamtversion=True#lawanchor_kcang",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fgmbhg%2Fcont%2Fgmbhg.inh.htm&isAktuellGueltigeGesamtversion=True#lawanchor_gmbhg.inh",
		"items": [
			{
				"itemType": "statute",
				"nameOfAct": "Gesetz betreffend die Gesellschaften mit beschränkter Haftung",
				"creators": [],
				"dateEnacted": "20.05.1898",
				"code": "RGBl.",
				"libraryCatalog": "beck-online",
				"pages": "846",
				"shortTitle": "GmbHG",
				"url": "https://beck-online.beck.de/Dokument/Gesamtversion?vpath=bibdata%2Fges%2Fgmbhg%2Fcont%2Fgmbhg.inh.htm&isAktuellGueltigeGesamtversion=True#lawanchor_gmbhg.inh",
				"attachments": [
					{
						"title": "HTML"
					},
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
		"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fges_neurlex%2F32017%2Feu_vo_2017_649%2Fcont%2Feu_vo_2017_649.htm&pos=3&hlwords=on",
		"items": [
			{
				"itemType": "statute",
				"nameOfAct": "Durchführungsverordnung (EU) 2017/649 der Kommission vom 5. April 2017 zur Einführung eines endgültigen Antidumpingzolls auf die Einfuhren bestimmter warmgewalzter Flacherzeugnisse aus Eisen, nicht legiertem Stahl oder legiertem Stahl mit Ursprung in der Volksrepublik China",
				"creators": [],
				"dateEnacted": "05.04.2017",
				"code": "ABl. L",
				"codeNumber": "92",
				"pages": "68-96",
				"shortTitle": "VO (EU) 2017/649",
				"url": "https://beck-online.beck.de/Dokument?vpath=bibdata%2Fges_neurlex%2F32017%2Feu_vo_2017_649%2Fcont%2Feu_vo_2017_649.htm&pos=3&hlwords=on",
				"attachments": [
					{
						"title": "HTML"
					},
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
