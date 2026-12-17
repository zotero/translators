{
	"translatorID": "64516ded-13a8-4356-a8bc-bc71fc41c06d",
	"label": "New Zealand Geographic",
	"creator": "Vera de Kok",
	"target": "^https?://(www\\.)?nzgeo\\.com/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-11-30 07:48:28"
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


// /photography/department/<name>/ is a listing, not an item
const ITEM_URL_RE = /\/(stories|video|vr-video|audio|photography)\/(?!department\/)[^/?#]+/;

function getItemType(url) {
	let match = url.match(ITEM_URL_RE);
	if (!match) return false;
	switch (match[1]) {
		case 'video':
		case 'vr-video':
			return 'videoRecording';
		case 'audio':
			return 'radioBroadcast';
		case 'photography':
			// Web-only department pieces (camera reviews etc.); never in an issue
			return 'webpage';
		default:
			return 'magazineArticle';
	}
}

function detectWeb(doc, url) {
	let itemType = getItemType(url);
	if (itemType && doc.querySelector('h2.entry-title')) {
		return itemType;
	}
	else if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	// Issue, archive and subject pages use cards with an h3 link; search results live in #main
	var rows = doc.querySelectorAll('article.card h3 > a[href], #main a[href]');
	for (let row of rows) {
		let href = row.href;
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title || row.classList.contains('readmore')) continue;
		if (!ITEM_URL_RE.test(href) || items[href]) continue;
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
			await scrape(await requestDocument(url));
		}
	}
	else {
		await scrape(doc, url);
	}
}

function getDatePublished(doc) {
	for (let script of doc.querySelectorAll('script[type="application/ld+json"]')) {
		try {
			let data = JSON.parse(script.textContent);
			let nodes = data['@graph'] || [data];
			for (let node of nodes) {
				if (node.datePublished) return node.datePublished;
			}
		}
		catch (e) {}
	}
	return null;
}

function addExtra(item, line) {
	item.extra = (item.extra ? item.extra + '\n' : '') + line;
}

function scrapeArticle(doc, item) {
	item.publicationTitle = 'New Zealand Geographic';
	item.ISSN = '0113-9967';
	addSectionAndCreators(doc, item);

	// The sidebar "Magazine" card shows the issue the story appeared in,
	// e.g. "ISSUE 202" / "Nov - Dec 2026"
	let issueCard = doc.querySelector('.magazine-card');
	let issue = issueCard && text(issueCard, 'h4');
	let coverDate = issueCard && text(issueCard, 'h5');
	if (issue && /\d/.test(issue)) {
		item.issue = issue.match(/\d+/)[0];
	}
	if (coverDate) {
		item.date = formatCoverDate(coverDate);
	}
}

const MONTHS = {
	jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June',
	jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December'
};

// The site shows "Jan - Feb 2016"; the cover says "January/February 2016".
// Write "January–February 2016": full month names keep Citoid from collapsing
// the range to a single "2016-02", and CS1 accepts an unspaced en dash
// (but not a slash) between months.
function formatCoverDate(coverDate) {
	return coverDate
		.replace(/\b([a-z]{3})[a-z]*\.?/gi, (word, abbr) => MONTHS[abbr.toLowerCase()] || word)
		.replace(/\s*[-–/]\s*/g, '–');
}

function scrapeWebpage(doc, item) {
	item.websiteTitle = 'New Zealand Geographic';
	addSectionAndCreators(doc, item);
}

