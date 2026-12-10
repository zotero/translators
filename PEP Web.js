{
	"translatorID": "32ad4782-b106-4ccb-8ae1-ff102ba93eef",
	"label": "PEP Web",
	"creator": "Akilesh Ayyar and Abe Jellinek",
	"target": "^https?://(www\\.)?pep-web\\.org/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-10 16:59:35"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Akilesh Ayyar and Abe Jellinek

	This file is part of Zotero.

	Zotero is free software: you can redistribute it and/or modify
	it under the terms of the GNU Affero General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.

	Zotero is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
	GNU Affero General Public License for more details.

	You should have received a copy of the GNU Affero General Public License
	along with Zotero.  If not, see <http://www.gnu.org/licenses/>.

	***** END LICENSE BLOCK *****
*/

function getDocID(url) {
	let match = new URL(url).pathname.match(/\/(?:content|document)\/([A-Z0-9-]+\.[A-Z0-9]+\.[A-Z0-9]+)/i);
	return match && match[1];
}

function detectWeb(doc, url) {
	if (getDocID(url)) {
		let metadata = getMetadata(doc.documentElement.outerHTML);
		if (metadata && metadata.docId == getDocID(url)) {
			return getItemType(metadata);
		}
		return 'journalArticle';
	}
	else if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	let main = doc.querySelector('main');
	if (main && new URL(url).pathname.startsWith('/search')) {
		Z.monitorDOMChanges(main);
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	let items = {};
	let found = false;
	let rows = doc.querySelectorAll('a[data-search-result-title-link]');
	for (let row of rows) {
		let href = row.href;
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title || !getDocID(href)) continue;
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

// The page is rendered by Next.js, which embeds the props of its client
// components in self.__next_f.push() calls. The citation export button
// gets a tidy metadata object.
function getMetadata(html) {
	let flight = '';
	for (let [, chunk] of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
		try {
			flight += JSON.parse(chunk);
		}
		catch (e) {}
	}
	let start = flight.indexOf('"metadata":{"docId":');
	if (start == -1) return null;
	start += '"metadata":'.length;
	// Find the end of the object, skipping over strings
	let depth = 0;
	let inString = false;
	for (let i = start; i < flight.length; i++) {
		let c = flight[i];
		if (inString) {
			if (c == '\\') i++;
			else if (c == '"') inString = false;
		}
		else if (c == '"') inString = true;
		else if (c == '{') depth++;
		else if (c == '}' && --depth == 0) {
			try {
				return JSON.parse(flight.slice(start, i + 1),
					(key, value) => (value === '$undefined' ? undefined : value));
			}
			catch (e) {
				return null;
			}
		}
	}
	return null;
}

function getItemType(metadata) {
	switch (metadata.sourceType) {
		case 'book':
			return metadata.title == metadata.sourceTitle ? 'book' : 'bookSection';
		case 'videostream':
			return 'videoRecording';
		default:
			return 'journalArticle';
	}
}

async function scrape(doc, url = doc.location.href) {
	let docID = getDocID(url);
	let metadata = getMetadata(doc.documentElement.outerHTML);
	if (!metadata || metadata.docId != docID) {
		// Navigated client-side, so the embedded data is for a different page
		doc = await requestDocument('/content/' + docID);
		metadata = getMetadata(doc.documentElement.outerHTML);
	}

	let item = new Zotero.Item(getItemType(metadata));
	item.title = metadata.title;
	for (let author of metadata.authors || []) {
		item.creators.push(ZU.cleanAuthor(author, 'author', author.includes(',')));
	}
	item.date = metadata.year;
	if (item.itemType == 'journalArticle') {
		item.publicationTitle = metadata.sourceTitle;
		item.issue = metadata.issue;
	}
	else if (item.itemType == 'bookSection') {
		item.bookTitle = metadata.sourceTitle;
	}
	item.volume = metadata.volume;
	item.pages = metadata.pageRange;
	item.DOI = metadata.doi;

	let abstractHeading = [...doc.querySelectorAll('article h2')]
		.find(h2 => ZU.trimInternal(h2.textContent) == 'Abstract');
	if (abstractHeading && abstractHeading.nextElementSibling) {
		// Some documents (e.g. SE chapters) show an excerpt with its own
		// headings here instead of an abstract, so only take bare paragraphs
		item.abstractNote = [...abstractHeading.nextElementSibling.querySelectorAll(':scope > p')]
			.map(p => ZU.trimInternal(p.textContent))
			.join('\n\n') || undefined;
	}

	item.url = 'https://pep-web.org/content/' + docID;
	item.libraryCatalog = 'PEP-Web';
	item.attachments.push({
		title: 'Snapshot',
		document: doc
	});
	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://pep-web.org/content/APA.049.1133A",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Knowledge and Authority: The Godfather Fantasy",
				"creators": [
					{
						"firstName": "Ethel Spector",
						"lastName": "Person",
						"creatorType": "author"
					}
				],
				"date": "2001",
				"abstractNote": "Three strategies are tentatively proposed by which human beings try to assuage the need for transcendence: (1) seizing the godhead; (2) submission to God; and (3) the godfather fantasy, whereby an attempt is made to clothe a mere mortal in the cloak of godly power. These strategies are connected to our innate, often conflicted, tendencies to obedience and rebellion, later elaborated into submission to authority or resistance to or cooptation of authority. These psychic tendencies are illustrated in Dostoevsky's “The Legend of the Grand Inquisitor” and in Mario Puzo's The Godfather, both brilliant demonstrations of social hierarchical control. The almost universal pull to obedience is demonstrated in the research of Stanley Milgram on obedience in hierarchical situations and theorized by Freud in his formulation of “the thirst for obedience” as a product of infantile life. It is proposed that the function of the group mind, in the form of ideology, is to counter anxieties generated throughout life, not only the remnants of childhood anxiety but also fears of death and oblivion. That a person's will to power can get out of hand and lead to disaster hardly needs saying; yet the will to submission, when connected to a shared ideology, can lead to results no less devastating. More people are killed in the name of an ideological cause run amok than are destroyed by virtue of thwarted passion, personal vendettas, criminality, or greed.",
				"issue": "4",
				"libraryCatalog": "PEP-Web",
				"pages": "1133-1155",
				"publicationTitle": "Journal of the American Psychoanalytic Association",
				"shortTitle": "Knowledge and Authority",
				"url": "https://pep-web.org/content/APA.049.1133A",
				"volume": "49",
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
		"url": "https://pep-web.org/content/SE.014.0237A",
		"items": [
			{
				"itemType": "bookSection",
				"title": "Mourning and Melancholia",
				"creators": [
					{
						"firstName": "Sigmund",
						"lastName": "Freud",
						"creatorType": "author"
					}
				],
				"date": "1917",
				"bookTitle": "The Standard Edition of the Complete Psychological Works of Sigmund Freud",
				"libraryCatalog": "PEP-Web",
				"pages": "237-258",
				"url": "https://pep-web.org/content/SE.014.0237A",
				"volume": "14",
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
		"url": "https://pep-web.org/content/IJAPS.001.0348A",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Feeling Strong: The Achievement of Authentic Power By Ethel Person New York, NY: HarperCollins, 2002, 412 pp., $25.95. ISBN 0 688 17577 5",
				"creators": [
					{
						"firstName": "Christine M.",
						"lastName": "Fischetti",
						"creatorType": "author"
					}
				],
				"date": "2004",
				"DOI": "10.1002/aps.86",
				"abstractNote": "In Feeling Strong: The Achievement of Authentic Power Ethel Specter Person has set out to make a case for power as another drive. On her quest, she makes many stops, some more successful or intriguing than others. Quite obviously power is important to her, not only in an ordinary and general way, but also because of the trauma which apparently wove itself into the book: her shattered leg and its complicated reassembly. I found myself fascinated (an occupational tilt toward the backstory) by this circumstance, referred to obliquely in the body of the book, a kind of mystery or McGuffin, and explicated in her last chapter “Standing on Your Own Two Feet.” This title and other references in passing to “a crash course in power” made me wince in pain and smile at the turn of her",
				"issue": "4",
				"libraryCatalog": "PEP-Web",
				"pages": "348-351",
				"publicationTitle": "International Journal of Applied Psychoanalytic Studies",
				"shortTitle": "Feeling Strong",
				"url": "https://pep-web.org/content/IJAPS.001.0348A",
				"volume": "1",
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
		"url": "https://pep-web.org/search?q=godfather",
		"items": "multiple"
	}
]
/** END TEST CASES **/
