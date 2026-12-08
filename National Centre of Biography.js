{
	"translatorID": "0fe38fad-2243-4e3f-a913-c3480cae3cba",
	"label": "National Centre of Biography",
	"creator": "Vera de Kok",
	"target": "^https?://(peopleaustralia|adb)\\.anu\\.edu\\.au/(biography/|search\\?|projects/)",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-11-29 13:32:08"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Vera de Kok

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

/*
	A People Australia entry can carry several texts by different authors:
	"PA texts" (e.g. an encyclopedia article or a newspaper profile) and
	obituaries (the former Obituaries Australia content). Each text has its
	own tab URL:

		/biography/<slug>-<id>               first PA text, else first obituary
		/biography/<slug>-<id>/pa-text[/<n>] PA text n (0-based)
		/biography/<slug>-<id>/obituary[/<n>] obituary n (0-based)

	The page head (title, description, canonical, og:url) is the same for
	every tab and carries no author, so we read the tab from the URL and take
	the text and its authors from the site's JSON API.

	Search results and project lists are rendered client-side without links
	(rows open entries through JavaScript), so the list comes from the same
	API calls the pages make.

	The Australian Dictionary of Biography (adb.anu.edu.au) runs on the same
	software and API (with source=adb). An ADB page always shows the ADB
	biography, whatever the tab; older URLs end in /text<text_id> for a
	particular version.
*/

const ENTRY_RE = /^https?:\/\/[^/]+\/biography\/([^/?#]*?-(\d+))(?:\/(pa-text|obituary)(?:\/(\d+))?|\/text(\d+))?\/?(?:[?#]|$)/;

function isADBSite(url) {
	return /^https?:\/\/adb\./.test(url);
}
// /projects/<slug>-<id> and /projects/<slug>-<id>/<entity>
const PROJECT_RE = /^https?:\/\/[^/]+\/projects\/([^/?#]+?)-(\d+)(?:\/([^/?#]+))?\/?(?:[?#]|$)/;

function detectWeb(doc, url) {
	if (ENTRY_RE.test(url)) {
		return 'webpage';
	}
	if (getListAPIURL(url)) {
		return 'multiple';
	}
	return false;
}

async function doWeb(doc, url) {
	if (detectWeb(doc, url) == 'multiple') {
		let results = await getSearchResults(url);
		if (!Object.keys(results).length) return;
		let items = await Zotero.selectItems(results);
		if (!items) return;
		for (let entryURL of Object.keys(items)) {
			await scrape(await requestDocument(entryURL), entryURL);
		}
	}
	else {
		await scrape(doc, url);
	}
}

// The API call behind a search or project page, for the page of results
// that is shown
function getListAPIURL(url) {
	let origin = url.match(/^https?:\/\/[^/]+/);
	if (!origin) return null;
	origin = origin[0];
	let query = (url.match(/\?([^#]*)/) || [])[1] || '';
	let params = new URLSearchParams(query);
	let page = params.get('page') || '1';
	let source = isADBSite(url) ? 'adb' : 'pa';

	if (/^https?:\/\/[^/]+\/search\?/.test(url)) {
		if (!params.toString()) return null;
		// Same defaults as the page, so the order matches what is shown
		for (let [key, value] of [['source', source], ['sort', 'asc'], ['sort_by', 'relevance']]) {
			if (!params.has(key)) params.set(key, value);
		}
		params.set('page', page);
		return `${origin}/api/v1/search/?${params}`;
	}
	let project = url.match(PROJECT_RE);
	if (project) {
		let [, name, id, entity] = project;
		if (entity) {
			return `${origin}/api/v1/projects/${name}/?entity_id=${encodeURIComponent(entity)}&page=${page}`;
		}
		return `${origin}/api/v1/projects/${id}/?source=${source}&page=${page}`;
	}
	return null;
}

async function getSearchResults(url) {
	let origin = url.match(/^https?:\/\/[^/]+/)[0];
	let json = await requestJSON(getListAPIURL(url));
	// Search: results.results; project: entries.results; project entity:
	// entries
	let rows = (json.results && json.results.results)
		|| (json.entries && (json.entries.results || json.entries))
		|| [];
	let items = {};
	for (let row of rows) {
		let names = row.obituary_names || [];
		let name = names.find(n => n.nameID == row.primary_name_id) || names[0];
		if (!row.obituaryID || !name) continue;
		// Same slug as the site's own links
		let slug = `${name.surname}, ${name.given_names || ''}`.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '');
		let years = [row.date_of_birth, row.date_of_death]
			.map(date => (date || '').substring(0, 4));
		let label = [name.given_names, name.surname].filter(Boolean).join(' ')
			+ (years.some(Boolean) ? ` (${years.map(year => year || '?').join('–')})` : '');
		items[`${origin}/biography/${slug}-${row.obituaryID}`] = label;
	}
	return items;
}

async function scrape(doc, url) {
	let [, slug, id, tab, index, textID] = url.match(ENTRY_RE);
	index = index ? parseInt(index) : 0;
	let origin = url.match(/^https?:\/\/[^/]+/)[0];
	let apiBase = `${origin}/api/v1/entry/${id}/`;
	let onADBSite = isADBSite(url);

	let paTexts = [];
	let obituaries = [];
	let text = null;
	let hasADBText = onADBSite;
	if (onADBSite) {
		// The ADB site shows the ADB biography on every tab
		tab = null;
	}
	else {
		let entry = await requestJSON(`${apiBase}?source=pa`);
		hasADBText = !!entry.adb_text;
		paTexts = entry.pa_text || [];
		obituaries = entry.obituary || [];

		// Mirror the site's tab selection; an out-of-range tab falls back to
		// the default, as the site does
		if (tab == 'pa-text') {
			text = paTexts[index];
		}
		else if (tab == 'obituary') {
			text = obituaries[index];
		}
		if (!text) {
			text = paTexts[0] || obituaries[0];
			tab = text ? (paTexts[0] ? 'pa-text' : 'obituary') : null;
			index = 0;
		}
	}
	// The ADB site, and People Australia entries whose only text is the ADB
	// biography
	let isADB = false;
	let adbVersions = [];
	if (!text && hasADBText) {
		let adb = await requestJSON(`${apiBase}?source=adb`);
		adbVersions = (adb.adb_text && adb.adb_text.versions) || [];
		text = (textID && adbVersions.find(v => v.text_id == textID)) || adbVersions[0];
		isADB = !!text;
	}

	// Can be an object or an array; the site uses the first one
	let pub = text && !isADB ? text.original_publication : null;
	if (Array.isArray(pub)) pub = pub[0];

	// A text reprinted from an encyclopedia (the ADB or another one), a book,
	// a newspaper or a journal is cited as that entry, chapter or article,
	// read on People Australia; other texts are cited as the People Australia
	// page
	let itemType = 'webpage';
	if (isADB || isEncyclopedia(pub)) {
		itemType = 'encyclopediaArticle';
	}
	else if (isNewspaper(pub)) {
		itemType = 'newspaperArticle';
	}
	else if (isJournal(pub)) {
		itemType = 'journalArticle';
	}
	else if (isBook(pub)) {
		itemType = 'bookSection';
	}
	let item = new Zotero.Item(itemType);
	item.title = (attr(doc, 'meta[property="og:title"]', 'content') || doc.title)
		.replace(/\s+-\s+(People Australia|Australian Dictionary of Biography)\s*$/, '');
	// The site the text was read on (the translator covers both); webpage
	// items have no libraryCatalog field
	if (itemType != 'webpage') {
		item.libraryCatalog = onADBSite
			? 'Australian Dictionary of Biography'
			: 'People Australia';
	}
	if (isADB) {
		item.encyclopediaTitle = 'Australian Dictionary of Biography';
	}
	else if (itemType == 'encyclopediaArticle' || itemType == 'bookSection') {
		// e.g. "Who's Who of the World of Women (Reference Press Association)"
		let title = cleanText(pub.title);
		let publisher = title.match(/^(.+?)\s*\(([^()]*(?:press|publish\w*|association|books)[^()]*)\)$/i);
		if (publisher) {
			title = publisher[1];
			item.publisher = publisher[2];
		}
		item[itemType == 'bookSection' ? 'bookTitle' : 'encyclopediaTitle'] = title;
	}
	else if (itemType == 'newspaperArticle' || itemType == 'journalArticle') {
		item.publicationTitle = cleanText(pub.title);
	}
	else {
		item.websiteTitle = 'People Australia';
	}
	item.language = 'en';

	if (text) {
		for (let author of text.authors || []) {
			if (author.name) {
				item.creators.push(ZU.cleanAuthor(author.name, 'author'));
			}
		}
		item.abstractNote = firstParagraph(text.text);
		// Prefer the date the text was first published (newspaper, book, ADB
		// volume); the online date is mostly the year the entry was created
		if (isADB) {
			let volume = text.volume || {};
			// Printed entries store only the year, as YYYY-01-01; entries
			// published online ahead of a forthcoming volume (vol 20) have
			// their real publication day
			let published = ZU.strToISO(text.date_published || '');
			if (/^\d{4}-\d\d-\d\d$/.test(published) && !published.endsWith('-01-01')) {
				item.date = published;
			}
			else {
				item.date = text.version_year
					|| (/^\d{4}$/.test(volume.publish_year) ? volume.publish_year : '')
					|| published.substring(0, 4);
			}
			// The volume title names the work and the volume:
			// "Australian Dictionary of Biography, Volume 9",
			// "Australian Dictionary of Biography, Supplement",
			// "Indigenous Australian Dictionary of Biography" (no volume).
			// Revised entries published online have no volume at all.
			let volumeTitle = cleanText(volume.title || '');
			let parts = volumeTitle.match(/^(.+?),\s*(?:volume\s+)?(.+)$/i);
			if (parts) {
				item.encyclopediaTitle = parts[1];
				item.volume = parts[2];
			}
			else if (volumeTitle) {
				item.encyclopediaTitle = volumeTitle;
			}
			else if (volume.alias) {
				item.volume = volume.alias;
			}
			// Not yet known for a forthcoming volume
			if (volume.publisher && volume.publisher.publisher_name) {
				item.publisher = volume.publisher.publisher_name;
			}
			if (volume.isbn) {
				item.ISBN = volume.isbn;
			}
		}
		else if (itemType == 'newspaperArticle') {
			item.date = originalDate(pub);
			let citation = cleanText(pub.citation || '');
			let pages = citation.match(/^pp?\.?\s*(\d+(?:\s*[-–]\s*\d+)?)$/);
			if (pages) {
				item.pages = pages[1].replace(/\s*[-–]\s*/, '-');
			}
			else if (citation) {
				item.extra = `Original publication: ${citation}`;
			}
		}
		else if (itemType == 'journalArticle') {
			item.date = originalDate(pub);
			let rest = parseJournalCitation(cleanText(pub.citation || ''), item);
			if (rest) {
				item.extra = `Original publication: ${rest}`;
			}
		}
		else if (itemType == 'encyclopediaArticle' || itemType == 'bookSection') {
			item.date = originalDate(pub);
			let rest = parseBookCitation(cleanText(pub.citation || ''), item);
			if (rest) {
				item.extra = `Original publication: ${rest}`;
			}
		}
		else {
			item.date = originalDate(pub);
			let original = formatOriginalPublication(pub);
			if (original) {
				item.extra = `Original publication: ${original}`;
			}
		}
		if (!item.date) {
			item.date = onlineDate(text);
		}
	}

	// Keep the tab in the URL: the canonical URL always points at the default
	// tab (the first PA text, else the first obituary), which may be a
	// different text by a different author. Index suffixes follow the site's
	// own links: only present when there are several texts of that kind.
	let entryURL = `${origin}/biography/${slug}`;
	let isDefault = text && text === (paTexts[0] || obituaries[0]);
	if (!isDefault && tab == 'pa-text') {
		entryURL += '/pa-text' + (paTexts.length > 1 ? '/' + index : '');
	}
	else if (!isDefault && tab == 'obituary') {
		entryURL += '/obituary' + (obituaries.length > 1 ? '/' + index : '');
	}
	// An ADB version other than the current one keeps its /text<id>
	else if (isADB && adbVersions.length > 1 && text !== adbVersions[0]) {
		entryURL += '/text' + text.text_id;
	}
	item.url = entryURL;

	item.attachments.push({
		title: 'Snapshot',
		document: doc
	});

	item.complete();
}

// The page shows "Online in <online_year>" and the site's own citation says
// "published online 1 January <online_year>"; that 1 January is a placeholder.
// Use a full date_published only when it is a real day in that same year.
// Fallback for texts without an original publication date.
function onlineDate(text) {
	let year = text.online_year ? String(text.online_year) : '';
	let published = ZU.strToISO(text.date_published || '');
	if (/^\d{4}-\d\d-\d\d$/.test(published) && !published.endsWith('-01-01')
			&& (!year || published.startsWith(year))) {
		return published;
	}
	return year || published.substring(0, 4);
}

function firstParagraph(html) {
	if (!html) return '';
	let match = html.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
	let paragraph = match ? match[1] : html;
	return ZU.trimInternal(ZU.unescapeHTML(paragraph.replace(/<[^>]+>/g, '')));
}

function cleanText(html) {
	return ZU.trimInternal(ZU.unescapeHTML(html.replace(/<[^>]+>/g, '')));
}

function formatOriginalPublication(pub) {
	if (!pub || !pub.title) return '';
	let parts = [cleanText(pub.title)];
	if (pub.citation) {
		parts.push(cleanText(pub.citation));
	}
	return parts.join(', ');
}

// Reference works found among the site's sources (Nov 2026): encyclopedias
// and cyclopedias, biographical dictionaries and registers, Who's Who,
// "Australian Men of Mark", "Notable South Australians", "Roll of the Royal
// Australasian College of Physicians". A bare "register" is not enough:
// "Register (Adelaide)" and "South Australian Register" are newspapers.
function isEncyclopedia(pub) {
	return !!(pub && pub.title
		&& /\b(en)?cyclopa?edia\b|\bdictionary\b|\bwho['’]s who\b|\b(bio|biblio)graphical register\b|\bmen of mark\b|\bnotable\b|\broll of the\b/i
			.test(cleanText(pub.title)));
}

// Titles of journals and newsletters; also used by isNewspaper. Journal
// sources seen on the site, with the obituary that cites them:
//   forestry     "Australian Forestry", vol 44, no 2, p 76 (1981)
//                - William Roy Wallace (entry 19014)
//   forester     "Forester", vol 56, no 1, p 28 (March 2013)
//                - Richard Alexander Shoobridge (entry 19098)
//   patholog\w*  "Australasian Plant Pathology", no 36, p 94 (2007)
//                - Gretna Margaret Weste (entry 19070)
// "Bulletin" except "Daily Bulletin": the Townsville Daily Bulletin is a
// newspaper, the Canberra Bulletin of Public Administration a journal.
const JOURNAL_TITLE = /\b(journal|newsletter|(?<!daily )bulletin|proceedings|transactions|quarterly|magazine|forest(ry|er)|patholog\w*)\b/i;

// Called after isNewspaper: a periodical that is not a newspaper. A
// journal-like title or a volume/issue in the citation is enough.
function isJournal(pub) {
	if (!pub || !pub.title) return false;
	let title = cleanText(pub.title);
	return JOURNAL_TITLE.test(title) || /\breview\b/i.test(title)
		|| /\b(vol|no)\.?\s*\d/i.test(cleanText(pub.citation || ''));
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// Journal citations look like "vol 44, no 2, p 76" or "no 91, March,
// pp 61-64". Fill volume, issue and pages; a month name refines a date that
// is stored as year only (Canberra Bulletin of Public Administration,
// 1999 + "March" -> 1999-03). Return whatever could not be recognised.
function parseJournalCitation(citation, item) {
	let rest = [];
	for (let part of citation ? citation.split(/,\s*/) : []) {
		let volume = part.match(/^vol\.?\s*(\S+)$/i);
		let issue = part.match(/^no\.?\s*(\S+)$/i);
		let pages = part.match(/^pp?\.?\s*(\d+(?:\s*[-–]\s*\d+)?)$/);
		let month = MONTHS.indexOf(part.toLowerCase());
		if (volume) {
			item.volume = volume[1];
		}
		else if (issue) {
			item.issue = issue[1];
		}
		else if (pages) {
			item.pages = pages[1].replace(/\s*[-–]\s*/, '-');
		}
		else if (month != -1 && /^\d{4}$/.test(item.date || '')) {
			item.date += '-' + String(month + 1).padStart(2, '0');
		}
		else {
			rest.push(part);
		}
	}
	return rest.join(', ');
}

// Books among the PA-text sources (Nov 2026): "Philip MacMahon: A Biography"
// (no citation) and "Papua New Guinea Portraits" ("edited by James Griffin,
// ANU University Press, pp 195-23"). Called after isEncyclopedia and
// isNewspaper, so a publisher or editor in the citation means a book.
function isBook(pub) {
	if (!pub || !pub.title) return false;
	let title = cleanText(pub.title);
	if (/:\s*a biography\b/i.test(title)) return true;
	if (/\b(journal|newsletter|bulletin|proceedings|transactions|review|magazine|report)\b/i.test(title)) {
		return false;
	}
	return /\b(edited by|press|publish\w*)\b/i.test(cleanText(pub.citation || ''));
}

// Book citations look like "edited by Brij V. Lal and Kate Fortune,
// University of Hawaii Press, Honolulu, p 112". Fill editors, publisher,
// place and pages; return whatever could not be recognised.
function parseBookCitation(citation, item) {
	let rest = [];
	let parts = citation ? citation.split(/,\s*/) : [];
	for (let i = 0; i < parts.length; i++) {
		let part = parts[i];
		let edited = part.match(/^(?:edited by|ed\.?|eds\.?)\s+(.+)$/i);
		let pages = part.match(/^pp?\.?\s*(\d+(?:\s*[-–]\s*\d+)?)$/);
		let volume = part.match(/^v(?:ol)?\.?\s*(\d+)$/i);
		if (volume) {
			item.volume = volume[1];
		}
		else if (edited) {
			for (let name of edited[1].split(/\s+(?:and|&)\s+/)) {
				item.creators.push(ZU.cleanAuthor(name, 'editor'));
			}
		}
		else if (pages) {
			item.pages = pages[1].replace(/\s*[-–]\s*/, '-');
		}
		else if (!item.publisher && /\b(press|publish\w*|books)\b/i.test(part)) {
			item.publisher = part;
			// The place follows the publisher
			let next = parts[i + 1];
			if (next && /^[A-Z][\w .'-]*$/.test(next) && !/^pp?\b/.test(next)) {
				item.place = next;
				i++;
			}
		}
		else {
			rest.push(part);
		}
	}
	return rest.join(', ');
}

// The API's citation_type is 'journal' for newspapers, journals and
// newsletters alike, so: a periodical dated to the day (journals are mostly
// dated to the year or month) whose title does not look like a journal or a
// society publication. Not "review" on its own: the Australian Financial
// Review is a newspaper.
function isNewspaper(pub) {
	if (!pub || !pub.title || !pub.citation_date) return false;
	if ((pub.date_precision || '').trim() != 'j F Y') return false;
	let title = cleanText(pub.title);
	return !JOURNAL_TITLE.test(title)
		&& !/\b(annual|review of|society|institute|association)\b/i.test(title);
}

// citation_date is a full date; date_precision (PHP format) says how much of
// it is real: 'Y' = year only, 'F Y' = month and year, 'j F Y' = full date
function originalDate(pub) {
	if (!pub || !pub.citation_date) return '';
	let date = ZU.strToISO(pub.citation_date);
	let precision = (pub.date_precision || '').trim();
	if (precision == 'Y') {
		return date.substring(0, 4);
	}
	if (precision == 'F Y') {
		return date.substring(0, 7);
	}
	return date;
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://peopleaustralia.anu.edu.au/biography/bandler-ida-lessing-faith-15982",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "Ida Lessing Faith Bandler (1918–2015)",
				"creators": [
					{
						"firstName": "Clive R.",
						"lastName": "Moore",
						"creatorType": "author"
					},
					{
						"firstName": "Brij V.",
						"lastName": "Lal",
						"creatorType": "editor"
					},
					{
						"firstName": "Kate",
						"lastName": "Fortune",
						"creatorType": "editor"
					}
				],
				"date": "2000",
				"abstractNote": "Australian political activist and writer, was born in Tumbulgum in New South Wales, and named Ida Lessing Mussing, the second child in a family of eight. Her father, Wacvie Peter Mussing from Biap village, Ambrym, in Vanuatu, had been taken to Australia in 1883 when he was 12. Her mother was Scottish-Indian, born in Brisbane. Educated at Murwillumbah and Cleveland Street Night School in Sydney, Faith married Hans Bandler in 1952, and became involved in indigenous politics as co-founder of the Aboriginal-Australian Fellowship in 1956. One of the crucial leaders of the 1967 referendum campaign to enable the Commonwealth government to legislate on behalf of indigenous Australians and to include them in the national census, Dr Bandler was also General Secretary of the Federal Council for the Advancement of Aborigines and Torres Strait Islanders (1970–73). In 1976 she was awarded an MBE but refused to accept it.",
				"encyclopediaTitle": "The Pacific Islands: An Encyclopedia",
				"language": "en",
				"libraryCatalog": "People Australia",
				"pages": "112",
				"place": "Honolulu",
				"publisher": "University of Hawaii Press",
				"url": "https://peopleaustralia.anu.edu.au/biography/bandler-ida-lessing-faith-15982",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/bandler-ida-lessing-faith-15982/pa-text/1",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "Ida Lessing Faith Bandler (1918–2015)",
				"creators": [
					{
						"firstName": "Tony",
						"lastName": "Stephens",
						"creatorType": "author"
					}
				],
				"date": "1991-08-10",
				"abstractNote": "When Faith Bandler filled in her census form on Tuesday night, she identified herself as \"Australian South Sea Islander\". There was no provision in the form for such a response. Mrs Bandler did not expect one.",
				"language": "en",
				"libraryCatalog": "People Australia",
				"pages": "35",
				"publicationTitle": "Sydney Morning Herald",
				"url": "https://peopleaustralia.anu.edu.au/biography/bandler-ida-lessing-faith-15982/pa-text/1",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/bandler-ida-lessing-faith-15982/obituary",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "Ida Lessing Faith Bandler (1918–2015)",
				"creators": [
					{
						"firstName": "Tony",
						"lastName": "Stephens",
						"creatorType": "author"
					}
				],
				"date": "2015-02-14",
				"abstractNote": "Faith Bandler changed people's hearts and minds in support of human rights and social justice. Her smile, no doubt, helped. The National Trust listed her as a national living treasure in 1997 and the Herald, in 2001, included her among the 100 most influential Australians of the 20th century. The Good Weekend, in 2011, included her in a list of 50 women considered the most influential in the world.",
				"language": "en",
				"libraryCatalog": "People Australia",
				"publicationTitle": "Sydney Morning Herald",
				"url": "https://peopleaustralia.anu.edu.au/biography/bandler-ida-lessing-faith-15982/obituary",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/bandler-hans-19329",
		"items": [
			{
				"itemType": "newspaperArticle",
				"title": "Hans Bandler (1914–2009)",
				"creators": [
					{
						"firstName": "Tony",
						"lastName": "Stephens",
						"creatorType": "author"
					}
				],
				"date": "2009-02-14",
				"abstractNote": "Hans Bandler bore witness to two great struggles of the 20th century: the war against Nazism in Europe and the equal rights campaign in Australia for the Aboriginal and Torres Strait Island peoples.",
				"language": "en",
				"libraryCatalog": "People Australia",
				"publicationTitle": "Sydney Morning Herald",
				"url": "https://peopleaustralia.anu.edu.au/biography/bandler-hans-19329",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/smith-robert-burdett-4613",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "Robert Burdett Smith (1837–1895)",
				"creators": [
					{
						"firstName": "Chris",
						"lastName": "Cunneen",
						"creatorType": "author"
					}
				],
				"date": "1976",
				"ISBN": "0522841856",
				"abstractNote": "Robert Burdett Smith (1837-1895), solicitor and politician, was born on 25 August 1837 in Sydney, baptized Robert Lloyd, twin son of John Lloyd Smith and his wife Mary Ann, née Salmon. John, a native of Northumberland, had been convicted of horse-stealing at Edinburgh on 8 January 1830 and sentenced to be transported for seven years, arriving in Sydney in the York on 7 February 1831. Mary Ann, whom he had married with the governor's permission on 2 February 1835, had come free to the colony in the Princess Victoria on 4 February 1834. With his brother-in-law Thomas Armitage Salmon and later on his own, John traded as a carcass butcher in 1838-43; but on 11 April, bankrupt, he was convicted in Port Phillip of forgery and sentenced to transportation for the term of his natural life.",
				"encyclopediaTitle": "Australian Dictionary of Biography",
				"language": "en",
				"libraryCatalog": "People Australia",
				"publisher": "Melbourne University Press",
				"url": "https://peopleaustralia.anu.edu.au/biography/smith-robert-burdett-4613",
				"volume": "6",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/chatterton-percy-12308",
		"items": [
			{
				"itemType": "bookSection",
				"title": "Sir Percy Chatterton (1898–1984)",
				"creators": [
					{
						"firstName": "Ian",
						"lastName": "Stuart",
						"creatorType": "author"
					},
					{
						"firstName": "James",
						"lastName": "Griffin",
						"creatorType": "editor"
					}
				],
				"date": "1978",
				"abstractNote": "Teacher and educationalist, youth worker, pastor, linguist and Bible translator, public speaker and politician, Percy Chatterton can look back on a remarkably varied career. The foundations were laid in a lower middle class London home before World War I and it was there that his interest in a wide range of subjects was originally stimulated and his particular talents sympathetically encouraged. Percy was born at Sale on the outskirts of Manchester on 8 October 1898. He was the younger child of Henry and Alice Chatterton whose first child, a daughter, had been born seven years earlier. The family moved to London while Percy was still a baby and he was educated first at the Stationers’ Company School, an establishment of the ancient livery company, and later at the City of London School, which was run by the City Corporation. Henry Chatterton was a Freeman of the City and consequently was eligible for certain privileges such as a scholarship for his son at the Corporation’s school. Without this assistance the Chattertons would not have been able to afford the fees.",
				"bookTitle": "Papua New Guinea Portraits: The Expatriate Experience",
				"language": "en",
				"libraryCatalog": "People Australia",
				"pages": "195-23",
				"publisher": "ANU University Press",
				"url": "https://peopleaustralia.anu.edu.au/biography/chatterton-percy-12308",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/affley-declan-james-12121",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "Declan James Affley (1939–1985)",
				"creators": [],
				"date": "2025-05-27",
				"abstractNote": "Declan James (‘Dec’) Affley (1939-1985) musician, seaman, socialist and Irish nationalist",
				"encyclopediaTitle": "Biographical Register of the Australian Labour Movement 1788-1975",
				"language": "en",
				"libraryCatalog": "People Australia",
				"url": "https://peopleaustralia.anu.edu.au/biography/affley-declan-james-12121",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/wallace-william-roy-19014",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "William Roy Wallace (1907–1981)",
				"creators": [],
				"date": "1981",
				"abstractNote": "[William] Roy Wallace, a former Conservator of Forests in Western Australia, died peacefully in Perth on 23 April 1981.",
				"issue": "2",
				"language": "en",
				"libraryCatalog": "People Australia",
				"pages": "76",
				"publicationTitle": "Australian Forestry",
				"url": "https://peopleaustralia.anu.edu.au/biography/wallace-william-roy-19014",
				"volume": "44",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/shoobridge-richard-alexander-19098",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Richard Alexander Shoobridge (1956–2012)",
				"creators": [],
				"date": "2013-03",
				"abstractNote": "It was with sadness that we were advised that Richard Shoobridge has passed away. Many of you will have worked with Richard and know firsthand that he was a strong and selfless advocate for the forestry. His passion for Tasmania, the forests, and the people who work and play within them was only surpassed by his love for family and friends.",
				"issue": "1",
				"language": "en",
				"libraryCatalog": "People Australia",
				"pages": "28",
				"publicationTitle": "Forester",
				"url": "https://peopleaustralia.anu.edu.au/biography/shoobridge-richard-alexander-19098",
				"volume": "56",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/weste-gretna-margaret-19070/obituary/0",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Gretna Margaret Weste (1917–2006)",
				"creators": [],
				"date": "2007",
				"abstractNote": "Gretna Weste was a member of staff of the School of Botany, University of Melbourne, from 1961 (Senior Demonstrator) to 1982 (Associate Professor). Her responsibilities involved teaching undergraduates in Botany, Agriculture and Forestry and postgraduates in Plant Pathology. During her time at the School of Botany, Gretna made an outstanding contribution to both teaching and research in plant pathology. She has supervised numerous PhD, Masters and Honours students, many of whom have followed in her footsteps and made their own impacts in plant pathology.",
				"issue": "36",
				"language": "en",
				"libraryCatalog": "People Australia",
				"pages": "94",
				"publicationTitle": "Australasian Plant Pathology",
				"url": "https://peopleaustralia.anu.edu.au/biography/weste-gretna-margaret-19070",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/biography/ayliffe-george-bryant-19644",
		"items": [
			{
				"itemType": "webpage",
				"title": "George Bryant Ayliffe (1897–1916)",
				"creators": [],
				"date": "1921",
				"abstractNote": "GEORGE BRYANT AYLIFFE, the son of the late Mr. H. C. H. and Mrs. Leonara Mary Ayliffe, was born at Glenelg, South Australia, on 10th March, 1897. He was educated at St. Peter’s College, Adelaide, and joined the service of the Bank in Adelaide on 9th May, 1914.",
				"extra": "Original publication: Bank of New South Wales Roll of Honour, p 30",
				"language": "en",
				"url": "https://peopleaustralia.anu.edu.au/biography/ayliffe-george-bryant-19644",
				"websiteTitle": "People Australia",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://adb.anu.edu.au/biography/smith-robert-burdett-4613",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "Robert Burdett Smith (1837–1895)",
				"creators": [
					{
						"firstName": "Chris",
						"lastName": "Cunneen",
						"creatorType": "author"
					}
				],
				"date": "1976",
				"ISBN": "0522841856",
				"abstractNote": "Robert Burdett Smith (1837-1895), solicitor and politician, was born on 25 August 1837 in Sydney, baptized Robert Lloyd, twin son of John Lloyd Smith and his wife Mary Ann, née Salmon. John, a native of Northumberland, had been convicted of horse-stealing at Edinburgh on 8 January 1830 and sentenced to be transported for seven years, arriving in Sydney in the York on 7 February 1831. Mary Ann, whom he had married with the governor's permission on 2 February 1835, had come free to the colony in the Princess Victoria on 4 February 1834. With his brother-in-law Thomas Armitage Salmon and later on his own, John traded as a carcass butcher in 1838-43; but on 11 April, bankrupt, he was convicted in Port Phillip of forgery and sentenced to transportation for the term of his natural life.",
				"encyclopediaTitle": "Australian Dictionary of Biography",
				"language": "en",
				"libraryCatalog": "Australian Dictionary of Biography",
				"publisher": "Melbourne University Press",
				"url": "https://adb.anu.edu.au/biography/smith-robert-burdett-4613",
				"volume": "6",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://adb.anu.edu.au/biography/bjelkepetersen-hans-christian-5247/text8839",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "Hans Christian Bjelke-Petersen (1872–1964)",
				"creators": [
					{
						"firstName": "Chris",
						"lastName": "Cunneen",
						"creatorType": "author"
					},
					{
						"firstName": "E. A.",
						"lastName": "McLeod",
						"creatorType": "author"
					}
				],
				"date": "1979",
				"ISBN": "0522842194",
				"abstractNote": "Hans Christian Bjelke-Petersen (1872-1964), physical culture teacher, was born on 14 April 1872 in Copenhagen, Denmark, son of Georg Peter Bjelke-Petersen, gardener, later master-builder, and his wife Caroline Vilhelmine, née Hansen. His sister was Marie Caroline Bjelke-Petersen. At first educated by his father at home, acquiring a thorough grounding in gymnastics, swimming and the Bible, he later attended schools at Dresden, Germany, and at Copenhagen, graduating from Copenhagen Teachers' College in 1890. The family then went to London and in October 1891 arrived in Tasmania in the Doric.",
				"encyclopediaTitle": "Australian Dictionary of Biography",
				"language": "en",
				"libraryCatalog": "Australian Dictionary of Biography",
				"publisher": "Melbourne University Press",
				"url": "https://adb.anu.edu.au/biography/bjelkepetersen-hans-christian-5247",
				"volume": "7",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://adb.anu.edu.au/biography/griffin-marion-lucy-mahony-7102",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "Marion Lucy Mahony Griffin (1871–1961)",
				"creators": [
					{
						"firstName": "Anna",
						"lastName": "Rubbo",
						"creatorType": "author"
					}
				],
				"date": "2025-02-28",
				"abstractNote": "Marion Lucy Mahony Griffin (1871–1961), architect, artist, and designer, was born on 14 February 1871 at Chicago, Illinois, United States of America, second of five children of Illinois-born Clara Hamilton, née Perkins, teacher, and her Irish-born husband Jeremiah Mahony, poet, journalist, and teacher. Following the October 1871 Great Fire that destroyed one-third of Chicago, the Mahony family left the city to settle in the rural neighbourhood of Hubbard Woods in north-east Winnetka, known for its dramatic ravines and lively Unitarian community. A shy girl with tomboyish ways and a rebellious spirit, Marion attended the local village school and developed a lifelong love of nature.",
				"encyclopediaTitle": "Australian Dictionary of Biography",
				"language": "en",
				"libraryCatalog": "Australian Dictionary of Biography",
				"url": "https://adb.anu.edu.au/biography/griffin-marion-lucy-mahony-7102",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://adb.anu.edu.au/biography/griffin-marion-lucy-mahony-7102/text11114",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "Marion Lucy Mahony Griffin (1871–1961)",
				"creators": [
					{
						"firstName": "Peter",
						"lastName": "Harrison",
						"creatorType": "author"
					}
				],
				"date": "1983",
				"ISBN": "0522843271",
				"abstractNote": "Walter Burley Griffin (1876-1937), architect, landscape architect and designer of Canberra, was born on 24 November 1876 at Maywood, near Chicago, United States of America, eldest of four children of George Walter Griffin, insurance agent, and his wife Estelle Melvina, née Burley. Griffin attended high school at Oak Park, graduated B.Sc. from Nathan Ricker's renowned school of architecture at the University of Illinois in 1899 and was admitted as an associate of the American Institute of Architects.",
				"encyclopediaTitle": "Australian Dictionary of Biography",
				"language": "en",
				"libraryCatalog": "Australian Dictionary of Biography",
				"publisher": "Melbourne University Press",
				"url": "https://adb.anu.edu.au/biography/griffin-marion-lucy-mahony-7102/text11114",
				"volume": "9",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://adb.anu.edu.au/biography/kabirriki-nipper-30061",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "Nipper Kabirriki (1910–1987)",
				"creators": [
					{
						"firstName": "Robert",
						"lastName": "Levitus",
						"creatorType": "author"
					}
				],
				"date": "2021-01-18",
				"abstractNote": "Nipper Kabirriki (c. 1910–1987), pastoral worker and research collaborator, was born in about 1910 in a rock shelter on the western Arnhem Land plateau, Northern Territory, to Nakulidj and Maggie Mengkawindi. He had a sister, Judy Mendarlman, and a brother (from a different mother), George Mingum. Kabirriki’s language was Kundjeyhmi and his early years were spent moving widely around the Alligator Rivers region. His own country, Badmardi clan territory, was centred on Deaf Adder Gorge in the west Arnhem escarpment. During the group’s seasonal round, he learned place names in the order in which they were visited, as lines of travel. Kabirriki understood that he had ‘to go all around, every place’ (pers. comm.) from wet season rock shelters on the plateau to billabongs and swamp pockets along lowland creeks. He and his brother saw the first feral water buffalo come into their country; his brother speared it and they ate the meat.",
				"encyclopediaTitle": "Indigenous Australian Dictionary of Biography",
				"language": "en",
				"libraryCatalog": "Australian Dictionary of Biography",
				"url": "https://adb.anu.edu.au/biography/kabirriki-nipper-30061",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://adb.anu.edu.au/biography/baker-elizabeth-anstice-12782",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "Elizabeth Anstice Baker (1849–1914)",
				"creators": [
					{
						"firstName": "Stephen",
						"lastName": "Downs",
						"creatorType": "author"
					}
				],
				"date": "2005",
				"ISBN": "9780522861310",
				"abstractNote": "Elizabeth Anstice (Bessie) Baker (1849–1914), intellectual and social activist, was born on 24 September 1849 at the family mansion, Morialta, at Magill, South Australia, sixth of eight surviving children of John Baker, an English-born pastoralist and politician, and his wife Isabella Morrison, née Allan, from Scotland. Bessie's older brother was (Sir) Richard Chaffey Baker. She was educated at home and in 1860-63 in Paris. Back in Adelaide she joined in Church of England services with her family, played the organ and taught Sunday School classes. Independently wealthy after her father's death in 1872 she returned to Europe with her mother and sisters in 1876.",
				"encyclopediaTitle": "Australian Dictionary of Biography",
				"language": "en",
				"libraryCatalog": "Australian Dictionary of Biography",
				"publisher": "Melbourne University Press",
				"url": "https://adb.anu.edu.au/biography/baker-elizabeth-anstice-12782",
				"volume": "Supplement",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://adb.anu.edu.au/biography/davidson-george-madgwick-34557",
		"items": [
			{
				"itemType": "encyclopediaArticle",
				"title": "George Madgwick Davidson (1925–1999)",
				"creators": [
					{
						"firstName": "Ross",
						"lastName": "Holland",
						"creatorType": "author"
					}
				],
				"date": "2026-10-30",
				"abstractNote": "George Madgwick Davidson (1925–1999), anaesthetist, was born on 26 July 1925 at Petersham, Sydney, youngest of three children of Brisbane-born Arthur Madgwick Davidson, medical practitioner, and his New South Wales-born wife Marjorie Catherine, née Upton. One of twins, George was born a few minutes after his sister Barbara; he also had two half-siblings from his father’s previous marriage. He was educated at Newington College, becoming dux in 1942. Entering the University of Sydney’s medical school (MB, BS, 1948), he was subsequently appointed junior resident medical officer at Sydney Hospital in 1948 and 1949. He remained as senior resident medical officer the following year, during which his aptitude for anaesthesia was noted by senior consultants in both surgery and anaesthetics. From 1951 to 1953 he was appointed as resident anaesthetist, essentially a training post for the specialty.",
				"encyclopediaTitle": "Australian Dictionary of Biography",
				"language": "en",
				"libraryCatalog": "Australian Dictionary of Biography",
				"url": "https://adb.anu.edu.au/biography/davidson-george-madgwick-34557",
				"volume": "20",
				"attachments": [
					{
						"title": "Snapshot",
						"mimeType": "text/html"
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
		"url": "https://peopleaustralia.anu.edu.au/search?search_name=rowe",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://peopleaustralia.anu.edu.au/projects/family-histories-from-penal-past-biographies-australian-convicts-25",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://peopleaustralia.anu.edu.au/projects/colonial-beginnings-26/second-fleet",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://adb.anu.edu.au/search?search_name=smith",
		"items": "multiple"
	}
]
/** END TEST CASES **/
