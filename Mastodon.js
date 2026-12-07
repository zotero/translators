{
	"translatorID": "98878eeb-84b7-4945-86dd-3d61258ecc1b",
	"label": "Mastodon",
	"creator": "Sebastian Karcher",
	"target": "/@.+/\\d{10}",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 300,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-07 16:33:30"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2022 Sebastian Karcher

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


function detectWeb(doc, url) {
	if (doc.getElementById('mastodon') && getStatusID(url)) {
		return 'forumPost';
	}
	return false;
}

function getStatusID(url) {
	return (url.match(/\/@[^/]+\/(\d+)\/?(?:[?#]|$)/) || [])[1];
}

async function doWeb(doc, url) {
	// We're for now purposefully staying away from multiples as mass-scraping
	// is discouraged on many Mastodon instances
	await scrape(doc, url);
}

async function scrape(doc, url) {
	// The status ID in the URL is local to the instance we're on, but the
	// API returns the post's canonical URL on its home instance
	let status = await requestJSON(`/api/v1/statuses/${getStatusID(url)}`);
	let item = new Zotero.Item("forumPost");

	let content = new DOMParser().parseFromString(status.content, 'text/html');
	// Drop "RE: <link>" fallback paragraphs for quote posts
	for (let quote of content.querySelectorAll('.quote-inline')) {
		quote.remove();
	}
	for (let br of content.querySelectorAll('br')) {
		br.replaceWith(' ');
	}
	let title = [...content.querySelectorAll('body > *')]
		.map(el => el.textContent.trim())
		.filter(Boolean)
		.join(' ') || ZU.trimInternal(content.body.textContent);
	if (status.spoiler_text) {
		title = status.spoiler_text + ': ' + title;
	}
	title = ZU.trimInternal(title);

	// cut off titles longer than 140 characters
	if (title.length < 140) {
		item.title = title;
	}
	else {
		item.title = ZU.ellipsize(title, 140, true);
		// we'll keep the full text in the abstract in this case
		item.abstractNote = title;
	}

	let account = status.account;
	let username = account.acct;
	if (!username.includes('@')) {
		username += '@' + new URL(account.url).host;
	}
	// Strip custom emoji shortcodes from display names
	let displayName = ZU.trimInternal(account.display_name.replace(/:[\w-]+:/g, ''))
		|| account.username;
	let name = ZU.cleanAuthor(displayName, "author", false);
	// add the handle to the first name field
	if (name.firstName) {
		name.firstName += " (@" + username + ")";
	}
	else { // single field authors
		name.firstName = "(@" + username + ")";
	}
	item.creators.push(name);

	item.date = ZU.strToISO(status.created_at);
	item.url = status.url;
	item.language = status.language;
	item.attachments.push({ document: doc, title: "Snapshot" });
	item.forumTitle = "Mastodon";
	item.type = "Mastodon post";
	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://openbiblio.social/@zuphilip/109304791051979061",
		"defer": true,
		"items": [
			{
				"itemType": "forumPost",
				"title": "@adam42smith Ist there a Zotero translator already for the different Mastodon instances?",
				"creators": [
					{
						"firstName": "Philipp (@zuphilip@openbiblio.social)",
						"lastName": "Zumstein",
						"creatorType": "author"
					}
				],
				"date": "2022-11-07",
				"forumTitle": "Mastodon",
				"language": "de",
				"postType": "Mastodon post",
				"url": "https://openbiblio.social/@zuphilip/109304791051979061",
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
		"url": "https://fediscience.org/@adam42smith/109451274536283955",
		"defer": true,
		"items": [
			{
				"itemType": "forumPost",
				"title": "@Lambo Yeah, both Chicago & APA have standard guidance. Citing a Mastodon Post CMOS FN: 2. Lambert Heller (@Lambo), “Since The Chicago Manua…",
				"creators": [
					{
						"firstName": "Sebastian (@adam42smith@fediscience.org)",
						"lastName": "Karcher",
						"creatorType": "author"
					}
				],
				"date": "2022-12-03",
				"abstractNote": "@Lambo Yeah, both Chicago & APA have standard guidance. Citing a Mastodon Post CMOS FN: 2. Lambert Heller (@Lambo), “Since The Chicago Manual of Style (or similar authorities) are apparently not in the Fediverse yet, who will explain to us how to cite a toot? Do you have any idea, @adam42smith?,” Mastodon, Dec. 3, 2022, 11:17 a.m., https://scholar.social/@Lambo/109450640339409266",
				"forumTitle": "Mastodon",
				"language": "en",
				"postType": "Mastodon post",
				"shortTitle": "@Lambo Yeah, both Chicago & APA have standard guidance. Citing a Mastodon Post CMOS FN",
				"url": "https://fediscience.org/@adam42smith/109451274536283955",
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
		"url": "https://scholar.social/@Lambo/109450640339409266",
		"defer": true,
		"items": [
			{
				"itemType": "forumPost",
				"title": "Since The Chicago Manual of Style (or similar authorities) are apparently not in the Fediverse yet, who will explain to us how to cite a…",
				"creators": [
					{
						"firstName": "Lambert (@Lambo@scholar.social)",
						"lastName": "Heller",
						"creatorType": "author"
					}
				],
				"date": "2022-12-03",
				"abstractNote": "Since The Chicago Manual of Style (or similar authorities) are apparently not in the Fediverse yet, who will explain to us how to cite a toot?  Do you have any idea, @adam42smith?",
				"forumTitle": "Mastodon",
				"language": "de",
				"postType": "Mastodon post",
				"url": "https://scholar.social/@Lambo/109450640339409266",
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
		"url": "https://mastodon.social/@RonJeffries/117728802233187419",
		"items": [
			{
				"itemType": "forumPost",
				"title": "This is well-nigh perfect!",
				"creators": [
					{
						"firstName": "Ron (@RonJeffries@mastodon.social)",
						"lastName": "Jeffries",
						"creatorType": "author"
					}
				],
				"date": "2026-12-04",
				"forumTitle": "Mastodon",
				"language": "en",
				"postType": "Mastodon post",
				"url": "https://mastodon.social/@RonJeffries/117728802233187419",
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
	}
]
/** END TEST CASES **/