function addSectionAndCreators(doc, item) {
	// Neither magazineArticle nor webpage has a section field;
	// Zotero maps "Section:" in Extra to CSL section
	let section = text(doc, '.archive-intro .subject-area');
	if (section) addExtra(item, 'Section: ' + section);

	item.creators = [];
	for (let author of doc.querySelectorAll('.credits .authorcredit a')) {
		item.creators.push(ZU.cleanAuthor(author.textContent, 'author'));
	}
	if (!item.creators.length) {
		let author = attr(doc, 'meta[property="og:author"]', 'content');
		if (author) item.creators.push(ZU.cleanAuthor(author, 'author'));
	}
	let photographers = [...doc.querySelectorAll('.credits .photocredit a')]
		.map(a => ZU.trimInternal(a.textContent));
	if (!photographers.length) {
		// Some photo essays only credit the photographer on the header image
		let headerCredit = text(doc, '.archive-intro .photo-credit');
		if (headerCredit) photographers.push(headerCredit);
	}
	let authorNames = item.creators.map(c => c.firstName + ' ' + c.lastName);
	for (let photographer of photographers) {
		if (authorNames.includes(photographer)) continue;
		item.creators.push(ZU.cleanAuthor(photographer, 'contributor'));
	}
}

function scrapeVideo(doc, item, url) {
	// "Produced by <a>NHNZ</a>" -- production companies, not people
	item.creators = [];
	for (let producer of doc.querySelectorAll('.credits .authorcredit a')) {
		item.creators.push({
			lastName: ZU.trimInternal(producer.textContent),
			creatorType: 'producer',
			fieldMode: 1
		});
	}

	let label = text(doc, '.credits .subject-area');
	if (url.includes('/vr-video/')) {
		item.videoRecordingFormat = '360° video';
		// VR videos are grouped by location ("chapter")
		if (label) addExtra(item, 'Section: ' + label);
	}
	else if (label) {
		// Video category, e.g. "Documentary"
		addExtra(item, 'Genre: ' + label);
	}

	// The episode list repeats the current video with "45 minutes / 2011"
	for (let episode of doc.querySelectorAll('.episodes .episode')) {
		let link = episode.querySelector('p a[href]');
		if (!link || link.href.replace(/\/$/, '') != item.url.replace(/\/$/, '')) continue;
		let details = text(episode, '.red').split('/').map(s => s.trim());
		if (details[0]) item.runningTime = details[0];
		if (/^\d{4}$/.test(details[1])) item.date = details[1];
		break;
	}
}

function scrapeAudio(doc, item) {
	// Segments from RNZ programmes: programme name above the title, air date below it
	item.programTitle = text(doc, '.archive-intro .subject-area:not(.light)');
	let airDate = text(doc, '.archive-intro .subject-area.light');
	if (airDate) item.date = ZU.strToISO(airDate);
	item.network = text(doc, '.rnz-card-button')
		|| attr(doc, 'meta[property="og:author"]', 'content');
	item.runningTime = text(doc, '.kowhai_audio_player .duration');
	item.audioRecordingFormat = 'MP3';
	let description = text(doc, '.audio_content');
	if (description) item.abstractNote = description;
	item.creators = [];
}

