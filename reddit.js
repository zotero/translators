{
	"translatorID": "23bacc11-98e3-4b78-b1ef-cc2c9a04b893",
	"label": "reddit",
	"creator": "Lukas Kawerau",
	"target": "^https?://[^/]+\\.reddit\\.com/",
	"minVersion": "3.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-07 20:16:10"
}

/*
	***** BEGIN LICENSE BLOCK *****
	Copyright © 2020-2021 Lukas Kawerau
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
	var regex = /\/r\/[^/]+\/comments\//i;
	if (regex.test(url)) {
		return 'forumPost';
	}
	else if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('shreddit-feed shreddit-post, a[data-testid="post-title"]');
	if (!rows.length) rows = doc.querySelectorAll('.entry');
	for (let row of rows) {
		let href, title;
		// Search results
		if (row.href) {
			href = row.href;
			title = row.getAttribute('aria-label') || ZU.trimInternal(row.textContent);
		}
		// Feeds
		else if (row.hasAttribute('permalink')) {
			href = row.getAttribute('permalink');
			title = row.getAttribute('post-title');
		}
		// old.reddit.com
		else {
			href = attr(row, '.comments', 'href');
			title = text(row, '.title > a');
		}
		if (!href || !title) continue;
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

async function scrape(doc, url = doc.location.href) {
	let item = new Zotero.Item("forumPost");
	let post = doc.querySelector('shreddit-post');
	let commentID = url.match(/\/comments\/[a-z\d]+\/[^/]+\/([a-z\d]+)(?:[/?#]|$)/i);
	commentID = commentID && commentID[1];
	let data;
	if (post) {
		let postData = {
			title: post.getAttribute('post-title'),
			author: post.getAttribute('author'),
			date: post.getAttribute('created-timestamp'),
			permalink: post.getAttribute('permalink'),
			subreddit: post.getAttribute('subreddit-prefixed-name'),
		};
		if (commentID) {
			let comment = doc.querySelector(`shreddit-comment[thingid="t1_${commentID}"]`);
			data = {
				title: ZU.ellipsize(ZU.trimInternal(text(comment, '[slot="comment"]')), 20),
				author: comment.getAttribute('author'),
				date: comment.getAttribute('created'),
				permalink: postData.permalink + commentID + '/',
				subreddit: postData.subreddit,
				parentPermalink: postData.permalink,
			};
		}
		else {
			data = postData;
		}
	}
	// old.reddit.com (requires login, so the JSON endpoint is available)
	else {
		let json = await requestJSON(doc.location.origin + doc.location.pathname.replace(/\/$/, '') + '.json');
		let postJSON = json[0].data.children[0].data;
		let dataJSON = commentID ? json[1].data.children[0].data : postJSON;
		data = {
			title: commentID ? ZU.ellipsize(dataJSON.body, 20) : dataJSON.title,
			author: dataJSON.author,
			date: new Date(dataJSON.created_utc * 1000).toISOString(),
			permalink: dataJSON.permalink,
			subreddit: 'r/' + dataJSON.subreddit,
			parentPermalink: commentID && postJSON.permalink,
		};
	}

	item.title = data.title;
	if (data.author && data.author != '[deleted]') {
		item.creators.push(ZU.cleanAuthor(data.author, "author", true));
	}
	item.url = 'https://www.reddit.com' + data.permalink;
	if (data.date) {
		// e.g. 2020-10-08T18:43:48.611000+0000
		item.date = new Date(data.date.replace(/\.\d+/, '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2')).toISOString();
	}
	item.postType = commentID ? "Reddit Comment" : "Reddit Post";
	item.forumTitle = data.subreddit;
	if (data.parentPermalink) {
		item.extra = 'Post URL: https://www.reddit.com' + data.parentPermalink;
	}
	item.attachments.push({
		title: "Snapshot",
		document: doc
	});
	item.complete();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.reddit.com/search/?q=zotero",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.reddit.com/r/zotero/",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.reddit.com/",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://www.reddit.com/r/zotero/comments/j7ityb/zotero_ipad_bookmarklet_not_working/",
		"items": [
			{
				"itemType": "forumPost",
				"title": "Zotero iPad bookmarklet not working",
				"creators": [],
				"date": "2020-10-08T18:43:48.000Z",
				"forumTitle": "r/zotero",
				"postType": "Reddit Post",
				"url": "https://www.reddit.com/r/zotero/comments/j7ityb/zotero_ipad_bookmarklet_not_working/",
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
		"url": "https://www.reddit.com/r/zotero/comments/j7ityb/zotero_ipad_bookmarklet_not_working/g88zfcp/",
		"items": [
			{
				"itemType": "forumPost",
				"title": "I use the exact same…",
				"creators": [],
				"date": "2020-10-09T20:07:37.000Z",
				"extra": "Post URL: https://www.reddit.com/r/zotero/comments/j7ityb/zotero_ipad_bookmarklet_not_working/",
				"forumTitle": "r/zotero",
				"postType": "Reddit Comment",
				"url": "https://www.reddit.com/r/zotero/comments/j7ityb/zotero_ipad_bookmarklet_not_working/g88zfcp/",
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
		"url": "https://www.reddit.com/r/Professors/comments/o5pixw/for_tt_t_professors_why_exactly_is_vacation_and/",
		"items": [
			{
				"itemType": "forumPost",
				"title": "For TT / T professors, why exactly is vacation and sick time accrued?",
				"creators": [
					{
						"lastName": "respeckKnuckles",
						"creatorType": "author"
					}
				],
				"date": "2021-06-22T15:17:27.000Z",
				"forumTitle": "r/Professors",
				"postType": "Reddit Post",
				"url": "https://www.reddit.com/r/Professors/comments/o5pixw/for_tt_t_professors_why_exactly_is_vacation_and/",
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
		"url": "https://old.reddit.com/r/zotero/",
		"items": "multiple"
	},
	{
		"type": "web",
		"url": "https://old.reddit.com/r/zotero/comments/plh1kr/firefox_google_docs_reimplementation/",
		"items": [
			{
				"itemType": "forumPost",
				"title": "Firefox Google Docs re-implementation",
				"creators": [
					{
						"lastName": "RedRoseTemplate",
						"creatorType": "author"
					}
				],
				"date": "2021-09-10T08:34:50.000Z",
				"forumTitle": "r/zotero",
				"postType": "Reddit Post",
				"url": "https://www.reddit.com/r/zotero/comments/plh1kr/firefox_google_docs_reimplementation/",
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