async function scrape(doc, url = doc.location.href) {
	let itemType = getItemType(url) || 'magazineArticle';
	let translator = Zotero.loadTranslator('web');
	translator.setTranslator('951c027d-74ac-47d4-a107-9c3069ab7b48'); // Embedded Metadata
	translator.setDocument(doc);

	translator.setHandler('itemDone', (_obj, item) => {
		item.itemType = itemType;
		delete item.websiteTitle;
		delete item.blogTitle;
		delete item.publicationTitle;
		item.url = url.replace(/[?#].*/, '');

		let title = text(doc, 'h2.entry-title');
		if (title) item.title = title;

		// "Photo Stories: Three months at sea…" -- Zotero would make the section
		// name the short title; use the actual title after the prefix instead
		let label = text(doc, '#content .subject-area');
		if (label && item.title && item.title.toLowerCase().startsWith(label.toLowerCase() + ':')) {
			item.shortTitle = item.title.slice(label.length + 1).trim();
		}

		let standFirst = text(doc, '.stand-first');
		if (standFirst) item.abstractNote = standFirst;

		if (itemType == 'videoRecording') {
			scrapeVideo(doc, item, url);
		}
		else if (itemType == 'radioBroadcast') {
			scrapeAudio(doc, item);
		}
		else if (itemType == 'webpage') {
			scrapeWebpage(doc, item);
		}
		else {
			scrapeArticle(doc, item);
		}

		if (!item.date) {
			let datePublished = getDatePublished(doc);
			if (datePublished) item.date = ZU.strToISO(datePublished);
		}

		if (itemType != 'webpage') {
			item.libraryCatalog = 'New Zealand Geographic';
		}
		item.complete();
	});

	let em = await translator.getTranslatorObject();
	em.itemType = itemType;
	await em.doWeb(doc, url);
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.nzgeo.com/stories/grappling-with-the-shapeshifter/",
		"items": [
			{
				"itemType": "magazineArticle",
				"title": "Grappling with the shapeshifter",
				"creators": [
					{
						"firstName": "Bill",
						"lastName": "Morris",
						"creatorType": "author"
					},
					{
						"firstName": "Richard",
						"lastName": "Robinson",
						"creatorType": "contributor"
					}
				],
				"date": "November–December 2026",
				"ISSN": "0113-9967",
				"abstractNote": "Invasive caulerpa, the seaweed threatening huge swathes of our coastline, can regenerate from fragments too small to see. It can survive in the dark, in the cold, and even out of water. Disagreement about how to fight it runs deep.",
				"extra": "Section: Science & Environment",
				"issue": "202",
				"language": "en-NZ",
				"libraryCatalog": "New Zealand Geographic",
				"publicationTitle": "New Zealand Geographic",
				"url": "https://www.nzgeo.com/stories/grappling-with-the-shapeshifter/",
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
		"url": "https://www.nzgeo.com/stories/war-of-the-lupins/",
		"items": [
			{
				"itemType": "magazineArticle",
				"title": "War of the lupins",
				"creators": [
					{
						"firstName": "Penny",
						"lastName": "Wardle",
						"creatorType": "author"
					},
					{
						"firstName": "Simon",
						"lastName": "East",
						"creatorType": "contributor"
					}
				],
				"date": "January–February 2016",
				"ISSN": "0113-9967",
				"abstractNote": "The planting of Russell lupins as sheep feed in the Canterbury high country is triggering a clash between farming and conservation values.",
				"extra": "Section: Science & Environment",
				"issue": "137",
				"language": "en-NZ",
				"libraryCatalog": "New Zealand Geographic",
				"publicationTitle": "New Zealand Geographic",
				"url": "https://www.nzgeo.com/stories/war-of-the-lupins/",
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
		"url": "https://www.nzgeo.com/video/primeval-new-zealand/",
		"items": [
			{
				"itemType": "videoRecording",
				"title": "Primeval New Zealand",
				"creators": [
					{
						"lastName": "NHNZ",
						"creatorType": "producer",
						"fieldMode": 1
					}
				],
				"date": "2011",
				"abstractNote": "A place where wild meets weird – and nothing is quite what it seems. Presenter Peter Elliott unravels the ancient past of New Zealand revealing astonishing new facts about the origins of our iconic animals. Be prepared to be shocked.",
				"extra": "Genre: Documentary",
				"language": "en-NZ",
				"libraryCatalog": "New Zealand Geographic",
				"runningTime": "45 minutes",
				"url": "https://www.nzgeo.com/video/primeval-new-zealand/",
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
		"url": "https://www.nzgeo.com/vr-video/snorkel-with-emr/",
		"items": [
			{
				"itemType": "videoRecording",
				"title": "Snorkel with EMR",
				"creators": [
					{
						"lastName": "New Zealand Geographic",
						"creatorType": "producer",
						"fieldMode": 1
					}
				],
				"date": "2018",
				"abstractNote": "Experiencing Marine Reserves is a national programme of experiential learning that allows anyone to borrow a mask and wetsuit, take the hand of a guide, and wade into the most pristine sites in New Zealand.",
				"extra": "Section: Poor Knights & Goat Islands",
				"language": "en-NZ",
				"libraryCatalog": "New Zealand Geographic",
				"runningTime": "1 minute",
				"url": "https://www.nzgeo.com/vr-video/snorkel-with-emr/",
				"videoRecordingFormat": "360° video",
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
		"url": "https://www.nzgeo.com/audio/bruce-the-rock-star-kea/",
		"items": [
			{
				"itemType": "radioBroadcast",
				"title": "Bruce the rock star kea",
				"creators": [],
				"date": "2026-04-25",
				"abstractNote": "Kea are well known for their intelligence and social personalities but one in particular, an adult male called Bruce, has made headlines – and not for the first time – for turning a disability into a superpower. Despite missing the top of his beak, Bruce is the alpha male at Christchurch’s Willowbank Wildlife Reserve. Professor Ximena Nelson explains to Susie how Bruce’s innovative behaviour has challenged their perceptions of what’s possible.",
				"audioRecordingFormat": "MP3",
				"language": "en-NZ",
				"libraryCatalog": "New Zealand Geographic",
				"network": "Radio New Zealand",
				"programTitle": "Saturday Morning",
				"runningTime": "14:38",
				"url": "https://www.nzgeo.com/audio/bruce-the-rock-star-kea/",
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
		"url": "https://www.nzgeo.com/photography/still-in-the-game/",
		"items": [
			{
				"itemType": "webpage",
				"title": "Still in the game",
				"creators": [
					{
						"firstName": "Richard",
						"lastName": "Wong",
						"creatorType": "author"
					}
				],
				"date": "2017-11-13",
				"abstractNote": "Lumix is famous for the quality of its video cameras, but hasn’t yet captured the photography market. That’s set to change with the G9, says Richard Wong.",
				"extra": "Section: Tools",
				"language": "en-NZ",
				"url": "https://www.nzgeo.com/photography/still-in-the-game/",
				"websiteTitle": "New Zealand Geographic",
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
		"url": "https://www.nzgeo.com/photography/photo-stories-three-months-at-sea-to-photograph-an-impossible-swim/",
		"items": [
			{
				"itemType": "webpage",
				"title": "Photo Stories: Three months at sea to photograph an impossible swim",
				"creators": [
					{
						"firstName": "James",
						"lastName": "Frankham",
						"creatorType": "author"
					},
					{
						"firstName": "Josh",
						"lastName": "McCormack",
						"creatorType": "contributor"
					}
				],
				"date": "2026-06-10",
				"extra": "Section: Photo Stories",
				"language": "en-NZ",
				"shortTitle": "Three months at sea to photograph an impossible swim",
				"url": "https://www.nzgeo.com/photography/photo-stories-three-months-at-sea-to-photograph-an-impossible-swim/",
				"websiteTitle": "New Zealand Geographic",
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
		"url": "https://www.nzgeo.com/photography/photographer-of-the-year-2023-winners/",
		"items": [
			{
				"itemType": "webpage",
				"title": "Photographer of the Year 2023 — Winners",
				"creators": [
					{
						"firstName": "James",
						"lastName": "Frankham",
						"creatorType": "author"
					}
				],
				"date": "2023-10-27",
				"abstractNote": "When you take a photo, why do you take a photo? The winning photographs of the 2023 Photographer of the Year can answer that central question.",
				"extra": "Section: Photographer of the Year",
				"language": "en-NZ",
				"url": "https://www.nzgeo.com/photography/photographer-of-the-year-2023-winners/",
				"websiteTitle": "New Zealand Geographic",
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
		"url": "https://www.nzgeo.com/videos/documentary/",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.nzgeo.com/issue/202/",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.nzgeo.com/?s=caulerpa",
		"items": "multiple"
	}
]
/** END TEST CASES **/
